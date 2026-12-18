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

// 解析 git status --porcelain -z：NUL 分隔、路径不转义；重命名 / 复制条目随后紧跟原路径
export function parseStatusZ(stdout: string): string[] {
  const paths = new Set<string>()
  const parts = stdout.split("\0")
  for (let i = 0; i < parts.length; i += 1) {
    const raw = parts[i] ?? ""
    if (!raw) continue
    const code = raw.slice(0, 2)
    const path = raw.slice(3)
    if (path) paths.add(path.replace(/\\/g, "/"))
    if (code[0] === "R" || code[0] === "C") {
      const original = parts[++i]
      if (original) paths.add(original.replace(/\\/g, "/"))
    }
  }
  return [...paths]
}

// 纯函数过滤：业务面 ∩ 非任务区 ∩ 未被归档任务登记 ∩ 未登记；供单测直接验证，不依赖真实 git
export function filterUnregistered(changed: string[], registered: string[], taskDirRel: string, archived: string[] = []): string[] {
  const registeredSet = new Set(registered.map((path) => path.replace(/\\/g, "/")))
  // 归档块登记过的路径属历史任务留下的改动：不提交的项目里它们会长期留在工作区，不算本次未登记
  const archivedSet = new Set(archived.map((path) => path.replace(/\\/g, "/")))
  return changed.filter((path) => {
    if (!isBusinessPath(path)) return false
    if (taskDirRel && (path === taskDirRel || path.startsWith(`${taskDirRel}/`))) return false
    if (archivedSet.has(path)) return false
    return !registeredSet.has(path)
  })
}

// 从工作区取未登记业务改动；非仓库或 git 不可用时返回空，交由其它检查兜底
export function findUnregistered(cwd: string, registered: string[], taskDir: string): string[] {
  // 未跟踪目录默认折叠为 `dir/`，无法与登记的单文件比对，故按文件展开
  const result = spawnSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], { cwd, encoding: "utf8" })
  if (result.status !== 0) return []
  const taskDirRel = relative(cwd, taskDir).split(sep).join("/")
  return filterUnregistered(parseStatusZ(result.stdout ?? ""), registered, taskDirRel, [...archivedRegisteredPaths(taskDir)])
}
