// 共享入口规则区块：在入口文件内维护 toolkit 规则区块，保留区块外用户内容
import { existsSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { readTextFile } from "../read-text"
import { upsertBlock } from "../workspace/shell"
import { writeFileAtomic } from "../write-atomic"
import { normalizeRuleText } from "./source"

export const RULE_BLOCK_START = "<!-- toolkit-rules:start -->"
export const RULE_BLOCK_END = "<!-- toolkit-rules:end -->"

export interface RuleBlockRange {
  start: number
  end: number
}

// 规则区块正文：起止标记与真源正文组成完整区块
export function ruleBlockContent(source: string): string {
  return [RULE_BLOCK_START, normalizeRuleText(source).trim(), RULE_BLOCK_END].join("\n")
}

function countOccurrences(text: string, marker: string): number {
  let count = 0
  let from = 0
  for (;;) {
    const at = text.indexOf(marker, from)
    if (at === -1) return count
    count += 1
    from = at + marker.length
  }
}

// 定位规则区块：无标记返回 null，单边或多组标记视为损坏
export function locateRuleBlock(text: string): RuleBlockRange | null {
  const starts = countOccurrences(text, RULE_BLOCK_START)
  const ends = countOccurrences(text, RULE_BLOCK_END)
  if (starts === 0 && ends === 0) return null
  if (starts !== 1 || ends !== 1) throw new Error("规则区块标记不成对，请先手工清理后再运行")
  const start = text.indexOf(RULE_BLOCK_START)
  const end = text.indexOf(RULE_BLOCK_END)
  if (end < start) throw new Error("规则区块标记顺序异常，请先手工清理后再运行")
  return { start, end: end + RULE_BLOCK_END.length }
}

// 从文本读取区块原文（归一行尾）；无区块返回 null
export function readRuleBlockFromText(text: string): string | null {
  const located = locateRuleBlock(text)
  return located ? normalizeRuleText(text.slice(located.start, located.end)) : null
}

// 读取区块原文（归一行尾）；文件不存在或无区块返回 null
export function readRuleBlock(file: string): string | null {
  if (!existsSync(file)) return null
  return readRuleBlockFromText(readTextFile(file))
}

// 写入或更新规则区块：保留区块外用户内容；返回动作与原文件文本
export function upsertRuleBlock(
  file: string,
  existingText: string,
  block: string,
): { action: "created" | "appended" | "updated" | "unchanged"; content: string } {
  const merged = upsertBlock(existingText, block, RULE_BLOCK_START, RULE_BLOCK_END, "append")
  if (merged.action !== "unchanged") {
    mkdirSync(dirname(file), { recursive: true })
    writeFileAtomic(file, merged.content)
  }
  return { action: merged.action === "prepended" ? "updated" : merged.action, content: merged.content }
}

// 移除规则区块：保留区块外用户内容与原文行尾；无区块时返回 removed=false
export function removeRuleBlockText(text: string): { content: string; removed: boolean } {
  const located = locateRuleBlock(text)
  if (!located) return { content: text, removed: false }
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const before = text.slice(0, located.start).replace(/\s+$/, "")
  const after = text.slice(located.end).replace(/^\s+/, "")
  const content = before && after ? `${before}${eol}${eol}${after}` : before || after
  const ended = text.endsWith(eol)
  return { content: content && ended && !content.endsWith(eol) ? `${content}${eol}` : content, removed: true }
}
