// 技能入口壳：把项目级技能目录当作规范载体的「一阶触发面」，让用户不主动发问也能被 agent 读到
// 落点取项目级技能目录（随 git 提交、团队共享），与 src/skills.ts 的全局软链分发是两套互不干扰的面
import { existsSync } from "node:fs"
import { join } from "node:path"
import agentsRegistry from "../../schemas/agents.json"
import { inspectConfigLayers } from "../config"
import { ENV_AGENT, ENV_USAGE_AGENT } from "../env"
import { readTextFile, sameText } from "../read-text"
import { compareEntryVersion, ENTRY_MARKER, ENTRY_VERSION, entryVersionText, readEntryVersion, type EntryVersion } from "./format"

// 入口壳名：与目录名同名（Agent Skills 标准要求 frontmatter 的 name 与父目录一致），带 toolkit 前缀以区分来源
export const ENTRY_SHELL_NAME = "toolkit-conventions"
// 技能标识文件：目录内含该文件才计为一个技能
export const SKILL_ENTRY = "SKILL.md"
// 回落落点：无任一候选目录时的默认目录（多家 agent 共读的中立共识目录）
export const FALLBACK_SKILL_DIR = ".agents/skills"
// 项目级技能目录候选：从 agent 注册表的 projectDir 派生（注册表是唯一事实源），首项固定为中立共识目录
// 收录口径与拒绝项（裸 skills、data/skills、全局目录误收）以 schemas/agents.json 的 projectDir 为准；顺序随注册表 name 升序
const registryProjectDirs = (agentsRegistry as Array<{ projectDir?: string }>)
  .map((agent) => agent.projectDir)
  .filter((dir): dir is string => Boolean(dir))
export const PROJECT_SKILL_DIRS: string[] = [...new Set([FALLBACK_SKILL_DIR, ...registryProjectDirs])]

// 已登记项目技能目录现场：同一目录可能对应多个 agent，按目录归并；未识别当前 agent 时用于提示候选
export interface ProjectSkillDirState {
  dir: string
  agents: string[]
  exists: boolean
}

// 列出注册表声明的全部项目技能目录及存在状态：只读现场，不推断当前 agent
export function projectSkillDirStates(cwd: string): ProjectSkillDirState[] {
  const grouped = new Map<string, string[]>()
  for (const agent of agentsRegistry as Array<{ name: string; projectDir?: string }>) {
    if (!agent.projectDir) continue
    const names = grouped.get(agent.projectDir) ?? []
    names.push(agent.name)
    grouped.set(agent.projectDir, names)
  }
  return [...grouped.entries()]
    .map(([dir, agents]) => ({ dir, agents, exists: existsSync(join(cwd, dir)) }))
    .sort((a, b) => a.dir.localeCompare(b.dir))
}

// AGENTS.md 指针块标记：仅当 AGENTS.md 已存在时幂等追加，不新建文件
export const AGENTS_POINTER_START = "<!-- toolkit-conventions-pointer:start -->"
export const AGENTS_POINTER_END = "<!-- toolkit-conventions-pointer:end -->"

// 入口壳现场：dir / file 均为仓库根相对路径（统一 / 分隔），version 取自壳内标记（null 表无标记）
// textStale 表示正文与当前模板逐字比对不一致——文案漂移不抬版本时靠它发现
export interface EntryShell {
  dir: string
  file: string
  version: EntryVersion | null
  textStale: boolean
}

// 入口壳告警：file 为仓库根相对路径（供 check 定位跳转），message 内联全部落点路径
export interface EntryShellAlert {
  file: string
  message: string
}

// 壳 description 触发面：必读型技能按操作范围触发，不按规范主题触发，避免实际工作时不加载
const ENTRY_SHELL_DESCRIPTION =
  "项目协作规范：本项目沉淀的协作规范条文与维护方式，入口只做路由、条文留在规范载体。在本项目内做任何操作之前（阅读、搜索、查询、执行命令、评估、出方案、改动文件或外部对象），先读本规范，按项目根解析目标范围并读规范索引，同一项目只读一次、无命中即止。不适用于：不属于任何项目的一次性问答与纯闲聊。"

