// 规则落点注册表：从统一 agent 注册表的 rule 适配器派生，按路径合并并标注支持 agent
import { existsSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { getHomeDir } from "../config"
import { agentLabel, listTargets, type RuleAdapter } from "../agent/registry"

export type RuleTargetType = "link" | "import" | "render" | "block" | "frontmatter"

export interface RuleTargetDef {
  // 支持的 agent 名（引用 schemas/agents.json）
  agents: string[]
  // link：专用文件链接；import：共享文件引用行；render：带固定头的副本；block：入口文件内托管区块；frontmatter：保留应用 frontmatter 的副本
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
  // 通用/多家共读目标
  shared: boolean
}

export interface RuleTarget extends RuleTargetDef {
  // 首项 agent 名：兼容状态账与旧消费方
  agent: string
  label: string
  labels: string[]
  absolutePath: string
  adoptPath?: string
  available: boolean
}

// 从统一注册表派生规则落点定义：按路径合并后的目标
export function loadRuleTargetDefs(): RuleTargetDef[] {
  return listTargets<RuleAdapter>("rule").map((target) => {
    const config = target.adapterConfig
    return {
      agents: target.agents,
      type: config.type,
      path: target.path,
      dirEnv: config.dirEnv,
      detect: config.detect,
      adoptDir: config.adoptDir,
      header: config.header,
      maxChars: config.maxChars,
      fixed: config.fixed,
      shared: target.shared,
    }
  })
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
      const labels = def.agents.map((name) => agentLabel(name))
      return {
        ...def,
        agent: def.agents[0] ?? "",
        label: labels.join(" / "),
        labels,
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
      unavailable: allTargets.filter((target) => !target.available).flatMap((target) => target.agents),
    }
  }
  const byName = new Map<string, RuleTarget>()
  for (const target of allTargets) {
    for (const agent of target.agents) byName.set(agent, target)
  }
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
  return listRuleTargets().find((target) => target.agents.includes(agent))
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
