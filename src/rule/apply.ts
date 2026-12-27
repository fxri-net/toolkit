// 全局规则同步编排：组合真源、识别旧规则、按落点形态写入并记录状态
import { existsSync } from "node:fs"
import { basename, resolve } from "node:path"
import { getHomeDir } from "../config"
import { entityDirPath, hash12 } from "../runtime-artifacts"
import { packageVersion } from "../skill"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { loadRuleset, composeRules, moduleHeadings } from "./index"
import { readRulesSelection } from "./cache"
import { buildImportLine, ensureImportLine, isImportLinePresent } from "./import-line"
import { readRuleBlockFromText, ruleBlockContent, upsertRuleBlock } from "./block"
import { classifyRuleArtifact, createRuleLink, removeRuleArtifact } from "./link"
import { acquireRulesLock } from "./lock"
import { backupRuleFile, findLegacyRuleFiles, isLegacyRulesContent, ruleBackupPath } from "./migrate"
import { canonicalRuleBody, readFrontmatterRule, readRenderedRule, renderFrontmatterRule, renderRuleContent, writeRenderedRule } from "./render"
import { ruleLockFile, ruleSourceFile, ruleStateFile, sourceHash, writeRulesSource } from "./source"
import { emptyRulesState, readRulesState, stateTargetMap, writeRulesState, type RuleArtifactMode, type RuleLinkKind, type RulesState, type RulesStateTarget } from "./state"
import { fromHomeRelative, resolveRuleTargets, toHomeRelative, type RuleTarget, type RuleTargetType } from "./targets"

export type RuleApplyAction = "create" | "replace" | "append" | "append-block" | "current" | "adopt" | "conflict" | "manual" | "blocked"

export interface RuleApplyOptions {
  preset?: string
  modules?: string[]
  cache?: boolean
  anchor?: boolean
  agents?: string[]
  allAgents?: boolean
  force?: boolean
  dryRun?: boolean
}

export interface RuleApplyItem {
  agent: string
  agents: string[]
  label: string
  labels: string[]
  shared: boolean
  path: string
  type: RuleTargetType
  mode: RuleArtifactMode
  action: RuleApplyAction
  linkKind?: RuleLinkKind
  importLine?: string
  contentHash?: string
  header?: string
  preservedHeader?: string
  backup?: string
  removePath?: string
  reason?: string
}

export interface RuleApplyPlan {
  sourcePath: string
  sourceText: string
  sourceHash: string
  modules: string[]
  items: RuleApplyItem[]
  invalid: string[]
  unavailable: string[]
  stateFile: string
  backupDir: string
}

export interface RuleApplyResult extends RuleApplyPlan {
  failed: boolean
}

// 组合解析：显式模块 > 预设 > 缓存 > 推荐；与 compose 共用同一份真源
export function resolveRuleComposition(input: RuleApplyOptions = {}): { ids: string[]; text: string } {
  const ruleset = loadRuleset()
  let ids: string[]
  if (input.modules && input.modules.length > 0) {
    ids = input.modules
  } else if (input.preset) {
    const preset = ruleset.presets[input.preset]
    if (!preset) throw new Error(`未知预设「${input.preset}」，可选：${Object.keys(ruleset.presets).join(" / ")}`)
    ids = preset.modules
  } else {
    const cached = input.cache === false ? null : readRulesSelection(ruleset.modules.map((mod) => mod.id))
    ids = cached?.modules ?? ruleset.presets.recommended?.modules ?? []
  }
  return { ids, text: composeRules(ids, { anchor: input.anchor !== false }) }
}