// 壳正文：不写死任务区路径（任务区可外置），由 AI 按项目配置解析
// 形态对齐 plan 系列技能：何时使用 → 取用顺序 → 默认约束 → 退出说明，条文一律不进壳
export function buildEntryShell(): string {
  return [
    "---",
    `name: ${ENTRY_SHELL_NAME}`,
    `description: ${ENTRY_SHELL_DESCRIPTION}`,
    "---",
    "",
    ENTRY_MARKER,
    "<!-- 由 toolkit task init 生成，可安全删除；需要时重跑 toolkit task init 即可补齐 -->",
    "本技能只是入口，不承载条文。",
    "",
    "**何时使用**：在本项目内进行任何操作之前（阅读、搜索、查询、执行命令、评估、出方案、改动文件或外部对象）；查阅、遵循、修订本项目规范时。",
    "",
    "按以下顺序取用：",
    "",
    "0. 先定目标范围：只在本项目 → 读本项目任务区 `conventions/index.md`；落到其他项目 → 先解析其项目根并读该项目的规范入口。",
    "1. 读命中项目的 `conventions/index.md`；任务区默认 `.tasks`，项目配置声明了 `task.dir` 时按声明路径。",
    "2. 按 `index.md` 的「用法说明」节与索引行路由，只读命中的分册或单一事实源；无命中即止，不兜底全读。",
    "3. 条文以各文件的单一事实源为准，本入口不复述。",
    "",
    "**默认约束**：未读目标项目的规范索引，不得给出方案 / 评估结论 / 开始操作；同一会话同一项目只读一次，无命中即止。",
    "",
    "**跨项目口径**：规范按被操作对象所属项目临时生效，各项目分别适用；切换目标项目时重读新项目索引，上一项目的项目级条文立即失效，不持久记录，也不写进其他项目的任务档。会话级通用纪律仍适用。LLM 上下文不能物理清空已读内容，本约束是行为重锚，真隔离需新会话或容器。",
    "",
    "分工：plan 系列技能管流程（建档 / 闸门 / 归档），本壳管条文，两者不互相替代。",
    "",
    "不属于任何项目的纯闲聊直接退出，不必读完。",
    "",
  ].join("\n")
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
const registryProjectDir = new Map(
  (agentsRegistry as Array<{ name: string; projectDir?: string }>)
    .filter((agent) => agent.projectDir)
    .map((agent) => [agent.name, agent.projectDir as string]),
)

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

// 解析落点：全部已存在的项目级技能目录（多 agent 混用团队各写一份，互不覆盖）；一个都不存在时回落中立共识目录
// 只在已有目录内落盘，不为使用者未安装的 agent 凭空创建目录；includeCurrentAgent 时把当前 agent 的目录纳入（可新建）
export function resolveProjectSkillDirs(cwd: string, options: { includeCurrentAgent?: boolean; env?: NodeJS.ProcessEnv } = {}): string[] {
  const dirs = PROJECT_SKILL_DIRS.filter((rel) => existsSync(join(cwd, rel)))
  if (options.includeCurrentAgent) {
    const current = currentAgentProjectDir(cwd, options.env)
    if (current && !dirs.includes(current)) dirs.push(current)
  }
  return dirs.length > 0 ? dirs : [FALLBACK_SKILL_DIR]
}

// 列出各候选目录下已有的入口壳（供体检与告警复用，不写盘）
// 只扫 PROJECT_SKILL_DIRS 内置候选目录：用户手工拷到未收录目录（如 .bob/skills）的壳体检看不到
export function findEntryShells(cwd: string): EntryShell[] {
  const shells: EntryShell[] = []
  for (const rel of PROJECT_SKILL_DIRS) {
    const dir = `${rel}/${ENTRY_SHELL_NAME}`
    const file = `${dir}/${SKILL_ENTRY}`
    if (!existsSync(join(cwd, file))) continue
    const content = readTextFile(join(cwd, file))
    // 正文漂移按文本同一性判定：行尾形态与文件末尾空白属表示层噪声，不算正文改动
    shells.push({ dir, file, version: readEntryVersion(content), textStale: !sameText(content, buildEntryShell()) })
  }
  return shells
}

// 版本不一致告警：多落点合并为一条并逐壳标注标记版本，避免同一问题按壳数重复刷屏
// 措辞中性：标记可能落后也可能超前（壳由更新版本 toolkit 生成后被旧版检出），不预设方向
// 供 check 与 status 共用同一构造器，防止两处文案各自漂移
export function mismatchedShellAlert(shells: EntryShell[]): EntryShellAlert | null {
  const [first] = shells
  if (!first) return null
  const mark = (s: EntryShell) => (s.version === null ? "无" : entryVersionText(s.version))
  if (shells.length === 1) {
    return {
      file: first.file,
      message: `入口壳标记 ${mark(first)}，与当前 toolkit 的 ${entryVersionText(ENTRY_VERSION)} 不一致：重跑 toolkit task init 可补齐`,
    }
  }
  const list = shells.map((s) => `${s.file}（标记 ${mark(s)}）`).join("、")
  return {
    file: first.file,
    message: `入口壳标记与当前 toolkit 的 ${entryVersionText(ENTRY_VERSION)} 不一致，共 ${shells.length} 处：${list}；重跑 toolkit task init 可一次性补齐`,
  }
}

// 正文漂移告警：标记版本一致但正文与模板不同（文案改过却未抬版本时才会出现），与版本告警分开报，避免双重刷屏
export function staleShellAlert(shells: EntryShell[]): EntryShellAlert | null {
  const [first] = shells
  if (!first) return null
  if (shells.length === 1) {
    return { file: first.file, message: `入口壳 ${first.file} 正文与当前模板不一致：重跑 toolkit task init 可补齐` }
  }
  const list = shells.map((s) => s.file).join("、")
  return { file: first.file, message: `入口壳正文与当前模板不一致，共 ${shells.length} 处：${list}；重跑 toolkit task init 可一次性补齐` }
}

// 判壳版本是否与当前一致（供 check / status 复用同一判据）
export function isCurrentEntryVersion(shell: EntryShell): boolean {
  return shell.version !== null && compareEntryVersion(shell.version, ENTRY_VERSION) === 0
}

// gitignore 覆盖告警：同样多落点合并为一条并内联路径（单壳时也写路径，保证与 status 文案逐字一致）
export function ignoredShellAlert(shells: EntryShell[]): EntryShellAlert | null {
  const [first] = shells
  if (!first) return null
  if (shells.length === 1) {
    return { file: first.file, message: `入口壳 ${first.file} 被 gitignore 覆盖：不会随 git 分发，请把该路径从忽略规则中排除` }
  }
  const list = shells.map((s) => s.file).join("、")
  return {
    file: first.file,
    message: `入口壳被 gitignore 覆盖，共 ${shells.length} 处：${list}；不会随 git 分发，请把相应路径从忽略规则中排除`,
  }
}

// 判是否为本包源仓库：技能安装与运行方式仍按源仓库护栏处理，规范入口壳与普通项目同口径生成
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

// AGENTS.md 指针块：把入口壳位置写进仓库治理规则，使 agent 读 AGENTS.md 时即知道有规范入口
// 不写死具体落点：多 agent 混用团队各已存在候选目录各有一份，写死首个落点会误导只读其他目录的 agent
export function buildAgentsPointer(): string {
  return [
    AGENTS_POINTER_START,
    "## 项目协作规范",
    "",
    `本项目沉淀的协作规范以项目级技能目录下的 \`${ENTRY_SHELL_NAME}/${SKILL_ENTRY}\` 为入口（由 \`toolkit task init\` 生成，多 agent 混用团队在各已存在的技能目录各有一份），条文以任务区 \`conventions/index.md\` 及各分册的单一事实源为准；需要查阅或遵循本项目规范时先读该入口。`,
    AGENTS_POINTER_END,
  ].join("\n")
}
