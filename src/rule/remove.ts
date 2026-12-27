// 规则移除：只删状态登记的本工具产物；链接可重建、共享文件只删引用行、手改副本默认冲突
import { existsSync } from "node:fs"
import { getHomeDir } from "../config"
import { entityDirPath, hash12 } from "../runtime-artifacts"
import { readTextFile } from "../read-text"
import { trashAwareRemove } from "../trash/store"
import { writeFileAtomic } from "../write-atomic"
import { readRuleBlockFromText, removeRuleBlockText } from "./block"
import { classifyRuleArtifact, removeRuleArtifact } from "./link"
import { acquireRulesLock } from "./lock"
import { backupRuleFile } from "./migrate"
import { removeImportLine } from "./import-line"
import { canonicalRuleBody, readFrontmatterRule, readRenderedRule } from "./render"
import { ruleLockFile, ruleStateFile, ruleSourceFile, sourceHash } from "./source"
import { readRulesState, writeRulesState, type RulesStateTarget } from "./state"
import { fromHomeRelative } from "./targets"

export interface RuleRemoveOptions {
  agents?: string[]
  allAgents?: boolean
  force?: boolean
  purgeSource?: boolean
  dryRun?: boolean
}

export type RuleRemoveAction = "remove" | "missing" | "conflict" | "skip"

export interface RuleRemoveItem {
  agent: string
  path: string
  mode: RulesStateTarget["mode"]
  action: RuleRemoveAction
  reason?: string
}

export interface RuleRemoveResult {
  items: RuleRemoveItem[]
  stateFile: string
  failed: boolean
  sourcePurged: boolean
}

// 选中状态落点：显式 agent > --all-agents；无选择时返回空，由 CLI 决定交互或报错
function selectTargets(targets: RulesStateTarget[], options: RuleRemoveOptions): RulesStateTarget[] {
  if (options.allAgents) return targets
  if (!options.agents || options.agents.length === 0) return []
  const wanted = new Set(options.agents)
  return targets.filter((target) => wanted.has(target.agent))
}

export function removeRules(options: RuleRemoveOptions = {}): RuleRemoveResult {
  const state = readRulesState()
  const stateFile = ruleStateFile()
  if (!state) return { items: [], stateFile, failed: false, sourcePurged: false }
  const selected = selectTargets(state.targets, options)
  const backupDir = entityDirPath(getHomeDir(), "rule-target", hash12(`remove:${Date.now()}:${selected.map((item) => item.agent).join(",")}`))
  const items: RuleRemoveItem[] = []
  let failed = false
  const release = options.dryRun ? null : acquireRulesLock(ruleLockFile())
  try {
    for (const target of selected) {
      const path = fromHomeRelative(target.path)
      const base = { agent: target.agent, path, mode: target.mode }
      try {
        if (target.mode === "link") {
          const kind = classifyRuleArtifact(path, ruleSourceFile())
          if (kind === "absent") {
            items.push({ ...base, action: "missing" })
            continue
          }
          if (kind === "link-ok" || kind === "hardlink-ok" || kind === "dangling") {
            if (!options.dryRun) removeRuleArtifact(path)
            items.push({ ...base, action: "remove" })
            continue
          }
          if (!options.force) {
            failed = true
            items.push({ ...base, action: "conflict", reason: "目标不是本工具链接，需人工确认或 --force" })
            continue
          }
          if (!options.dryRun) {
            backupRuleFile(path, backupDir, target.agent)
            trashAwareRemove(path, getHomeDir())
          }
          items.push({ ...base, action: "remove", reason: "--force 备份后移除" })
          continue
        }
        if (target.mode === "import") {
          if (!existsSync(path) || !target.importLine) {
            items.push({ ...base, action: "missing" })
            continue
          }
          if (!options.dryRun) {
            backupRuleFile(path, backupDir, target.agent)
            removeImportLine(path, target.importLine, true)
          }
          items.push({ ...base, action: "remove" })
          continue
        }
        if (target.mode === "block") {
          if (!existsSync(path)) {
            items.push({ ...base, action: "missing" })
            continue
          }
          const text = readTextFile(path)
          let block: string | null
          try {
            block = readRuleBlockFromText(text)
          } catch (error) {
            failed = true
            items.push({ ...base, action: "conflict", reason: (error as Error).message })
            continue
          }
          if (block === null) {
            items.push({ ...base, action: "missing" })
            continue
          }
          const drifted = Boolean(target.contentHash && sourceHash(block) !== target.contentHash)
          if (drifted && !options.force) {
            failed = true
            items.push({ ...base, action: "conflict", reason: "规则区块被手改，需人工确认或 --force" })
            continue
          }
          if (!options.dryRun) {
            backupRuleFile(path, backupDir, target.agent)
            const removed = removeRuleBlockText(text)
            if (removed.content.trim() === "") trashAwareRemove(path, getHomeDir())
            else writeFileAtomic(path, removed.content)
          }
          items.push({ ...base, action: "remove", reason: drifted ? "--force 备份后移除" : undefined })
          continue
        }
        if (target.mode === "frontmatter") {
          const parts = readFrontmatterRule(path)
          if (parts === null) {
            items.push({ ...base, action: "missing" })
            continue
          }
          if (!target.contentHash || sourceHash(canonicalRuleBody(parts.body)) !== target.contentHash) {
            if (!options.force) {
              failed = true
              items.push({ ...base, action: "conflict", reason: "渲染副本被手改，需人工确认或 --force" })
              continue
            }
            if (!options.dryRun) {
              backupRuleFile(path, backupDir, target.agent)
              trashAwareRemove(path, getHomeDir())
            }
            items.push({ ...base, action: "remove", reason: "--force 备份后移除" })
            continue
          }
          if (!options.dryRun) removeRuleArtifact(path)
          items.push({ ...base, action: "remove" })
          continue
        }
        const current = readRenderedRule(path)
        if (current === null) {
          items.push({ ...base, action: "missing" })
          continue
        }
        if (!target.contentHash || sourceHash(current) !== target.contentHash) {
          if (!options.force) {
            failed = true
            items.push({ ...base, action: "conflict", reason: "渲染副本被手改，需人工确认或 --force" })
            continue
          }
          if (!options.dryRun) {
            backupRuleFile(path, backupDir, target.agent)
            trashAwareRemove(path, getHomeDir())
          }
          items.push({ ...base, action: "remove", reason: "--force 备份后移除" })
          continue
        }
        if (!options.dryRun) removeRuleArtifact(path)
        items.push({ ...base, action: "remove" })
      } catch (error) {
        failed = true
        items.push({ ...base, action: "conflict", reason: (error as Error).message })
      }
    }
    if (!options.dryRun) {
      const removed = new Set(items.filter((item) => item.action === "remove").map((item) => item.agent))
      state.targets = state.targets.filter((target) => !removed.has(target.agent))
      state.updatedAt = new Date().toISOString()
      let sourcePurged = false
      if (options.purgeSource && state.targets.length === 0) {
        trashAwareRemove(ruleSourceFile(), getHomeDir())
        trashAwareRemove(stateFile, getHomeDir())
        sourcePurged = true
        return { items, stateFile, failed, sourcePurged }
      }
      writeRulesState(state)
      return { items, stateFile, failed, sourcePurged: false }
    }
    return { items, stateFile, failed, sourcePurged: false }
  } finally {
    release?.()
  }
}
