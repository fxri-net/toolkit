// 统一 agent 注册表：agent 身份与探测 + 按路径合并的目标（技能目录 / 规则落点 / 公约指针 / 工作区路由壳）
import registry from "../../schemas/agents.json"

export const AGENT_REGISTRY_VERSION = "2.0"

export type AgentScope = "home" | "repo" | "workspace"
export type AdapterName = "skillGlobal" | "skillProject" | "rule" | "charterPointer" | "workspace"

export interface AgentProfile {
  name: string
  label: string
  dirEnv?: string
  detect?: string[]
  detectEnv?: Record<string, string>
}

export interface SkillGlobalAdapter {
  type: "canonical" | "agent"
}

export interface SkillProjectAdapter {
  type: "source" | "shell"
}

export interface RuleAdapter {
  type: "link" | "import" | "render" | "block" | "frontmatter"
  dirEnv?: string
  detect?: string[]
  adoptDir?: string
  header?: string
  maxChars?: number
  fixed?: boolean
}

export interface CharterPointerAdapter {
  type: "block" | "file" | "render" | "manual"
  header?: string
  detect?: string[]
  note?: string
}

export interface WorkspaceAdapter {
  type: "block" | "file"
}

export interface TargetAdapters {
  skillGlobal?: SkillGlobalAdapter
  skillProject?: SkillProjectAdapter
  rule?: RuleAdapter
  charterPointer?: CharterPointerAdapter
  workspace?: WorkspaceAdapter
}

export interface AgentTargetDef {
  path: string
  scope: AgentScope
  agents: string[]
  shared: boolean
  adapters: TargetAdapters
}

export interface AgentRegistry {
  schemaVersion: string
  agents: AgentProfile[]
  targets: AgentTargetDef[]
}

export interface AgentTarget<C = unknown> {
  path: string
  scope: AgentScope
  agents: string[]
  labels: string[]
  shared: boolean
  adapter: AdapterName
  adapterConfig: C
}

export class AgentRegistryError extends Error {}

const SCOPES: AgentScope[] = ["home", "repo", "workspace"]
const ADAPTERS: AdapterName[] = ["skillGlobal", "skillProject", "rule", "charterPointer", "workspace"]

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim() !== "")
}

// 适配器配置校验：按适配器类型检查必填字段与枚举
function validateAdapter(adapter: AdapterName, config: unknown, label: string, problems: string[]): void {
  if (!isRecord(config)) {
    problems.push(`${label} 的 ${adapter} 配置不是对象`)
    return
  }
  const type = config.type
  if (adapter === "skillGlobal" && type !== "canonical" && type !== "agent") {
    problems.push(`${label} 的 skillGlobal.type 须为 canonical / agent`)
  }
  if (adapter === "skillProject" && type !== "source" && type !== "shell") {
    problems.push(`${label} 的 skillProject.type 须为 source / shell`)
  }
  if (adapter === "rule" && type !== "link" && type !== "import" && type !== "render" && type !== "block" && type !== "frontmatter") {
    problems.push(`${label} 的 rule.type 须为 link / import / render / block / frontmatter`)
  }
  if (adapter === "charterPointer" && type !== "block" && type !== "file" && type !== "render" && type !== "manual") {
    problems.push(`${label} 的 charterPointer.type 须为 block / file / render / manual`)
  }
  if (adapter === "workspace" && type !== "block" && type !== "file") {
    problems.push(`${label} 的 workspace.type 须为 block / file`)
  }
}

