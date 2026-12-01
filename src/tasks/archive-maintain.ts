// 归档整理：合并记录渲染、按块物化与历史落位校验。
// 三个能力共用 `archive-block` 的解析与渲染，保证写出的块与归档命令同源，整理时无需手改文本。
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  isRecognizableCompleted,
  normalizeCompleted,
  parseArchiveBlocks,
  renderArchiveFile,
  type ArchiveBlockInfo,
} from "./archive-block"

// 合并记录入参：终态任务标题、被吸收任务标题与其结论（一一对应）
export interface MergeInput {
  target: string
  absorbed: string[]
  conclusions: string[]
}

// 合并记录渲染结果
export interface MergeResult {
  body: string
  // 本次新增的条目（已存在的条目不会重复追加）
  added: string[]
}

// 过程摘要小节标题；块内只允许这一节由工具渲染追加
const SUMMARY_HEADING = "## 过程摘要"
// 条目形态：`{结论}：{被吸收完整标题} → {终态完整标题}`
const SUMMARY_ENTRY_RE = /^\d+\.\s+(.+?)$/

// 把「N 次相邻整合」小节追加到块正文末尾；已存在的条目保持不变，只补新条目并重排编号与计数，
// 因此同一入参重复执行结果一致（幂等），不会写出重复条目
export function appendMergeSummary(body: string, input: MergeInput): MergeResult {
  if (input.absorbed.length !== input.conclusions.length) {
    throw new Error("--absorbed 与 --conclusion 必须一一对应，数量不一致")
  }
  const lines = body.replace(/\r\n/g, "\n").split("\n")
  const headingAt = lines.findIndex((l) => l.trim() === SUMMARY_HEADING)
  // 已有小节从标题行到块末（过程摘要固定为末节），标题前内容为正文主体
  const head = headingAt >= 0 ? lines.slice(0, headingAt) : lines
  const prevEntries = headingAt >= 0 ? extractEntries(lines.slice(headingAt + 1)) : []
  const entries = [...prevEntries]
  const added: string[] = []
  for (let i = 0; i < input.absorbed.length; i++) {
    const entry = `${input.conclusions[i]}：${input.absorbed[i]} → ${input.target}`
    if (!entries.includes(entry)) {
      entries.push(entry)
      added.push(entry)
    }
  }
  const main = trimTrailingBlank(head).join("\n")
  const block = [`${SUMMARY_HEADING}`, "", `本记录由 ${entries.length} 次相邻整合累积而成：`, ...entries.map((e, i) => `${i + 1}. ${e}`)]
  return { body: main ? `${main}\n\n${block.join("\n")}` : block.join("\n"), added }
}

// 提取现有条目（去掉编号，保持原有顺序），忽略计数行与空行
function extractEntries(lines: string[]): string[] {
  const entries: string[] = []
  for (const raw of lines) {
    const t = raw.trim()
    if (!t || t.startsWith("本记录由")) continue
    const m = SUMMARY_ENTRY_RE.exec(t)
    if (m?.[1]) entries.push(m[1].trim())
  }
  return entries
}

// 去掉行尾空行
function trimTrailingBlank(lines: string[]): string[] {
  let end = lines.length
  while (end > 0 && (lines[end - 1] ?? "").trim() === "") end--
  return lines.slice(0, end)
}

// 读取块正文里已有的合并条目（去掉编号），供幂等判断使用
export function summaryEntries(body: string): string[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n")
  const headingAt = lines.findIndex((l) => l.trim() === SUMMARY_HEADING)
  return headingAt >= 0 ? extractEntries(lines.slice(headingAt + 1)) : []
}

// 在给定归档文本上执行合并记录渲染，返回新文本与命中的块信息
export function mergeArchiveContent(
  content: string,
  input: MergeInput,
  dropAbsorbed = false,
): { text: string; target: ArchiveBlockInfo; added: string[]; dropped: string[] } {
  const { header, blocks } = parseArchiveBlocks(content)
  const target = blocks.find((b) => b.title === input.target)
  if (!target) throw new Error(`归档中找不到终态任务「${input.target}」`)
  // 被吸收块可能已在上一轮合并中被删除：只要条目已记录在案，就不再要求块还在
  const known = summaryEntries(target.body)
  const missing = input.absorbed.filter((title, i) => {
    const entry = `${input.conclusions[i]}：${title} → ${input.target}`
    return !blocks.some((b) => b.title === title) && !known.includes(entry)
  })
  if (missing.length > 0) throw new Error(`归档中找不到被吸收任务：${missing.join("、")}`)
  const merged = appendMergeSummary(target.body, input)
  target.body = merged.body
  const dropped = dropAbsorbed ? input.absorbed.filter((t) => blocks.some((b) => b.title === t)) : []
  const kept = blocks.filter((b) => !dropped.includes(b.title))
  return { text: renderArchiveFile(header, kept), target, added: merged.added, dropped }
}

// 物化入参：按标题点名，或按完成时间截止（二者取交集之外的并集不做，语义取「显式名单优先」）
export interface MaterializeInput {
  include?: string[]
  until?: string
}

