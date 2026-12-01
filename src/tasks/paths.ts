// 展示路径统一收口：相对任务目录并统一 / 分隔，避免跨平台输出混用反斜杠（import/export/CLI 共用）
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { resolveTasksDir, resolveTasksDirFor } from "../config"
import { resolveProject } from "../scope/project-root"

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

// 任务目录绝对路径：配置与 CLI 的 task.dir 相对路径以起点项目根为基准
// 无参沿用进程缓存；显式起点读取该起点自己的配置
// 显式选中的项目（--project / 工作区自动选仓）改用该项目根的配置，避免只换项目根、仍读执行目录配置
// 原基准为 process.cwd()，monorepo 子目录执行会另起一套任务区；绝对路径原样使用
export function resolveTasksPath(cliValue?: string, cwd = process.cwd()): string {
  const start = resolve(cwd)
  const project = resolveProject(start)
  const configStart = project.source === "override" ? project.root : start
  const dir =
    cliValue !== undefined
      ? cliValue
      : configStart === resolve(process.cwd())
        ? resolveTasksDir()
        : resolveTasksDirFor(configStart)
  assertNoTilde(dir)
  return isAbsolute(dir) ? dir : join(project.root, dir)
}
