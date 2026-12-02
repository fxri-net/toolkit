// 文档标题形态检查：命令 / 配置标题统一「显示名（标识）」，括号只放标识或简短限定语
// 只服务本仓库（不属产品能力）：用 node 直跑，由 scripts/verify.mjs 统一挂载
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const TARGET_DIRS = ["docs/cli", "docs/config"]
// 裸标识、标识加冒号、标识加中文说明都是同一类不一致
const BARE_IDENT = /^[a-z][\w-]*(?:\s+--?[\w-]+)?$/
const IDENT_COLON = /^[a-z][\w-]*\s*[：:]/
const IDENT_WITH_CN = /^[a-z][\w-]*\s+[\u4e00-\u9fa5]/
// 括号内容本身是标识时放行（含 `status --path` 这类带选项的写法）
const IDENT_TOKEN = /^[a-z][\w.-]*(?:\s+--?[\w-]+)*$/
const PAREN = /（([^）]*)）/g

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

/** 检查标题文本，返回问题类型列表 */
export function headingProblems(text) {
  const problems = []
  if (BARE_IDENT.test(text) || IDENT_COLON.test(text) || IDENT_WITH_CN.test(text)) {
    problems.push("identifier-first")
  }
  for (const matched of text.matchAll(PAREN)) {
    const content = matched[1] ?? ""
    if (IDENT_TOKEN.test(content)) continue
    // 括号只放标识或短限定语；长说明或带分号即视为写成了说明
    if (content.includes("；") || content.includes(";") || [...content].length > 12) {
      problems.push("parenthetical-prose")
      break
    }
  }
  return problems
}

/** 扫描单页标题，返回违规项 */
export function scanText(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
  const violations = []
  let inFence = false
  let inFrontmatter = lines[0]?.trim() === "---"
  lines.forEach((line, index) => {
    const trimmed = line.trim()
    if (inFrontmatter) {
      if (index > 0 && trimmed === "---") inFrontmatter = false
      return
    }
    if (trimmed.startsWith("```")) {
      inFence = !inFence
      return
    }
    if (inFence) return
    const matched = /^#{2,4}\s+(.+)$/.exec(trimmed)
    if (!matched) return
    const title = (matched[1] ?? "").trim()
    for (const kind of headingProblems(title)) violations.push({ line: index + 1, title, kind })
  })
  return violations
}

/** 检查面内的全部页面 */
export function targetPages(root) {
  return TARGET_DIRS.flatMap((dir) => (existsSync(join(root, dir)) ? collectMarkdown(root, dir) : []))
}

/** 执行检查：有违规即报错并退出 1 */
export function run({ root = process.cwd() } = {}) {
  let total = 0
  const failures = []
  for (const file of targetPages(root)) {
    for (const item of scanText(readFileSync(join(root, file), "utf8"))) {
      total += 1
      const hint =
        item.kind === "identifier-first"
          ? "须写成「显示名（标识）」"
          : "括号写成了说明，改用「：」或移入正文"
      failures.push(`${file}:${item.line} 标题「${item.title}」${hint}`)
    }
  }
  if (total === 0) {
    console.log("文档标题形态检查：命令 / 配置标题均为「显示名（标识）」")
    return 0
  }
  console.error("文档标题形态检查：")
  for (const failure of failures) console.error(`【error】${failure}`)
  return 1
}

// 直接执行时才产生副作用；被测试导入时只暴露纯函数
const isDirectRun = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isDirectRun) process.exitCode = run()
