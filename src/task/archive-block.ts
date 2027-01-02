// 归档块统一解析与渲染：归档合并（archive.ts）与归一化检查/修复（normalize.ts）共用同一实现，
// 保证对同一归档文件解析出的任务块集合一致。
// 任务块边界：块间 `---` 分隔符为唯一权威边界；`## 标题` 与 `> 元数据` 行降为校验项（缺失时仍解析为块，交由 normalize 报告），
// 正文内部的 `## ` 小节因此不会被误判为任务边界。
import { stripBom } from "../read-text"
import { parseMetaSegments } from "./meta"
import { UNLABELED } from "./types"

// 归档块结构
export interface ArchiveBlockInfo {
  title: string
  metaLine: string | null
  completed: string
  body: string
}

// 计划标识行：正文元数据引用块里的 `> 计划：YYYYMMDD-<hash>`（历史裸 `<hash>` 写法同样识别）
const PLAN_LINE_RE = /^\s*>\s*计划\s*[：:]\s*(\S+)\s*$/m
const PLAN_HASH_RE = /^(?:\d{8}-)?([0-9a-fA-F]{6,})$/

// 计划标识归一：带日期前缀与裸哈希统一取哈希段比较，无法识别的原样保留（空串代表缺少计划标识）
export function normalizePlanHash(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ""
  const matched = PLAN_HASH_RE.exec(trimmed)
  return matched?.[1] ? matched[1].toLowerCase() : trimmed
}

// 块正文里的计划标识（正文无 `> 计划：` 行时返回空串，代表身份缺失）
export function blockPlanHash(block: Pick<ArchiveBlockInfo, "body">): string {
  const matched = PLAN_LINE_RE.exec(block.body)
  return matched?.[1] ? normalizePlanHash(matched[1]) : ""
}

// 归档块身份键：标题 + 计划标识；计划标识缺失时退化为标题（身份缺失，由调用方按同名冲突处理）
export function blockIdentity(block: Pick<ArchiveBlockInfo, "title" | "body">): string {
  return `${block.title}\u0000${blockPlanHash(block)}`
}

// 完成时间识别正则：日期、日期+时分、日期+时分+秒；秒位可选，历史分钟精度数据读取时补 00
const COMPLETED_DT_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/
const COMPLETED_DATE_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/

// 判断完成时间是否为可识别的规整时间：仅日期或带时间均为可识别，其余为自由文本一律不可识别；
// 供排序、迁移、落盘路径判定共用，避免把垃圾串当有效时间参与排序/漂移判断而生成非法路径
export function isRecognizableCompleted(completed: string): boolean {
  const t = completed.trim()
  return COMPLETED_DT_RE.test(t) || COMPLETED_DATE_RE.test(t)
}

// 统一完成时间为 YYYY-MM-DD HH:mm:ss 定宽格式（不足两位补零；纯日期补 00:00:00，缺秒补 :00），解析失败返回原值
export function normalizeCompleted(completed: string): string {
  const t = completed.trim()
  const m = t.match(COMPLETED_DT_RE) ?? t.match(COMPLETED_DATE_RE)
  if (!m) return t
  const pad = (s: string | undefined) => s?.padStart(2, "0") ?? ""
  const date = `${m[1] ?? ""}-${pad(m[2])}-${pad(m[3])}`
  if (m.length === 4) return `${date} 00:00:00`
  return `${date} ${pad(m[4])}:${pad(m[5])}:${pad(m[6] ?? "0")}`
}

// 完成时间是否已带秒（历史分钟精度数据需要修正；供归一化检测与写时自愈共用）
export function hasCompletedSeconds(completed: string): boolean {
  return /^\d{4}-\d{1,2}-\d{1,2}[T\s]\d{1,2}:\d{1,2}:\d{1,2}$/.test(completed.trim())
}

// 从块标题提取负责人：形如 `20260903-唐启云-xxx` 取中段，否则返回空
function ownerFromTitle(title: string): string {
  const m = title.match(/^\d{8}-(.+?)-/)
  return m?.[1] ?? ""
}

// 生成规范的元数据行
export function buildMetaLine(title: string, completed: string): string {
  const owner = ownerFromTitle(title) || UNLABELED
  return `> 负责人：${owner}　状态：已完成　范围：-　完成时间：${normalizeCompleted(completed)}`
}

