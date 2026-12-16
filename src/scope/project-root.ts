// 项目根解析真源：全仓唯一的「这是哪个项目」判定，落点、状态与体检都从这里派生
// 判定链：git 工作树根 → 向上最近的项目标志目录（止于 home）→ 起点目录
// git 结论以 rev-parse 为准：worktree 的 `.git` 文件、GIT_DIR、bare 仓库等 existsSync 判不出的形态都能覆盖
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { CONFIG_LOCAL_FILE, CONFIG_PROJECT_FILE, getHomeDir } from "../config"
import { PROJECT_SKILL_DIRS } from "../skills/project-dirs"
import { canonicalPath, normalizePathForCompare, probeRepo } from "../git-ignore"
import { PROJECT_STATE_DIR, PROJECT_STATE_FILE } from "../skills/types"
import { isWorkspaceContainer } from "../workspace/marker"

// 项目标志：与语言、任务区位置无关。`.tasks` 是任务区路径（可配置到项目外），`package.json` 只证明 Node 项目，二者都不参与项目身份
const PROJECT_MARKERS = [
  ".git",
  CONFIG_PROJECT_FILE,
  CONFIG_LOCAL_FILE,
  `${PROJECT_STATE_DIR}/${PROJECT_STATE_FILE}`,
  ...PROJECT_SKILL_DIRS,
]

// 判定某目录是否具备项目标志：供项目根定位与写入可用性检查共用同一口径
export function isProjectRoot(dir: string): boolean {
  return PROJECT_MARKERS.some((marker) => existsSync(join(dir, marker)))
}

// 显式项目根入参校验：--project 与环境变量 FX_TOOLKIT_PROJECT 共用同一口径
// 返回 null 表示可用；否则返回给用户看的原因（不静默回落到推断）
export function projectOverrideError(value: string, cwd = process.cwd()): string | null {
  const target = resolve(cwd, value)
  if (!existsSync(target)) return `指向的路径不存在：${value}`
  if (!statSync(target).isDirectory()) return `指向的路径不是目录：${value}`
  return null
}

// 用户主目录判定：同时比较注入 home 与真实 home，两侧均取磁盘真实形态后归一（Windows 短名 / 软链不误判）
// 项目面写入与项目面安装不得以 home 为根，避免把全局层文件或全局 canonical 目录当成项目产物
export function isHomeDirectory(input: string): boolean {
  const target = normalizePathForCompare(canonicalPath(resolve(input)))
  return [getHomeDir(), homedir()].some((home) => target === normalizePathForCompare(canonicalPath(home)))
}

// 项目根来源：显式覆盖 / git 工作树 / 项目配置 / 项目标志目录 / 工作区（多仓并列） / 起点目录（无任何标志）
export type ProjectSource = "override" | "git" | "config" | "marker" | "workspace" | "cwd"

// 来源中文名：状态输出与 workspace 命令共用一套措辞，避免两处翻译漂移
export const PROJECT_SOURCE_LABELS: Record<ProjectSource, string> = {
  override: "显式指定",
  git: "git 工作树",
  config: "项目配置",
  marker: "项目标志目录",
  workspace: "多仓工作区",
  cwd: "当前目录",
}

// 工作区候选仓库：initialized 表示已存在工具产物（.toolkit/state.json 或 .tasks）
export interface WorkspaceRepo {
  dir: string
  initialized: boolean
}

// 发现时被跳过的目录：code 为系统错误码，用于区分权限不足与正常竞态
export interface WorkspaceSkip {
  dir: string
  code: string
}

// 解析结果：root 为派生全部落点的基准，source 供状态输出与排查，gitRoot 仅在命中仓库时给出
export interface ProjectInfo {
  root: string
  source: ProjectSource
  gitRoot: string | null
  workspace?: WorkspaceRepo[]
  // 递归发现被上限截断：调用方据此提示，不静默当完整清单
  workspaceTruncated?: boolean
  // 递归发现中不可读的目录：清单可能不完整，调用方据此提示
  workspaceSkipped?: WorkspaceSkip[]
}

// 显式覆盖：CLI --project 与 FX_TOOLKIT_PROJECT 共用同一入口，优先级高于一切推断
let projectOverride: string | null = null
export function setProjectOverride(dir: string | null): void {
  projectOverride = dir
}

// 递归发现上限：防御超大目录树；截断时由命令层提示，不静默停
export const PROJECT_SCAN_MAX_DEPTH = 6
export const PROJECT_SCAN_MAX_COUNT = 200

// 递归发现的仓库：depth 从起点下一层起算，供展示层级
export interface FoundProject extends WorkspaceRepo {
  depth: number
}

