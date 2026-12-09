// 规则落点注册表：Agent 身份仍以 schemas/agents.json 为准，本模块只描述全局规则的落点与形态
import { existsSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { getHomeDir } from "../config"
import { isContractVersion, type ContractVersion } from "../contract-version"
import { AGENT_SKILL_DIRS } from "../skills/types"
import registry from "../../schemas/rule-targets.json"

export const RULE_TARGETS_VERSION: ContractVersion = "1.0"

export type RuleTargetType = "link" | "import" | "render"

export interface RuleTargetDef {
  // 对应 schemas/agents.json 的 agent name
  agent: string
  // link：专用文件链接；import：共享文件引用行；render：带 frontmatter 的副本
  type: RuleTargetType
  // 相对用户主目录；首段可被 dirEnv 改写
  path: string
  dirEnv?: string
  // 本机是否安装该 Agent 的探测路径（相对主目录）
  detect?: string[]
  // 旧规则接管目录：目录内命中旧 compose 产物时沿用原文件名
  adoptDir?: string
  // render 形态的 frontmatter 头
  header?: string
  // 规则正文上限；超过时阻断，不静默截断
  maxChars?: number
  // Agent 固定入口文件名不能改名，前缀约束对其豁免
  fixed?: boolean
}

export interface RuleTarget extends RuleTargetDef {
  label: string
  absolutePath: string
  adoptPath?: string
  available: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

// 注册表校验：一次列全条目问题，避免改一条跑一次
export function loadRuleTargetDefs(): RuleTargetDef[] {
  const parsed = registry as unknown
  if (!isRecord(parsed) || !isContractVersion(parsed.schemaVersion, RULE_TARGETS_VERSION)) {
    throw new Error(`规则落点注册表格式不合法（schemaVersion 须为 ${RULE_TARGETS_VERSION}）`)
  }
  if (!Array.isArray(parsed.targets)) throw new Error("规则落点注册表缺少 targets 数组")
  const agents = new Set(AGENT_SKILL_DIRS.map((agent) => agent.name))
  const problems: string[] = []
  const seenAgents = new Set<string>()
  const seenPaths = new Set<string>()
  const defs: RuleTargetDef[] = []
  for (const [index, item] of parsed.targets.entries()) {
    if (!isRecord(item)) {
      problems.push(`第 ${index + 1} 条落点不是对象`)
      continue
    }
    const agent = typeof item.agent === "string" ? item.agent.trim() : ""
    const type = item.type
    const path = typeof item.path === "string" ? item.path.trim() : ""
    if (!agent) problems.push(`第 ${index + 1} 条缺少 agent`)
    else if (!agents.has(agent)) problems.push(`第 ${index + 1} 条引用了未登记的 agent「${agent}」`)
    else if (seenAgents.has(agent)) problems.push(`agent「${agent}」重复登记`)
    if (type !== "link" && type !== "import" && type !== "render") problems.push(`agent「${agent || index + 1}」的 type 须为 link / import / render`)
    if (!path) problems.push(`agent「${agent || index + 1}」缺少 path`)
    else if (isAbsolute(path)) problems.push(`agent「${agent}」的 path 须相对用户主目录`)
    else if (seenPaths.has(path)) problems.push(`落点路径重复：${path}`)
    const dirEnv = typeof item.dirEnv === "string" && item.dirEnv.trim() !== "" ? item.dirEnv.trim() : undefined
    if (dirEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(dirEnv)) problems.push(`agent「${agent}」的 dirEnv 非法：${dirEnv}`)
    const detect = Array.isArray(item.detect) ? item.detect.filter((value): value is string => typeof value === "string" && value.trim() !== "") : undefined
    const adoptDir = typeof item.adoptDir === "string" && item.adoptDir.trim() !== "" ? item.adoptDir.trim() : undefined
    const header = typeof item.header === "string" && item.header.trim() !== "" ? item.header : undefined
    const maxChars = typeof item.maxChars === "number" && Number.isInteger(item.maxChars) && item.maxChars > 0 ? item.maxChars : undefined
    if (item.maxChars !== undefined && maxChars === undefined) problems.push(`agent「${agent}」的 maxChars 须为正整数`)
    const fixed = item.fixed === true
    seenAgents.add(agent)
    seenPaths.add(path)
    defs.push({ agent, type: type as RuleTargetType, path, dirEnv, detect, adoptDir, header, maxChars, fixed })
  }
  if (problems.length > 0) throw new Error(`规则落点注册表校验未通过：\n${problems.map((item) => `- ${item}`).join("\n")}`)
  return defs
}

// 环境变量覆盖：只接受绝对路径；与技能目录的 dirEnv 语义一致，替换路径首段
function envAbsoluteDir(name: string | undefined): string | undefined {
  if (!name) return undefined
  const value = process.env[name]?.trim()
  return value && isAbsolute(value) ? value : undefined
}

function resolveHomePath(rel: string, dirEnv?: string): string {
  const override = envAbsoluteDir(dirEnv)
  if (!override) return join(getHomeDir(), ...rel.split("/"))
  return join(override, ...rel.split("/").slice(1))
}

function detectPaths(def: RuleTargetDef): string[] {
  const paths = (def.detect ?? []).map((rel) => resolveHomePath(rel, def.dirEnv))
  return paths.length > 0 ? paths : [dirname(resolveHomePath(def.path, def.dirEnv))]
}

// 落点可用：任一探测路径存在，或目标文件已存在；不凭空创建 Agent 主目录
function isAvailable(def: RuleTargetDef, absolutePath: string): boolean {
  return existsSync(absolutePath) || detectPaths(def).some((path) => existsSync(path))
}

export function listRuleTargets(): RuleTarget[] {
  return loadRuleTargetDefs()
    .map((def) => {
      const absolutePath = resolveHomePath(def.path, def.dirEnv)
      const label = AGENT_SKILL_DIRS.find((agent) => agent.name === def.agent)?.label ?? def.agent
      return {
        ...def,
        label,
        absolutePath,
        adoptPath: def.adoptDir ? resolveHomePath(def.adoptDir, def.dirEnv) : undefined,
        available: isAvailable(def, absolutePath),
      }
    })
    .sort((a, b) => a.agent.localeCompare(b.agent))
}

export interface ResolvedRuleTargets {
  targets: RuleTarget[]
  invalid: string[]
  unavailable: string[]
}

// 显式点名只返回已检测到的落点；未检测到单列告警，不凭空造目录
export function resolveRuleTargets(names?: string[], all = false): ResolvedRuleTargets {
  const allTargets = listRuleTargets()
  if (all || !names || names.length === 0) {
    return {
      targets: allTargets.filter((target) => target.available),
      invalid: [],
      unavailable: allTargets.filter((target) => !target.available).map((target) => target.agent),
    }
  }
  const byName = new Map(allTargets.map((target) => [target.agent, target]))
  const targets: RuleTarget[] = []
  const invalid: string[] = []
  const unavailable: string[] = []
  for (const name of [...new Set(names)]) {
    const target = byName.get(name)
    if (!target) invalid.push(name)
    else if (!target.available) unavailable.push(name)
    else targets.push(target)
  }
  return { targets, invalid, unavailable }
}

export function ruleTargetForAgent(agent: string): RuleTarget | undefined {
  return listRuleTargets().find((target) => target.agent === agent)
}

// 状态文件里的路径优先存 home 相对、POSIX 分隔；dirEnv 指到主目录外时保留绝对路径
export function toHomeRelative(absolute: string): string {
  const home = resolve(getHomeDir())
  const abs = resolve(absolute)
  const rel = relative(home, abs)
  const insideHome = rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)
  return (insideHome ? rel : abs).split(/[\\/]+/).join("/")
}

export function fromHomeRelative(rel: string): string {
  return isAbsolute(rel) ? resolve(rel) : join(getHomeDir(), ...rel.split("/"))
}
