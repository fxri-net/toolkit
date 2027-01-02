// 归档整理：合并记录渲染、按块物化与历史落位校验。
// 三个能力共用 `archive-block` 的解析与渲染，保证写出的块与归档命令同源，整理时无需手改文本。
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  REVISION_LINE_RE,
  blockIdentity,
  isRecognizableCompleted,
  normalizeBlockBody,
  normalizeCompleted,
  parseArchiveBlocks,
  renderArchiveFile,
  type ArchiveBlockInfo,
} from "./archive-block"
import { DEFAULT_TASK_DIR } from "./defaults"

const DEFAULT_ARCHIVE_DIR = `${DEFAULT_TASK_DIR}/archive`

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
// 完成时间与提交时间允许的时钟漂移（秒）：秒级取值仍可能有对齐误差，10 分钟内的偏差不判为未来记录
const COMPLETED_SKEW_SECONDS = 600
// 条目形态：`{结论}：{被吸收完整标题} → {终态完整标题}`
const SUMMARY_ENTRY_RE = /^\d+\.\s+(.+?)$/

// 定宽完成时间 → 秒数，用于容差比较；不可识别返回 null
function completedSeconds(value: string): number | null {
  const matched = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value)
  if (!matched) return null
  // 墙上时间按本地时区解析，与 nowSeconds 同口径；按 UTC 解析会让东八区近期完成时间恒多 8 小时
  return new Date(
    Number(matched[1]),
    Number(matched[2]) - 1,
    Number(matched[3]),
    Number(matched[4]),
    Number(matched[5]),
    Number(matched[6]),
  ).getTime() / 1000
}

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

// 块是否带过程摘要：带摘要即视为整理后的终态块，允许按最终产物重写正文
function hasMergeSummary(body: string): boolean {
  return body.replace(/\r\n/g, "\n").split("\n").some((line) => line.trim() === SUMMARY_HEADING)
}

// 汇总保留块过程摘要里记录的条目文本，供判定被删块是否留有合并记录
function mergeRecordText(blocks: { body: string }[]): string {
  return blocks
    .filter((block) => hasMergeSummary(block.body))
    .map((block) => summaryEntries(block.body).join("\n"))
    .join("\n")
}

// 按标题唯一定位归档块：同名多块（不同计划共存）时无法判定点名对象，明确报错
function uniqueBlockByTitle(blocks: ArchiveBlockInfo[], title: string): ArchiveBlockInfo | undefined {
  const hits = blocks.filter((b) => b.title === title)
  if (hits.length > 1) {
    throw new Error(`归档中存在 ${hits.length} 个同名块「${title}」：同名块按计划标识共存，整理命令无法按标题点名；请先区分标题后重试`)
  }
  return hits[0]
}

