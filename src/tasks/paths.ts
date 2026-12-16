// 展示路径统一收口：相对任务目录并统一 / 分隔，避免跨平台输出混用反斜杠（import/export/CLI 共用）
import { existsSync, readdirSync } from "node:fs"
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path"
import { resolveTasksDirSetting, resolveTasksDirSettingFor } from "../config"
import { resolveProject } from "../scope/project-root"
import { DEFAULT_TASKS_DIR, LEGACY_TASKS_DIR, LEGACY_TASKS_REMOVE_RELEASE } from "./defaults"

export function displayRel(tasksDir: string, file: string): string {
  return relative(tasksDir, file).split(sep).join("/")
}

// 任务目录错误：由命令行入口统一捕获为中文提示与非 0 退出，避免向用户抛堆栈
export class TasksDirError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "TasksDirError"
  }
}

// 波浪号不展开：各平台家目录语义不一致，且 `~` 在 Node 路径里不是绝对路径，
// 静默拼到项目根下会让任务落到 `<项目根>/~/.tasks`，因此直接拒绝并给出替代写法
function assertNoTilde(dir: string): void {
  if (dir.startsWith("~")) {
    throw new TasksDirError(`任务目录不支持 ~ 展开：${dir}（请改用项目根相对路径或绝对路径）`)
  }
}

// 旧目录探测缓存：最新规格下同一进程只做一次存在性检查；迁移/初始化后由 resetTasksDirProbeCache 失效
const legacyProbeCache = new Map<string, boolean>()

export function resetTasksDirProbeCache(): void {
  legacyProbeCache.clear()
}

function probeLegacyExists(dir: string): boolean {
  const cached = legacyProbeCache.get(dir)
  if (cached !== undefined) return cached
  const exists = existsSync(dir)
  legacyProbeCache.set(dir, exists)
  return exists
}

// 任务目录解析结果：dir 为当前写入与默认解析位置，legacyDir 仅在未配置 task.dir 时提供旧默认只读来源
export interface TasksDirInfo {
  dir: string
  projectRoot: string
  configured: boolean
  legacyDir: string | null
  legacyExists: boolean
}

// 任务目录绝对路径信息：配置与 CLI 的 task.dir 相对路径以起点项目根为基准
// 无参沿用进程缓存；显式起点读取该起点自己的配置；绝对路径原样使用
export function resolveTasksDirInfo(cliValue?: string, cwd = process.cwd()): TasksDirInfo {
  const start = resolve(cwd)
  const project = resolveProject(start)
  const configStart = project.source === "override" ? project.root : start
  const setting =
    configStart === resolve(process.cwd()) ? resolveTasksDirSetting(cliValue) : resolveTasksDirSettingFor(configStart, cliValue)
  assertNoTilde(setting.dir)
  const dir = isAbsolute(setting.dir) ? setting.dir : join(project.root, setting.dir)
  const legacyDir = setting.configured ? null : join(project.root, LEGACY_TASKS_DIR)
  const legacyExists = legacyDir ? probeLegacyExists(legacyDir) : false
  emitLegacyTasksNotice(legacyDir, legacyExists)
  return { dir, projectRoot: project.root, configured: setting.configured, legacyDir, legacyExists }
}

// 旧目录兼容提示：每个旧目录每进程只提示一次，走 stderr 避免污染 JSON 标准输出
const warnedLegacy = new Set<string>()
function emitLegacyTasksNotice(legacyDir: string | null, legacyExists: boolean): void {
  if (!legacyDir || !legacyExists || warnedLegacy.has(legacyDir)) return
  warnedLegacy.add(legacyDir)
  console.error(
    `⚠️ 检测到旧任务区 ${LEGACY_TASKS_DIR}/（只读兼容，写入落 ${DEFAULT_TASKS_DIR}/）：请运行 toolkit upgrade 合并迁移；旧目录只读兼容将在 ${LEGACY_TASKS_REMOVE_RELEASE} 移除`,
  )
}

// 任务目录绝对路径（写入口与默认解析）：未配置 task.dir 时为新的默认位置
export function resolveTasksPath(cliValue?: string, cwd = process.cwd()): string {
  return resolveTasksDirInfo(cliValue, cwd).dir
}

// 读视图目录列表：未配置 task.dir 且旧默认存在时返回 [新默认, 旧默认]，新目录优先；其余场景只返回单一路径
export function resolveTasksReadDirs(cliValue?: string, cwd = process.cwd()): string[] {
  const info = resolveTasksDirInfo(cliValue, cwd)
  if (!info.legacyDir || !info.legacyExists || resolve(info.legacyDir) === resolve(info.dir)) return [info.dir]
  return [info.dir, info.legacyDir]
}

// 读视图展示用主导目录：新目录存在用新目录，否则回落到实际存在的旧目录
export function displayTasksReadDir(dirs: readonly string[]): string {
  return dirs.find((dir) => existsSync(dir)) ?? dirs[0] ?? DEFAULT_TASKS_DIR
}

// 写操作命中旧目录任务时的提示：显式配置或自定义路径不参与回落；仅扫描旧默认 active 下的任务档
export function legacyTaskConflictHint(dir: string, key: string, cwd = process.cwd()): string | null {
  const info = resolveTasksDirInfo(undefined, cwd)
  if (info.configured || !info.legacyDir || !info.legacyExists) return null
  if (resolve(dir) !== resolve(info.dir)) return null
  const activeDir = join(info.legacyDir, "active")
  if (!existsSync(activeDir)) return null
  const walk = (current: string): string[] => {
    const found: string[] = []
    try {
      const entries = readdirSync(current, { withFileTypes: true })
      for (const entry of entries) {
        const full = join(current, entry.name)
        if (entry.isDirectory()) found.push(...walk(full))
        else if (entry.name.endsWith(".md") && (entry.name === `${key}.md` || entry.name.includes(key))) found.push(full)
      }
    } catch {
      return found
    }
    return found
  }
  const hit = walk(activeDir)[0]
  if (!hit) return null
  const rel = displayRel(info.projectRoot, hit)
  return `任务位于旧任务区 ${rel}：旧目录仅只读兼容，请先运行 toolkit upgrade 合并迁移后再操作`
}

// 旧区域是否存在待迁移活动任务（归档命令前置检查用；显式 --dir 自定义路径不受此限）
export function legacyActiveTaskFiles(cwd = process.cwd(), cliValue?: string): string[] {
  const info = resolveTasksDirInfo(cliValue, cwd)
  if (info.configured || !info.legacyDir || !info.legacyExists) return []
  const activeDir = join(info.legacyDir, "active")
  if (!existsSync(activeDir)) return []
  const files: string[] = []
  const walk = (current: string): void => {
    const entries = readdirSync(current, { withFileTypes: true })
    for (const entry of entries) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith(".md")) files.push(full)
    }
  }
  try {
    walk(activeDir)
  } catch {
    return []
  }
  return files
}

// 判断文件名是否可作为旧目录任务键匹配（供外部诊断与测试使用）
export function legacyTaskBasename(file: string): string {
  return basename(file, ".md")
}
