// 文档可读性检查：一段一行、渲染段 ≤300 字符、单句全角分号 ≤2 个（规范 C-43）、表格单元格 ≤120、页面只按字符计、中文排版无多余空格
// 只服务本仓库（不属产品能力）：用 node 直跑，由 scripts/verify.mjs 统一挂载
// 默认全量阻断；可选基线文件按文件记「允许行数」用于渐进收敛，--write-baseline 按当前实测重写
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { TOUCH_FILES, TOUCH_PREFIXES } from "./touch-surface.mjs"

export const MAX_SEMICOLONS = 2
// 渲染段上限：软换行在浏览器里会合并为一段，按逻辑段落而非源码行计
export const MAX_PARAGRAPH = 300
// 表格数据单元格上限：长文挤在单元格里会迫使读者横向长距离扫视，超过即下沉为列表或子节
export const MAX_TABLE_CELL = 120
// 页面体量只按正文渲染字符计；不再限制行数
// 超限先拆页或把细节下沉为子页，不得删除行为约束来凑额度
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

/** 表格分隔行：只由竖线、短横线、冒号与空白组成且含短横线 */
export function isTableSeparator(line) {
  return /^\|?[\s:|-]+\|?$/.test(line) && line.includes("-")
}

/** 表头行：紧随其后的下一行是分隔行 */
export function isTableHeader(lines, index) {
  const next = lines[index + 1]?.trim() ?? ""
  return next.startsWith("|") && isTableSeparator(next)
}

/** 按未转义的竖线切分表格行单元格，去掉首尾空白边线 */
export function splitCells(line) {
  const body = line.trim().replace(/^\|/, "").replace(/\|$/, "")
  const cells = []
  let current = ""
  for (let i = 0; i < body.length; i++) {
    // 转义竖线属于单元格内容，不切分
    if (body[i] === "\\" && body[i + 1] === "|") {
      current += "|"
      i += 1
      continue
    }
    if (body[i] === "|") {
      cells.push(current)
      current = ""
      continue
    }
    current += body[i]
  }
  cells.push(current)
  return cells
}

/** 逻辑段落扫描：软换行合并后再计段长与句内分号 */
export function scanParagraphs(lines) {
  const violations = []
  let inFence = false
  let inComment = false
  let inHtmlBlock = false
  let inFrontmatter = lines[0]?.trim() === "---"
  let current = null
  const flush = () => {
    if (!current) return
    // 一段一行：同一逻辑段出现多个源码行即违规，避免句中硬折行或一句一行
    if (current.parts.length > 1) {
      violations.push({ line: current.line, kind: "wrapped", lines: current.parts.length })
    }
    const text = current.parts.map(normalize).filter(Boolean).join(" ")
    const length = [...text].length
    if (length > MAX_PARAGRAPH) violations.push({ line: current.line, kind: "paragraph", length })
    const sentences = text.split(/[。！？!?]+/).filter((sentence) => sentence.trim())
    sentences.forEach((sentence, index) => {
      const semicolons = sentence.split("；").length - 1
      if (semicolons > MAX_SEMICOLONS) {
        violations.push({ line: current.line, kind: "sentence", sentence: index + 1, semicolons })
      }
    })
    current = null
  }
  lines.forEach((line, index) => {
    const trimmed = line.trim()
    // frontmatter 只出现在首部，收尾分隔行即退出
    if (inFrontmatter) {
      if (index > 0 && trimmed === "---") inFrontmatter = false
      flush()
      return
    }
    if (trimmed.startsWith("```")) {
      inFence = !inFence
      flush()
      return
    }
    if (inFence) return
    // script / style 块属代码，不参与正文段落判定
    if (inHtmlBlock) {
      if (/<\/(?:script|style)>/i.test(trimmed)) inHtmlBlock = false
      flush()
      return
    }
    if (/^<(?:script|style)\b/i.test(trimmed)) {
      flush()
      if (!/<\/(?:script|style)>/i.test(trimmed)) inHtmlBlock = true
      return
    }
    // HTML 注释块整体跳过，注释里的列表与缩进不参与段落判定
    if (inComment) {
      if (trimmed.includes("-->")) inComment = false
      flush()
      return
    }
    if (trimmed.startsWith("<!--")) {
      flush()
      if (!trimmed.includes("-->")) inComment = true
      return
    }
    // 标题、表格、徽章与空行都切断段落
    if (
      !trimmed ||
      trimmed.startsWith("#") ||
      trimmed.startsWith("|") ||
      trimmed.startsWith("[![") ||
      trimmed.startsWith("![")
    ) {
      flush()
      return
    }
    // 引用块里的元数据行（> 键：值）是骨架而非散文，各自成段、不参与段落计长
    if (/^>\s*[^\s：]{1,16}：/.test(trimmed)) {
      flush()
      return
    }
    // 列表项各自成段；其余正文行（含软换行续行）并入当前段
    if (/^([-*+]|\d+\.)\s+/.test(trimmed)) flush()
    if (!current) current = { line: index + 1, parts: [] }
    current.parts.push(trimmed)
  })
  flush()
  return violations
}

