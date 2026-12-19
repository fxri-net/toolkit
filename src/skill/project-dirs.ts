// 项目级技能目录工具：候选目录派生、当前 agent 目录识别与源仓库判定
// 项目公约已改为全局技能 + `.toolkit/charter/` 数据模型，本模块不再承载入口壳生成或版本管理
import { existsSync } from "node:fs"
import { join } from "node:path"
import { loadAgentRegistry } from "../agent/registry"
import { inspectConfigLayers } from "../config"
import { ENV_AGENT, ENV_USAGE_AGENT } from "../env"
import { readTextFile } from "../read-text"

// 回落落点：无任一候选目录时的默认目录（多家 agent 共读的中立共识目录）
export const FALLBACK_SKILL_DIR = ".agents/skills"

// 项目级技能目录目标：从统一注册表 targets 的 skillProject 适配器派生
function projectDirEntries(): Array<{ dir: string; agents: string[]; shared: boolean }> {
  return loadAgentRegistry().targets
    .filter((target) => target.adapters.skillProject)
    .map((target) => ({ dir: target.path, agents: target.agents, shared: target.shared }))
}

// 项目级技能目录候选：从 agent 注册表的 projectDir 派生（注册表是唯一事实源），首项固定为中立共识目录
// 收录口径与拒绝项（裸 skills、data/skills、全局目录误收）以 schemas/agents.json 的 projectDir 为准；顺序随注册表 name 升序
const registryProjectDirs = projectDirEntries().map((entry) => entry.dir)
export const PROJECT_SKILL_DIRS: string[] = [...new Set([FALLBACK_SKILL_DIR, ...registryProjectDirs])]

// 已登记项目技能目录现场：同一目录可能对应多个 agent，按目录归并；未识别当前 agent 时用于提示候选
export interface ProjectSkillDirState {
  dir: string
  agents: string[]
  shared: boolean
  exists: boolean
}

// 列出注册表声明的全部项目技能目录及存在状态：只读现场，不推断当前 agent
export function projectSkillDirStates(cwd: string): ProjectSkillDirState[] {
  return projectDirEntries()
    .map((entry) => ({ dir: entry.dir, agents: entry.agents, shared: entry.shared, exists: existsSync(join(cwd, entry.dir)) }))
    .sort((a, b) => a.dir.localeCompare(b.dir))
}

// 当前 agent 项目技能目录：显式 / 配置 / 会话变量确定 agent，再映射到 agents.json 的 projectDir
// 不按 home 目录猜测，避免在无明确 agent 信号时凭空创建目录
const AGENT_DIR_ALIASES: Record<string, string> = {
  trae: "trae",
  "trae-cn": "trae",
  claude: "claude-code",
  "claude-code": "claude-code",
  codex: "codex",
  copilot: "github-copilot",
  "github-copilot": "github-copilot",
  gemini: "gemini-cli",
  "gemini-cli": "gemini-cli",
  workbuddy: "workbuddy",
}
const registryProjectDir = new Map(projectDirEntries().flatMap((entry) => entry.agents.map((name) => [name, entry.dir] as const)))

// 从配置层读 workspace.agent：只认全局 / 本地层，与 workspace 检测同源
function savedAgent(root: string): string | null {
  const layers = inspectConfigLayers(root)
  for (const record of [layers.local, layers.global]) {
    const section = record.config?.workspace
    const agent = section && typeof section === "object" ? (section as Record<string, unknown>).agent : undefined
    if (typeof agent === "string" && agent.trim() !== "") return agent.trim()
  }
  return null
}

// 检测当前 agent：显式 > 配置 > 会话变量；无法确定时返回 null
function detectCurrentAgent(root: string, env: NodeJS.ProcessEnv): string | null {
  const explicit = env[ENV_AGENT]?.trim() || env[ENV_USAGE_AGENT]?.trim()
  if (explicit) return explicit
  const configured = savedAgent(root)
  if (configured) return configured
  if (env.TRAE_SESSION_ID) return "trae"
  if (env.CLAUDE_SESSION_ID || env.CLAUDE_CONFIG_DIR) return "claude"
  return null
}

// 当前 agent 的项目技能目录：无法确定或该 agent 无 projectDir 时返回 null
export function currentAgentProjectDir(cwd: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const detected = detectCurrentAgent(cwd, env)
  if (!detected) return null
  const name = AGENT_DIR_ALIASES[detected] ?? detected
  return registryProjectDir.get(name) ?? null
}

// 已存在的项目级技能目录：只列实际存在的目录；项目面技能可选，缺失属正常默认态，不作为缺失提示依据
export function existingProjectSkillDirs(cwd: string): string[] {
  return PROJECT_SKILL_DIRS.filter((rel) => existsSync(join(cwd, rel)))
}

// 解析落点：全部已存在的项目级技能目录（多 agent 混用团队各写一份，互不覆盖）；一个都不存在时回落中立共识目录
// 只在已有目录内落盘，不为使用者未安装的 agent 凭空创建目录；includeCurrentAgent 时把当前 agent 的目录纳入（可新建）
export function resolveProjectSkillDirs(cwd: string, options: { includeCurrentAgent?: boolean; env?: NodeJS.ProcessEnv } = {}): string[] {
  const dirs = existingProjectSkillDirs(cwd)
  if (options.includeCurrentAgent) {
    const current = currentAgentProjectDir(cwd, options.env)
    if (current && !dirs.includes(current)) dirs.push(current)
  }
  return dirs.length > 0 ? dirs : [FALLBACK_SKILL_DIR]
}

// 判是否为本包源仓库：技能安装与运行方式仍按源仓库护栏处理
export function isToolkitSourceRepo(cwd: string): boolean {
  const pkg = join(cwd, "package.json")
  if (!existsSync(pkg)) return false
  try {
    const parsed: unknown = JSON.parse(readTextFile(pkg))
    return typeof parsed === "object" && parsed !== null && (parsed as { name?: unknown }).name === "@fxri/toolkit"
  } catch {
    return false
  }
}