// 补齐元数据行：保留原行已有的 负责人/状态/范围 段，仅补缺失项，避免整行重写改错状态（如 已放弃→已完成）
export function completeMetaLine(title: string, completed: string, metaLine: string | null): string {
  const seg = parseMetaSegments(metaLine)
  const owner = seg.owner || ownerFromTitle(title) || UNLABELED
  const status = seg.status || "已完成"
  const scope = seg.scope || "-"
  return `> 负责人：${owner}　状态：${status}　范围：${scope}　完成时间：${normalizeCompleted(completed)}`
}

// 解析归档文件，返回文件头（首块之前的内容，末尾无空行）与任务块列表
export function parseArchiveBlocks(content: string): { header: string; blocks: ArchiveBlockInfo[] } {
  // 先剥 BOM：否则首个 `## ` 标题行与元数据行会因前导字节序识别失败
  content = stripBom(content)
  // 剥掉行尾孤立 `\r`（历史污染的 `\r\r\n` 按 `\r?\n` 切分后残留），避免渲染写回时再次产生双重 CR
  const lines = content.split(/\r?\n/).map((l) => l.replace(/\r$/, ""))
  // 以块间 `---` 分隔符为唯一权威边界切段：标题行与元数据行不再参与边界判定，正文内部的 `## ` 小节不会被误切
  const chunks: string[][] = []
  let cur: string[] = []
  for (const line of lines) {
    if (/^-{3,}$/.test(line.trim())) {
      chunks.push(cur)
      cur = []
    } else {
      cur.push(line)
    }
  }
  chunks.push(cur)

  const blocks: ArchiveBlockInfo[] = []
  // 首段含文件头与首块，以第一个 `## ` 标题行分界，其前内容为文件头
  const first = trimBlankLines(chunks[0] ?? [])
  const firstTitle = first.findIndex((l) => /^## .+/.test(l))
  if (firstTitle >= 0) blocks.push(toBlock(first.slice(firstTitle)))
  // 其余各段各为一个任务块；段首无标题行时并入前一块正文，避免历史数据被静默丢弃
  for (let i = 1; i < chunks.length; i++) {
    const chunk = trimBlankLines(chunks[i] ?? [])
    if (chunk.length === 0) continue
    if (/^## .+/.test(chunk[0] ?? "")) blocks.push(toBlock(chunk))
    else appendToLastBody(blocks, chunk.join("\n").trim())
  }
  if (blocks.length === 0) return { header: content, blocks: [] }
  const headerEnd = firstTitle >= 0 ? firstTitle : first.length
  return { header: first.slice(0, headerEnd).join("\n").trimEnd(), blocks }
}

// 去除行段首尾的空行（段内空行保留，用于块正文）
function trimBlankLines(lines: string[]): string[] {
  let start = 0
  let end = lines.length
  while (start < end && (lines[start] ?? "").trim() === "") start++
  while (end > start && (lines[end - 1] ?? "").trim() === "") end--
  return lines.slice(start, end)
}

// 行段 → 任务块：首行为标题，其后首个含「完成时间」的 `> ` 行为元数据行，余下为正文
function toBlock(lines: string[]): ArchiveBlockInfo {
  const title = (lines[0] ?? "").replace(/^## /, "").trim()
  let metaLine: string | null = null
  let completed = ""
  let bodyStart = 1
  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i] ?? ""
    const t = raw.trim()
    if (t.startsWith("> ") && t.includes("完成时间")) {
      metaLine = raw
      const m = t.match(/完成时间：(.+)$/)
      if (m) completed = (m[1] ?? "").trim()
      bodyStart = i + 1
      break
    }
  }
  return { title, metaLine, completed, body: lines.slice(bodyStart).join("\n").trim() }
}

// 段首无任务标题时并入前一块正文（历史数据兜底，避免内容丢失）
function appendToLastBody(blocks: ArchiveBlockInfo[], text: string): void {
  const last = blocks[blocks.length - 1]
  if (!last || !text) return
  last.body = last.body ? `${last.body}\n\n${text}` : text
}

// 疑似任务块扫描：正文内部出现形如 `## {YYYYMMDD}-{负责人}-{简述}` 的标题，说明该块缺少块间 `---` 分隔符，
// 已被归入前一块正文，需要人工确认（不自动修复，避免误判正文小节）；
// 接收已解析的块集合，避免调用方为同一文件重复解析
export function scanOrphanBlocks(blocks: ArchiveBlockInfo[]): string[] {
  const orphans: string[] = []
  for (const b of blocks) {
    for (const m of b.body.matchAll(/^## (\d{8}-[^-]+-.+)$/gm)) {
      if (m[1]) orphans.push(m[1])
    }
  }
  return orphans
}

// 正文标题与内容之间补空行：ATX 标题后紧跟非空行时插入一个空行，代码围栏内不改；
// 归档块内的 `## 过程摘要` 等小节与其他正文小节统一保持「标题 + 空行 + 内容」的排版
function normalizeHeadingSpacing(body: string): string {
  const lines = body.split("\n")
  const out: string[] = []
  let inFence = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    out.push(line)
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence
      continue
    }
    if (!inFence && /^#{1,6}\s/.test(line) && i + 1 < lines.length && (lines[i + 1] ?? "").trim() !== "") {
      out.push("")
    }
  }
  return out.join("\n")
}

