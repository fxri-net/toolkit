// 对外文档可执行性检查：用户页面只写读者能执行的命令，本仓维护命令与源码路径回仓库维护文档
// 只服务本仓库（不属产品能力）：用 node 直跑，由 scripts/verify.mjs 统一挂载
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// 豁免面：更新日志是历史记录，组件目录是生成物，二者不面向操作读者
export const EXEMPT_PREFIXES = ["docs/changelog", "docs/components"]
// README 的维护者段落按标题识别：段内的开发命令不视为用户页面
const MAINTAINER_HEADING = /^#{2,3}\s+.*(开发本仓库|维护本仓库)/

// 本仓维护命令与源码路径：外部读者没有这些文件，出现即不可执行
const PATTERNS = [
  { code: "repo-command", re: /\bpnpm (?:verify|build|test|typecheck|lint)(?![\w-])/g },
  { code: "repo-script", re: /\bnode scripts\/[a-z0-9-]+\.mjs\b/g },
  { code: "repo-entry", re: /\bnode dist\/cli\.js\b/g },
  { code: "repo-source", re: /\bsrc\/[a-z0-9-]+\/[a-z0-9./-]*\.[a-z0-9]{1,5}\b/g },
]

/** 递归收集目录下的 Markdown */
export function collectMarkdown(root, dir) {
  const files = []
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) files.push(...collectMarkdown(root, rel))
    else if (entry.name.endsWith(".md")) files.push(rel)
  }
  return files
}

/** 扫描单页：返回命中项，逐行给出位置；README 的维护者段落整体跳过 */
export function scanText(text, rel) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
  const violations = []
  let inFrontmatter = lines[0]?.trim() === "---"
  let inMaintainer = false
  lines.forEach((line, index) => {
    const trimmed = line.trim()
    if (inFrontmatter) {
      if (index > 0 && trimmed === "---") inFrontmatter = false
      return
    }
    if (rel === "README.md") {
      if (/^#{1,3}\s+/.test(trimmed)) inMaintainer = MAINTAINER_HEADING.test(trimmed)
      if (inMaintainer) return
    }
    for (const pattern of PATTERNS) {
      for (const matched of line.matchAll(pattern.re)) {
        violations.push({ line: index + 1, token: matched[0], code: pattern.code })
      }
    }
  })
  return violations
}

/** 检查面：docs 全量加根 README，跳过豁免目录 */
export function targetPages(root) {
  const underDocs = existsSync(join(root, "docs")) ? collectMarkdown(root, "docs") : []
  const pages = underDocs.filter((rel) => !EXEMPT_PREFIXES.some((prefix) => rel.startsWith(prefix)))
  if (existsSync(join(root, "README.md"))) pages.push("README.md")
  return pages
}

/** 源码路径只在本仓真实存在时才算维护内容：风格示例目录换一个项目同样成立 */
function isRepoSource(root, token) {
  if (token.includes("**")) return true
  return existsSync(join(root, token))
}

/** 执行检查：有违规即报错并退出 1 */
export function run({ root = process.cwd() } = {}) {
  const failures = []
  for (const rel of targetPages(root)) {
    for (const item of scanText(readFileSync(join(root, rel), "utf8"), rel)) {
      if (item.code === "repo-source" && !isRepoSource(root, item.token)) continue
      failures.push(`${rel}:${item.line} 用户页面出现本仓维护命令「${item.token}」：改成读者能执行的命令，或移到维护者文档`)
    }
  }
  if (failures.length === 0) {
    console.log("对外文档可执行性检查：用户页面未出现本仓维护命令与源码路径")
    return 0
  }
  console.error("对外文档可执行性检查：")
  for (const failure of failures) console.error(`【error】${failure}`)
  return 1
}

// 直接执行时才产生副作用；被测试导入时只暴露纯函数
const isDirectRun = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isDirectRun) process.exitCode = run()
