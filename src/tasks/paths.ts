// 展示路径统一收口：相对任务目录并统一 / 分隔，避免跨平台输出混用反斜杠（import/export/CLI 共用）
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { resolveTasksDir, resolveTasksDirFor } from "../config"
import { resolveProject } from "../scope/project-root"

export function displayRel(tasksDir: string, file: string): string {
  return relative(tasksDir, file).split(sep).join("/")
}

// 任务目录绝对路径：配置与 CLI 的 task.dir 相对路径以起点项目根为基准
// 显式起点（--workspace 逐仓、--project）读取该起点自己的配置；无参沿用进程缓存，避免每次重算
// 原基准为 process.cwd()，monorepo 子目录执行会另起一套任务区；绝对路径原样使用
export function resolveTasksPath(cliValue?: string, cwd = process.cwd()): string {
  const start = resolve(cwd)
  const dir =
    cliValue !== undefined
      ? cliValue
      : start === resolve(process.cwd())
        ? resolveTasksDir()
        : resolveTasksDirFor(start)
  return isAbsolute(dir) ? dir : join(resolveProject(start).root, dir)
}
