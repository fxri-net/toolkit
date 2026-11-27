// 展示路径统一收口：相对任务目录并统一 / 分隔，避免跨平台输出混用反斜杠（import/export/CLI 共用）
import { isAbsolute, join, relative, sep } from "node:path"
import { resolveTasksDir } from "../config"
import { resolveProject } from "../scope/project-root"

export function displayRel(tasksDir: string, file: string): string {
  return relative(tasksDir, file).split(sep).join("/")
}

// 任务目录绝对路径：配置与 CLI 的 task.dir 相对路径以项目根为基准
// 原基准为 process.cwd()，monorepo 子目录执行会另起一套任务区；绝对路径原样使用
export function resolveTasksPath(cliValue?: string, cwd = process.cwd()): string {
  const dir = resolveTasksDir(cliValue)
  return isAbsolute(dir) ? dir : join(resolveProject(cwd).root, dir)
}
