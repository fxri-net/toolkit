// 渲染型落点：目标格式要求 frontmatter 时，在真源正文前加固定头；内容变化由 apply 刷新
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