// 单个落点计划：先判旧规则接管，再按 link / import / render 判定动作
function planOne(target: RuleTarget, sourcePath: string, sourceText: string, knownHeadings: string[], previous: RulesStateTarget | undefined, force: boolean): RuleApplyItem {
  const base = {
    agent: target.agent,
    agents: target.agents,
    label: target.label,
    labels: target.labels,
    shared: target.shared,
    type: target.type,
    mode: target.type as RuleArtifactMode,
    header: target.header,
  }
  if (target.maxChars && sourceText.length > target.maxChars) {
    return { ...base, path: target.absolutePath, action: "blocked", reason: `规则正文 ${sourceText.length} 字符，超过 ${target.label} 上限 ${target.maxChars}` }
  }
  // 已登记的落点沿用状态里的实际路径；接管目录始终扫描，遗留旧规则不能因已有登记被静默跳过
  const effectivePath = previous?.path ? fromHomeRelative(previous.path) : target.absolutePath
  const legacy = target.adoptPath
    ? findLegacyRuleFiles(target.adoptPath, knownHeadings).filter((file) => {
        if (resolve(file) === resolve(effectivePath)) return false
        const kind = classifyRuleArtifact(file, sourcePath)
        return kind !== "link-ok" && kind !== "hardlink-ok"
      })
    : []
  if (legacy.length > 1) {
    return { ...base, path: effectivePath, action: "conflict", reason: `目录内命中多个旧规则文件：${legacy.map((file) => basename(file)).join("、")}` }
  }
  if (legacy.length === 1) {
    const legacyFile = legacy[0]!
    if (previous) {
      // 已登记落点旁仍有遗留旧规则：仅当登记落点仍是本工具链接时自动迁移
      if (previous.mode !== "link") {
        return { ...base, path: effectivePath, action: "conflict", reason: `目录内仍有旧规则文件：${basename(legacyFile)}；已登记落点不是链接，需先 rule remove 再 apply` }
      }
      const kind = classifyRuleArtifact(effectivePath, sourcePath)
      if (kind !== "link-ok" && kind !== "hardlink-ok" && kind !== "dangling" && kind !== "absent") {
        return { ...base, path: effectivePath, action: "conflict", reason: `目录内仍有旧规则文件：${basename(legacyFile)}；已登记落点被替换，不能自动迁移` }
      }
      return { ...base, path: legacyFile, action: "adopt", removePath: effectivePath, reason: "接管遗留旧规则并移除新建登记" }
    }
    if (existsSync(target.absolutePath) && resolve(target.absolutePath) !== resolve(legacyFile)) {
      return { ...base, path: effectivePath, action: "conflict", reason: "目标文件已存在，且目录内仍有旧规则文件，需先人工确认" }
    }
    return { ...base, path: legacyFile, action: "adopt", reason: "接管旧规则文件并保留原文件名" }
  }
  if (target.type === "link") {
    // 链接不可用时上次已降级副本：按内容哈希判断是否最新，避免每次 apply 都把副本当旧规则接管
    if (previous?.mode === "copy" && existsSync(effectivePath)) {
      const expected = sourceHash(sourceText)
      return {
        ...base,
        path: effectivePath,
        mode: "copy",
        action: sourceHash(readTextFile(effectivePath)) === expected ? "current" : "replace",
        contentHash: expected,
      }
    }
    const kind = classifyRuleArtifact(effectivePath, sourcePath)
    if (kind === "absent") return { ...base, path: effectivePath, action: "create" }
    if (kind === "link-ok" || kind === "hardlink-ok") {
      return { ...base, path: effectivePath, action: "current", linkKind: kind === "link-ok" ? "symlink" : "hardlink" }
    }
    if (kind === "dangling") return { ...base, path: effectivePath, action: "replace", reason: "断链修复" }
    if (kind === "link-elsewhere") return { ...base, path: effectivePath, action: force ? "replace" : "conflict", reason: "链接指向其他位置" }
    if (kind === "dir") return { ...base, path: effectivePath, action: "conflict", reason: "目标是目录" }
    if (isLegacyRulesContent(readTextFile(effectivePath), knownHeadings)) return { ...base, path: effectivePath, action: "adopt", reason: "接管旧规则文件" }
    if (force) return { ...base, path: effectivePath, action: "replace", reason: "强制接管含用户内容的目标（写入前备份）" }
    return { ...base, path: effectivePath, action: "manual", reason: "目标含用户内容，未覆盖；可加 --force 备份后接管或先 rule remove" }
  }
  if (target.type === "import") {
    const file = target.absolutePath
    const line = buildImportLine(file, sourcePath)
    if (!existsSync(file)) return { ...base, path: file, action: "create", importLine: line }
    if (isImportLinePresent(file, line)) return { ...base, path: file, action: "current", importLine: line }
    if (isLegacyRulesContent(readTextFile(file), knownHeadings)) {
      return { ...base, path: file, action: "adopt", importLine: line, reason: "共享文件全是旧规则，改为引用行" }
    }
    return { ...base, path: file, action: "append", importLine: line }
  }
  if (target.type === "block") {
    const file = target.absolutePath
    const expected = ruleBlockContent(sourceText)
    const contentHash = sourceHash(expected)
    if (!existsSync(file)) return { ...base, path: file, action: "create", contentHash }
    const kind = classifyRuleArtifact(file, sourcePath)
    if (kind === "link-ok" || kind === "hardlink-ok" || kind === "dangling") {
      return { ...base, path: file, action: "replace", contentHash, reason: "链接落点迁移为托管区块" }
    }
    if (kind === "link-elsewhere") return { ...base, path: file, action: force ? "replace" : "conflict", contentHash, reason: "链接指向其他位置" }
    if (kind === "dir") return { ...base, path: file, action: "conflict", contentHash, reason: "目标是目录" }
    const text = readTextFile(file)
    let block: string | null
    try {
      block = readRuleBlockFromText(text)
    } catch (error) {
      return { ...base, path: file, action: "conflict", contentHash, reason: (error as Error).message }
    }
    if (block !== null) {
      if (block === expected) return { ...base, path: file, action: "current", contentHash }
      if (previous?.contentHash && previous.contentHash === sourceHash(block)) {
        return { ...base, path: file, action: "replace", contentHash }
      }
      if (previous?.contentHash && previous.contentHash !== sourceHash(block)) {
        return { ...base, path: file, action: force ? "replace" : "conflict", contentHash, reason: "规则区块被手改" }
      }
      return { ...base, path: file, action: force ? "replace" : "conflict", contentHash, reason: "目标区块与真源不一致且无登记" }
    }
    if (isLegacyRulesContent(text, knownHeadings)) {
      return { ...base, path: file, action: "adopt", contentHash, reason: "接管旧规则文件并写入托管区块" }
    }
    return { ...base, path: file, action: "append-block", contentHash }
  }
  if (target.type === "frontmatter") {
    const file = target.absolutePath
    const expectedBody = canonicalRuleBody(sourceText)
    const contentHash = sourceHash(expectedBody)
    const existing = readFrontmatterRule(file)
    if (existing === null) return { ...base, path: file, action: "create", contentHash }
    const body = canonicalRuleBody(existing.body)
    if (body === expectedBody) return { ...base, path: file, action: "current", contentHash, preservedHeader: existing.header || undefined }
    if (previous?.contentHash && previous.contentHash === sourceHash(body)) {
      return { ...base, path: file, action: "replace", contentHash, preservedHeader: existing.header || undefined }
    }
    if (previous?.contentHash && previous.contentHash !== sourceHash(body)) {
      return { ...base, path: file, action: force ? "replace" : "conflict", contentHash, preservedHeader: existing.header || undefined, reason: "渲染副本被手改" }
    }
    if (isLegacyRulesContent(existing.body, knownHeadings)) {
      return { ...base, path: file, action: "adopt", contentHash, preservedHeader: existing.header || undefined, reason: "接管旧规则文件并保留 frontmatter" }
    }
    return { ...base, path: file, action: force ? "replace" : "conflict", contentHash, preservedHeader: existing.header || undefined, reason: "目标已存在且非本工具产物" }
  }
  const content = renderRuleContent(sourceText, target.header)
  const contentHash = sourceHash(content)
  const current = readRenderedRule(target.absolutePath)
  if (current === null) return { ...base, path: target.absolutePath, action: "create", contentHash }
  if (current === content.trim() + "\n" || current === content) return { ...base, path: target.absolutePath, action: "current", contentHash }
  if (previous?.contentHash && previous.contentHash !== sourceHash(current)) {
    return { ...base, path: target.absolutePath, action: force ? "replace" : "conflict", contentHash, reason: "渲染副本被手改" }
  }
  if (isLegacyRulesContent(readTextFile(target.absolutePath), knownHeadings)) {
    return { ...base, path: target.absolutePath, action: "adopt", contentHash, reason: "接管旧规则文件并渲染" }
  }
  if (previous?.contentHash) return { ...base, path: target.absolutePath, action: "replace", contentHash }
  return { ...base, path: target.absolutePath, action: force ? "replace" : "conflict", contentHash, reason: "目标已存在且非本工具产物" }
}

