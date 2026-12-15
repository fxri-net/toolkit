// 未登记业务改动检测：工作区业务面改动减去任务登记路径与任务区，
// 用于提示「改了业务文件却漏登记」；git 不可用时返回空，不误报。
import { spawnSync } from "node:child_process"
import { relative, sep } from "node:path"
import { archivedRegisteredPaths } from "./archived-paths"

// 业务面：影响对外能力或仓库规则的目录与根文件；任务区与变更集属登记后随提交的辅助产物
const BUSINESS_PREFIXES = ["src/", "skills/", "templates/", "docs/", "concepts/", "scripts/"]
const BUSINESS_FILES = new Set(["AGENTS.md", "README.md", "SPEC.md"])

export function isBusinessPath(path: string): boolean {
  return BUSINESS_FILES.has(path) || BUSINESS_PREFIXES.some((prefix) => path.startsWith(prefix))
}

// 解析 git status --porcelain：前两列为状态位、第三列起为路径；重命名取箭头后的新路径
export function parseStatusPaths(stdout: string): string[] {
  const paths = new Set<string>()
  for (const line of stdout.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim()) continue
    const raw = line.slice(3).trim().replace(/^"|"$/g, "")
    const path = raw.includes(" -> ") ? (raw.split(" -> ").pop() ?? "").trim().replace(/^"|"$/g, "") : raw
    if (path) paths.add(path.replace(/\\/g, "/"))
  }
  return [...paths]
}

// 纯函数过滤：业务面 ∩ 非任务区 ∩ 未被归档任务登记 ∩ 未登记；供单测直接验证，不依赖真实 git
export function filterUnregistered(changed: string[], registered: string[], tasksDirRel: string, archived: string[] = []): string[] {
  const registeredSet = new Set(registered.map((path) => path.replace(/\\/g, "/")))
  // 归档块登记过的路径属历史任务留下的改动：不提交的项目里它们会长期留在工作区，不算本次未登记
  const archivedSet = new Set(archived.map((path) => path.replace(/\\/g, "/")))
  return changed.filter((path) => {
    if (!isBusinessPath(path)) return false
    if (tasksDirRel && (path === tasksDirRel || path.startsWith(`${tasksDirRel}/`))) return false
    if (archivedSet.has(path)) return false
    return !registeredSet.has(path)
  })
}

// 从工作区取未登记业务改动；非仓库或 git 不可用时返回空，交由其它检查兜底
export function findUnregistered(cwd: string, registered: string[], tasksDir: string): string[] {
  // 未跟踪目录默认折叠为 `dir/`，无法与登记的单文件比对，故按文件展开
  const result = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd, encoding: "utf8" })
  if (result.status !== 0) return []
  const tasksDirRel = relative(cwd, tasksDir).split(sep).join("/")
  return filterUnregistered(parseStatusPaths(result.stdout ?? ""), registered, tasksDirRel, [...archivedRegisteredPaths(tasksDir)])
}
