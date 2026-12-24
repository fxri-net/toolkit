// 表格紧凑形态工具：紧凑形态（单元格间单空格）即规范形态，格式化器填充出的列对齐与补长横线为偏离
// fenced code block 内的表格样例不动（示例须按原样保留）
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { isSeparatorRow, isTableRow, buildOutsideFenceMask, splitRow } from "./format"

// 单文件归一结果：changedLines 为发生改动的 1 基行号
export interface CompactResult {
  content: string
  changedLines: number[]
}

// 取行首缩进前缀（表格行可能带缩进，归一须保留）
function indentOf(line: string): string {
  return /^\s*/.exec(line)?.[0] ?? ""
}

// 分隔行单元格归一：横线按列宽填充属列对齐产物，压为 `---` 并保留对齐标记（:--- / ---: / :---:）
function compactSeparatorCell(cell: string): string {
  return cell.replace(/^(:?)-+(:?)$/, "$1---$2")
}

// 单行归一到紧凑形态：非表格行原样返回；表格行保留缩进前缀输出 `| a | b |`，分隔行另把横线压为 `---`、保留对齐标记
// 该形态即写入侧的稳定不动点：对已紧凑行再跑一次结果不变，故既可作归一目标也可作偏离判据
export function compactTableLine(line: string): string {
  if (!isTableRow(line)) return line
  const cells = splitRow(line)
  const body = isSeparatorRow(line) ? cells.map(compactSeparatorCell) : cells
  return `${indentOf(line)}| ${body.join(" | ")} |`
}

// 单文件归一：逐行扫表格行改写为紧凑形态，保留原行尾符（CRLF / LF）
export function compactMarkdown(content: string): CompactResult {
  const eol = content.includes("\r\n") ? "\r\n" : "\n"
  const lines = content.split(/\r?\n/)
  const mask = buildOutsideFenceMask(lines)
  const changedLines: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (!mask[i]) continue
    const line = lines[i] ?? ""
    const next = compactTableLine(line)
    if (next !== line) {
      lines[i] = next
      changedLines.push(i + 1)
    }
  }
  return { content: lines.join(eol), changedLines }
}

// 检出填充态表格行（1 基行号）：行内容与紧凑形态不等即视为被格式化器填充过
export function filledTableLines(content: string): number[] {
  const lines = content.split(/\r?\n/)
  const mask = buildOutsideFenceMask(lines)
  const hits: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (!mask[i]) continue
    const line = lines[i] ?? ""
    if (isTableRow(line) && compactTableLine(line) !== line) hits.push(i + 1)
  }
  return hits
}

// 递归收集目录下全部 .md（含各层子目录；排序保证报告与测试稳定）
// 目录不存在时返回空集：任务区缺失属常规容错场景（tasks check 默认容忍，--strict 才报错）
export function listMarkdownFiles(root: string): string[] {
  if (!existsSync(root)) return []
  const files: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && entry.name.endsWith(".md")) files.push(full)
    }
  }
  walk(root)
  return files.sort()
}

// 分册条文小节：`## C-<n>. 名称` 独占一行；start / end 为行下标（end 不含）
export interface VolumeSection {
  id: string
  start: number
  end: number
}

const VOLUME_HEADING_RE = /^##\s+(C-\d+)\.\s/

// 解析分册内条文小节：忽略 fenced code block 与前言；按出现顺序返回
export function volumeSections(content: string): VolumeSection[] {
  const lines = content.split(/\r?\n/)
  const mask = buildOutsideFenceMask(lines)
  const heads: Array<{ id: string; start: number }> = []
  for (let i = 0; i < lines.length; i += 1) {
    if (!mask[i]) continue
    const matched = VOLUME_HEADING_RE.exec(lines[i] ?? "")
    if (matched) heads.push({ id: matched[1] ?? "", start: i })
  }
  return heads.map((head, index) => ({ id: head.id, start: head.start, end: heads[index + 1]?.start ?? lines.length }))
}

// 分册条文顺序缺陷：相邻小节的 ID 数值未严格递增（如 C-88 在 C-26 之前）
export function volumeOrderIssues(content: string): Array<{ prev: string; next: string }> {
  const sections = volumeSections(content)
  const issues: Array<{ prev: string; next: string }> = []
  for (let i = 1; i < sections.length; i += 1) {
    const prev = sections[i - 1]
    const next = sections[i]
    if (!prev || !next) continue
    if (Number(prev.id.slice(2)) > Number(next.id.slice(2))) issues.push({ prev: prev.id, next: next.id })
  }
  return issues
}

// 分册条文按 ID 数值升序重排：只搬整节（标题 + 正文 + 尾随空行），保留前言与代码块；moved 为位置变化的标题原 1 基行号
export function sortVolumeSections(content: string): { content: string; moved: number[] } {
  const sections = volumeSections(content)
  if (sections.length <= 1 || volumeOrderIssues(content).length === 0) return { content, moved: [] }
  const lines = content.split(/\r?\n/)
  const eol = content.includes("\r\n") ? "\r\n" : "\n"
  const prefix = lines.slice(0, sections[0]?.start ?? 0)
  const sorted = [...sections].sort((a, b) => Number(a.id.slice(2)) - Number(b.id.slice(2)))
  const moved = sections.filter((section, index) => sorted[index]?.start !== section.start).map((section) => section.start + 1)
  const body = sorted.flatMap((section) => lines.slice(section.start, section.end))
  return { content: [...prefix, ...body].join(eol), moved }
}
