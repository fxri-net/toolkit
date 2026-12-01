// 文档可读性检查：正文段落单行 ≤120 字符、单句全角分号 ≤2 个（规范 C-43）、标题前后空行
// 只服务本仓库（不属产品能力）：用 node 直跑，由 scripts/verify.mjs 统一挂载
// 默认全量阻断；可选基线文件按文件记「允许行数」用于渐进收敛，--write-baseline 按当前实测重写
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { TOUCH_FILES, TOUCH_PREFIXES } from "./touch-surface.mjs"

export const MAX_CHARS = 120
export const MAX_SEMICOLONS = 2
// 页面体量（C-40）：正文行不计表格、代码块、标题与空行；字符数同样不计代码块（对齐等空白改动不占正文预算）；徽章 / 图片行不计
export const MAX_PROSE_LINES = 150
export const MAX_PAGE_CHARS = 12000
export const BASELINE_PATH = ["scripts", "docs-readability-baseline.json"]

// 检查面：与其它自检脚本共用同一份触达面清单
const TARGET_FILES = TOUCH_FILES
const TARGET_DIRS = TOUCH_PREFIXES.map((prefix) => prefix.replace(/\/$/, ""))
// 自动生成页豁免（C-40）：toolkit release mirror 产出的主页与按主版本分页的归档目录；
// 概念清单页的详情区由 concepts/catalog.json 生成，体量随概念数增长
const EXCLUDED = new Set(["docs/changelog.md", "docs/concepts.md"])
const EXCLUDED_PREFIXES = ["docs/changelog/"]

/** 递归收集 Markdown 页面，返回仓库根相对路径（正斜杠） */
export function collectMarkdown(root, dir) {
  const files = []
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) files.push(...collectMarkdown(root, rel))
    else if (entry.name.endsWith(".md") && !EXCLUDED.has(rel) && !EXCLUDED_PREFIXES.some((prefix) => rel.startsWith(prefix))) files.push(rel)
  }
  return files
}

// 逐行剥离列表标记、引用标记与警示符号后再计长，避免标记本身把正文挤过阈值
export function normalize(line) {
  return line
    .replace(/^\s*(?:>\s*)+/, "")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/, "")
    .replace(/^⚠️\s*/, "")
    .trim()
}

/** 扫描单页正文，返回违规行（行号 + 实际长度 + 分号数） */
export function scanContent(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
  const violations = []
  let inFence = false
  let inFrontmatter = lines[0]?.trim() === "---"
  lines.forEach((line, index) => {
    const trimmed = line.trim()
    // frontmatter 只出现在首部，遇到收尾分隔行即退出
    if (inFrontmatter) {
      if (index > 0 && trimmed === "---") inFrontmatter = false
      return
    }
    if (trimmed.startsWith("```")) {
      inFence = !inFence
      return
    }
    // 代码块、标题、表格行、HTML 注释不属正文段落；徽章 / 图片行是机器生成的标记，不按散文计长
    if (inFence || !trimmed || trimmed.startsWith("#") || trimmed.startsWith("|") || trimmed.startsWith("<!--")) return
    if (trimmed.startsWith("[![") || trimmed.startsWith("![")) return
    const content = normalize(trimmed)
    if (!content) return
    const length = [...content].length
    const semicolons = content.split("；").length - 1
    if (length > MAX_CHARS || semicolons > MAX_SEMICOLONS) {
      violations.push({ line: index + 1, length, semicolons })
    }
  })
  return violations
}

/** 标题空行检查：ATX 标题前后须有空行；跳过 frontmatter、代码块与 HTML 注释 */
export function scanHeadingSpacing(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
  const violations = []
  let inFence = false
  let inComment = false
  let inFrontmatter = lines[0]?.trim() === "---"
  let frontmatterEnd = -1
  lines.forEach((line, index) => {
    const trimmed = line.trim()
    if (inFrontmatter) {
      // frontmatter 只出现在首部，收尾分隔行本身不算标题的上文
      if (index > 0 && trimmed === "---") {
        inFrontmatter = false
        frontmatterEnd = index
      }
      return
    }
    if (trimmed.startsWith("```")) {
      inFence = !inFence
      return
    }
    if (inFence) return
    // HTML 注释块整体跳过，避免注释里的示例标题被误判
    if (inComment) {
      if (trimmed.includes("-->")) inComment = false
      return
    }
    if (trimmed.startsWith("<!--")) {
      if (!trimmed.includes("-->")) inComment = true
      return
    }
    if (!/^#{1,6}\s/.test(trimmed)) return
    const prev = index > 0 ? lines[index - 1].trim() : ""
    const next = index + 1 < lines.length ? lines[index + 1].trim() : ""
    // 首行标题与紧跟 frontmatter 收尾的标题不需要前置空行
    if (index > 0 && index !== frontmatterEnd + 1 && prev !== "") violations.push({ line: index + 1, kind: "before" })
    if (index + 1 < lines.length && next !== "") violations.push({ line: index + 1, kind: "after" })
  })
  return violations
}

/** 检查面内的全部页面（仓库根相对路径） */
export function targetPages(root) {
  const dirs = TARGET_DIRS.flatMap((dir) => (existsSync(join(root, dir)) ? collectMarkdown(root, dir) : []))
  return [...TARGET_FILES, ...dirs].filter((item) => existsSync(join(root, item)))
}

/** 扫描整个任务区，返回「文件 → 违规列表」映射 */
export function collectViolations(root) {
  const counted = new Map()
  for (const file of targetPages(root)) {
    const violations = scanContent(readFileSync(join(root, file), "utf8"))
    if (violations.length > 0) counted.set(file, violations)
  }
  return counted
}

/** 单页体量：正文行数（不计表格 / 代码块 / 标题 / 空行）与正文字符数（不计代码块） */
export function pageStats(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
  let inFence = false
  let prose = 0
  let chars = 0
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed.startsWith("```")) {
      inFence = !inFence
      continue
    }
    // 代码块内的字符不占正文预算：注释对齐等空白改动不应挤占可读性额度
    if (inFence) continue
    chars += [...line].length + 1
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("|")) continue
    if (trimmed.startsWith("[![") || trimmed.startsWith("![")) continue
    prose += 1
  }
  return { prose, chars }
}

