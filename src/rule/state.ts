// 全局规则状态账：记录真源哈希与每个落点的形态；状态是索引，落点产物本身才是事实
import { existsSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { getHomeDir } from "../config"
import { isContractVersion, type ContractVersion } from "../contract-version"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { ruleStateFile } from "./source"

export const RULE_STATE_FORMAT = "fxri.toolkit.rules-state"
export const RULE_STATE_VERSION: ContractVersion = "1.0"

export type RuleArtifactMode = "link" | "import" | "render" | "block" | "frontmatter" | "copy"
export type RuleLinkKind = "symlink" | "hardlink" | "copy"

export interface RulesStateTarget {
  agent: string
  // 同路径合并后支持的 agent 列表；旧状态无此字段时按 agent 首项处理
  agents?: string[]
  // home 相对、POSIX 分隔
  path: string
  mode: RuleArtifactMode
  linkKind?: RuleLinkKind
  importLine?: string
  // 渲染/副本的内容哈希；链接/引用不存
  contentHash?: string
  // 接管旧文件前的备份路径
  backup?: string
}

export interface RulesState {
  format: string
  schemaVersion: ContractVersion
  updatedAt: string
  source: {
    path: string
    sha256: string
    version: string
    modules: string[]
  }
  targets: RulesStateTarget[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

// 读取状态：缺失返回 null；结构不符告警后按空状态处理，不阻断后续修复
export function readRulesState(): RulesState | null {
  const file = ruleStateFile()
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readTextFile(file)) as unknown
    if (!isRecord(parsed) || parsed.format !== RULE_STATE_FORMAT || !isContractVersion(parsed.schemaVersion, RULE_STATE_VERSION)) {
      throw new Error("结构不兼容")
    }
    if (!isRecord(parsed.source) || !Array.isArray(parsed.targets)) throw new Error("缺少 source 或 targets")
    const source = parsed.source
    const path = typeof source.path === "string" ? source.path : ""
    const sha256 = typeof source.sha256 === "string" ? source.sha256 : ""
    const version = typeof source.version === "string" ? source.version : ""
    const modules = Array.isArray(source.modules) ? source.modules.filter((item): item is string => typeof item === "string") : []
    const targets: RulesStateTarget[] = []
    for (const item of parsed.targets) {
      if (!isRecord(item) || typeof item.agent !== "string" || typeof item.path !== "string") continue
      const mode = item.mode
      if (mode !== "link" && mode !== "import" && mode !== "render" && mode !== "block" && mode !== "frontmatter" && mode !== "copy") continue
      const linkKind = item.linkKind === "symlink" || item.linkKind === "hardlink" || item.linkKind === "copy" ? item.linkKind : undefined
      targets.push({
        agent: item.agent,
        agents: Array.isArray(item.agents) ? item.agents.filter((name): name is string => typeof name === "string") : undefined,
        path: item.path,
        mode,
        linkKind,
        importLine: typeof item.importLine === "string" ? item.importLine : undefined,
        contentHash: typeof item.contentHash === "string" ? item.contentHash : undefined,
        backup: typeof item.backup === "string" ? item.backup : undefined,
      })
    }
    return {
      format: RULE_STATE_FORMAT,
      schemaVersion: RULE_STATE_VERSION,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
      source: { path, sha256, version, modules },
      targets,
    }
  } catch (error) {
    console.warn(`⚠️ 忽略规则状态账 ${file}：${(error as Error).message}，已按空状态处理`)
    return null
  }
}

export function writeRulesState(state: RulesState): void {
  const file = ruleStateFile()
  mkdirSync(dirname(file), { recursive: true })
  writeFileAtomic(file, `${JSON.stringify(state, null, 2)}\n`)
}

export function emptyRulesState(input: { path: string; sha256: string; version: string; modules: string[] }): RulesState {
  return {
    format: RULE_STATE_FORMAT,
    schemaVersion: RULE_STATE_VERSION,
    updatedAt: new Date().toISOString(),
    source: input,
    targets: [],
  }
}

// 状态落点按 agent 建索引，避免多条目同名互相覆盖
export function stateTargetMap(state: RulesState | null): Map<string, RulesStateTarget> {
  return new Map((state?.targets ?? []).map((target) => [target.agent, target]))
}

export function resolveStateHome(): string {
  return getHomeDir()
}