// 在给定归档文本上执行合并记录渲染，返回新文本与命中的块信息
export function mergeArchiveContent(
  content: string,
  input: MergeInput,
  dropAbsorbed = false,
): { text: string; target: ArchiveBlockInfo; added: string[]; dropped: string[] } {
  const { header, blocks } = parseArchiveBlocks(content)
  const target = uniqueBlockByTitle(blocks, input.target)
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

// 整理候选：多块提交（跨任务混批）或未提交的归档块
export interface ArchiveHistoryCandidate {
  commit: string | null
  file: string
  kind: "multi-block" | "pending"
  blocks: string[]
}

// 本机绝对路径归一：只把 toolkit 安装路径统一成占位，便于历史比较忽略路径迁移
function normalizeLocalPaths(text: string): string {
  return text
    .replace(/[A-Za-z]:\\[^\s`]*?\\toolkit\\[^\s`]*/g, (match) =>
      match.replace(/\\/g, "/").replace(/^[A-Za-z]:\/.*?\/toolkit\//, "<本机>/…/toolkit/"),
    )
    .replace(/[A-Za-z]:\/[^\s`]*?\/toolkit\//g, "<本机>/…/toolkit/")
    .replace(/\/(?:Users|home)\/[^\s`]*?\/toolkit\//g, "<本机>/…/toolkit/")
}

// 历史比较时忽略受控元数据迁移：开工凭据 → 用户原话 + 意图判定、完成时间补秒；
// 只处理引用行，正文里出现同名字样仍按正文比较
function normalizeHistoryMetadata(body: string): string {
  const lines = normalizeLocalPaths(body.replace(/\r\n/g, "\n")).split("\n")
  const out: string[] = []
  for (const line of lines) {
    if (!line.trimStart().startsWith(">")) {
      out.push(line)
      continue
    }
    if (/^\s*>\s*(开工凭据|用户原话|意图判定|执行意图)[:：]/.test(line)) continue
    const normalized = line
      .replace(/　?开工凭据：[^　\n]*(?:，意图判定[^　\n]*)?/g, "")
      .replace(/(完成时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2})(?::\d{2})?/g, "$1:00")
      .replace(/　{2,}/g, "　")
      .replace(/^(\s*>\s*)　/, "$1")
      .replace(/　$/, "")
    if (normalized.trim() === ">") continue
    out.push(normalized)
  }
  return out.join("\n").trim()
}

// 登记行：文件 / 文档触达属任务事实记录，允许在归档块内直接更正（终态写实），比较正文时剔除
const REGISTRATION_LINE_RE = /^-\s*(?:文件|文档触达)：/

// 剔除登记行后的正文：仅登记行不同视为事实更正，不算正文改写
function withoutRegistrationLines(body: string): string {
  return body
    .split("\n")
    .filter((line) => !REGISTRATION_LINE_RE.test(line.trim()))
    .join("\n")
    .trim()
}

// 归档块正文改动是否只是工具生成的合并记录追加或登记行更正；
// 比较前按渲染规则归一，纯格式调整（标题后补空行等）与受控元数据迁移不算正文改写
function isSummaryAppend(before: string, after: string, title?: string): boolean {
  const b = normalizeHistoryMetadata(normalizeBlockBody(before, title))
  const a = normalizeHistoryMetadata(normalizeBlockBody(after, title))
  if (a === b) return true
  if (withoutRegistrationLines(a) === withoutRegistrationLines(b)) return true
  if (!a.startsWith(b)) return false
  const rest = a.slice(b.length).trimStart()
  return rest.startsWith(SUMMARY_HEADING) || REVISION_LINE_RE.test(rest)
}

// 取指定提交的归档文件内容；文件在该提交不存在时返回空串
function showFile(cwd: string, rev: string, file: string): string {
  try {
    // 新建文件在父提交中不存在时 git 会往 stderr 写 fatal；这里按空基线处理并静默
    return execFileSync("git", ["show", `${rev}:${file}`], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  } catch {
    return ""
  }
}

// 单提交内归档变化：块集合与提交时间，供落位校验与整理候选共用
interface CommitArchiveDelta {
  commit: string
  when: string
  file: string
  before: ArchiveBlockInfo[]
  after: ArchiveBlockInfo[]
  added: ArchiveBlockInfo[]
  removed: ArchiveBlockInfo[]
}

// 批量读取 git 对象内容：缺失或不可读时按空串处理，与逐次 git show 的容错口径一致
function readBlobBatch(cwd: string, specs: string[]): Map<string, string> {
  const contents = new Map<string, string>()
  if (specs.length === 0) return contents
  const output = execFileSync("git", ["cat-file", "--batch"], {
    cwd,
    input: `${specs.join("\n")}\n`,
    maxBuffer: 64 * 1024 * 1024,
  })
  let offset = 0
  for (const spec of specs) {
    const newline = output.indexOf(0x0a, offset)
    if (newline < 0) {
      contents.set(spec, "")
      continue
    }
    const header = output.subarray(offset, newline).toString("utf8")
    const matched = /^\S+ \S+ (\d+)$/.exec(header)
    if (!matched) {
      // 缺少对象时 cat-file 输出 `<spec> missing`，后续无内容段
      contents.set(spec, "")
      offset = newline + 1
      continue
    }
    const size = Number(matched[1])
    const start = newline + 1
    contents.set(spec, output.subarray(start, start + size).toString("utf8"))
    offset = start + size + 1
  }
  return contents
}

// 按提交顺序收集归档文件的块变化，提交时间取本机时区的「YYYY-MM-DD HH:mm:ss」
function collectCommitDeltas(cwd: string, range: string, archiveDir: string): CommitArchiveDelta[] {
  // 单次 git log 同时取提交哈希、提交时间与改动文件，替代逐提交多次 git show
  const log = execFileSync(
    "git",
    ["log", "--reverse", "--root", "--format=%H%x09%cd", "--date=format:%Y-%m-%d %H:%M:%S", "--name-only", range, "--", archiveDir],
    { cwd, encoding: "utf8" },
  )
  const commits: { commit: string; when: string; files: string[] }[] = []
  for (const raw of log.split("\n")) {
    const header = /^([0-9a-f]{40,})\t(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})$/.exec(raw)
    if (header) {
      commits.push({ commit: header[1]!, when: header[2]!, files: [] })
      continue
    }
    const file = raw.trim()
    const current = commits.at(-1)
    if (current && file.endsWith(".md") && !current.files.includes(file)) current.files.push(file)
  }
  const specs: string[] = []
  for (const item of commits) {
    for (const file of item.files) specs.push(`${item.commit}^:${file}`, `${item.commit}:${file}`)
  }
  const blobs = readBlobBatch(cwd, specs)
  const deltas: CommitArchiveDelta[] = []
  for (const item of commits) {
    for (const file of item.files) {
      const before = parseArchiveBlocks(blobs.get(`${item.commit}^:${file}`) ?? "").blocks
      const after = parseArchiveBlocks(blobs.get(`${item.commit}:${file}`) ?? "").blocks
      const oldIds = new Set(before.map((b) => blockIdentity(b)))
      const newIds = new Set(after.map((b) => blockIdentity(b)))
      deltas.push({
        commit: item.commit,
        when: item.when,
        file,
        before,
        after,
        added: after.filter((b) => !oldIds.has(blockIdentity(b))),
        removed: before.filter((b) => !newIds.has(blockIdentity(b))),
      })
    }
  }
  return deltas
}

// 按提交顺序校验归档落位：新增块连续置顶、块完成时间不晚于提交时间、
// 既有块正文只允许追加合并记录、不得删除块；任一不满足即记为问题
export function checkArchiveHistory(cwd: string, range: string, archiveDir = DEFAULT_ARCHIVE_DIR): ArchiveHistoryIssue[] {
  const issues: ArchiveHistoryIssue[] = []
  for (const delta of collectCommitDeltas(cwd, range, archiveDir)) {
    const short = delta.commit.slice(0, 8)
    const { file, before, after, added } = delta
    // 新增块须占据最前的连续位置；同一分钟完成的多块可互换（块按完成时间降序，等值无先后语义）
    const addedIds = new Set(added.map((b) => blockIdentity(b)))
    after.forEach((block, index) => {
      if (!addedIds.has(blockIdentity(block))) return
      const self = completedSeconds(normalizeCompleted(block.completed))
      const blocked = after.slice(0, index).some((prev) => {
        if (addedIds.has(blockIdentity(prev))) return false
        const older = completedSeconds(normalizeCompleted(prev.completed))
        return self === null || older === null || older < self
      })
      if (blocked) {
        issues.push({ commit: short, file, message: `新增块「${block.title}」未连续置顶：它被排在第 ${index + 1} 块` })
      }
    })
    // 块完成时间不得晚于提交时间（容忍分钟粒度与时钟漂移），否则等于把未来记录提前写进历史
    for (const b of added) {
      if (!isRecognizableCompleted(b.completed)) continue
      const completed = completedSeconds(normalizeCompleted(b.completed))
      const committed = completedSeconds(delta.when)
      if (completed !== null && committed !== null && completed > committed + COMPLETED_SKEW_SECONDS) {
        issues.push({ commit: short, file, message: `新增块「${b.title}」完成时间 ${normalizeCompleted(b.completed)} 晚于提交时间 ${delta.when}` })
      }
    }
    // 既有块只允许追加合并记录或更正登记行，正文其余改动视为手改；带过程摘要的终态块可按最终产物重写
    const records = mergeRecordText(after)
    for (const b of after) {
      const old = before.find((o) => blockIdentity(o) === blockIdentity(b))
      if (!old) continue
      if (hasMergeSummary(b.body)) continue
      if (!isSummaryAppend(old.body, b.body, b.title)) {
        issues.push({ commit: short, file, message: `既有块「${b.title}」正文被改写：整理只允许追加合并记录或更正登记行` })
      }
    }
    // 删除块须留合并记录：被删标题须出现在保留块的过程摘要里
    for (const b of delta.removed) {
      if (records.includes(b.title)) continue
      issues.push({ commit: short, file, message: `块「${b.title}」被删除：删除须经 task archive merge --drop-absorbed 并留合并记录` })
    }
  }
  return issues
}

// 工作区里存在未提交改动的归档文件（含暂存与未暂存）；相对 HEAD 即「本地待提交面」
function changedArchiveFiles(cwd: string, archiveDir: string): string[] {
  const status = execFileSync("git", ["status", "--porcelain=v1", "-z", "--", archiveDir], { cwd, encoding: "utf8" })
  const entries = status.split("\0").filter(Boolean)
  const files: string[] = []
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] as string
    const code = entry.slice(0, 2)
    // 重命名 / 复制在 -z 下紧跟原路径，跳过旧路径
    if (code.startsWith("R") || code.startsWith("C")) {
      i++
      continue
    }
    const file = entry.slice(3)
    if (file.endsWith(".md") && !files.includes(file)) files.push(file)
  }
  return files
}