// 任意层级的工作区发现：纯文件夹是容器，命中项目标志（`.git` 或配置 / 产物目录）记为项目并停止下钻（项目是叶子）
// 起点自身是项目时不扫描其内部——项目内部不是工作区；显式 allowProjectRoot 或存在容器标记时例外
// 跳过隐藏目录、`node_modules` 与目录符号链接（Dirent 对链接按非目录处理，避免环路）
export function findProjects(
  start: string,
  options: { allowProjectRoot?: boolean } = {},
): { projects: FoundProject[]; truncated: boolean; skipped: WorkspaceSkip[] } {
  const projects: FoundProject[] = []
  const skipped: WorkspaceSkip[] = []
  let truncated = false
  if (isProjectRoot(start) && !options.allowProjectRoot && !isWorkspaceContainer(start)) {
    return { projects, truncated, skipped }
  }
  const walk = (dir: string, depth: number): void => {
    if (truncated || depth > PROJECT_SCAN_MAX_DEPTH) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch (error) {
      // ENOENT 是扫描途中被删的正常竞态；其余错误让清单可能不完整，必须上报
      const code = (error as NodeJS.ErrnoException).code ?? "UNKNOWN"
      if (code !== "ENOENT") skipped.push({ dir, code })
      return
    }
    for (const entry of entries) {
      if (projects.length >= PROJECT_SCAN_MAX_COUNT) {
        truncated = true
        return
      }
      if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") continue
      const child = join(dir, entry.name)
      if (isProjectRoot(child)) {
        projects.push({ dir: child, initialized: isInitialized(child), depth })
        continue
      }
      walk(child, depth + 1)
    }
  }
  walk(start, 1)
  return { projects, truncated, skipped }
}

// 是否已有工具产物：工作区推断的「已初始化」信号
// 任务区可外置或改名，项目配置文件与运行态目录同样视为已初始化，避免共享任务根下误显示「未初始化」
function isInitialized(dir: string): boolean {
  return (
    existsSync(join(dir, ".tasks")) ||
    existsSync(join(dir, ".toolkit", "task")) ||
    existsSync(join(dir, CONFIG_PROJECT_FILE)) ||
    existsSync(join(dir, CONFIG_LOCAL_FILE)) ||
    existsSync(join(dir, ".toolkit", "state.json"))
  )
}

// 一级子目录中的仓库：嵌套仓库体检用
// 只按 `.git` 存在性初筛（worktree 的 `.git` 文件同样命中），不逐个子目录起 git 子进程
export function findChildRepos(dir: string): WorkspaceRepo[] {
  const repos: WorkspaceRepo[] = []
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") continue
      const child = join(dir, entry.name)
      if (!existsSync(join(child, ".git"))) continue
      repos.push({
        dir: child,
        initialized: isInitialized(child),
      })
    }
  } catch {
    // 目录不可读按无候选处理：工作区判定只是提示，不因权限问题阻断命令
  }
  return repos
}

// git 工作树根：交由 git 自己判定，避免按 `.git` 存在性猜测
export function findGitRoot(start = process.cwd()): string | null {
  const repo = probeRepo(resolve(start))
  return repo.kind === "repo" ? resolve(repo.root) : null
}

// 项目根解析：所有命令的落点、状态与体检共用本函数，禁止各自再猜一次
export function resolveProject(start = process.cwd()): ProjectInfo {
  const forced = projectOverride ?? process.env.FX_TOOLKIT_PROJECT
  const origin = resolve(forced ?? start)
  if (forced) return { root: origin, source: "override", gitRoot: findGitRoot(origin) }
  // 容器标记优先于 git：根目录带 .git 但仍显式声明为容器时，继续向下发现项目
  if (isWorkspaceContainer(origin)) {
    const { projects, truncated, skipped } = findProjects(origin, { allowProjectRoot: true })
    return {
      root: origin,
      source: "workspace",
      gitRoot: null,
      workspace: projects.map(({ dir, initialized }) => ({ dir, initialized })),
      workspaceTruncated: truncated || undefined,
      workspaceSkipped: skipped.length > 0 ? skipped : undefined,
    }
  }
  const repo = probeRepo(origin)
  if (repo.kind === "repo") {
    const root = resolve(repo.root)
    return { root, source: "git", gitRoot: root }
  }
  let current = origin
  for (;;) {
    if (isHomeDirectory(current)) break
    if (isProjectRoot(current)) {
      const source: ProjectSource =
        existsSync(join(current, CONFIG_PROJECT_FILE)) || existsSync(join(current, CONFIG_LOCAL_FILE)) ? "config" : "marker"
      return { root: current, source, gitRoot: null }
    }
    const parent = dirname(current)
    if (parent === current) break
    current = parent
  }
  // 工作区：home 与盘根不参与（避免把用户目录误判为多仓工作区）；任意层级递归发现
  if (!isHomeDirectory(origin) && dirname(origin) !== origin) {
    const { projects, truncated, skipped } = findProjects(origin)
    if (projects.length > 0) {
      const workspace = projects.map(({ dir, initialized }) => ({ dir, initialized }))
      return {
        root: origin,
        source: "workspace",
        gitRoot: null,
        workspace,
        workspaceTruncated: truncated || undefined,
        workspaceSkipped: skipped.length > 0 ? skipped : undefined,
      }
    }
  }
  return { root: origin, source: "cwd", gitRoot: null }
}