export function planRuleApply(options: RuleApplyOptions = {}): RuleApplyPlan {
  const { ids, text } = resolveRuleComposition(options)
  const knownHeadings = moduleHeadings()
  const sourcePath = ruleSourceFile()
  const state = readRulesState()
  const saved = state?.targets.map((target) => target.agent) ?? []
  const requested = options.agents && options.agents.length > 0 ? options.agents : saved
  const resolved = options.allAgents || requested.length > 0 ? resolveRuleTargets(options.allAgents ? undefined : requested, options.allAgents) : { targets: [], invalid: [], unavailable: [] }
  const previous = stateTargetMap(state)
  const items = resolved.targets.map((target) => planOne(target, sourcePath, text, knownHeadings, previous.get(target.agent), Boolean(options.force)))
  const stateFile = ruleStateFile()
  const backupDir = entityDirPath(getHomeDir(), "rule-target", hash12(text))
  for (const item of items) {
    if (item.action === "adopt") item.backup = ruleBackupPath(item.path, backupDir, item.agent)
    else if (item.action === "replace") {
      const kind = classifyRuleArtifact(item.path, sourcePath)
      if (kind !== "absent" && kind !== "link-ok" && kind !== "hardlink-ok" && kind !== "dangling") {
        item.backup = ruleBackupPath(item.path, backupDir, item.agent)
      }
    }
  }
  return { sourcePath, sourceText: text, sourceHash: sourceHash(text), modules: ids, items, invalid: resolved.invalid, unavailable: resolved.unavailable, stateFile, backupDir }
}

