// 项目选择：多仓工作区先按唯一信号推断，推断不出再交互选择；非交互只报候选与可复制命令
// 只在命令层使用：scope 层保持纯解析，不做交互也不打印
import {
  WORKSPACE_BASIS_LABELS,
  inferWorkspaceProject,
  resolveProject,
  setProjectOverride,
  workspaceRepoLines,
} from "../scope/project-root"
import { isInteractive, reportCancelled } from "../prompts"
import { askSelectOrExit } from "../cli-ui"
import { LIST_PAGE_SIZE } from "../prompts"
import { line } from "../term-style"

// 确认当前命令有唯一项目落点：返回 false 表示未选定（调用方直接返回即可）
// readOnly 时歧义只提示不改退出码，写命令按失败处理（退出码 1）
export async function ensureProjectSelected(options: { readOnly?: boolean } = {}): Promise<boolean> {
  const info = resolveProject(process.cwd())
  if (info.source !== "workspace") return true
  const repos = info.workspace ?? []
  const inferred = inferWorkspaceProject(info)
  if (inferred) {
    setProjectOverride(inferred.root)
    console.error(line.hint(`已选定项目：${inferred.root}（依据：${WORKSPACE_BASIS_LABELS[inferred.basis]}）`))
    return true
  }
  if (isInteractive() && repos.length > 0) {
    const picked = await askSelectOrExit({
      message: "当前目录是多仓工作区：选择要落点的项目",
      choices: repos.map((repo) => ({ name: `${repo.dir}${repo.initialized ? "（已初始化）" : ""}`, value: repo.dir })),
      pageSize: LIST_PAGE_SIZE,
    })
    if (picked === null) {
      reportCancelled()
      return false
    }
    setProjectOverride(picked)
    console.error(line.hint(`已选定项目：${picked}（依据：手动选择）`))
    return true
  }
  console.error("⚠️ 当前目录是多仓工作区（自身无仓库），无法唯一确定项目：")
  for (const repoLine of workspaceRepoLines(repos, true)) console.error(repoLine)
  console.error(line.hint("加 --project <路径> 指定项目根后重试（可先跑 toolkit status 查看候选）"))
  if (!options.readOnly) process.exitCode = 1
  return false
}