/** 扫描单页正文，返回违规项（源行超长、渲染段超长、逻辑句分号、表格单元格超长） */
export function scanContent(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
  const violations = []
  let inFence = false
  let inComment = false
  let inFrontmatter = lines[0]?.trim() === "---"
  for (let index = 0; index < lines.length; index++) {
    const trimmed = lines[index].trim()
    // frontmatter 只出现在首部，遇到收尾分隔行即退出
    if (inFrontmatter) {
      if (index > 0 && trimmed === "---") inFrontmatter = false
      continue
    }
    if (trimmed.startsWith("```")) {
      inFence = !inFence
      continue
    }
    // HTML 注释块整体跳过，注释里的表格与列表不参与正文检查
    if (inComment) {
      if (trimmed.includes("-->")) inComment = false
      continue
    }
    if (trimmed.startsWith("<!--")) {
      if (!trimmed.includes("-->")) inComment = true
      continue
    }
    // 代码块、标题不属正文段落；徽章 / 图片行是机器生成的标记，不按散文计长
    if (inFence || !trimmed || trimmed.startsWith("#")) continue
    if (trimmed.startsWith("[![") || trimmed.startsWith("![")) continue
    // 表格行不走整行计长：表头与分隔行豁免，数据行按单元格各自校验字符数
    if (trimmed.startsWith("|")) {
      if (isTableSeparator(trimmed) || isTableHeader(lines, index)) continue
      splitCells(trimmed).forEach((cell, cellIndex) => {
        const length = [...cell.trim()].length
        if (length > MAX_TABLE_CELL) violations.push({ line: index + 1, kind: "cell", column: cellIndex + 1, length })
      })
    }
  }
  violations.push(...scanParagraphs(lines))
  return violations
}

