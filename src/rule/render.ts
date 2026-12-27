// 渲染型落点：目标格式要求 frontmatter 时，在真源正文前加固定头；内容变化由 apply 刷新
// frontmatter 型落点：保留目标已有的 YAML frontmatter（应用管理的字段），只替换规则正文
import { existsSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { normalizeRuleText } from "./source"

export function renderRuleContent(source: string, header?: string): string {
  const body = normalizeRuleText(source).trim()
  if (!header) return `${body}\n`
  return `${header.trim()}\n\n${body}\n`
}

export function readRenderedRule(target: string): string | null {
  return existsSync(target) ? normalizeRuleText(readTextFile(target)) : null
}

export function writeRenderedRule(target: string, content: string): void {
  mkdirSync(dirname(target), { recursive: true })
  writeFileAtomic(target, content)
}

// 规则正文归一形态：去首尾空白并保留一个结尾换行，作为 frontmatter 落点的比对与哈希基准
export function canonicalRuleBody(text: string): string {
  const body = normalizeRuleText(text).trim()
  return body ? `${body}\n` : ""
}

export interface FrontmatterParts {
  header: string
  body: string
}

// 分离 YAML frontmatter 与正文：仅认文件开头的 --- 块，其余原样作为正文
export function splitFrontmatter(text: string): FrontmatterParts {
  const normalized = normalizeRuleText(text)
  if (!normalized.startsWith("---\n")) return { header: "", body: normalized }
  const end = normalized.indexOf("\n---", 4)
  if (end === -1) return { header: "", body: normalized }
  const after = normalized.slice(end + 4)
  if (after !== "" && !after.startsWith("\n")) return { header: "", body: normalized }
  return { header: normalized.slice(0, end + 4), body: after.replace(/^\n+/, "") }
}

// 渲染 frontmatter 型规则：保留传入头（应用现有头或默认头），正文替换为最新真源
export function renderFrontmatterRule(source: string, header?: string): string {
  const body = canonicalRuleBody(source)
  const head = (header ?? "").trim()
  return head ? `${head}\n\n${body}` : body
}

// 读取 frontmatter 型规则：文件不存在返回 null，正文按归一行尾返回
export function readFrontmatterRule(target: string): FrontmatterParts | null {
  if (!existsSync(target)) return null
  const parts = splitFrontmatter(readTextFile(target))
  return { header: parts.header, body: normalizeRuleText(parts.body) }
}
