// 发布说明载体：读取、校验与写入 CHANGELOG 版本块；默认落在项目缓存，清理失败也不会被提交
import { existsSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { getConfigSection } from "../config"
import { readTextFile } from "../read-text"
import { singletonPath } from "../runtime-artifacts"
import { writeFileAtomic } from "../write-atomic"
import {
  HIGHLIGHT_MAX,
  HIGHLIGHT_MIN,
  MIGRATION_WORDS,
  REPO_TITLES,
  findStyleBlockers,
  findStyleHints,
  latestBlock,
  lintReleaseSections,
  sectionsOf,
  type LintInput,
  type ReleaseCheckHint,
  type ReleaseCheckProblem,
} from "./synthesize"

// 发布说明载体的校验结果：problems 阻断，hints 只提示
export interface NotesCheckResult {
  problems: ReleaseCheckProblem[]
  hints: ReleaseCheckHint[]
  themeCount: number
}

// 载体路径：优先取 changelog.notesFile；未配置时落到项目缓存的 release-notes 单例
export function resolveNotesFile(root = process.cwd()): string {
  const configured = getConfigSection("changelog")?.notesFile
  if (typeof configured === "string" && configured.trim()) {
    return isAbsolute(configured) ? configured : join(root, configured)
  }
  return singletonPath(root, "release-notes")
}

// 校验载体结构：概述行、升级必读逐条迁移、亮点主题数上限与主题行格式
export function validateNotes(content: string, lint: LintInput = {}): NotesCheckResult {
  const problems: ReleaseCheckProblem[] = []
  const hints: ReleaseCheckHint[] = []
  const lines = content.replace(/\r\n/g, "\n").split("\n")
  const overview = lines.find((line) => line.startsWith("本次发布："))
  if (!overview) {
    problems.push({ kind: "载体结构不合规", detail: "缺少「本次发布：…」概述行" })
  } else {
    if (!overview.endsWith("。")) problems.push({ kind: "载体结构不合规", detail: "概述行须以句号结尾" })
    const text = overview.replace(/^本次发布：/, "")
    if (text.length > 80) problems.push({ kind: "载体结构不合规", detail: `概述行 ${text.length} 字，上限 80` })
  }

  const sections = sectionsOf(lines)
  for (const section of sections.filter((item) => /升级|重大|破坏性/.test(item.title))) {
    for (const item of section.lines.filter((line) => line.startsWith("- "))) {
      if (!MIGRATION_WORDS.some((word) => item.includes(word))) {
        problems.push({ kind: "载体结构不合规", detail: `破坏性条目缺迁移：${item}` })
      }
    }
  }

  const highlights = sections.find((section) => section.title.includes("本次亮点"))
  const themes = highlights?.lines.filter((line) => line.startsWith("- ")) ?? []
  if (themes.length > HIGHLIGHT_MAX) {
    problems.push({ kind: "载体结构不合规", detail: `亮点主题数 ${themes.length}，上限 ${HIGHLIGHT_MAX}` })
  }
  if (themes.length > 0 && themes.length < HIGHLIGHT_MIN) {
    hints.push({ kind: "亮点不足", detail: `亮点主题数 ${themes.length}，建议至少 ${HIGHLIGHT_MIN}` })
  }
  for (const theme of themes) {
    if (!/^.+：.+/.test(theme)) {
      problems.push({ kind: "载体结构不合规", detail: `主题行须为「能力名：说明」：${theme}` })
    }
  }
  const highlightLines = highlights?.lines ?? []
  problems.push(...findStyleBlockers(highlightLines))
  hints.push(...findStyleHints(highlightLines))
  const repoChanges = sections
    .filter((section) => REPO_TITLES.has(section.title))
    .flatMap((section) => section.lines)
  const breakingLines = sections.filter((item) => /升级|重大|破坏性/.test(item.title)).flatMap((item) => item.lines)
  // 与日志块校验共用同一规则实现：级别、行内豁免、分区角色与发布面归属只在这里判一次
  const linted = lintReleaseSections(
    { overview: overview ? [overview] : [], highlights: highlightLines, repo: repoChanges, breaking: breakingLines },
    lint,
  )
  problems.push(...linted.problems)
  hints.push(...linted.hints)
  return { problems, hints, themeCount: themes.length }
}

// 读取并校验载体；文件不存在返回 null（未使用载体）
export function checkNotesFile(file: string, lint: LintInput = {}): NotesCheckResult | null {
  if (!existsSync(file)) return null
  return validateNotes(readTextFile(file), lint)
}

// 读取首个版本标题之前的前言（标题与说明），供发版链路在 changesets 写入前后保留
export function readChangelogPreamble(file: string): string {
  const lines = readTextFile(file).replace(/\r\n/g, "\n").split("\n")
  const start = lines.findIndex((line) => /^## \d+\.\d+\.\d+/.test(line))
  if (start <= 0) return ""
  const prefix = lines.slice(0, start)
  while (prefix.length > 0 && prefix[prefix.length - 1] === "") prefix.pop()
  return prefix.join("\n")
}

// 恢复前言：写入方可能丢掉标题，按原文补回；已有不同前言时以原文为准
export function restoreChangelogPreamble(file: string, preamble: string): void {
  if (!preamble) return
  const text = readTextFile(file).replace(/\r\n/g, "\n")
  const lines = text.split("\n")
  const start = lines.findIndex((line) => /^## \d+\.\d+\.\d+/.test(line))
  const body = (start > 0 ? lines.slice(start) : lines).join("\n")
  writeFileAtomic(file, `${preamble}\n\n${body}`)
}

// 用载体内容替换最新版本块正文，保留前言、版本号与日期行
export function applyNotesToLatestBlock(file: string, content: string): void {
  const text = readTextFile(file).replace(/\r\n/g, "\n")
  const lines = text.split("\n")
  const start = lines.findIndex((line) => /^## \d+\.\d+\.\d+/.test(line))
  if (start < 0) return
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^## \d+\.\d+\.\d+/.test(line))
  const dateIndex = rest.findIndex((line) => line.startsWith("> "))
  const dateLine = dateIndex >= 0 && (end < 0 || dateIndex < end) ? rest[dateIndex] : null
  const body = content.replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "").split("\n")
  const prefix = lines.slice(0, start)
  while (prefix.length > 0 && prefix[prefix.length - 1] === "") prefix.pop()
  const head = [lines[start]!]
  if (dateLine) head.push("", dateLine)
  const tail = end >= 0 ? rest.slice(end) : []
  const next = [...prefix, ...(prefix.length > 0 ? [""] : []), ...head, "", ...body, ...(tail.length > 0 ? [""] : []), ...tail]
  writeFileAtomic(file, next.join("\n"))
}

// 无载体时按变更集生成最小风格 B 块：概述 + 至多 7 个主题，超出折叠为子项提示
export function buildAutoNotes(block: string[]): string {
  const items = block
    .filter((line) => line.startsWith("- "))
    .map((line) => line.replace(/^-\s*/, "").replace(/^(新增|修改|修复|优化|文档|清理|依赖|重大)[：:]\s*/, ""))
  const themes = items.slice(0, HIGHLIGHT_MAX)
  const lines = [`本次发布：本次发布包含 ${items.length} 项变更（未经综合）。`, "", "### ✨ 本次亮点", ""]
  for (const theme of themes) lines.push(`- ${theme}`)
  if (items.length > themes.length) lines.push(`  - 其余 ${items.length - themes.length} 项见变更集`)
  return lines.join("\n")
}

// 读取文件的最新版本块；供 release bump 的 --allow-auto 分支使用
export function latestBlockOf(file: string): string[] {
  return latestBlock(readTextFile(file))
}
