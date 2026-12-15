// 开工状态闸门：登记文件已有未提交改动、任务却仍是待办 / 搁置时提示先转进行中；
// 已归档、任务区在仓库外、无 git 时不误报；改动已被其它拥有未提交改动的任务认领时归对方，不计入本任务。
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { findGitRoot } from "../scope/paths"
import { isInside } from "../skills/source/paths"
import { parseStatusPaths } from "./unregistered"
import { listTaskFiles } from "./scan"
import { parseFrontmatter } from "./parse"
import { parseRegisteredPaths } from "./registered-paths"
import { archivedRegisteredPaths } from "./archived-paths"
import { DIRTY_OWNER_STATUSES, UNSTARTED_STATUSES } from "./types"

export interface StartStateInput {
  cwd: string
  tasksDir: string
  key: string
  status: string
  paths: string[]
}

// 收集其它拥有未提交改动任务认领的路径：同一文件被这些任务登记时，说明改动可能属于对方
function claimedByDirtyOwner(tasksDir: string, selfKey: string): Set<string> {
  const claimed = new Set<string>()
  for (const file of listTaskFiles(join(tasksDir, "active"))) {
    if (basename(file, ".md") === selfKey) continue
    const content = readFileSync(file, "utf8")
    const status = (parseFrontmatter(content).status ?? "").trim()
    if (!(DIRTY_OWNER_STATUSES as readonly string[]).includes(status)) continue
    for (const path of parseRegisteredPaths(content)) claimed.add(path)
  }
  return claimed
}
// 命中返回可读错误，未命中返回 null；只做判定，不改任何文件
export function startStateIssue(input: StartStateInput): string | null {
  if (!(UNSTARTED_STATUSES as readonly string[]).includes(input.status.trim())) return null
  if (input.paths.length === 0) return null
  const gitRoot = findGitRoot(input.cwd)
  // 无 git 无法判定工作区改动；任务区在仓库外时任务档与登记文件可能不属同一仓库
  if (!gitRoot || !isInside(resolve(input.tasksDir), resolve(gitRoot))) return null
  const result = spawnSync("git", ["status", "--porcelain", "--untracked-files=all", "--", ...input.paths], {
    cwd: input.cwd,
    encoding: "utf8",
  })
  if (result.status !== 0) return null
  const changed = new Set(parseStatusPaths(result.stdout ?? ""))
  const claimed = claimedByDirtyOwner(input.tasksDir, input.key)
  // 归档块登记过的路径视为历史任务留下的改动：不提交的项目里新任务复用同一文件不再误判
  for (const path of archivedRegisteredPaths(input.tasksDir)) claimed.add(path)
  const hit = input.paths.filter((path) => changed.has(path) && !claimed.has(path))
  if (hit.length === 0) return null
  return `任务仍为「${input.status}」但登记文件已有未提交改动（${hit.join("、")}）：先运行 toolkit task update ${input.key} --status 进行中`
}