// 校验注册表：一次列全问题，避免改一条跑一次
export function validateAgentRegistry(parsed: unknown): AgentRegistry {
  if (!isRecord(parsed) || parsed.schemaVersion !== AGENT_REGISTRY_VERSION) {
    throw new AgentRegistryError(`agent 注册表格式不合法（schemaVersion 须为 ${AGENT_REGISTRY_VERSION}）`)
  }
  if (!Array.isArray(parsed.agents)) throw new AgentRegistryError("agent 注册表缺少 agents 数组")
  if (!Array.isArray(parsed.targets)) throw new AgentRegistryError("agent 注册表缺少 targets 数组")
  const problems: string[] = []
  const agents: AgentProfile[] = []
  const seenAgents = new Set<string>()
  for (const [index, item] of parsed.agents.entries()) {
    if (!isRecord(item)) {
      problems.push(`agents 第 ${index + 1} 条不是对象`)
      continue
    }
    const name = typeof item.name === "string" ? item.name.trim() : ""
    const label = typeof item.label === "string" ? item.label.trim() : ""
    if (!name) problems.push(`agents 第 ${index + 1} 条缺少 name`)
    else if (seenAgents.has(name)) problems.push(`agent「${name}」重复登记`)
    if (!label) problems.push(`agent「${name || index + 1}」缺少 label`)
    const dirEnv = typeof item.dirEnv === "string" && item.dirEnv.trim() !== "" ? item.dirEnv.trim() : undefined
    if (dirEnv && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(dirEnv)) problems.push(`agent「${name}」的 dirEnv 非法：${dirEnv}`)
    const detect = isStringArray(item.detect) ? item.detect : undefined
    if (item.detect !== undefined && !detect) problems.push(`agent「${name}」的 detect 须为字符串数组`)
    const detectEnv = isRecord(item.detectEnv)
      ? Object.fromEntries(Object.entries(item.detectEnv).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
      : undefined
    if (item.detectEnv !== undefined && !detectEnv) problems.push(`agent「${name}」的 detectEnv 须为对象`)
    if (name) seenAgents.add(name)
    agents.push({ name, label, dirEnv, detect, detectEnv })
  }
  const targets: AgentTargetDef[] = []
  const seenTargets = new Set<string>()
  for (const [index, item] of parsed.targets.entries()) {
    if (!isRecord(item)) {
      problems.push(`targets 第 ${index + 1} 条不是对象`)
      continue
    }
    const path = typeof item.path === "string" ? item.path.trim() : ""
    const scope = item.scope
    const label = `targets 第 ${index + 1} 条（${path || "无路径"}）`
    if (scope !== "home" && scope !== "repo" && scope !== "workspace") {
      problems.push(`${label} 的 scope 须为 home / repo / workspace`)
    }
    if (!isStringArray(item.agents) || item.agents.length === 0) {
      problems.push(`${label} 的 agents 须为非空字符串数组`)
    } else {
      for (const name of item.agents) {
        if (!seenAgents.has(name)) problems.push(`${label} 引用了未登记的 agent「${name}」`)
      }
    }
    if (typeof item.shared !== "boolean") problems.push(`${label} 的 shared 须为布尔值`)
    if (!isRecord(item.adapters)) {
      problems.push(`${label} 缺少 adapters 对象`)
    } else {
      const keys = Object.keys(item.adapters)
      if (keys.length === 0) problems.push(`${label} 的 adapters 不能为空`)
      for (const key of keys) {
        if (!ADAPTERS.includes(key as AdapterName)) {
          problems.push(`${label} 含未知适配器「${key}」`)
          continue
        }
        validateAdapter(key as AdapterName, item.adapters[key], label, problems)
      }
    }
    const key = `${String(scope)}:${path}`
    if (seenTargets.has(key)) problems.push(`目标重复登记：${key}`)
    seenTargets.add(key)
    if (scope === "home" || scope === "repo" || scope === "workspace") {
      targets.push({
        path,
        scope,
        agents: isStringArray(item.agents) ? item.agents : [],
        shared: item.shared === true,
        adapters: isRecord(item.adapters) ? (item.adapters as TargetAdapters) : {},
      })
    }
  }
  if (problems.length > 0) throw new AgentRegistryError(`agent 注册表校验未通过：\n${problems.map((item) => `- ${item}`).join("\n")}`)
  return { schemaVersion: AGENT_REGISTRY_VERSION, agents, targets }
}

// 加载并校验注册表
export function loadAgentRegistry(): AgentRegistry {
  return validateAgentRegistry(registry)
}

// agent 显示名：未知 agent 回落原名
export function agentLabel(name: string): string {
  return loadAgentRegistry().agents.find((agent) => agent.name === name)?.label ?? name
}

// 按适配器列目标：按路径合并后的目标，labels 为支持 agent 的显示名
export function listTargets<C = unknown>(adapter: AdapterName, options: { scope?: AgentScope } = {}): AgentTarget<C>[] {
  const { agents, targets } = loadAgentRegistry()
  const labelBy = new Map(agents.map((agent) => [agent.name, agent.label]))
  return targets
    .filter((target) => target.adapters[adapter] !== undefined && (!options.scope || target.scope === options.scope))
    .map((target) => ({
      path: target.path,
      scope: target.scope,
      agents: target.agents,
      labels: target.agents.map((name) => labelBy.get(name) ?? name),
      shared: target.shared,
      adapter,
      adapterConfig: target.adapters[adapter] as C,
    }))
}

// 按 agent 名解析目标：一个 agent 在一个适配器内对应一个目标
export function resolveTargetByAgent<C = unknown>(adapter: AdapterName, agentName: string): AgentTarget<C> | undefined {
  return listTargets<C>(adapter).find((target) => target.agents.includes(agentName))
}

// 适配器内全部 agent 名：用于 --agent 可用列表与校验
export function agentNamesForAdapter(adapter: AdapterName): string[] {
  return [...new Set(listTargets(adapter).flatMap((target) => target.agents))].sort()
}

// 统一展示文案：<路径>（<支持 agent 的 label 列表>）；通用目标加「通用」，agent 多时显示「多家 agent 共读」
export function formatTargetLabel(target: Pick<AgentTarget, "path" | "labels" | "shared">): string {
  const path = target.path || "无文件入口"
  if (!target.shared) return `${path}（${target.labels.join(" / ")}）`
  if (target.labels.length > 3 || target.labels.length <= 1) return `${path}（通用，多家 agent 共读）`
  return `${path}（通用，${target.labels.join(" / ")}）`
}

// 作用域合法值：供调用方校验与文档引用
export const AGENT_SCOPES: AgentScope[] = SCOPES