// 裸计划标识：`> 计划：<hash>` 属旧写法，按块标题日期补成 `YYYYMMDD-<hash>`；
// 标题无日期前缀时保持原样，避免写入无法推导的日期
const BARE_PLAN_LINE_RE = /^(\s*)>\s*计划\s*[：:]\s*([0-9a-fA-F]{6,})\s*$/
function normalizePlanLine(line: string, title?: string): string {
  const matched = BARE_PLAN_LINE_RE.exec(line)
  const date = title ? /^(\d{8})-/.exec(title)?.[1] : undefined
  if (!matched || !date) return line
  return `${matched[1]}> 计划：${date}-${matched[2]}`
}

// 元数据引用块组的起止行：正文开头直接的 `>` 组，或 H1 标题后的第一组（归档块正文以 H1 起头）；
// 找不到返回 null，避免把正文里的其他引用块当作元数据组处理
function metadataGroupRange(lines: string[]): [number, number] | null {
  let i = 0
  while (i < lines.length && (lines[i] ?? "").trim() === "") i++
  if (!/^\s*>/.test(lines[i] ?? "")) {
    if (!/^#\s+/.test(lines[i] ?? "")) return null
    i++
    while (i < lines.length && (lines[i] ?? "").trim() === "") i++
    if (!/^\s*>/.test(lines[i] ?? "")) return null
  }
  const start = i
  let end = i
  while (end < lines.length && /^\s*>/.test(lines[end] ?? "")) end++
  return [start, end]
}

// 元数据字段的固定顺序：来源任务（有则首行）→ 计划位置 → 计划 → 需求来源 → 用户原话 → 意图判定 → 判定说明 → 门禁豁免
const METADATA_ORDER = ["来源任务", "计划位置", "计划", "需求来源", "用户原话", "意图判定", "判定说明", "门禁豁免"] as const

// 元数据行排序键：未知字段排在已知字段之后，保持原相对顺序
function metadataRank(line: string): number {
  const key = /^\s*>\s*([^：:]+)[：:]/.exec(line)?.[1]?.trim()
  const index = key ? METADATA_ORDER.indexOf(key as (typeof METADATA_ORDER)[number]) : -1
  return index === -1 ? METADATA_ORDER.length : index
}

// 单行元数据归一：旧「延续 / 来源链」写法迁到「来源任务」，默认省略关系词，仅扩展 / 重新实现保留前缀
function normalizeMetadataLine(line: string, title?: string): string {
  const own = /^(\s*)>\s*来源任务\s*[：:]\s*延续\s+(.+)$/.exec(line)
  if (own) return `${own[1]}> 来源任务：${own[2]}`
  const legacy = /^(\s*)>\s*延续\s*[：:]?\s*(.+)$/.exec(line)
  if (legacy) return `${legacy[1]}> 来源任务：${legacy[2]}`
  const chain = /^(\s*)>\s*来源链\s*[：:]\s*(.+)$/.exec(line)
  if (chain) {
    const value = (chain[2] ?? "").trim()
    const relation = /^(延续|扩展|重新实现)\s+(.+)$/.exec(value)
    return `${chain[1]}> 来源任务：${relation && relation[1] === "延续" ? relation[2] ?? value : value}`
  }
  return normalizePlanLine(line, title)
}

// 元数据引用块组：删除空引用行，归一旧来源写法并按固定顺序重排（不改正文语义）
export function normalizeMetadataBlockquote(body: string, title?: string): string {
  const lines = body.split("\n")
  const range = metadataGroupRange(lines)
  if (!range) return body
  const [start, end] = range
  const cleaned = lines
    .slice(start, end)
    .filter((line) => line.trim() !== ">")
    .map((line) => normalizeMetadataLine(line, title))
  // sort 在 Node 下稳定：同 rank 的未知字段保持原有相对顺序
  const ordered = [...cleaned].sort((a, b) => metadataRank(a) - metadataRank(b))
  return [...lines.slice(0, start), ...ordered, ...lines.slice(end)].join("\n")
}

// 元数据引用块是否需要归一（供检查与修复共用）
export function scanMetadataBlockquoteIssues(body: string, title?: string): boolean {
  return normalizeMetadataBlockquote(body, title) !== body
}

// 正文归一：与 renderBlock 使用同一排版规则（标题后空行、去首尾空行、元数据引用块归一），供历史比对忽略纯格式差异
export function normalizeBlockBody(body: string, title?: string): string {
  return normalizeMetadataBlockquote(normalizeHeadingSpacing(body.replace(/\r\n/g, "\n")), title).trim()
}

// 事实更正追加行：归档块不可变，唯一例外是正文末尾追加此形态的修订记录（与任务规范一致）
export const REVISION_LINE_RE = /^-\s*修订记录：/

// 既有块是否仅在正文末尾追加了修订记录行（标题与元数据行未变、其余正文未改），供提交门禁与归档维护共用
export function isRevisionOnlyAppend(before: ArchiveBlockInfo, after: ArchiveBlockInfo): boolean {
  if (before.title !== after.title) return false
  if ((before.metaLine ?? "") !== (after.metaLine ?? "")) return false
  const oldBody = normalizeBlockBody(before.body, before.title)
  const newBody = normalizeBlockBody(after.body, after.title)
  if (newBody === oldBody) return false
  if (!newBody.startsWith(oldBody)) return false
  const rest = newBody.slice(oldBody.length).trim()
  if (!rest) return false
  return rest.split("\n").every((line) => line.trim() === "" || REVISION_LINE_RE.test(line.trim()))
}

// 登记行：文件 / 文档触达登记属事实记录，允许在既有归档块内直接更正（终态写实）
const REGISTRATION_LINE_RE = /^-\s*(?:文件|文档触达)：/

// 剔除登记行后的正文：仅登记行不同视为事实更正，不算正文改写
export function stripRegistrationLines(body: string): string {
  return body
    .split("\n")
    .filter((line) => !REGISTRATION_LINE_RE.test(line.trim()))
    .join("\n")
    .trim()
}

// 既有块是否只更正了文件 / 文档触达登记行（标题与其余正文未变），供提交门禁与归档维护共用
export function isRegistrationOnlyEdit(before: ArchiveBlockInfo, after: ArchiveBlockInfo): boolean {
  if (before.title !== after.title) return false
  if ((before.metaLine ?? "") !== (after.metaLine ?? "")) return false
  const oldBody = normalizeBlockBody(before.body, before.title)
  const newBody = normalizeBlockBody(after.body, after.title)
  return oldBody !== newBody && stripRegistrationLines(oldBody) === stripRegistrationLines(newBody)
}

// 组装块文本（无元数据行且无可识别完成时间时，保持无元数据行的原始结构，避免为垃圾串生成伪造元数据行）；
// 既有元数据行的完成时间随本次重写归一为秒，写入即自愈，不额外全量扫描
export function renderBlock(b: ArchiveBlockInfo): string {
  const meta = b.metaLine
    ? isRecognizableCompleted(b.completed)
      ? completeMetaLine(b.title, b.completed, b.metaLine)
      : b.metaLine
    : isRecognizableCompleted(b.completed)
      ? buildMetaLine(b.title, b.completed)
      : null
  const body = normalizeMetadataBlockquote(normalizeHeadingSpacing(b.body), b.title)
  return meta ? `## ${b.title}\n\n${meta}\n\n${body}` : `## ${b.title}\n\n${body}`
}

// 块集合写盘前的规范化：按块身份（标题 + 计划标识）去重（同身份以最后写入者为准，保证重复归档幂等；
// 同名不同计划属不同任务，各自保留），再按完成时间降序排列（完成时间不可识别的块保持原相对顺序落到末尾）
export function orderBlocks(blocks: ArchiveBlockInfo[]): ArchiveBlockInfo[] {
  const byIdentity = new Map<string, ArchiveBlockInfo>()
  for (const b of blocks) byIdentity.set(blockIdentity(b), b)
  const unique = [...byIdentity.values()]
  const dated = unique.filter((b) => isRecognizableCompleted(b.completed))
  const undated = unique.filter((b) => !isRecognizableCompleted(b.completed))
  // 完成时间降序；时间相同时按任务标题、再按身份键升序稳定定序，避免迁移/合并与目录遍历顺序相关
  dated.sort((a, b) => normalizeCompleted(b.completed).localeCompare(normalizeCompleted(a.completed)) || a.title.localeCompare(b.title, "zh") || blockIdentity(a).localeCompare(blockIdentity(b)))
  return [...dated, ...undated]
}

// 组装归档文件全文：header + 规范化块集合（去重 + 降序 + 块间 `---` 分隔），统一换行风格；
// 归档、归一化、导入三处写盘共用，避免各自拼接导致块集合不变量漂移
export function renderArchiveFile(header: string, blocks: ArchiveBlockInfo[], eol = "\n"): string {
  const body = orderBlocks(blocks).map(renderBlock).join("\n\n---\n\n")
  const text = header ? `${header}\n\n${body}\n` : `${body}\n`
  return text.replace(/\n/g, eol)
}

// 归档原文分段：文件头 + 以块间 `---` 为边界的原始条目；段首无标题时并入前一块原文（与解析口径一致）
function parseArchiveEntries(content: string): { header: string; entries: Array<{ raw: string[]; info: ArchiveBlockInfo | null }> } {
  const lines = stripBom(content)
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ""))
  const firstTitle = lines.findIndex((line) => /^## .+/.test(line))
  const header = (firstTitle >= 0 ? lines.slice(0, firstTitle) : lines).join("\n").trimEnd()
  const bodyLines = firstTitle >= 0 ? lines.slice(firstTitle) : []

  const entries: Array<{ raw: string[]; info: ArchiveBlockInfo | null }> = []
  let chunk: string[] = []
  const flush = (): void => {
    const trimmed = trimBlankLines(chunk)
    chunk = []
    if (trimmed.length === 0) return
    if (/^## .+/.test(trimmed[0] ?? "")) {
      entries.push({ raw: trimmed, info: toBlock(trimmed) })
      return
    }
    const last = entries[entries.length - 1]
    if (last) last.raw.push("", ...trimmed)
  }
  for (const line of bodyLines) {
    if (/^-{3,}$/.test(line.trim())) flush()
    else chunk.push(line)
  }
  flush()
  return { header, entries }
}