// 同步预览：列出真源、落点、备份、状态与未处理 Agent，供 apply / compose 确认前展示
export function ruleApplyPreviewLines(plan: RuleApplyPlan, actionText: (action: RuleApplyAction) => string): string[] {
  const lines = [
    `真源：${plan.sourcePath}（${plan.modules.join(" → ")}）`,
    ...plan.items.flatMap((item) => {
      const suffix = item.backup ? `（备份：${item.backup}）` : item.reason ? `（${item.reason}）` : ""
      const rows = [`${item.label}：${actionText(item.action)} → ${item.path}${suffix}`]
      if (item.removePath) rows.push(`移除旧登记：${item.removePath}（${item.label}）`)
      return rows
    }),
    `状态：${plan.stateFile}`,
  ]
  if (plan.items.some((item) => item.action === "adopt")) lines.push(`备份目录：${plan.backupDir}`)
  if (plan.invalid.length > 0) lines.push(`未处理（未知 Agent）：${plan.invalid.join("、")}`)
  if (plan.unavailable.length > 0) lines.push(`未处理（未检测到）：${plan.unavailable.join("、")}`)
  return lines
}

function upsertTarget(state: RulesState, item: RuleApplyItem): void {
  const next: RulesStateTarget = {
    agent: item.agent,
    agents: item.agents,
    path: toHomeRelative(item.path),
    mode: item.mode,
    linkKind: item.linkKind,
    importLine: item.importLine,
    contentHash: item.contentHash,
    backup: item.backup,
  }
  const index = state.targets.findIndex((target) => target.agent === item.agent)
  if (index >= 0) state.targets[index] = next
  else state.targets.push(next)
}

// 执行计划：真源先写，落点逐个处理；单点失败不阻断其他点，但整体以失败状态返回
export function applyRules(options: RuleApplyOptions = {}): RuleApplyResult {
  const plan = planRuleApply(options)
  if (options.dryRun) return { ...plan, failed: plan.items.some((item) => item.action === "conflict" || item.action === "blocked") }
  const release = acquireRulesLock(ruleLockFile())
  let failed = false
  try {
    writeRulesSource(plan.sourceText)
    const state = readRulesState() ?? emptyRulesState({
      path: toHomeRelative(plan.sourcePath),
      sha256: plan.sourceHash,
      version: packageVersion(),
      modules: plan.modules,
    })
    state.updatedAt = new Date().toISOString()
    state.source = { path: toHomeRelative(plan.sourcePath), sha256: plan.sourceHash, version: packageVersion(), modules: plan.modules }
    for (const item of plan.items) {
      try {
        if (item.action === "current") {
          upsertTarget(state, item)
          continue
        }
        if (item.action === "conflict" || item.action === "manual" || item.action === "blocked") {
          failed = true
          continue
        }
        if (item.action === "adopt") {
          item.backup = backupRuleFile(item.path, plan.backupDir, item.agent)
          removeRuleArtifact(item.path)
          if (item.removePath && existsSync(item.removePath)) removeRuleArtifact(item.removePath)
        } else if (item.action === "replace" && item.backup) {
          backupRuleFile(item.path, plan.backupDir, item.agent)
        }
        if (item.action === "replace" && existsSync(item.path) && item.mode === "link") {
          removeRuleArtifact(item.path)
        }
        if (item.mode === "link") {
          if (item.action === "create" || item.action === "replace" || item.action === "adopt") {
            const written = createRuleLink(plan.sourcePath, item.path)
            item.mode = written.mode === "copy" ? "copy" : "link"
            item.linkKind = written.linkKind
            item.reason = written.reason
            if (written.mode === "copy") item.contentHash = sourceHash(readTextFile(item.path))
          }
        } else if (item.mode === "import") {
          if (item.action === "adopt") {
            const line = item.importLine ?? buildImportLine(item.path, plan.sourcePath)
            ensureImportLine(item.path, line)
            item.importLine = line
          } else if (item.action === "create" || item.action === "append") {
            const line = item.importLine ?? buildImportLine(item.path, plan.sourcePath)
            ensureImportLine(item.path, line)
            item.importLine = line
          }
        } else if (item.mode === "block") {
          if (item.action === "create" || item.action === "replace" || item.action === "adopt" || item.action === "append-block") {
            const current = existsSync(item.path) ? readTextFile(item.path) : ""
            const block = ruleBlockContent(plan.sourceText)
            upsertRuleBlock(item.path, current, block)
            item.contentHash = sourceHash(block)
          }
        } else if (item.mode === "frontmatter") {
          if (item.action === "create" || item.action === "replace" || item.action === "adopt") {
            const content = renderFrontmatterRule(plan.sourceText, item.preservedHeader ?? item.header)
            writeRenderedRule(item.path, content)
            item.contentHash = sourceHash(canonicalRuleBody(plan.sourceText))
          }
        } else if (item.mode === "copy") {
          if (item.action === "create" || item.action === "replace" || item.action === "adopt") {
            writeFileAtomic(item.path, plan.sourceText)
            item.contentHash = sourceHash(plan.sourceText)
          }
        } else {
          if (item.action === "create" || item.action === "replace" || item.action === "adopt") {
            const content = renderRuleContent(plan.sourceText, item.header)
            writeRenderedRule(item.path, content)
            item.contentHash = sourceHash(content)
          }
        }
        upsertTarget(state, item)
      } catch (error) {
        failed = true
        item.action = "conflict"
        item.reason = (error as Error).message
      }
    }
    writeRulesState(state)
    return { ...plan, failed }
  } finally {
    release()
  }
}

