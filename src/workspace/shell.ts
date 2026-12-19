// 工作区根路由壳：区块渲染、合并、agent 检测与指针映射的唯一实现
// 根 AGENTS.md 只放路由与纪律，各 agent 薄指针只指向该区块，不复制项目规范正文
import { existsSync, mkdirSync } from "node:fs"
import { dirname, isAbsolute, join, relative, sep } from "node:path"
import { inspectConfigLayers } from "../config"
import { resolveTaskPath } from "../task/paths"
import { contractVersionState, type ContractVersion } from "../contract-version"
import { ENV_AGENT } from "../env"
import { readTextFile } from "../read-text"
import { findProjects, isProjectRoot, workspaceSkipNotice, type WorkspaceSkip } from "../scope/project-root"
import { detectAgent } from "../usage/sessions"
import { writeFileAtomic } from "../write-atomic"
import { WORKSPACE_AGENT_ALIASES, WORKSPACE_AGENT_VALUES, type WorkspaceAgent } from "./agents"
import { isWorkspaceContainer, readWorkspaceMarker } from "./marker"

// 区块标识：所有平台共用的逻辑名；自由命名文件加 toolkit- 前缀
export const WORKSPACE_POINTER_ID = "toolkit-workspace"
export const WORKSPACE_SCHEMA_VERSION: ContractVersion = "1.0"
export const WORKSPACE_BLOCK_START = "<!-- toolkit-workspace:start -->"
export const WORKSPACE_BLOCK_END = "<!-- toolkit-workspace:end -->"
export const WORKSPACE_POINTER_START = "<!-- toolkit-workspace-pointer:start -->"
export const WORKSPACE_POINTER_END = "<!-- toolkit-workspace-pointer:end -->"

// 显式取值帮助文案：命令 help 与报错共用一份
export { WORKSPACE_AGENT_VALUES, type WorkspaceAgent }

// 工作区根路由壳错误：调用方统一打印中文原因并以失败退出
export class WorkspaceShellError extends Error {}

// 单个项目的路由条目：entry 为 null 表示尚未初始化规范入口
export interface WorkspaceProjectEntry {
  root: string
  name: string
  entry: string | null
}

// agent 检测结果：detectedBy 供输出解释来源
export interface WorkspaceAgentDetection {
  agent: WorkspaceAgent
  detectedBy: string
}

// agent 对应的薄指针：null 表示该 agent 直接读 AGENTS.md
export interface WorkspaceAgentPointer {
  file: string | null
  label: string
}

// 工作区初始化计划：dry-run 与实际写入共用同一份期望内容
export interface WorkspaceInitPlan {  root: string
  agent: WorkspaceAgent
  detectedBy: string
  projects: WorkspaceProjectEntry[]
  truncated: boolean
  // 发现时不可读的目录：项目清单可能不完整
  skipped: WorkspaceSkip[]
  agentsFile: string
  agentsAction: "create" | "update" | "unchanged"
  agentsContent: string
  pointerFile: string | null
  pointerAction: "create" | "update" | "unchanged" | "none"
  pointerContent: string | null
}

// 路径显示：仓库根相对、统一 / 分隔；项目外路径保留绝对形式
function displayPath(root: string, file: string): string {
  const rel = relative(root, file)
  if (rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)) return rel.split(sep).join("/")
  return file.split(sep).join("/")
}

// 按项目根读取配置：复用任务目录解析的单一入口，避免批量命令与单仓命令各读一套配置
export function taskDirOf(root: string): string {
  return resolveTaskPath(undefined, root)
}

// 发现项目并计算每个项目的公约入口：项目根 `.toolkit/charter/index.md` 优先，其次项目根 AGENTS.md
export function collectWorkspaceProjects(root: string): { projects: WorkspaceProjectEntry[]; truncated: boolean; skipped: WorkspaceSkip[] } {
  if (isProjectRoot(root) && !isWorkspaceContainer(root)) throw new WorkspaceShellError("根目录本身是项目，不是多仓工作区容器")
  const found = findProjects(root)
  if (found.projects.length === 0) throw new WorkspaceShellError("当前目录下方没有可识别的项目，无法生成根路由壳")
  const projects = found.projects.map(({ dir }) => {
    const index = join(dir, ".toolkit", "charter", "index.md")
    const agents = join(dir, "AGENTS.md")
    const entry = existsSync(index) ? displayPath(root, index) : existsSync(agents) ? displayPath(root, agents) : null
    return { root: dir, name: displayPath(root, dir), entry }
  })
  return { projects, truncated: found.truncated, skipped: found.skipped }
}