// 归档文件全文组装：头与原始条目按原格式拼回，保留其它块逐字不变
function renderArchiveEntries(header: string, entries: Array<{ raw: string[] }>, eol = "\n"): string {
  const body = entries.map((entry) => entry.raw.join("\n").trimEnd()).join("\n\n---\n\n")
  const text = [header, body].filter((part) => part !== "").join("\n\n")
  return `${text}\n`.replace(/\n/g, eol)
}

// 归档只追加：把新块插入既有归档原文，既有块正文保持原样（不改写、不统一格式）；
// 插入位置按完成时间降序确定（同时间按标题与身份键定序）；只有身份键相同才替换（同一任务幂等重归档），
// 同名不同计划的块作为独立块插入共存。返回替换过的同名块标题，供调用方告警。
export function insertArchiveBlocks(
  content: string,
  newBlocks: ArchiveBlockInfo[],
  eol = "\n",
): { text: string; replaced: string[] } {
  const { header, entries } = parseArchiveEntries(content)
  const replaced: string[] = []
  for (const block of newBlocks) {
    const rendered = renderBlock(block).split("\n")
    const identity = blockIdentity(block)
    const same = entries.findIndex((entry) => entry.info && blockIdentity(entry.info) === identity)
    if (same >= 0) {
      const entry = entries[same]
      if (entry) entry.raw = rendered
      replaced.push(block.title)
      continue
    }
    // 新块完成时间不可识别时落末尾；否则插到第一个更旧的块（或首个无时间块）之前
    let at = entries.length
    if (isRecognizableCompleted(block.completed)) {
      const target = normalizeCompleted(block.completed)
      const found = entries.findIndex((entry) => {
        if (!entry.info || !isRecognizableCompleted(entry.info.completed)) return true
        const time = normalizeCompleted(entry.info.completed)
        if (time !== target) return time < target
        // 同一完成时间：按标题与身份键升序，与 orderBlocks 的排序口径保持一致
        return entry.info.title.localeCompare(block.title, "zh") > 0 || (entry.info.title === block.title && blockIdentity(entry.info).localeCompare(identity) > 0)
      })
      if (found >= 0) at = found
    }
    entries.splice(at, 0, { raw: rendered, info: block })
  }
  return { text: renderArchiveEntries(header, entries, eol), replaced }
}

// 移除归档块：只删身份键命中的块，其它块原文保持逐字不变；供未提交归档块还原回任务档
export function removeArchiveBlock(content: string, identity: string, eol = "\n"): { text: string; removed: boolean } {
  const { header, entries } = parseArchiveEntries(content)
  const kept = entries.filter((entry) => !entry.info || blockIdentity(entry.info) !== identity)
  return { text: renderArchiveEntries(header, kept, eol), removed: kept.length !== entries.length }
}
