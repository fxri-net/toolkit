// 技能安装与卸载（global）：自 install.ts 按面拆分，逻辑逐字未改
import { existsSync, lstatSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { getHomeDir } from "../../config"
import { parentOf, safeRemoveEmptyDir } from "../../safe-remove"
import { trashAwareRemove } from "../../trash/store"
import { readTextFile, sameText } from "../../read-text"
import { writeFileAtomic } from "../../write-atomic"
import { assertUniqueSkillNames, buildSkillGateShell, classifyExisting, isSameDir, isEmptyDir, isSkillGateShell, pathKey, isPathPresent, readSkillDescription, removeArtifact, resolveSkillTargets, resolveTargetsByName, skillTargetLabel, skillsSourceDir, sourceSkillItems, targetId, writeArtifact, writeGateArtifact, type SkillSource } from "../source"
import { acquireSkillsLock, skillsLockFile } from "../lock"
import { readSkillsState, skillsStateFile, writeSkillsState } from "../state"
import { readSkillsDeliveryConfig, readSkillsInstallConfig, writeSkillsDeliveryDefault, writeSkillsInstallConfig } from "../config"
import { gateRulesToDeliveryRules, resolveDelivery, type DeliveryDecision, type DeliveryMode } from "../delivery"
import { derivePolicyDelivery, loadPolicyDeliveryContext } from "../policy-delivery"
import { skillSummary } from "../summary"
import { SKILL_ENTRY, STATE_FORMAT, STATE_SCHEMA_VERSION, CANONICAL_TARGET_NAME, AGENT_SKILL_DIRS, type InstallReport, type RemoveResult, type SkillStateEntry, type SkillStateSource, type SkillStateTarget, type SkillItem, type SkillsRemoveReport, type TargetInstallResult } from "../types"
import { collectSources, filterSkillItems, canRemoveOrphanArtifact, pruneEntries, sourceSkillMap, type InstallOptions, type RemoveSkillsOptions } from "./common"


export function installSkills(options: InstallOptions = {}): InstallReport {
  const sources = collectSources({ externalSources: options.externalSources, dryRun: options.dryRun, sourceRefresh: options.sourceRefresh })
  const allItems = sources.flatMap(sourceSkillItems)
  assertUniqueSkillNames(allItems)
  const items = filterSkillItems(allItems, options.skills)
  const byName = new Map(allItems.map((item) => [item.name, { dir: item.dir, linkTarget: item.linkTarget }]))
  // 分发形态：命令行显式取值 > skill.delivery 配置 > 旧键兼容；命令行取值时配置规则不参与
  const gateOption = options.gate
  const deliveryConfig = gateOption === undefined ? readSkillsDeliveryConfig("global") : { rules: [] }
  const cliRules = gateOption !== undefined && typeof gateOption === "object" ? gateRulesToDeliveryRules(gateOption) : []
  const override: DeliveryMode | undefined = gateOption === true ? "gated" : gateOption === false ? "full" : undefined
  // 策略集一次解析、逐技能复用：矩阵限制的技能自动进入入口壳或不安装
  const policyContext = loadPolicyDeliveryContext()
  const decisions = new Map<string, DeliveryDecision>(
    items.map((item) => [
      item.name,
      resolveDelivery({
        name: item.name,
        config: deliveryConfig,
        rules: cliRules,
        override,
        gate: item.gate,
        packageDefault: item.delivery,
        policy: derivePolicyDelivery(item.name, policyContext),
      }),
    ]),
  )
  // off 不写产物，也不参与缺失统计；其残留只在 --prune 时清理，故从修剪选择集里排除
  const selected = new Set(items.filter((item) => decisions.get(item.name)!.mode !== "off").map((item) => item.name))
  // 目标选择：显式参数 > 已保存选择 > 全部可用目标；--dir 始终一次性追加，不参与长期选择
  const savedTargets = readSkillsInstallConfig().targets
  const requestedTargets = options.targets ?? (savedTargets && savedTargets.length > 0 ? savedTargets : undefined)
  const resolved = resolveTargetsByName(requestedTargets, options.dirs ?? [])
  const allTargets = resolveSkillTargets()
  const skippedTargets: Array<{ dir: string; label: string }> = []
  for (const name of resolved.invalid) console.warn(`⚠️ 忽略未知的 agent / 目标名：${name}`)
  for (const name of resolved.unavailable) {
    console.warn(`⚠️ 忽略本机未检测到的 agent：${name}（不凭空创建目录）`)
    const target = allTargets.find((item) => item.name === name)
    if (target) skippedTargets.push({ dir: target.dir, label: target.label })
  }
  // 未保存过目标选择时沿用旧口径：把全部未检测到的 agent 汇总回报，便于用户知道可 --dir 兜底
  if (requestedTargets === undefined) {
    for (const target of allTargets) {
      if (target.kind === "agent" && !target.available) skippedTargets.push({ dir: target.dir, label: target.label })
    }
  }
  const targets = [...resolved.targets]

  const release = options.dryRun ? null : acquireSkillsLock(skillsLockFile(getHomeDir()))
  try {
    const previous = readSkillsState()
    // 既有登记按「来源 → 目标目录」建索引，供落点形态与修剪按来源取真源
    const prevBySourceDir = new Map<string, Map<string, SkillStateTarget>>()
    for (const [sourceName, source] of Object.entries(previous?.sources ?? {})) {
      const map = new Map<string, SkillStateTarget>()
      for (const target of source.targets) map.set(pathKey(target.dir), target)
      prevBySourceDir.set(sourceName, map)
    }
    // 改名收敛：历史目标目录里仍有旧名产物时纳入本次目标，让新名安装与旧名清理落到同一现场
    const targetKeys = new Set(targets.map((target) => pathKey(target.dir)))
    for (const item of items) {
      for (const target of previous?.sources?.[item.source]?.targets ?? []) {
        if (targetKeys.has(pathKey(target.dir)) || !existsSync(target.dir)) continue
        if (!item.previousNames.some((old) => isPathPresent(join(target.dir, old)))) continue
        targets.push({ name: "", dir: target.dir, label: "", kind: "custom", available: true, dirExists: true })
        targetKeys.add(pathKey(target.dir))
      }
    }
    const nextBySource = new Map<string, SkillStateTarget[]>()
    for (const source of sources) nextBySource.set(source.name, [])
    const handled = new Set<string>()
    const results: TargetInstallResult[] = []
    // 外部来源技能判定为入口壳但来源不可解析：中止，不静默降级为全文（C-26）
    const recordedNames = new Set(
      Object.values(previous?.sources ?? {}).flatMap((source) => source.targets.flatMap((target) => target.entries.map((entry) => entry.name))),
    )
    const unresolvedShells: string[] = []
    for (const name of recordedNames) {
      if (allItems.some((item) => item.name === name)) continue
      const decision = resolveDelivery({
        name,
        config: deliveryConfig,
        policy: derivePolicyDelivery(name, policyContext),
      })
      if (decision.mode === "gated") unresolvedShells.push(name)
    }
    if (unresolvedShells.length > 0) {
      throw new Error(
        `以下技能判定为入口壳但来源不可解析（已登记来源缺失或技能已移除），已中止：${unresolvedShells.join("、")}；修复来源或显式改为 full 后重试`,
      )
    }
    // 首开提示基线：以新段默认形态为准，旧键已映射进新段
    const previousDefault = readSkillsDeliveryConfig("global").default

    for (const target of targets) {
      const dirKey = pathKey(target.dir)
      handled.add(dirKey)
      const result: TargetInstallResult = {
        dir: target.dir,
        label: target.label,
        kind: target.kind,
        created: [],
        updated: [],
        skipped: [],
        conflicts: [],
        failed: [],
        degraded: [],
        links: [],
        copies: [],
        gates: [],
        pruned: [],
        migrated: [],
      }
      const entriesBySource = new Map<string, SkillStateEntry[]>()
      // 状态条目统一构造：附带简介摘要，供来源不可用时 list 兜底展示
      const stateEntry = (entryItem: SkillItem, mode: SkillStateEntry["mode"]): SkillStateEntry => ({
        name: entryItem.name,
        version: entryItem.version,
        mode,
        summary: skillSummary(entryItem.description ?? ""),
      })
      for (const item of items) {
        const decision = decisions.get(item.name)!
        // off：目标形态不安装产物；既有残留不在此处理，交由 --prune 按归属清理
        if (decision.mode === "off") continue
        const dest = join(target.dir, item.name)
        const kind = classifyExisting(dest, item.linkTarget)
        // 既有登记：本目标该来源下此技能此前的落点形态——决定产物归属与裸 install 的形态
        const recordedEntry = prevBySourceDir.get(item.source)?.get(dirKey)?.entries.find((entry) => entry.name === item.name)
        const recordedCopyHere = recordedEntry?.mode === "copy"
        const recordedGateHere = recordedEntry?.mode === "gate"
        // 入口壳形态：只写薄壳，正文由 scope guard 按作用域下发
        if (decision.mode === "gated") {
          const expected = buildSkillGateShell(item.name, readSkillDescription(item.dir))
          const gateFile = join(dest, SKILL_ENTRY)
          const current = kind === "dir" && existsSync(gateFile) ? readTextFile(gateFile) : null
          const ownGate = current !== null && isSkillGateShell(current)
          if (ownGate && sameText(current, expected)) {
            result.skipped.push(item.name)
            result.gates.push(item.name)
            entriesBySource.set(item.source, [...(entriesBySource.get(item.source) ?? []), stateEntry(item, "gate")])
            continue
          }
          // 实体目录既非本包闸门壳也未登记为本包产物：视为用户自装技能，未加 --force 不覆盖
          if (kind === "dir" && !ownGate && !recordedCopyHere && !recordedGateHere && !options.force) {
            result.conflicts.push(item.name)
            continue
          }
          if (kind === "file" && !options.force) {
            result.conflicts.push(item.name)
            continue
          }
          if (options.dryRun) {
            if (kind === "absent") result.created.push(item.name)
            else result.updated.push(item.name)
            result.gates.push(item.name)
            continue
          }
          try {
            if (kind !== "absent") removeArtifact(dest, target.dir)
            writeGateArtifact(dest, expected)
            if (kind === "absent") result.created.push(item.name)
            else result.updated.push(item.name)
            result.gates.push(item.name)
            entriesBySource.set(item.source, [...(entriesBySource.get(item.source) ?? []), stateEntry(item, "gate")])
          } catch (e) {
            result.failed.push({ name: item.name, reason: (e as Error).message })
          }
          continue
        }
        if (kind === "link-ok") {
          result.skipped.push(item.name)
          result.links.push(item.name)
          entriesBySource.set(item.source, [...(entriesBySource.get(item.source) ?? []), stateEntry(item, "link")])
          continue
        }
        if (kind === "dir" && !options.force) {
          // 实体目录：只有本包登记的副本 / 闸门壳才比对内容，其余视为用户自装技能不覆盖
          if (!recordedCopyHere && !recordedGateHere) {
            result.conflicts.push(item.name)
            continue
          }
          if (recordedCopyHere && isSameDir(item.dir, dest)) {
            result.skipped.push(item.name)
            result.copies.push(item.name)
            entriesBySource.set(item.source, [...(entriesBySource.get(item.source) ?? []), stateEntry(item, "copy")])
            continue
          }
        }
        if (kind === "file" && !options.force) {
          result.conflicts.push(item.name)
          continue
        }
        // 落点形态：临时外部来源恒为副本；已登记副本保持副本；--force 只解除冲突判定
        const useCopy = Boolean(options.copy) || item.temporary || (kind === "dir" && recordedCopyHere)
        if (options.dryRun) {
          if (kind === "absent") result.created.push(item.name)
          else result.updated.push(item.name)
          if (useCopy) result.copies.push(item.name)
          else result.links.push(item.name)
          continue
        }
        try {
          if (!(kind === "absent")) removeArtifact(dest, target.dir)
          const written = writeArtifact(item.linkTarget, item.dir, dest, useCopy)
          if (kind === "absent") result.created.push(item.name)
          else result.updated.push(item.name)
          if (written.mode === "link") result.links.push(item.name)
          else {
            result.copies.push(item.name)
            if (written.reason) result.degraded.push({ name: item.name, reason: written.reason })
          }
          entriesBySource.set(item.source, [...(entriesBySource.get(item.source) ?? []), stateEntry(item, written.mode)])
        } catch (e) {
          result.failed.push({ name: item.name, reason: (e as Error).message })
        }
      }
      // 曾用名迁移：仅当新名本次已就绪（新建 / 更新 / 跳过）时才清理旧名，避免新名冲突或失败时两头落空
      const readyNames = new Set([...result.created, ...result.updated, ...result.skipped])
      const removedAliases = new Set<string>()
      for (const item of items) {
        if (!readyNames.has(item.name)) continue
        for (const old of item.previousNames) {
          const dest = join(target.dir, old)
          const kind = classifyExisting(dest, item.linkTarget, undefined, item.dir)
          if (kind === "absent") continue
          const removable = kind === "dangling" || kind === "link-ok" || (kind === "dir" && existsSync(item.dir) && isSameDir(item.dir, dest))
          if (!removable) {
            // 不以 conflicts 呈现：--force 对旧名副本无效，按失败条目给出人工清理指引
            result.failed.push({ name: old, reason: `旧名产物无法确认归属，需人工清理：${dest}` })
            continue
          }
          if (!options.dryRun) {
            try {
              removeArtifact(dest, target.dir)
            } catch {
              result.failed.push({ name: old, reason: `旧名产物清理失败，需人工处理：${dest}` })
              continue
            }
          }
          removedAliases.add(old)
          result.migrated.push({ from: old, to: item.name })
        }
      }
      if (options.prune && !options.dryRun) {
        for (const source of sources) {
          result.pruned.push(...pruneEntries(prevBySourceDir.get(source.name)?.get(dirKey), selected, target.dir, byName))
        }
      }
      results.push(result)
      if (!options.dryRun) {
        const prunedSet = new Set(result.pruned)
        for (const source of sources) {
          const previousTarget = prevBySourceDir.get(source.name)?.get(dirKey)
          const entries = [
            ...(entriesBySource.get(source.name) ?? []),
            ...(previousTarget?.entries.filter(
              (entry) => !selected.has(entry.name) && !prunedSet.has(entry.name) && !removedAliases.has(entry.name) && isPathPresent(join(target.dir, entry.name)),
            ) ?? []),
          ]
          if (entries.length > 0) {
            nextBySource.get(source.name)!.push({
              id: previousTarget?.id ?? targetId(target.dir, target.kind),
              dir: target.dir,
              label: target.label,
              kind: target.kind,
              entries,
            })
          }
        }
      }
    }

    // 未参与本次选择的历史目标：默认保留产物与登记；显式收窄目标选择后，--prune 才清理内容一致的本包产物
    const pruneDeselected = Boolean(options.prune) && requestedTargets !== undefined
    for (const source of sources) {
      for (const target of previous?.sources?.[source.name]?.targets ?? []) {
        if (handled.has(pathKey(target.dir))) continue
        let entries = target.entries
        if (pruneDeselected) {
          const pruned = pruneEntries(target, new Set(), target.dir, byName)
          if (pruned.length > 0) {
            results.push({
              dir: target.dir,
              label: target.label || skillTargetLabel(target.dir) || target.dir,
              kind: target.kind === "primary" || target.kind === "agent" ? target.kind : "custom",
              created: [],
              updated: [],
              skipped: [],
              conflicts: [],
              failed: [],
              degraded: [],
              links: [],
              copies: [],
              gates: [],
              pruned,
              migrated: [],
            })
            const prunedSet = new Set(pruned)
            entries = entries.filter((entry) => !prunedSet.has(entry.name))
          }
        }
        if (entries.length > 0) nextBySource.get(source.name)!.push({ ...target, entries })
      }
    }

    if (!options.dryRun) {
      // 组装来源状态：本次未参与的历史来源原样保留
      const nextSources: Record<string, SkillStateSource> = {}
      for (const [name, source] of Object.entries(previous?.sources ?? {})) {
        if (!sources.some((item) => item.name === name) && source.targets.length > 0) nextSources[name] = source
      }
      for (const source of sources) {
        const sourceTargets = nextBySource.get(source.name) ?? []
        if (sourceTargets.length > 0) {
          nextSources[source.name] = {
            kind: source.kind,
            version: source.version,
            temporary: source.temporary,
            root: source.root,
            url: source.url,
            ref: source.ref,
            targets: sourceTargets,
          }
        }
      }
      writeGlobalSources(nextSources)
      // 未显式传 skills 时本次即安装全部，同样保存选择集，保证 status 回显与现场一致；--no-skills 不写
      if (options.saveSelection !== false) saveGlobalSelection(sources, items)
      if (options.saveTargets !== false) {
        const known = new Set(allTargets.filter((target) => target.name).map((target) => target.name))
        const names = requestedTargets
          ? requestedTargets.filter((name) => known.has(name))
          : targets.filter((target) => target.name).map((target) => target.name)
        // 写回保护：长期选择里非注册表名（即发现层目录）本次没解析到时保留，避免缓存过期一次交互清空
        const registryNames = new Set([CANONICAL_TARGET_NAME, ...AGENT_SKILL_DIRS.map((agent) => agent.name)])
        const previous = readSkillsInstallConfig().targets ?? []
        const preserved = previous.filter((name) => !known.has(name) && !registryNames.has(name))
        saveGlobalTargets([...new Set([...names, ...preserved])])
      }
    }

    // 首次开启提示：从「未开启」切到规则时告知接管数量与回退方式（非 TTY 同样适用）
    const gateCount = results.reduce((count, result) => count + result.gates.length, 0)
    if (options.gate === true && previousDefault !== "gated" && !options.dryRun && gateCount > 0) {
      console.warn(`⚠️ 内容闸门首次开启：本次接管 ${gateCount} 个技能；需要全文时运行 toolkit skill install --embed`)
    }

    // 内容闸门开关随安装结果落盘：显式传入才写，预演与存在失败条目不写，避免开关与产物脱节
    if (options.gate !== undefined && !options.dryRun) {
      const failures = results.reduce((count, result) => count + result.failed.length, 0)
      if (failures > 0) {
        console.warn(`⚠️ 内容闸门开关未保存：本次有 ${failures} 个技能安装失败，修复后重跑 toolkit skill install`)
      } else {
        try {
          // 布尔开关写入新段默认形态；对象形态（库调用）仍走旧键，保留排除优先语义
          if (typeof options.gate === "boolean") writeSkillsDeliveryDefault(options.gate ? "gated" : "full")
          else writeSkillsInstallConfig({ gate: options.gate })
        } catch (e) {
          console.warn(`⚠️ 内容闸门开关保存失败：${(e as Error).message}`)
        }
      }
    }

    // 本次选择的真源版本：外部技能也按自身 frontmatter 取值，不再只认包内技能
    const versions = Object.fromEntries(items.map((item) => [item.name, item.version]))
    // 重建 / 更新时给出「当前 → 目标」：旧值取安装前的登记版本
    const previousVersion = (name: string): string => {
      for (const byDir of prevBySourceDir.values()) {
        for (const target of byDir.values()) {
          const entry = target.entries.find((item) => item.name === name)
          if (entry?.version) return entry.version
        }
      }
      return ""
    }
    const transitions: Array<{ name: string; from: string; to: string }> = []
    for (const result of results) {
      for (const name of result.updated) {
        const from = previousVersion(name)
        const to = versions[name] ?? ""
        if (from && to && from !== to) transitions.push({ name, from, to })
      }
    }
    const missingVersions = items.filter((item) => !item.version).map((item) => item.name)

    return {
      source: skillsSourceDir(),
      skills: items.map((item) => item.name),
      selection: items.map((item) => item.name),
      mode: options.mode ?? readSkillsInstallConfig().mode ?? "skills",
      targetSelection: targets.filter((target) => target.name).map((target) => target.name),
      targets: results,
      skippedTargets,
      stateFile: skillsStateFile(),
      versions,
      transitions,
      missingVersions,
    }
  } finally {
    release?.()
  }
}

// 保存全局选择集：按来源覆盖本次涉及的选择，保留其他来源与 targets / sources
function saveGlobalSelection(sources: SkillSource[], items: SkillItem[]): void {
  try {
    const config = readSkillsInstallConfig()
    const selection = { ...(config.selection ?? {}) }
    for (const source of sources) {
      // 临时来源只写本次产物，不把来源键留在选择集里
      if (source.temporary) {
        delete selection[source.name]
        continue
      }
      const names = items.filter((item) => item.source === source.name).map((item) => item.name)
      // 本次零装不写空数组：空名单会被当成「该来源一个都不选」，把一次性的名单失效固化成永久排除
      if (names.length > 0) selection[source.name] = names
      else delete selection[source.name]
    }
    writeSkillsInstallConfig({ selection: Object.keys(selection).length > 0 ? selection : undefined })
  } catch (e) {
    // 配置写入失败不回滚已安装产物：状态已记录，下次安装会重试保存
    console.warn(`⚠️ 技能选择保存失败：${(e as Error).message}`)
  }
}

// 保存全局目标选择：只合并 skill.install 段，保留 selection / sources
function saveGlobalTargets(names: string[]): void {
  try {
    writeSkillsInstallConfig({ targets: names })
  } catch (e) {
    console.warn(`⚠️ 目标选择保存失败：${(e as Error).message}`)
  }
}

// 写全局状态：覆盖本次来源、保留未参与的历史来源；全部为空时删除状态文件
function writeGlobalSources(sources: Record<string, SkillStateSource>): void {
  const cleaned = Object.fromEntries(Object.entries(sources).filter(([, source]) => source.targets.length > 0))
  const file = skillsStateFile()
  if (Object.keys(cleaned).length === 0) {
    trashAwareRemove(file, getHomeDir())
    return
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileAtomic(
    file,
    `${JSON.stringify({ format: STATE_FORMAT, schemaVersion: STATE_SCHEMA_VERSION, updatedAt: new Date().toISOString(), sources: cleaned }, null, 2)}\n`,
  )
}

// 清空全局选择：--source 限定来源、--skills 限定技能名；两者都省略时清空全部
function clearGlobalSelection(skills?: string[], source?: string): void {
  const config = readSkillsInstallConfig()
  if (!config.selection) return
  const next = { ...config.selection }
  if (!skills && !source) {
    writeSkillsInstallConfig({ selection: undefined })
    return
  }
  const dropping = new Set(skills ?? [])
  for (const name of Object.keys(next)) {
    if (source && name !== source) continue
    const kept = skills ? (next[name] ?? []).filter((item) => !dropping.has(item)) : []
    if (kept.length > 0) next[name] = kept
    else delete next[name]
  }
  writeSkillsInstallConfig({ selection: Object.keys(next).length > 0 ? next : undefined })
}

// 移除来源登记：sources 与 selection 同时删；调用方须在删产物前完成
function removeSourceConfig(sourceName: string): void {
  const config = readSkillsInstallConfig()
  const sources = { ...(config.sources ?? {}) }
  delete sources[sourceName]
  const selection = { ...(config.selection ?? {}) }
  delete selection[sourceName]
  writeSkillsInstallConfig({
    sources: Object.keys(sources).length > 0 ? sources : undefined,
    selection: Object.keys(selection).length > 0 ? selection : undefined,
  })
}

// 来源 → 技能名映射：内置源取包内真源，外部来源按状态登记的 root 重新解析；来源失效时返回空映射

export function removeSkills(options: RemoveSkillsOptions = {}): SkillsRemoveReport {
  const stateFile = skillsStateFile()
  // 配置写失败直接向上抛出：调用方捕获后不得继续删产物；预演不改任何文件
  if (!options.dryRun) {
    clearGlobalSelection(options.skills, options.source)
    if (options.source) removeSourceConfig(options.source)
  }
  const release = options.dryRun ? null : acquireSkillsLock(skillsLockFile(getHomeDir()))
  try {
    const state = readSkillsState()
    if (!state) return { stateFile, stateExists: false, targets: [], stateRemoved: false }

    const wanted = options.skills ? new Set(options.skills) : null
    const results: RemoveResult[] = []
    let failed = false
    let changed = false
    const nextSources: Record<string, SkillStateSource> = {}

    for (const [sourceName, source] of Object.entries(state.sources)) {
      if (options.source && options.source !== sourceName) {
        nextSources[sourceName] = source
        continue
      }
      const skillMap = sourceSkillMap(sourceName, source)
      const nextTargets: SkillStateTarget[] = []
      for (const target of source.targets) {
        const result: RemoveResult = { dir: target.dir, label: target.label || skillTargetLabel(target.dir) || null, removed: [], missing: [], skippedForeign: [], dirReclaimed: false }
        const kept: SkillStateEntry[] = []
        for (const entry of target.entries) {
          if (wanted && !wanted.has(entry.name)) {
            kept.push(entry)
            continue
          }
          const dest = join(target.dir, entry.name)
          const skill = skillMap.get(entry.name)
          // 来源已失效：只清可确认悬空的链接，副本无从校验，交人工确认
          if (!skill) {
            let danglingLink = false
            try {
              danglingLink = lstatSync(dest).isSymbolicLink() && !existsSync(dest)
            } catch {
              danglingLink = false
            }
            if (danglingLink && !options.dryRun) {
              removeArtifact(dest, target.dir)
              result.removed.push(entry.name)
              changed = true
              continue
            }
            if (danglingLink) {
              result.removed.push(entry.name)
              continue
            }
            result.skippedForeign.push(entry.name)
            kept.push(entry)
            continue
          }
          // 链接锚点改造前后的两种指向都算本包产物，避免 autoLink 关闭时漏摘旧锚点链接；副本比对仍以真源为准
          const kind = classifyExisting(dest, skill.linkTarget, undefined, skill.dir)
          if (kind === "absent") {
            result.missing.push(entry.name)
            changed = true
            continue
          }
          // 闸门入口壳与本包其它产物同属登记范围：目录内容与真源不同，按标记确认归属
          const gateFile = join(dest, SKILL_ENTRY)
          const gateDir = kind === "dir" && entry.mode === "gate" && existsSync(gateFile) && isSkillGateShell(readTextFile(gateFile))
          if (kind === "wrong" || kind === "file" || (kind === "dir" && !isSameDir(skill.dir, dest) && !gateDir)) {
            result.skippedForeign.push(entry.name)
            kept.push(entry)
            continue
          }
          if (options.dryRun) {
            result.removed.push(entry.name)
            continue
          }
          try {
            removeArtifact(dest, target.dir)
            result.removed.push(entry.name)
            changed = true
          } catch {
            failed = true
            result.skippedForeign.push(entry.name)
            kept.push(entry)
          }
        }
        // 清理后目标目录已空则一并回收，避免留下空壳目录（dryRun 不动现场；非空或不可读时跳过）
        if (!options.dryRun && isEmptyDir(target.dir)) {
          try {
            if (safeRemoveEmptyDir(target.dir, parentOf(target.dir))) result.dirReclaimed = true
          } catch {
            // 回收失败不影响卸载结果：产物已清理，仅多留一个空目录
          }
        }
        results.push(result)
        if (kept.length > 0) nextTargets.push({ ...target, entries: kept })
      }
      if (nextTargets.length > 0) nextSources[sourceName] = { ...source, targets: nextTargets }
    }

    // 状态里未登记、但用户显式点名的旧名：按本工具形态链接兜底摘除，恢复改名后的卸载路径
    if (wanted) {
      const registered = new Set<string>()
      const dirs = new Set<string>()
      const roots = new Set<string>()
      for (const [sourceName, source] of Object.entries(state.sources)) {
        if (options.source && options.source !== sourceName) continue
        if (source.root) roots.add(source.root)
        for (const target of source.targets) {
          dirs.add(target.dir)
          for (const entry of target.entries) registered.add(entry.name)
        }
      }
      for (const entry of Object.values(readSkillsInstallConfig().sources ?? {})) {
        if (entry.root) roots.add(entry.root)
      }
      for (const name of [...wanted].filter((item) => !registered.has(item))) {
        for (const dir of dirs) {
          const dest = join(dir, name)
          if (!canRemoveOrphanArtifact(dest, [...roots])) continue
          if (!options.dryRun) {
            try {
              removeArtifact(dest, dir)
            } catch {
              failed = true
              continue
            }
          }
          const existing = results.find((item) => pathKey(item.dir) === pathKey(dir))
          const bucket =
            existing ?? { dir, label: skillTargetLabel(dir) || null, removed: [], missing: [], skippedForeign: [], dirReclaimed: false }
          if (!existing) results.push(bucket)
          bucket.removed.push(name)
        }
      }
      // 旧名清理后目标目录若已空则一并回收，与常规卸载路径保持同一口径
      if (!options.dryRun) {
        for (const dir of dirs) {
          const bucket = results.find((item) => pathKey(item.dir) === pathKey(dir))
          if (!bucket || bucket.removed.length === 0 || !isEmptyDir(dir)) continue
          try {
            if (safeRemoveEmptyDir(dir, parentOf(dir))) bucket.dirReclaimed = true
          } catch {
            // 回收失败不影响移除结果：产物已清理，仅多留一个空目录
          }
        }
      }
    }

    const nothingLeft = results.every((result) => result.skippedForeign.length === 0)
    const stateRemoved = !options.dryRun && !failed && nothingLeft && Object.keys(nextSources).length === 0
    if (!options.dryRun) {
      if (stateRemoved) trashAwareRemove(stateFile, getHomeDir())
      else if (changed || Object.keys(nextSources).length !== Object.keys(state.sources).length) {
        writeSkillsState({ format: STATE_FORMAT, schemaVersion: STATE_SCHEMA_VERSION, updatedAt: new Date().toISOString(), sources: nextSources })
      }
    }
    return { stateFile, stateExists: true, targets: results, stateRemoved }
  } finally {
    release?.()
  }
}

// ===== 项目侧分发：仓库内唯一真源副本 + 各候选目录薄壳 =====