// 是否至少有一个已登记的规则落点；供 setup 判断「配置全局规则」是否已就绪
export function hasRuleTargets(): boolean {
  return (readRulesState()?.targets.length ?? 0) > 0
}

export type RuleTargetStatus = "current" | "missing" | "drift" | "conflict" | "unconfigured"

export interface RuleStatusItem {
  agent: string
  agents: string[]
  label: string
  labels: string[]
  shared: boolean
  path: string
  mode: RuleArtifactMode
  status: RuleTargetStatus
  detail?: string
}

// 状态查看：已登记落点按现场判定，未登记但可写的落点标未配置
export function listRuleStatus(): RuleStatusItem[] {
  const state = readRulesState()
  const sourcePath = ruleSourceFile()
  const byAgent = new Map((state?.targets ?? []).map((target) => [target.agent, target]))
  const items: RuleStatusItem[] = []
  for (const target of resolveRuleTargets(undefined, true).targets) {
    const recorded = byAgent.get(target.agent)
    if (!recorded) {
      items.push({
        agent: target.agent,
        agents: target.agents,
        label: target.label,
        labels: target.labels,
        shared: target.shared,
        path: target.absolutePath,
        mode: target.type as RuleArtifactMode,
        status: "unconfigured",
      })
      continue
    }
    const path = fromHomeRelative(recorded.path)
    let status: RuleTargetStatus = "current"
    if (recorded.mode === "link") {
      const kind = classifyRuleArtifact(path, sourcePath)
      if (kind === "absent") status = "missing"
      else if (kind === "link-ok" || kind === "hardlink-ok") status = "current"
      else if (kind === "dangling") status = "missing"
      else status = "conflict"
    } else if (recorded.mode === "import") {
      if (!existsSync(path)) status = "missing"
      else if (!recorded.importLine || !isImportLinePresent(path, recorded.importLine)) status = "missing"
    } else if (recorded.mode === "block") {
      if (!existsSync(path)) status = "missing"
      else {
        let block: string | null = null
        try {
          block = readRuleBlockFromText(readTextFile(path))
        } catch {
          block = null
        }
        if (block === null) status = "missing"
        else if (recorded.contentHash && sourceHash(block) !== recorded.contentHash) status = "drift"
        else status = "current"
      }
    } else if (recorded.mode === "frontmatter") {
      const parts = readFrontmatterRule(path)
      if (parts === null) status = "missing"
      else if (recorded.contentHash && sourceHash(canonicalRuleBody(parts.body)) !== recorded.contentHash) status = "drift"
      else status = "current"
    } else {
      const current = readRenderedRule(path)
      if (current === null) status = "missing"
      else if (recorded.contentHash && sourceHash(current) !== recorded.contentHash) status = "drift"
      else status = "current"
    }
    items.push({
      agent: target.agent,
      agents: target.agents,
      label: target.label,
      labels: target.labels,
      shared: target.shared,
      path,
      mode: recorded.mode,
      status,
    })
  }
  return items.sort((a, b) => a.agent.localeCompare(b.agent))
}