/** 标题空行检查：ATX 标题前后须有空行；跳过 frontmatter、代码块与 HTML 注释 */
export function scanHeadingSpacing(text) {  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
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

// 中文排版标点：句读与收尾括号两侧都不留空格；起始括号只查其后（仓内统一在括号前留一个空格）
const SPACING_CLOSE = "，。；：！？、）】》"
const SPACING_OPEN = "（【《"
const SPACING_RULES = [
  { kind: "汉字之间", re: new RegExp(`[\\u4e00-\\u9fa5] +[\\u4e00-\\u9fa5]`) },
  { kind: "汉字与标点之间", re: new RegExp(`[\\u4e00-\\u9fa5] +[${SPACING_CLOSE}]`) },
  { kind: "标点与汉字之间", re: new RegExp(`[${SPACING_CLOSE}${SPACING_OPEN}] +[\\u4e00-\\u9fa5]`) },
  { kind: "标点前空格", re: new RegExp(` +[${SPACING_CLOSE}]`) },
]
// 控制字符占位符：用 fromCharCode 生成，避免源码里出现控制字符字面量
const CODE_MARK = String.fromCharCode(1)
const URL_MARK = String.fromCharCode(3)
// 缺空格：汉字与链接、行内代码、西文 / 数字、裸网址之间必须留一个空格
const MISSING_RULES = [
  { kind: "汉字紧贴链接", re: /[\u4e00-\u9fa5]\[/ },
  { kind: "链接后紧贴汉字", re: /][\u4e00-\u9fa5]/ },
  { kind: "汉字紧贴行内代码", re: new RegExp(`[\\u4e00-\\u9fa5]${CODE_MARK}`) },
  { kind: "行内代码后紧贴汉字", re: new RegExp(`${CODE_MARK}[\\u4e00-\\u9fa5]`) },
  { kind: "汉字紧贴西文", re: /[\u4e00-\u9fa5][A-Za-z0-9]/ },
  { kind: "西文紧贴汉字", re: /[A-Za-z0-9][\u4e00-\u9fa5]/ },
  { kind: "汉字紧贴网址", re: new RegExp(`[\\u4e00-\\u9fa5]${URL_MARK}`) },
  { kind: "网址后紧贴汉字", re: new RegExp(`${URL_MARK}[\\u4e00-\\u9fa5]`) },
]

/** 去掉等长反引号包裹的行内代码内容，避免代码内的标点与空格被误判 */
export function stripCodeSpans(line) {
  let out = ""
  let index = 0
  while (index < line.length) {
    if (line[index] !== "`") {
      out += line[index]
      index += 1
      continue
    }
    let open = 0
    while (line[index + open] === "`") open += 1
    let cursor = index + open
    let close = -1
    while (cursor < line.length) {
      if (line[cursor] !== "`") {
        cursor += 1
        continue
      }
      let run = 0
      while (line[cursor + run] === "`") run += 1
      if (run === open) {
        close = cursor + run
        break
      }
      cursor += run
    }
    // 未闭合的行内代码按普通文本处理，只去掉开标记
    if (close < 0) {
      out += line.slice(index + open)
      break
    }
    out += "\u0001"
    index = close
  }
  return out
}

/** 去掉不参与排版判定的标记：行内代码内容、链接目标、裸 URL、HTML 标签、复选框、脚注与强调标记 */
export function normalizeInline(line) {
  return stripCodeSpans(line)
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/https?:\/\/\S+/g, "\u0003")
    .replace(/<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/g, "")
    .replace(/\[[ xX]\]/g, "\u0006")
    .replace(/\[\^[^\]]*\]/g, "\u0007")
    .replace(/(\*\*|__|~~|\*|_)/g, "")
}

/** 中文排版空格扫描：只报「不该有」的空格，缺空格补位由规范约束、不在此强制 */
export function scanSpacing(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
  const violations = []
  let inFence = false
  let inComment = false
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
    if (inComment) {
      if (trimmed.includes("-->")) inComment = false
      return
    }
    if (trimmed.startsWith("<!--")) {
      if (!trimmed.includes("-->")) inComment = true
      return
    }
    if (!trimmed || trimmed.startsWith("[![") || trimmed.startsWith("![")) return
    if (trimmed.startsWith("|") && (isTableSeparator(trimmed) || isTableHeader(lines, index))) return
    // 表格去掉内边距与对齐空格后逐格检查；其余行剥离引用 / 列表 / 警示前缀
    const prepared = trimmed.startsWith("|")
      ? splitCells(trimmed).map((cell) => cell.trim()).join("\u0000")
      : normalize(trimmed)
    const text = normalizeInline(prepared)
    if (!text) return
    const kinds = new Set()
    for (const rule of SPACING_RULES) {
      if (rule.re.test(text)) kinds.add(`多余空格（${rule.kind}）`)
    }
    for (const rule of MISSING_RULES) {
      if (rule.re.test(text)) kinds.add(`缺少空格（${rule.kind}）`)
    }
    for (const kind of kinds) violations.push({ line: index + 1, kind })
  })
  return violations
}