// 按标题或截止时间物化归档文本：块序与格式由渲染器决定；名单里的标题缺失时报错，不静默产出半截文件；
// 完成时间不可识别的历史块一律保留（无法判断先后，丢弃会丢档）
export function materializeArchiveContent(
  content: string,
  input: MaterializeInput | string[],
): { text: string; missing: string[] } {
  const { header, blocks } = parseArchiveBlocks(content)
  const include = Array.isArray(input) ? input : (input.include ?? [])
  const until = Array.isArray(input) ? undefined : input.until
  const picked = include.length > 0
    ? blocks.filter((b) => include.includes(b.title))
    : blocks.filter((b) => {
        if (!isRecognizableCompleted(b.completed)) return true
        if (!until) return true
        return normalizeCompleted(b.completed) <= normalizeCompleted(until)
      })
  const missing = include.filter((t) => !picked.some((b) => b.title === t))
  return { text: renderArchiveFile(header, picked), missing }
}

// 历史落位问题
export interface ArchiveHistoryIssue {
  commit: string
  file: string
  message: string
}

// 归档块正文改动是否只是工具生成的合并记录追加
function isSummaryAppend(before: string, after: string): boolean {
  const b = before.replace(/\r\n/g, "\n").trim()
  const a = after.replace(/\r\n/g, "\n").trim()
  if (a === b) return true
  return a.startsWith(b) && a.slice(b.length).trimStart().startsWith(SUMMARY_HEADING)
}

// 取指定提交的归档文件内容；文件在该提交不存在时返回空串
function showFile(cwd: string, rev: string, file: string): string {
  try {
    return execFileSync("git", ["show", `${rev}:${file}`], { cwd, encoding: "utf8" })
  } catch {
    return ""
  }
}

// 按提交顺序校验归档落位：新增块连续置顶、块完成时间不晚于提交时间、
// 既有块正文只允许追加合并记录、不得删除块；任一不满足即记为问题
export function checkArchiveHistory(cwd: string, range: string, archiveDir = ".tasks/archive"): ArchiveHistoryIssue[] {
  const commits = execFileSync("git", ["rev-list", "--reverse", range], { cwd, encoding: "utf8" })
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
  const issues: ArchiveHistoryIssue[] = []
  for (const commit of commits) {
    const short = commit.slice(0, 8)
    // 提交时间取本机时区的「YYYY-MM-DD HH:mm」，与块内完成时间同一比较口径
    const when = execFileSync("git", ["show", "-s", "--format=%cd", "--date=format:%Y-%m-%d %H:%M", commit], {
      cwd,
      encoding: "utf8",
    }).trim()
    const changed = execFileSync("git", ["show", "--name-only", "--format=", commit, "--", archiveDir], { cwd, encoding: "utf8" })
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.endsWith(".md"))
    for (const file of changed) {
      const before = parseArchiveBlocks(showFile(cwd, `${commit}^`, file))
      const after = parseArchiveBlocks(showFile(cwd, commit, file))
      const oldTitles = new Set(before.blocks.map((b) => b.title))
      const newTitles = new Set(after.blocks.map((b) => b.title))
      const added = after.blocks.filter((b) => !oldTitles.has(b.title))
      const removed = before.blocks.filter((b) => !newTitles.has(b.title))
      // 新增块必须占据文件最前的连续位置：归档命令只会把本次任务 prepend 到最前
      for (let i = 0; i < added.length; i++) {
        if (after.blocks[i]?.title !== added[i]?.title) {
          issues.push({ commit: short, file, message: `新增块「${added[i]?.title}」未连续置顶：它被排在第 ${after.blocks.indexOf(added[i] as ArchiveBlockInfo) + 1} 块` })
        }
      }
      // 块完成时间不得晚于提交时间，否则等于把未来记录提前写进历史
      for (const b of added) {
        if (isRecognizableCompleted(b.completed) && normalizeCompleted(b.completed) > when) {
          issues.push({ commit: short, file, message: `新增块「${b.title}」完成时间 ${normalizeCompleted(b.completed)} 晚于提交时间 ${when}` })
        }
      }
      // 既有块只允许追加合并记录，正文其余改动视为手改
      for (const b of after.blocks) {
        const old = before.blocks.find((o) => o.title === b.title)
        if (!old) continue
        if (!isSummaryAppend(old.body, b.body)) {
          issues.push({ commit: short, file, message: `既有块「${b.title}」正文被改写：整理只允许追加合并记录` })
        }
      }
      // 删除块须由合并流程记录，单独删除视为丢档
      for (const b of removed) {
        issues.push({ commit: short, file, message: `块「${b.title}」被删除：删除须经 task archive merge --drop-absorbed 并留合并记录` })
      }
    }
  }
  return issues
}

// 读取归档文件文本
export function readArchiveFile(file: string): string {
  return readFileSync(file, "utf8")
}

// 归档文件路径：<任务目录>/archive/<YYYYMM>/<YYYYMMDD>.md
export function archiveFilePath(tasksDir: string, date: string): string {
  const ymd = date.replace(/-/g, "")
  return join(tasksDir, "archive", ymd.slice(0, 6), `${ymd}.md`)
}