// 本地工作区落位校验：只检查相对 HEAD 未提交的归档变化，不重放历史提交。
// 判据与历史审计一致：新增块须在文件前部连续、完成时间不晚于当前、既有块只追加合并 / 修订记录、不得删块。
export function checkWorkingTreeArchive(
  cwd: string,
  archiveDir = DEFAULT_ARCHIVE_DIR,
  nowSeconds = Math.floor(Date.now() / 1000),
): ArchiveHistoryIssue[] {
  const issues: ArchiveHistoryIssue[] = []
  for (const file of changedArchiveFiles(cwd, archiveDir)) {
    const before = parseArchiveBlocks(showFile(cwd, "HEAD", file)).blocks
    let current = ""
    try {
      current = readFileSync(join(cwd, file), "utf8")
    } catch {
      issues.push({ commit: "working", file, message: "归档文件被删除：恢复后再提交" })
      continue
    }
    const after = parseArchiveBlocks(current).blocks
    const oldIds = new Set(before.map((b) => blockIdentity(b)))
    const addedIds = new Set(after.filter((b) => !oldIds.has(blockIdentity(b))).map((b) => blockIdentity(b)))

    // 新增块须占据文件前部的连续位置（同一分钟等值可互换）
    after.forEach((block, index) => {
      if (!addedIds.has(blockIdentity(block))) return
      const self = completedSeconds(normalizeCompleted(block.completed))
      const blocked = after.slice(0, index).some((prev) => {
        if (addedIds.has(blockIdentity(prev))) return false
        const older = completedSeconds(normalizeCompleted(prev.completed))
        return self === null || older === null || older < self
      })
      if (blocked) issues.push({ commit: "working", file, message: `新增块「${block.title}」未连续置顶：它被排在第 ${index + 1} 块` })
    })

    // 完成时间不得晚于当前系统时间（容忍分钟粒度与时钟漂移）
    for (const b of after) {
      if (!addedIds.has(blockIdentity(b)) || !isRecognizableCompleted(b.completed)) continue
      const completed = completedSeconds(normalizeCompleted(b.completed))
      if (completed !== null && completed > nowSeconds + COMPLETED_SKEW_SECONDS) {
        issues.push({ commit: "working", file, message: `新增块「${b.title}」完成时间 ${normalizeCompleted(b.completed)} 晚于当前时间` })
      }
    }

    // 既有块只允许追加合并记录或更正登记行，正文其余改动视为手改；带过程摘要的终态块可按最终产物重写
    const records = mergeRecordText(after)
    for (const b of after) {
      const old = before.find((o) => blockIdentity(o) === blockIdentity(b))
      if (old && !hasMergeSummary(b.body) && !isSummaryAppend(old.body, b.body, b.title)) {
        issues.push({ commit: "working", file, message: `既有块「${b.title}」正文被改写：整理只允许追加合并记录或更正登记行` })
      }
    }

    // 删除块须留合并记录：被删标题须出现在保留块的过程摘要里
    const newIds = new Set(after.map((b) => blockIdentity(b)))
    for (const b of before) {
      if (!newIds.has(blockIdentity(b)) && !records.includes(b.title)) {
        issues.push({ commit: "working", file, message: `块「${b.title}」被删除：删除须经 task archive merge --drop-absorbed 并留合并记录` })
      }
    }
  }
  return issues
}

