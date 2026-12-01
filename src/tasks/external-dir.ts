// 外置任务区提示：多个项目共用一个任务根时，提示按项目分子目录，避免任务、归档与规范串数据
// 只在写入时刻（task init / config set task.dir）出现一次；业务命令与常规校验不重复提示
import { existsSync, readdirSync } from "node:fs"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { resolveProject } from "../scope/project-root"

// 共享根下已有其它项目的任务区：说明当前已按项目分目录，无需再提示
function hasSiblingTaskArea(tasksDir: string): boolean {
  const parent = dirname(tasksDir)
  if (!existsSync(parent)) return false
  const self = basename(tasksDir)
  try {
    return readdirSync(parent, { withFileTypes: true }).some(
      (entry) =>
        entry.isDirectory() &&
        entry.name !== self &&
        ["active", "archive", "conventions"].some((sub) => existsSync(join(parent, entry.name, sub))),
    )
  } catch {
    return false
  }
}

export function externalTasksDirNotice(tasksDir: string, cwd = process.cwd()): string | null {
  const projectRoot = resolveProject(cwd).root
  const abs = resolve(tasksDir)
  const rel = relative(projectRoot, abs)
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) return null
  if (hasSiblingTaskArea(abs)) return null
  const shown = abs.split(sep).join("/")
  return `任务区在项目根之外（${shown}）：若多个项目共用同一目录会混放，请确认各项目指向共享根下的独立子目录并在各仓配置 task.dir`
}