// 项目根快捷入口：与 resolveProject 同源，保留既有调用方签名
export function findProjectRoot(start = process.cwd()): string {
  return resolveProject(start).root
}

// 工作区推断依据：唯一项目 / 唯一有未提交改动 / 唯一已初始化
export type WorkspaceBasis = "sole" | "dirty" | "initialized"

// 推断结果：root 为选中的项目，basis 供回显依据
export interface WorkspaceChoice {
  root: string
  basis: WorkspaceBasis
}

// 推断依据的中文名：命令输出与文档共用一套措辞
export const WORKSPACE_BASIS_LABELS: Record<WorkspaceBasis, string> = {
  sole: "唯一项目",
  dirty: "唯一有未提交改动的项目",
  initialized: "唯一已初始化的项目",
}

// 未提交改动计数：读不到（非 git / 权限不足）按 0 处理，推断只是提示维度，不因读取失败阻断命令
export function repoChangeCount(dir: string): number {
  const result = spawnSync("git", ["-C", dir, "status", "--porcelain"], { encoding: "utf8" })
  if (result.status !== 0 || typeof result.stdout !== "string") return 0
  return result.stdout.split(/\r?\n/).filter((text) => text.trim() !== "").length
}

// 工作区推断：只在信号唯一且不互相冲突时给结论，其余一律返回 null（交给交互选择或报错，不猜）
export function inferWorkspaceProject(info: ProjectInfo): WorkspaceChoice | null {
  const repos = info.workspace ?? []
  if (repos.length === 0) return null
  if (repos.length === 1) return { root: repos[0]!.dir, basis: "sole" }
  const dirty = repos.filter((repo) => repoChangeCount(repo.dir) > 0)
  // 多于一个仓库有未提交改动＝无法判断改的是哪一个，直接判为歧义
  if (dirty.length > 1) return null
  const initialized = repos.filter((repo) => repo.initialized)
  if (dirty.length === 1) {
    const only = dirty[0]!
    // 两个信号指向不同项目：不猜，交人工
    if (initialized.length === 1 && initialized[0]!.dir !== only.dir) return null
    return { root: only.dir, basis: "dirty" }
  }
  if (initialized.length === 1) return { root: initialized[0]!.dir, basis: "initialized" }
  return null
}

// 工作区候选清单文案：写命令拒绝与只读提示共用，避免两处措辞漂移
// detailed 时附未提交改动数与是否已初始化，供 AI 一轮选定（每仓起一次 git）
export function workspaceRepoLines(repos: WorkspaceRepo[], detailed = false): string[] {
  return repos.map((repo) => {
    const mark = detailed
      ? `（未提交改动 ${repoChangeCount(repo.dir)} 项${repo.initialized ? " · 已初始化" : ""}）`
      : repo.initialized
        ? "（已初始化）"
        : ""
    return `  - ${repo.dir}${mark}`
  })
}

// 不可读目录文案：清单、init 与 status 共用，避免各处措辞漂移
export function workspaceSkipLines(skipped: WorkspaceSkip[]): string[] {
  return skipped.map((item) => `  - ${item.dir}（${skipReason(item.code)}）`)
}

// 错误码中文释义：权限类优先说明原因，其余保留系统码供排查
function skipReason(code: string): string {
  if (code === "EACCES" || code === "EPERM") return "无读取权限"
  if (code === "EBUSY") return "目录被占用"
  return code
}

// 不可读目录汇总提示：为空返回 null，调用方只在非空时输出
export function workspaceSkipNotice(skipped: WorkspaceSkip[] | undefined): string | null {
  if (!skipped || skipped.length === 0) return null
  return `有 ${skipped.length} 个目录不可读，项目清单可能不完整：`
}

// 写路径选仓（同步版）：工作区按唯一信号推断并落到全局 override；推断不出抛出带候选的错误
// 供 config / upgrade / trash 这类不提供交互的写入口共用，交互式命令用 commands/workspace-project 的异步版
export function selectWritableProject(cwd = process.cwd()): { info: ProjectInfo; basis: WorkspaceBasis | null } {
  const info = resolveProject(cwd)
  if (info.source !== "workspace") return { info, basis: null }
  const choice = inferWorkspaceProject(info)
  if (!choice) {
    throw new Error(
      `当前目录是多仓工作区（自身无仓库），无法唯一确定项目：\n${workspaceRepoLines(info.workspace ?? [], true).join("\n")}\n请加 --project <路径> 指定项目根`,
    )
  }
  setProjectOverride(choice.root)
  return { info: { root: choice.root, source: "override", gitRoot: choice.root }, basis: choice.basis }
}