// 本地修复：仅对存在未提交改动的归档文件按完成时间降序重排（不改正文、不去重），返回重排过的文件。
export function fixWorkingTreeArchiveOrder(cwd: string, archiveDir = DEFAULT_ARCHIVE_DIR): string[] {
  const fixed: string[] = []
  for (const file of changedArchiveFiles(cwd, archiveDir)) {
    let content: string
    try {
      content = readFileSync(join(cwd, file), "utf8")
    } catch {
      continue
    }
    const { header, blocks } = parseArchiveBlocks(content)
    const dated = blocks.filter((b) => isRecognizableCompleted(b.completed))
    const undated = blocks.filter((b) => !isRecognizableCompleted(b.completed))
    const sorted = [...dated].sort((a, b) => normalizeCompleted(b.completed).localeCompare(normalizeCompleted(a.completed)))
    if (JSON.stringify(sorted.map((b) => b.title)) === JSON.stringify(dated.map((b) => b.title))) continue
    const eol = content.includes("\r\n") ? "\r\n" : "\n"
    writeFileSync(join(cwd, file), renderArchiveFile(header, [...sorted, ...undated], eol), "utf8")
    fixed.push(file)
  }
  return fixed
}

// 整理候选：一个提交新增多个归档块，说明跨任务混批，需判断拆分或按功能块合并
export function checkArchiveCandidates(cwd: string, range: string, archiveDir = DEFAULT_ARCHIVE_DIR): ArchiveHistoryCandidate[] {
  return collectCommitDeltas(cwd, range, archiveDir)
    .filter((delta) => delta.added.length > 1)
    .map((delta) => ({
      commit: delta.commit.slice(0, 8),
      file: delta.file,
      kind: "multi-block" as const,
      blocks: delta.added.map((b) => b.title),
    }))
}