/** 页面体量超限明细（不设基线，硬校验） */
export function pageFailures(root) {
  const failures = []
  for (const file of targetPages(root)) {
    const { prose, chars } = pageStats(readFileSync(join(root, file), "utf8"))
    if (prose > MAX_PROSE_LINES) failures.push(`${file} 正文 ${prose} 行（上限 ${MAX_PROSE_LINES}）`)
    if (chars > MAX_PAGE_CHARS) failures.push(`${file} ${chars} 字符（上限 ${MAX_PAGE_CHARS}）`)
  }
  return failures
}

/** 标题空行超限明细（不设基线，硬校验） */
export function headingFailures(root) {
  const failures = []
  for (const file of targetPages(root)) {
    for (const item of scanHeadingSpacing(readFileSync(join(root, file), "utf8"))) {
      failures.push(`${file}:${item.line} 标题${item.kind === "before" ? "前" : "后"}缺空行`)
    }
  }
  return failures
}

/** 按基线汇总判定：返回失败明细与可清理的基线键 */
export function evaluate(counted, baseline) {
  const failures = []
  for (const [file, violations] of counted) {
    const allowed = baseline[file] ?? 0
    if (violations.length <= allowed) continue
    for (const item of violations) {
      // 逐项标出各自阈值：长度与分号并排时，任何一项超限都能直接看出该改哪个
      failures.push(
        `${file}:${item.line} 长度 ${item.length}（上限 ${MAX_CHARS}）/ 分号 ${item.semicolons}（上限 ${MAX_SEMICOLONS}）` +
          `；该文件基线允许 ${allowed} 条、实际 ${violations.length} 条`,
      )
    }
  }
  const stale = Object.keys(baseline).filter((file) => !counted.has(file))
  return { failures, stale }
}

/** 执行检查：返回退出码，所有输出与写盘副作用集中在此 */
export function run({ root = process.cwd(), argv = process.argv } = {}) {
  const baselineFile = join(root, ...BASELINE_PATH)
  const counted = collectViolations(root)

  if (argv.includes("--write-baseline")) {
    const baseline = Object.fromEntries([...counted.entries()].map(([file, violations]) => [file, violations.length]))
    writeFileSync(baselineFile, `${JSON.stringify(baseline, null, 2)}\n`, "utf8")
    const total = [...counted.values()].reduce((sum, list) => sum + list.length, 0)
    console.log(`文档可读性基线已重写：${counted.size} 个文件共 ${total} 处超标`)
    return 0
  }

  // 基线缺省为全量阻断；已不存在的文件或未再超标的文件提示清理，避免基线长期虚高
  const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, "utf8")) : {}
  const { failures, stale } = evaluate(counted, baseline)
  const oversized = pageFailures(root)
  const headings = headingFailures(root)
  if (failures.length > 0 || oversized.length > 0 || headings.length > 0) {
    console.error("文档可读性检查：")
    for (const failure of failures) console.error(`【error】${failure}`)
    for (const failure of oversized) console.error(`【error】${failure}`)
    for (const failure of headings) console.error(`【error】${failure}`)
    return 1
  }
  if (stale.length > 0) console.log(`文档可读性基线可清理：${stale.join("、")}`)
  // 总行超过 300 只作拆分提醒：口径以正文行为准，超长页可能是代码 / 表格密集，不阻断
  for (const file of targetPages(root)) {
    const lines = readFileSync(join(root, file), "utf8").split("\n").length - 1
    if (lines > 300) console.warn(`[docs] 页面超过 300 行：${file}（${lines} 行）`)
  }
  const total = [...counted.values()].reduce((sum, list) => sum + list.length, 0)
  const sizeNote = `页面体量：正文 ≤${MAX_PROSE_LINES} 行、正文字符（不含代码块）≤${MAX_PAGE_CHARS}`
  console.log(
    existsSync(baselineFile)
      ? `文档可读性检查：正文单行 ≤${MAX_CHARS} 字符、分号 ≤${MAX_SEMICOLONS} 个、标题前后空行；${sizeNote}；存量 ${total} 处均在基线内（${relative(root, baselineFile)}）`
      : `文档可读性检查：正文单行 ≤${MAX_CHARS} 字符、分号 ≤${MAX_SEMICOLONS} 个、标题前后空行；${sizeNote}；全仓 ${total} 处超标`,
  )
  return 0
}

// 直接执行时才产生副作用；被测试导入时只暴露纯函数
const isDirectRun = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isDirectRun) process.exitCode = run()