/** 中文排版空格超限明细（不设基线，硬校验；templates 随包分发，一并纳入） */
export function spacingFailures(root) {
  const failures = []
  const pages = [...targetPages(root)]
  if (existsSync(join(root, "templates"))) pages.push(...collectMarkdown(root, "templates"))
  for (const file of new Set(pages)) {
    if (!existsSync(join(root, file))) continue
    for (const item of scanSpacing(readFileSync(join(root, file), "utf8"))) {
      failures.push(`${file}:${item.line} ${item.kind}`)
    }
  }
  return failures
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

/** 单页体量：逻辑正文段数（软换行合并后计段）与正文字符数（不计代码块与 frontmatter） */
export function pageStats(text) {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n")
  let inFence = false
  let inComment = false
  let inFrontmatter = lines[0]?.trim() === "---"
  let prose = 0
  let chars = 0
  let current = ""
  const flush = () => {
    if (!current) return
    chars += [...current].length + 1
    prose += 1
    current = ""
  }
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.trim()
    // frontmatter 不是读者可见正文，整体不计
    if (inFrontmatter) {
      if (index > 0 && trimmed === "---") inFrontmatter = false
      continue
    }
    if (trimmed.startsWith("```")) {
      inFence = !inFence
      flush()
      continue
    }
    // 代码块与 HTML 注释不占正文预算
    if (inFence) continue
    if (inComment) {
      if (trimmed.includes("-->")) inComment = false
      continue
    }
    if (trimmed.startsWith("<!--")) {
      if (!trimmed.includes("-->")) inComment = true
      continue
    }
    if (!trimmed) {
      flush()
      continue
    }
    // 标题、表格与徽章不算正文段，但字符仍计入渲染体量
    if (
      trimmed.startsWith("#") ||
      trimmed.startsWith("|") ||
      trimmed.startsWith("[![") ||
      trimmed.startsWith("![")
    ) {
      flush()
      chars += [...line].length + 1
      continue
    }
    // 列表项各自成段；软换行续行并入当前段，避免折行虚增段数
    if (/^([-*+]|\d+\.)\s+/.test(trimmed)) flush()
    current = current ? `${current} ${trimmed}` : trimmed
  }
  flush()
  return { prose, chars }
}

/** 页面体量超限明细（不设基线，硬校验） */
export function pageFailures(root) {
  const failures = []
  for (const file of targetPages(root)) {
    const { chars } = pageStats(readFileSync(join(root, file), "utf8"))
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
      const baselineNote = `；该文件基线允许 ${allowed} 条、实际 ${violations.length} 条`
      if (item.kind === "cell") {
        failures.push(`${file}:${item.line} 第 ${item.column} 列单元格 ${item.length} 字符（上限 ${MAX_TABLE_CELL}）${baselineNote}`)
        continue
      }
      if (item.kind === "paragraph") {
        failures.push(`${file}:${item.line} 段落 ${item.length} 字符（上限 ${MAX_PARAGRAPH}）${baselineNote}`)
        continue
      }
      if (item.kind === "sentence") {
        failures.push(`${file}:${item.line} 第 ${item.sentence} 句分号 ${item.semicolons}（上限 ${MAX_SEMICOLONS}）${baselineNote}`)
        continue
      }
      if (item.kind === "wrapped") {
        failures.push(`${file}:${item.line} 同一段占 ${item.lines} 个源码行（要求一段一行）${baselineNote}`)
        continue
      }
      failures.push(`${file}:${item.line} ${item.kind} 违规${baselineNote}`)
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
  const spacing = spacingFailures(root)
  if (failures.length > 0 || oversized.length > 0 || headings.length > 0 || spacing.length > 0) {
    console.error("文档可读性检查：")
    for (const failure of failures) console.error(`【error】${failure}`)
    for (const failure of oversized) console.error(`【error】${failure}`)
    for (const failure of headings) console.error(`【error】${failure}`)
    for (const failure of spacing) console.error(`【error】${failure}`)
    return 1
  }
  if (stale.length > 0) console.log(`文档可读性基线可清理：${stale.join("、")}`)
  // 页面体量只按字符判定，不再统计或限制行数
  const total = [...counted.values()].reduce((sum, list) => sum + list.length, 0)
  const sizeNote = `页面正文字符（不含代码块）≤${MAX_PAGE_CHARS}`
  const baseNote = `一段一行、渲染段 ≤${MAX_PARAGRAPH} 字符、逻辑句分号 ≤${MAX_SEMICOLONS} 个、表格单元格 ≤${MAX_TABLE_CELL} 字符、标题前后空行、中文排版无多余空格`
  console.log(
    existsSync(baselineFile)
      ? `文档可读性检查：${baseNote}；${sizeNote}；存量 ${total} 处均在基线内（${relative(root, baselineFile)}）`
      : `文档可读性检查：${baseNote}；${sizeNote}；全仓 ${total} 处超标`,
  )
  return 0
}

// 直接执行时才产生副作用；被测试导入时只暴露纯函数
const isDirectRun = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isDirectRun) process.exitCode = run()