// 渲染根路由区块：触发式文案，只含路由与纪律，不含任何项目规范正文
export function renderWorkspaceBlock(projects: WorkspaceProjectEntry[], eol = "\n"): string {
  const lines = [
    WORKSPACE_BLOCK_START,
    `schemaVersion: ${WORKSPACE_SCHEMA_VERSION}`,
    "",
    "## 工作区项目路由（由 toolkit 生成，勿手改区块内内容）",
    "",
    "工作区项目路由：在本目录下开始某项目内任务前，先按目标路径读取该项目的项目公约入口（各祖先目录的 `.toolkit/charter/index.md`，外层→内层叠加、最内层优先）：",
    ...projects.map((item) => `- \`${item.name}\` → ${item.entry ? `\`${item.entry}\`` : "未初始化（需要时在项目内初始化项目公约）"}`),
    "",
    "纪律：公约按目标路径逐层生效，同一会话可跨项目；不把一个项目的公约套到另一个项目。切换目标时重读新项目生效链，上一项目的项目级条文失效；不持久记录；真隔离需新会话或容器。",
    "不适用于：不属于任何项目的一次性问答与纯闲聊。",
    WORKSPACE_BLOCK_END,
  ]
  return lines.join(eol)
}

// 渲染 agent 薄指针区块：触发式文案，只指向 AGENTS.md，不复制项目清单
export function renderPointerBlock(eol = "\n"): string {
  return [
    WORKSPACE_POINTER_START,
    "> 工作区项目路由：开始项目内任务前，先读根 `AGENTS.md` 的 `toolkit-workspace` 区块。",
    "> （本文件由 toolkit 生成，勿手改）",
    WORKSPACE_POINTER_END,
  ].join(eol)
}

// 统计标记出现次数：标记成对校验用
function countOccurrences(text: string, marker: string): number {
  let count = 0
  let from = 0
  for (;;) {
    const at = text.indexOf(marker, from)
    if (at === -1) return count
    count += 1
    from = at + marker.length
  }
}

// 定位区块：两端都无返回 null；只出现一端或多组视为标记损坏
function locateBlock(text: string, startMarker: string, endMarker: string): { start: number; end: number } | null {
  const starts = countOccurrences(text, startMarker)
  const ends = countOccurrences(text, endMarker)
  if (starts === 0 && ends === 0) return null
  if (starts !== 1 || ends !== 1) throw new WorkspaceShellError("区块标记不成对，请先手工清理后再运行")
  const start = text.indexOf(startMarker)
  const end = text.indexOf(endMarker)
  if (end < start) throw new WorkspaceShellError("区块标记顺序异常，请先手工清理后再运行")
  return { start, end: end + endMarker.length }
}

// 读取区块内的 schemaVersion：无区块或无版本行返回 null
function blockSchema(text: string): string | null {
  const located = locateBlock(text, WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END)
  if (!located) return null
  const body = text.slice(located.start, located.end)
  return /^schemaVersion:\s*(\d+\.\d+)\s*$/m.exec(body)?.[1] ?? null
}

// 合并区块：无则按 position 追加或前置，有则替换；保留区块外用户内容与文件行尾
export function upsertBlock(
  text: string,
  block: string,
  startMarker: string,
  endMarker: string,
  position: "append" | "prepend" = "append",
): { content: string; action: "created" | "appended" | "prepended" | "updated" | "unchanged" } {
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const normalized = block.replace(/\r?\n/g, eol)
  if (text.trim() === "") return { content: `${normalized}${eol}`, action: "created" }
  const located = locateBlock(text, startMarker, endMarker)
  if (!located) {
    if (position === "prepend") return { content: `${normalized}${eol}${eol}${text}`, action: "prepended" }
    const prefix = text.endsWith(eol) ? text : `${text}${eol}`
    return { content: `${prefix}${eol}${normalized}${eol}`, action: "appended" }
  }
  const before = text.slice(0, located.start)
  const after = text.slice(located.end)
  if (position === "prepend" && before.trim() !== "") {
    // 区块不在文件顶部：移到顶部，保留其余用户内容
    const rest = `${before}${after}`.replace(/^(?:\r?\n)+/, "")
    return { content: `${normalized}${eol}${eol}${rest}`, action: "updated" }
  }
  const content = `${before}${normalized}${after}`
  return { content, action: content === text ? "unchanged" : "updated" }
}

// 归一显式 agent 取值：非法值给出完整候选，不静默回落
function normalizeAgent(value: string): WorkspaceAgent {
  const key = value.trim().toLowerCase()
  if (key === "cursor") throw new WorkspaceShellError("暂不支持 Cursor 规则格式（需要 .mdc frontmatter），可先用 generic 只写 AGENTS.md")
  const agent = WORKSPACE_AGENT_ALIASES[key]
  if (!agent) throw new WorkspaceShellError(`不支持的 agent「${value}」；可选：${WORKSPACE_AGENT_VALUES.join(" / ")}`)
  return agent
}

// 读取 workspace.agent：只认全局层与本地层，项目层配置不参与，避免团队仓库强行指定 agent
function savedWorkspaceAgent(root: string): string | undefined {
  const layers = inspectConfigLayers(root)
  for (const record of [layers.local, layers.global]) {
    const section = record.config?.workspace
    const agent = section && typeof section === "object" ? (section as Record<string, unknown>).agent : undefined
    if (typeof agent === "string" && agent.trim() !== "") return agent
  }
  return undefined
}

// 检测当前 agent：显式 > 环境变量 > workspace.agent 配置 > 会话变量 > 项目目录 > home 配置目录 > generic
export function detectWorkspaceAgent(
  root: string,
  explicit?: string,
  env: NodeJS.ProcessEnv = process.env,
): WorkspaceAgentDetection {
  if (explicit !== undefined && explicit.trim() !== "") return { agent: normalizeAgent(explicit), detectedBy: "显式指定" }
  const configured = env[ENV_AGENT]?.trim()
  if (configured) return { agent: normalizeAgent(configured), detectedBy: "环境变量" }
  const saved = savedWorkspaceAgent(root)
  if (saved !== undefined) return { agent: normalizeAgent(saved), detectedBy: "workspace.agent 配置" }
  if (env.TRAE_SESSION_ID) return { agent: "trae", detectedBy: "会话变量" }
  if (env.CLAUDE_SESSION_ID || env.CLAUDE_CONFIG_DIR) return { agent: "claude", detectedBy: "会话变量" }
  if (existsSync(join(root, ".trae"))) return { agent: "trae", detectedBy: "项目目录" }
  if (existsSync(join(root, ".claude"))) return { agent: "claude", detectedBy: "项目目录" }
  if (existsSync(join(root, ".github", "copilot-instructions.md"))) return { agent: "copilot", detectedBy: "项目目录" }
  if (existsSync(join(root, "GEMINI.md"))) return { agent: "gemini", detectedBy: "项目目录" }
  if (existsSync(join(root, "AGENTS.md"))) return { agent: "generic", detectedBy: "项目目录（仅 AGENTS.md）" }
  const homeAgent = detectAgent(env)
  if (homeAgent === "trae") return { agent: "trae", detectedBy: "home 配置目录" }
  if (homeAgent === "claude") return { agent: "claude", detectedBy: "home 配置目录" }
  return { agent: "generic", detectedBy: "未识别" }
}

// agent → 薄指针文件：generic / codex 直接读 AGENTS.md
export function pointerForAgent(agent: WorkspaceAgent): WorkspaceAgentPointer {
  if (agent === "trae") return { file: ".trae/rules/toolkit-workspace.md", label: "Trae 规则" }
  if (agent === "claude") return { file: "CLAUDE.md", label: "Claude Code" }
  if (agent === "copilot") return { file: ".github/copilot-instructions.md", label: "GitHub Copilot" }
  if (agent === "gemini") return { file: "GEMINI.md", label: "Gemini CLI" }
  return { file: null, label: "AGENTS.md" }
}

// 生成计划：只读，供 dry-run、实际写入与 R2 的漂移检测共用
export function planWorkspaceInit(root: string, options: { agent?: string } = {}): WorkspaceInitPlan {
  const marker = readWorkspaceMarker(root)
  if (marker.present && !marker.valid) throw new WorkspaceShellError(`容器标记异常：${marker.reason ?? "无法识别"}`)
  const detection = detectWorkspaceAgent(root, options.agent)
  const { projects, truncated, skipped } = collectWorkspaceProjects(root)
  const agentsFile = join(root, "AGENTS.md")
  const agentsExists = existsSync(agentsFile)
  const current = agentsExists ? readTextFile(agentsFile) : ""
  const schema = blockSchema(current)
  if (schema !== null) {
    const state = contractVersionState(schema, WORKSPACE_SCHEMA_VERSION)
    if (state === "newer") {
      throw new WorkspaceShellError(`根路由壳版本 ${schema} 高于当前 toolkit 支持的 ${WORKSPACE_SCHEMA_VERSION}，请升级 toolkit 后重试`)
    }
    if (state === "unknown") throw new WorkspaceShellError(`无法识别根路由壳版本「${schema}」，请手工检查 AGENTS.md`)
  }
  const agentsMerged = upsertBlock(current, renderWorkspaceBlock(projects), WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END, "prepend")
  const pointer = pointerForAgent(detection.agent)
  let pointerAction: WorkspaceInitPlan["pointerAction"] = "none"
  let pointerContent: string | null = null
  if (pointer.file) {
    const pointerFile = join(root, pointer.file)
    const pointerExists = existsSync(pointerFile)
    const pointerCurrent = pointerExists ? readTextFile(pointerFile) : ""
    const merged = upsertBlock(pointerCurrent, renderPointerBlock(), WORKSPACE_POINTER_START, WORKSPACE_POINTER_END, "prepend")
    pointerContent = merged.content
    pointerAction = pointerExists ? (merged.action === "unchanged" ? "unchanged" : "update") : "create"
  }
  return {
    root,
    agent: detection.agent,
    detectedBy: detection.detectedBy,
    projects,
    truncated,
    skipped,
    agentsFile,
    agentsAction: !agentsExists ? "create" : agentsMerged.action === "unchanged" ? "unchanged" : "update",
    agentsContent: agentsMerged.content,
    pointerFile: pointer.file,
    pointerAction,
    pointerContent,
  }
}

// 应用计划：只写有变化的文件；workspace init 与工作区根批量 task init 共用同一份落盘逻辑
export function applyWorkspaceInitPlan(plan: WorkspaceInitPlan): void {
  if (plan.agentsAction !== "unchanged") writeFileAtomic(plan.agentsFile, plan.agentsContent)
  if (plan.pointerFile && plan.pointerContent && plan.pointerAction !== "none" && plan.pointerAction !== "unchanged") {
    const file = join(plan.root, plan.pointerFile)
    mkdirSync(dirname(file), { recursive: true })
    writeFileAtomic(file, plan.pointerContent)
  }
}

// 漂移问题：code 供机器判断，message 供文本与 JSON 直接展示
export interface WorkspaceShellIssue {
  code: string
  level: "error" | "warn"
  message: string
}

// 根路由壳体检结果：state 是结论，issues 给出原因与级别
export interface WorkspaceShellInspection {
  root: string
  state: "up-to-date" | "drift" | "missing" | "not-applicable"
  issues: WorkspaceShellIssue[]
  agent: WorkspaceAgent
  detectedBy: string
  schemaVersion: string | null
  agentsFile: string
  pointerFile: string | null
  truncated: boolean
  skipped: WorkspaceSkip[]
}

// 从区块中提取项目行：用于区分项目增删与入口变化
function projectLinesOf(block: string): string[] {
  return block.split(/\r?\n/).filter((line) => line.startsWith("- `"))
}

// 项目行中的项目名：行格式固定为 `- \`name\` → ...`
function projectNamesOf(lines: string[]): string[] {
  return lines.map((line) => /^- `([^`]+)`/.exec(line)?.[1] ?? "").filter(Boolean)
}

// 体检根路由壳：只读，不写任何文件；not-applicable 表示容器根已是项目或没有项目
export function inspectWorkspaceShell(root: string, options: { agent?: string } = {}): WorkspaceShellInspection {
  const detection = detectWorkspaceAgent(root, options.agent)
  const agentsFile = join(root, "AGENTS.md")
  const pointer = pointerForAgent(detection.agent)
  let collected: ReturnType<typeof collectWorkspaceProjects>
  try {
    collected = collectWorkspaceProjects(root)
  } catch {
    return {
      root,
      state: "not-applicable",
      issues: [],
      agent: detection.agent,
      detectedBy: detection.detectedBy,
      schemaVersion: null,
      agentsFile,
      pointerFile: pointer.file,
      truncated: false,
      skipped: [],
    }
  }
  const issues: WorkspaceShellIssue[] = []
  const marker = readWorkspaceMarker(root)
  if (marker.present && !marker.valid) {
    issues.push({ code: "marker-invalid", level: "error", message: `容器标记异常：${marker.reason ?? "无法识别"}` })
  }
  if (collected.truncated) issues.push({ code: "truncated", level: "warn", message: "项目数量达到发现上限，无法完整判断" })
  const skipNotice = workspaceSkipNotice(collected.skipped)
  if (skipNotice) {
    const dirs = collected.skipped.map((item) => displayPath(root, item.dir)).join("、")
    issues.push({ code: "projects-unreadable", level: "warn", message: `${skipNotice}${dirs}` })
  }
  const text = existsSync(agentsFile) ? readTextFile(agentsFile) : ""
  let located: ReturnType<typeof locateBlock> = null
  try {
    located = text ? locateBlock(text, WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END) : null
  } catch (error) {
    issues.push({ code: "marker-broken", level: "error", message: (error as Error).message })
  }
  let schemaVersion: string | null = null
  if (!located && !issues.some((item) => item.code === "marker-broken")) {
    issues.push({ code: "missing", level: "error", message: "根 AGENTS.md 缺少 toolkit-workspace 区块" })
  }
  if (located) {
    schemaVersion = blockSchema(text)
    const versionState = schemaVersion === null ? "legacy" : contractVersionState(schemaVersion, WORKSPACE_SCHEMA_VERSION)
    if (versionState === "legacy") issues.push({ code: "schema-outdated", level: "error", message: "根路由壳版本落后或缺失，需重跑 workspace init" })
    if (versionState === "newer") issues.push({ code: "schema-unknown", level: "warn", message: "根路由壳版本高于当前 toolkit，未覆盖" })
    if (versionState === "unknown") issues.push({ code: "schema-unknown", level: "error", message: "根路由壳版本无法识别，需手工检查" })
    if (versionState !== "newer" && versionState !== "unknown") {
      if (text.slice(0, located.start).trim() !== "") {
        issues.push({ code: "block-not-top", level: "error", message: "根路由壳区块不在文件顶部，需重跑 workspace init" })
      }
      const actual = text.slice(located.start, located.end).replace(/\r\n/g, "\n").trim()
      const expected = renderWorkspaceBlock(collected.projects).replace(/\r\n/g, "\n").trim()
      if (actual !== expected) {
        const actualLines = projectLinesOf(actual)
        const expectedLines = projectLinesOf(expected)
        const namesDiffer = JSON.stringify(projectNamesOf(actualLines)) !== JSON.stringify(projectNamesOf(expectedLines))
        if (namesDiffer) issues.push({ code: "projects-changed", level: "error", message: "项目清单已变化，需重跑 workspace init" })
        else if (JSON.stringify(actualLines) !== JSON.stringify(expectedLines)) {
          issues.push({ code: "entry-changed", level: "error", message: "项目规范入口已变化，需重跑 workspace init" })
        } else {
          issues.push({ code: "content-changed", level: "error", message: "根路由壳内容已变化，需重跑 workspace init" })
        }
      }
    }
  }
  if (pointer.file) {
    const pointerFile = join(root, pointer.file)
    if (!existsSync(pointerFile)) {
      issues.push({ code: "pointer-missing", level: "warn", message: `当前 agent 的薄指针不存在：${pointer.file}` })
    } else {
      const pointerText = readTextFile(pointerFile)
      try {
        const pointerLocated = locateBlock(pointerText, WORKSPACE_POINTER_START, WORKSPACE_POINTER_END)
        if (!pointerLocated) {
          issues.push({ code: "pointer-missing", level: "warn", message: `薄指针缺少生成区块：${pointer.file}` })
        } else if (pointerText.slice(0, pointerLocated.start).trim() !== "") {
          issues.push({ code: "pointer-drift", level: "error", message: `${pointer.file}：薄指针区块不在文件顶部，需重跑 workspace init` })
        }
      } catch (error) {
        issues.push({ code: "pointer-drift", level: "error", message: `${pointer.file}：${(error as Error).message}` })
      }
    }
  }
  const hasError = issues.some((item) => item.level === "error")
  const markerBroken = issues.some((item) => item.code === "marker-broken")
  // 只有“单纯缺壳”判 missing；标记非法等其它错误仍判 drift，避免掩盖真正原因
  const otherError = issues.some((item) => item.level === "error" && item.code !== "missing")
  const state = !located && !markerBroken && !otherError ? "missing" : hasError ? "drift" : "up-to-date"
  return {
    root,
    state,
    issues,
    agent: detection.agent,
    detectedBy: detection.detectedBy,
    schemaVersion,
    agentsFile,
    pointerFile: pointer.file,
    truncated: collected.truncated,
    skipped: collected.skipped,
  }
}