// 整理候选的处置选项：合并同类需求归档块默认推荐，暂不处理由用户改选
export interface ArchiveCandidateOption {
  id: "merge" | "skip"
  label: string
  command: string
  effect: string
  recommended: boolean
}

export function archiveCandidateOptions(candidate: ArchiveHistoryCandidate): ArchiveCandidateOption[] {
  const blocks = candidate.blocks.join("、")
  return [
    {
      id: "merge",
      label: "合并同类需求的归档块",
      command: "toolkit task archive merge --date <YYYYMMDD> --target <终态任务> --absorbed <被吸收任务...> --conclusion <结论>",
      effect: `把 ${blocks} 中同一需求的多次归档合成一条终态块，再提交一次`,
      recommended: true,
    },
    {
      id: "skip",
      label: "暂不处理",
      command: "",
      effect: `保留现状并记录原因；若需逐任务提交，先撤回归档改动再按任务逐个 task archive --task 与 task commit（${candidate.file} 无法按文件自动拆分块）`,
      recommended: false,
    },
  ]
}

// 整理候选：暂存区里单提交新增多个归档块
export function checkStagedArchiveCandidates(cwd: string, archiveDir = DEFAULT_ARCHIVE_DIR): ArchiveHistoryCandidate[] {
  let names: string[]
  try {
    names = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR", "--", archiveDir], { cwd, encoding: "utf8" })
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s.endsWith(".md"))
  } catch {
    return []
  }
  const candidates: ArchiveHistoryCandidate[] = []
  for (const file of names) {
    const before = parseArchiveBlocks(showFile(cwd, "HEAD", file)).blocks
    let staged = ""
    try {
      staged = execFileSync("git", ["show", `:${file}`], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    } catch {
      // 新文件或不可读时按空内容处理，块全部视为新增
    }
    const oldIds = new Set(before.map((b) => blockIdentity(b)))
    const added = parseArchiveBlocks(staged).blocks.filter((b) => !oldIds.has(blockIdentity(b)))
    if (added.length > 1) candidates.push({ commit: "staged", file, kind: "multi-block", blocks: added.map((b) => b.title) })
  }
  return candidates
}

// 整理候选：工作区里尚未提交的归档块，须先决定逐任务提交还是排除，再进入历史重写
// 非 git 仓库或 git 不可用时没有「未提交」概念：按无候选处理，不阻断归档
export function checkPendingArchiveCandidates(cwd: string, archiveDir = DEFAULT_ARCHIVE_DIR): ArchiveHistoryCandidate[] {
  let status = ""
  try {
    status = execFileSync("git", ["status", "--porcelain=v1", "-z", "--", archiveDir], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  } catch {
    return []
  }
  const entries = status.split("\0").filter(Boolean)
  const candidates: ArchiveHistoryCandidate[] = []
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] as string
    const code = entry.slice(0, 2)
    // 重命名 / 复制在 -z 下紧跟原路径，跳过以免把旧路径当改动
    if (code.startsWith("R") || code.startsWith("C")) {
      i++
      continue
    }
    const file = entry.slice(3)
    if (!file.endsWith(".md")) continue
    const before = parseArchiveBlocks(showFile(cwd, "HEAD", file)).blocks
    let current = ""
    try {
      current = readFileSync(join(cwd, file), "utf8")
    } catch {
      // 删除的文件没有新增块，保持空内容
    }
    const oldIds = new Set(before.map((b) => blockIdentity(b)))
    const added = parseArchiveBlocks(current).blocks.filter((b) => !oldIds.has(blockIdentity(b)))
    if (added.length === 0) continue
    candidates.push({ commit: null, file, kind: "pending", blocks: added.map((b) => b.title) })
  }
  return candidates
}

// 读取归档文件文本
export function readArchiveFile(file: string): string {
  return readFileSync(file, "utf8")
}

// 归档文件路径：<任务目录>/archive/<YYYYMM>/<YYYYMMDD>.md
export function archiveFilePath(taskDir: string, date: string): string {
  const ymd = date.replace(/-/g, "")
  return join(taskDir, "archive", ymd.slice(0, 6), `${ymd}.md`)
}
