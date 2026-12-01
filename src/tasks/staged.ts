// 暂存区校验：active 任务档默认不入库（不写 .gitignore，保持 git status 可见）
// 性能口径：未传 --staged 不进入；非 git 仓库不启动 git；命中仓库时只调用一次 git diff
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { canonicalPath } from "../git-ignore"
import { findGitRoot } from "../scope/paths"
import { isInside } from "../skills/source/paths"

export const ALLOW_ACTIVE_TASKS_ENV = "FX_TOOLKIT_ALLOW_ACTIVE_TASKS"
// 流水线判别与 scripts/verify.mjs 同一口径：非空且非 0
const PIPELINE_ENV = "FX_TOOLKIT_PIPELINE"

export interface StagedActiveIssue {
  // 仓库根相对路径（正斜杠）
  file: string
  message: string
}

// 任务区是否在仓库外：仓库内检查（暂存区、提交范围）覆盖不到共享任务区，调用方据此跳过并说明
export function tasksDirOutsideRepo(options: { taskDir: string; cwd?: string }): { root: string; tasksDir: string } | null {
  const cwd = canonicalPath(options.cwd ?? process.cwd())
  const root = findGitRoot(cwd)
  if (!root) return null
  const tasksDir = resolve(cwd, options.taskDir)
  return isInside(tasksDir, root) ? null : { root, tasksDir }
}

// 任务区在仓库外时，--staged 无法覆盖共享任务区：返回明确提示，避免静默当作通过
export function stagedTasksDirOutsideRepo(options: { taskDir: string; cwd?: string }): string | null {
  const outside = tasksDirOutsideRepo(options)
  if (!outside) return null
  return `任务区不在当前 git 仓库内（${outside.tasksDir}）：--staged 只检查仓库内文件，本次跳过暂存校验；可用 toolkit task check 校验任务档`
}

// 暂存区内的 active 任务档：放行变量、流水线环境、非 git 或 git 不可用时返回空数组
export function checkStagedActiveTasks(options: { taskDir: string; cwd?: string }): StagedActiveIssue[] {
  if (process.env[ALLOW_ACTIVE_TASKS_ENV] === "1") return []
  // CI 检出后暂存区恒空，直接短路：不遍历目录、不启动 git
  const pipeline = process.env[PIPELINE_ENV] ?? ""
  if (pipeline !== "" && pipeline !== "0") return []
  // cwd 先取磁盘真实形态：Windows 8.3 短名 / macOS 软链前缀与 git 返回的仓库根形态不一致，直接拼接会导致 active 目录误判
  const cwd = canonicalPath(options.cwd ?? process.cwd())
  const root = findGitRoot(cwd)
  if (!root) return []
  let output: string
  try {
    output = execFileSync("git", ["-c", "core.quotepath=false", "diff", "--cached", "--name-only", "--diff-filter=ACMR"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
  } catch {
    return []
  }
  const activeDir = resolve(cwd, options.taskDir, "active")
  return output
    .split(/\r?\n/)
    .filter(Boolean)
    .filter((file) => isInside(resolve(root, file), activeDir))
    .map((file) => ({
      file,
      message: "active 任务档默认不入库：先归档（toolkit task archive）再提交；确需提交用 FX_TOOLKIT_ALLOW_ACTIVE_TASKS=1 放行",
    }))
}
