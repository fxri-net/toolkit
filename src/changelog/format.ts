import { readdirSync } from "node:fs"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { collectChangelogs, type CollectOptions } from "./collect"
import { assertNoConsolidatedChangesets } from "./changeset-files"
import { redactText } from "../privacy/redact"
import { todayDash } from "../date"
import { line, style } from "../term-style"
import {
  LEGACY_TITLE_SLOTS,
  SLOT_PREFIXES,
  languages,
  type ChangelogLanguage,
  type LanguageGroup,
  type SemanticSlot,
} from "./languages"

// 版本标题行，用于切分版本块（归类以「同一版本块」为边界）
const VERSION_HEADER = /^## \d+\.\d+\.\d+/
// 英文源组标题 → 该组无前缀条目的兜底槽位；同时是「changesets 本次新写入块」的唯一判据
const SOURCE_GROUP_SLOTS: Record<string, SemanticSlot> = {
  "### Major Changes": "breaking",
  "### Minor Changes": "added",
  "### Patch Changes": "other",
  "### Dependent Changes": "deps",
}
// 依赖条目的语言无关源文本（归类先于多语言替换，此时尚未本地化）
const DEPS_SOURCE = "- Updated dependencies"
// 内置语言的发布日期后缀：识别时一并接受，使内置语言互跑（如 zh 日志跑 --lang en）时不重复追加日期行
const BUILTIN_RELEASED = Object.values(languages).map((item) => item.released)

// 版本块内的一个分组
interface Section {
  // 组标题行
  title: string
  // 组内正文行（不含标题）
  body: string[]
}

// 一个版本块
interface Block {
  // 块的原始行：未改写时原样输出，保证历史块零 churn
  lines: string[]
  // 版本标题与日期行
  header: string[]
  // 各分组
  sections: Section[]
}

// 本地当天日期 YYYY-MM-DD（实现收口于 ../date，避免 tasks/changelog 双份时区逻辑漂移）
export function localDate(): string {
  return todayDash()
}

// 格式化单个 CHANGELOG 文件，返回是否有改动；history=true 时追溯改写历史版本块（默认保留）
export function formatChangelog(
  file: string,
  today: string,
  lang: ChangelogLanguage,
  redact = true,
  history = false,
): boolean {
  const raw = readTextFile(file)
  // 记录原换行符（LF/CRLF），统一按 LF 处理后原样还原，避免 Windows 下出现混合换行
  const eol = raw.includes("\r\n") ? "\r\n" : "\n"
  // 归一化后的原始内容作为「是否有净改动」的判定基线
  const baseline = raw.replace(/\r\n/g, "\n")
  // 先归一再归类：归类须前置于多语言替换，替换后英文源组标题即不可辨、历史块会被误重排
  const normalized = normalize(baseline)
  // 默认只剥离前缀并格式化；--history 才追溯归类历史块（语义分组已降为草案中间产物）
  const regrouped = history
    ? regroupSemantic(normalized, lang, history)
    : stripFlatPrefixes(normalized, extraPrefixes(lang.groups ?? []))
  // 归类前后条目数自检：归类只应搬移条目、不应减少，减少即疑似丢内容；
  // 该判据只覆盖归类工序（脱敏只改文本，不参与比对）
  const before = countItems(normalized)
  const after = countItems(regrouped)
  if (after < before) {
    console.error(`⚠️ ${file}：归类后条目数由 ${before} 降为 ${after}，疑似丢失内容，请人工核对`)
  }
  let content = regrouped
  if (history) {
    // 标题替换（多语言兜底）：只在追溯历史块时应用，默认不把英文源标题改写成语义分组
    for (const [from, to] of Object.entries(lang.replacements)) {
      content = content.replaceAll(from, to)
    }
  } else {
    // 默认模式只归一依赖条目文案，不改写分组标题
    content = content.replaceAll("- Updated dependencies", lang.deps)
  }
  // 相邻重复条目保留原文并告警，不静默合并
  const duplicates = findAdjacentDuplicateEntries(content)
  if (duplicates.length > 0) {
    console.warn(`⚠️ ${file}：发现 ${duplicates.length} 处相邻重复条目，已保留原文，请人工合并`)
  }
  // 版本标题下补发布日期：标题与日期行之间始终保留一个空行；
  // 已有日期行保留（缺空行时补齐），缺失时才补今日日期
  const lines = content.split("\n")
  const result: string[] = []
  // 日期行识别与写入共用同一后缀集合：当前语言值（自定义语言如「Published」）+ 内置语言值
  // （内置 zh / en 互跑时既有日期行仍被识别）
  const suffixes = [lang.released, ...BUILTIN_RELEASED].map(escapeRegExp)
  const dateLine = new RegExp(`^> \\d{4}-\\d{2}-\\d{2} (?:${suffixes.join("|")})$`)
  let i = 0
  while (i < lines.length) {
    const line = lines[i] ?? ""
    if (VERSION_HEADER.test(line)) {
      // 跳过标题后的连续空行，定位首个非空行判断是否已带日期标记
      let j = i + 1
      while (j < lines.length && (lines[j] ?? "").trim() === "") j++
      const next = lines[j] ?? ""
      const isDate = next.startsWith("> ") && dateLine.test(next.trim())
      if (isDate) {
        // 已带日期：标题与日期行间补空行分隔
        result.push(line, "", next)
        i = j + 1
        continue
      }
      // 缺发布日期：标题后补空行 + 日期 + 空行，日期与后续分类标题间亦留空行
      result.push(line, "", `> ${today} ${lang.released}`, "")
      i = j
      continue
    }
    result.push(line)
    i++
  }
  const next = result.join("\n")
  // 写回前对变更条目等自由文本脱敏（redact=false 时原样返回）
  const output = redactText(next, redact)
  if (output !== baseline) {
    writeFileAtomic(file, output.replace(/\n/g, eol))
    return true
  }
  return false
}

// 格式化目录下所有 CHANGELOG.md
export function formatChangelogs(
  dir: string,
  today: string,
  lang: ChangelogLanguage,
  redact = true,
  history = false,
  collect: CollectOptions = {},
): string[] {
  const changed: string[] = []
  for (const file of collectChangelogs(dir, collect)) {
    if (formatChangelog(file, today, lang, redact, history)) changed.push(file)
  }
  if (changed.length === 0) {
    console.log(line.hint("无 CHANGELOG 需要更新"))
  } else {
    for (const file of changed) console.log(line.ok(`changelog 已更新：${style.accent(file)}`))
  }
  return changed
}

// 统计变更集源组块内缺类型前缀的条目数（cli 软告警预扫用，属内部工具、不对外导出）：
// 归类完成即前缀缺失信息丢失，故须在归类前取数；历史版本块不参与计数；
// 前缀识别与 findUntypedChangesetEntries 口径一致，取全局表与各配置语言自有前缀的并集，自定义语言不误报
export function countUntypedEntries(dir: string, langs: ChangelogLanguage[], collect: CollectOptions = {}): number {
  const extra = extraPrefixes(langs.flatMap((lang) => lang.groups ?? []))
  let count = 0
  for (const file of collectChangelogs(dir, collect)) {
    const { blocks } = parseBlocks(normalize(readTextFile(file)).split("\n"))
    for (const block of blocks) {
      for (const section of block.sections) {
        if (SOURCE_GROUP_SLOTS[section.title] === undefined) continue
        if (hasLeadingProse(section.body)) continue
        for (const item of splitItems(section.body)) {
          if (explicitSlot(item[0] ?? "", extra) === null) count++
        }
      }
    }
  }
  return count
}

// 单个变更集文件的缺前缀扫描结果
export interface UntypedChangesetEntry {
  // 变更集文件路径（以 / 拼接，便于编辑器跳转）
  file: string
  // 文件内首个缺前缀顶层条目的 1 基行号
  line: number
  // 该文件缺前缀的顶层条目数
  count: number
}

// 扫描 .changeset 下待发布变更集（.md 且非 README.md，口径同 cli 的 hasPendingChangeset），
// 按顶层条目判类型前缀、按文件聚合缺前缀结果（tasks check 的早期检测用）：
// 前缀识别取全局表与各配置语言自有前缀的并集，自定义语言不误报；
// 依赖源条目经 explicitSlot 归 deps 不计缺前缀；缩进续行随父条目迁属，不参与识别
export function findUntypedChangesetEntries(dir: string, langs: ChangelogLanguage[]): UntypedChangesetEntry[] {
  assertNoConsolidatedChangesets(dir)
  const extra = extraPrefixes(langs.flatMap((lang) => lang.groups ?? []))
  const found: UntypedChangesetEntry[] = []
  let names: string[]
  try {
    names = readdirSync(dir).filter((name) => name.endsWith(".md") && name !== "README.md")
  } catch {
    // 目录不存在（未使用 changesets 的项目）时无变更集可查
    return found
  }
  for (const name of names.sort()) {
    const file = `${dir}/${name}`
    const lines = readTextFile(file).replace(/\r\n/g, "\n").split("\n")
    // 跳过 YAML frontmatter（首行 --- 到其配对 ---），使行号与原文对齐
    let start = 0
    if ((lines[0] ?? "").trim() === "---") {
      let end = 1
      while (end < lines.length && (lines[end] ?? "").trim() !== "---") end++
      start = end + 1
    }
    // 复用归类前归一，使「- - x」双前缀伪影与紧随的缩进续行按同一口径还原为顶层条目
    const body = normalize(lines.slice(start).join("\n")).split("\n")
    let line = 0
    let count = 0
    for (let i = 0; i < body.length; i++) {
      const item = body[i] ?? ""
      if (!item.startsWith("- ")) continue
      if (explicitSlot(item, extra) !== null) continue
      if (line === 0) line = start + i + 1
      count++
    }
    if (count > 0) found.push({ file, line, count })
  }
  return found
}

// 扫描 .changeset 下待发布变更集里「未加 - 列表标记」的正文行（tasks check 早期检测用）：
// 变更集正文只允许「- 类型：描述」条目——列 0 起首的正文行会被 changesets 并入上一条目作缩进续行，
// 使本该独立的说明（如升级提示）粘在最后一条条目下、既不归组也不剥前缀（本仓 1.16.20 的成因）。
// 判据：跳过 frontmatter 与代码围栏后，列 0 起首、非空、非「- 」列表项、非标题 / 引用 / HTML 注释的行；
// 阈值 1 行即报（单行段落同样会被并入上一条目）；缩进续行随父条目迁属，不参与识别
export function findUnbulletedChangesetEntries(dir: string): UntypedChangesetEntry[] {
  const found: UntypedChangesetEntry[] = []
  let names: string[]
  try {
    names = readdirSync(dir).filter((name) => name.endsWith(".md") && name !== "README.md")
  } catch {
    // 目录不存在（未使用 changesets 的项目）时无变更集可查
    return found
  }
  for (const name of names.sort()) {
    const file = `${dir}/${name}`
    const lines = readTextFile(file).replace(/\r\n/g, "\n").split("\n")
    // 跳过 YAML frontmatter（首行 --- 到其配对 ---），使行号与原文对齐
    let start = 0
    if ((lines[0] ?? "").trim() === "---") {
      let end = 1
      while (end < lines.length && (lines[end] ?? "").trim() !== "---") end++
      start = end + 1
    }
    let fence: string | null = null
    let line = 0
    let count = 0
    for (let i = start; i < lines.length; i++) {
      const text = lines[i] ?? ""
      // 代码围栏内的示例文本不参与识别，避免变更集里贴示例被误报
      const fenceHit = /^\s*(```+|~~~+)/.exec(text)
      if (fenceHit) {
        const marker = (fenceHit[1] ?? "").startsWith("`") ? "`" : "~"
        fence = fence === null ? marker : fence === marker ? null : fence
        continue
      }
      if (fence !== null) continue
      // 跳过空行、已有列表标记的行、带缩进的行（缩进续行随父条目迁属），以及标题 / 引用 / HTML 注释
      if (text === "" || text.startsWith("- ") || text !== text.trimStart()) continue
      if (/^#{1,6}\s/.test(text) || text.startsWith(">") || text.startsWith("<!--")) continue
      if (line === 0) line = i + 1
      count++
    }
    if (count >= 1) found.push({ file, line, count })
  }
  return found
}

// 顶层条目行计数（仅用于归类前后丢内容自检）
function countItems(text: string): number {
  return text.split("\n").filter((line) => line.startsWith("- ")).length
}

// 转义正则元字符，供按语言的发布日期后缀构造识别正则
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

// 汇总各语言自有前缀（可选），与全局槽位前缀表取并集后参与识别
function extraPrefixes(groups: LanguageGroup[]): [SemanticSlot, string][] {
  const extra: [SemanticSlot, string][] = []
  for (const group of groups) {
    for (const prefix of group.prefixes ?? []) extra.push([group.slot, prefix])
  }
  return extra
}

// 类型前缀匹配内核：对给定文本按全局前缀表与各语言自有前缀并集识别，返回命中槽位与前缀文本；
// 归类、前缀剥离与裸行检测共用，避免多处匹配逻辑漂移
function matchPrefixText(text: string, extra: [SemanticSlot, string][]): [SemanticSlot, string] | null {
  for (const [slot, prefixes] of Object.entries(SLOT_PREFIXES) as [SemanticSlot, string[]][]) {
    const hit = prefixes.find((prefix) => text.startsWith(prefix))
    if (hit) return [slot, hit]
  }
  for (const [slot, prefix] of extra) {
    if (text.startsWith(prefix)) return [slot, prefix]
  }
  return null
}

// 条目首行的类型前缀匹配：脱去「- 」列表标记后复用匹配内核
function matchSlotPrefix(head: string, extra: [SemanticSlot, string][]): [SemanticSlot, string] | null {
  return matchPrefixText(head.slice(2), extra)
}

// 条目的显式归类信号：依赖条目源文本 → deps；类型前缀命中 → 对应槽位；两者皆无 → null
function explicitSlot(head: string, extra: [SemanticSlot, string][]): SemanticSlot | null {
  if (head.startsWith(DEPS_SOURCE)) return "deps"
  return matchSlotPrefix(head, extra)?.[0] ?? null
}

// 剥离条目已识别的类型前缀：类型已由分组标题承接，明细再带前缀属冗余。
// 只剥离显式命中的前缀，未识别前缀与依赖源条目（其续行承载包版本）原样保留
function stripSlotPrefix(item: string[], extra: [SemanticSlot, string][]): string[] {
  const hit = matchSlotPrefix(item[0] ?? "", extra)
  if (!hit) return item
  const rest = (item[0] ?? "").slice(2 + hit[1].length).trim()
  // 剥离后只剩空白说明该行本就无正文，不改变原样
  if (rest === "") return item
  return [`- ${rest}`, ...item.slice(1)]
}

// 语言未声明分组时只剥离可识别的类型前缀、不改分组结构；未识别前缀与无正文行原样保留
function stripFlatPrefixes(content: string, extra: [SemanticSlot, string][]): string {
  return content
    .split("\n")
    .map((line) => (line.startsWith("- ") ? (stripSlotPrefix([line], extra)[0] ?? line) : line))
    .join("\n")
}

// 源组标题下若在首个条目之前出现非空行，则「纯条目块」判据不成立，归类时整块保持原样以免丢内容
function hasLeadingProse(body: string[]): boolean {
  for (const line of body) {
    if (line.startsWith("- ")) return false
    if (line.trim() !== "") return true
  }
  return false
}

// 归类前的公共归一：统一换行 → 剥 commit hash 前缀 → 清理双前缀伪影
function normalize(raw: string): string {
  let content = raw.replace(/\r\n/g, "\n")
  // 去掉 changesets 默认 changelog-git 写入的 commit hash 前缀（如「800a1cf: 」），保持条目纯文案
  content = content.replace(/^- [0-9a-f]{7}: /gm, "- ")
  // 清理 changesets 对以「- 」开头的变更集条目二次加前缀产生的伪影：
  // 首行「- - x」还原为「- x」，紧跟的连续「  - 」缩进续行还原为顶层条目；
  // 首行非该形态的缩进列表（正常嵌套）不受影响
  const flat = content.split("\n")
  for (let i = 0; i < flat.length; i++) {
    if (!/^- - .+/.test(flat[i] ?? "")) continue
    flat[i] = (flat[i] ?? "").replace(/^- - /, "- ")
    for (let j = i + 1; j < flat.length && /^ {2}- /.test(flat[j] ?? ""); j++) {
      flat[j] = (flat[j] ?? "").slice(2)
    }
  }
  return flat.join("\n")
}

// 相邻完全相同的顶层条目：保留原文并告警，不静默合并
function findAdjacentDuplicateEntries(content: string): string[] {
  const lines = content.split("\n").filter((line) => line.startsWith("- "))
  const duplicates: string[] = []
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === lines[i - 1]) duplicates.push(lines[i]!)
  }
  return duplicates
}

// 把内容切成「文件头 + 版本块序列」
function parseBlocks(lines: string[]): { lead: string[]; blocks: Block[] } {
  const lead: string[] = []
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length && !VERSION_HEADER.test(lines[i] ?? "")) lead.push(lines[i++] ?? "")
  while (i < lines.length) {
    const start = i
    const header: string[] = []
    // 首行必为版本标题；其后遇到下一个版本标题即换块，避免无分组的块吞掉下一版本标题
    while (
      i < lines.length &&
      !(lines[i] ?? "").startsWith("### ") &&
      !(header.length > 0 && VERSION_HEADER.test(lines[i] ?? ""))
    ) {
      header.push(lines[i++] ?? "")
    }
    const sections: Section[] = []
    while (i < lines.length && (lines[i] ?? "").startsWith("### ")) {
      const title = lines[i++] ?? ""
      const body: string[] = []
      while (i < lines.length && !(lines[i] ?? "").startsWith("### ") && !VERSION_HEADER.test(lines[i] ?? "")) {
        body.push(lines[i++] ?? "")
      }
      // 分组尾部的空行属分组间分隔，不随正文迁移
      while (body.length > 0 && (body[body.length - 1] ?? "").trim() === "") body.pop()
      sections.push({ title, body })
    }
    blocks.push({ lines: lines.slice(start, i), header, sections })
  }
  return { lead, blocks }
}

// 归类单个版本块：默认处理 changesets 新写入块与无分组的最新版本块；
// history=true 时块内全部可识别分组一并追溯归类，历史分组标题按其槽位反查后以当前语言 canonical 标题输出。
// 标题无法识别为任何槽位的分组不臆造归属，原位保留、不参与重排，避免被静默丢弃。
function regroupBlock(block: Block, groups: LanguageGroup[], history: boolean, latest: boolean): string[] {
  // 本语言未声明所需槽位时放弃归类，避免条目丢失
  const slots = new Set<SemanticSlot>(groups.map((group) => group.slot))
  const extra = extraPrefixes(groups)
  // 无分组块：条目前缀是唯一归类信号；默认只处理最新一块，--history 处理全部
  if (block.sections.length === 0) {
    if (!history && !latest) return block.lines
    return regroupFlatBlock(block, groups, slots, extra)
  }
  const source = block.sections.filter((section) => SOURCE_GROUP_SLOTS[section.title] !== undefined)
  // 无英文源组的已分组块属历史版本块，默认原样输出、不追溯改写
  if (!history && source.length === 0) return block.lines
  // 当前语言组标题 → 槽位，供追溯历史块时按既有组标题归位
  const titleSlots = new Map<string, SemanticSlot>(groups.map((group): [string, SemanticSlot] => [group.title, group.slot]))
  // 逐分组反查槽位：默认模式只认英文源组，追溯模式认全部可识别标题；其余分组原位保留
  const scoped = block.sections.map((section) => ({ section, slot: sectionSlot(section.title, titleSlots) }))
  const candidates = scoped.filter((item): item is { section: Section; slot: SemanticSlot } => isRegrouped(item, history))
  if (candidates.length === 0) return block.lines
  // 参与重组的分组集合（按引用比对，供重建时判定原位保留）
  const regrouped = new Set(candidates.map((item) => item.section))
  // 待归类分组含顶层正文时判据不成立，整块保持原样以免丢内容
  if (candidates.some((item) => hasLeadingProse(item.section.body))) return block.lines
  // 按分组原出现顺序收集条目：同槽位合并为一组，组内保持原序
  const buckets = new Map<SemanticSlot, string[][]>()
  for (const item of candidates) {
    for (const entry of splitItems(item.section.body)) {
      const slot = explicitSlot(entry[0] ?? "", extra) ?? item.slot
      const stripped = stripSlotPrefix(entry, extra)
      const bucket = buckets.get(slot)
      if (bucket) bucket.push(stripped)
      else buckets.set(slot, [stripped])
    }
  }
  for (const slot of buckets.keys()) {
    if (!slots.has(slot)) return block.lines
  }
  // 重组结果按语言声明顺序排列，整体置于块首；未识别分组连同标题按原相对顺序附后
  const merged: Section[] = []
  for (const group of groups) {
    const items = buckets.get(group.slot)
    if (items) merged.push({ title: group.title, body: renderItems(items) })
  }
  const header = [...block.header]
  while (header.length > 0 && (header[header.length - 1] ?? "").trim() === "") header.pop()
  const lines = [...header, ""]
  for (const section of merged) lines.push(...renderSection(section))
  for (const item of scoped) {
    if (regrouped.has(item.section)) continue
    lines.push(...renderSection(trimBlankEdges(item.section)))
  }
  return lines
}

// 归类无 `###` 分组的版本块：版本标题与日期行之后的顶层条目按类型前缀归组，剥离已识别前缀；
// 首个条目之前出现说明性正文时判据不成立，整块保持原样以免丢内容。
function regroupFlatBlock(
  block: Block,
  groups: LanguageGroup[],
  slots: Set<SemanticSlot>,
  extra: [SemanticSlot, string][],
): string[] {
  const start = block.header.findIndex((line) => line.startsWith("- "))
  if (start < 0) return block.lines
  const lead = block.header.slice(0, start)
  // 块首结构行只允许版本标题、日期行与空行，其余正文视为说明性内容
  const hasProse = lead.some((line) => line.trim() !== "" && !VERSION_HEADER.test(line) && !line.startsWith("> "))
  if (hasProse) return block.lines
  const buckets = new Map<SemanticSlot, string[][]>()
  for (const item of splitItems(block.header.slice(start))) {
    // 无前缀条目归入兜底槽位；前缀是唯一归类信号
    const slot = explicitSlot(item[0] ?? "", extra) ?? "other"
    if (!slots.has(slot)) return block.lines
    const stripped = stripSlotPrefix(item, extra)
    const bucket = buckets.get(slot)
    if (bucket) bucket.push(stripped)
    else buckets.set(slot, [stripped])
  }
  const header = [...lead]
  while (header.length > 0 && (header[header.length - 1] ?? "").trim() === "") header.pop()
  const lines = [...header, ""]
  for (const group of groups) {
    const items = buckets.get(group.slot)
    if (items) lines.push(...renderSection({ title: group.title, body: renderItems(items) }))
  }
  return lines
}

// 分组是否参与重组：标题须能反查到槽位；默认模式只认英文源组，追溯模式认全部可识别标题
function isRegrouped(item: { section: Section; slot: SemanticSlot | null }, history: boolean): boolean {
  if (item.slot === null) return false
  return history || SOURCE_GROUP_SLOTS[item.section.title] !== undefined
}

// 分组去首尾空行：标题与正文间的空行统一由 renderSection 重建，
// 否则被保留分组的首行空行会随每次格式化累积（`--history format` 非幂等）
function trimBlankEdges(section: Section): Section {
  const body = [...section.body]
  while (body.length > 0 && (body[0] ?? "").trim() === "") body.shift()
  while (body.length > 0 && (body[body.length - 1] ?? "").trim() === "") body.pop()
  return { title: section.title, body }
}

// 组标题 → 槽位：当前语言组标题优先，其次历史组标题，最后英文源组标题（追溯历史块时三者都需认）
function sectionSlot(title: string, titleSlots: Map<string, SemanticSlot>): SemanticSlot | null {
  return titleSlots.get(title) ?? LEGACY_TITLE_SLOTS[title] ?? SOURCE_GROUP_SLOTS[title] ?? null
}

// 归类全文件：无分组块按前缀归组、已分组块按前缀纠错；
// 语言未声明 groups 时不改分组，仅剥离可识别前缀
function regroupSemantic(content: string, lang: ChangelogLanguage, history: boolean): string {
  const groups = lang.groups
  if (!groups || groups.length === 0) return stripFlatPrefixes(content, [])
  const { lead, blocks } = parseBlocks(content.split("\n"))
  const lines = [...lead]
  blocks.forEach((block, index) => lines.push(...regroupBlock(block, groups, history, index === 0)))
  return lines.join("\n")
}

// 条目逐行相邻输出（单行条目之间不留空行，与仓库既有版式一致）；
// 条目自身的空行与缩进续行随属同一条目，故多段条目的内部版式原样保留。
// 相邻输出同时保证后续「合并连续重复条目 / 合并依赖更新」两道工序仍能命中
function renderItems(items: string[][]): string[] {
  const body: string[] = []
  for (const item of items) body.push(...item)
  return body
}

// 渲染一个分组：标题 + 空行 + 正文 + 尾空行（尾空行即与下一分组的间隔）
function renderSection(section: Section): string[] {
  return [section.title, "", ...section.body, ""]
}

// 把一个分组的正文切成顶层条目，条目随后的空行与缩进续行随属同一条目
function splitItems(body: string[]): string[][] {
  const items: string[][] = []
  for (const line of body) {
    if (line.startsWith("- ")) {
      items.push([line])
      continue
    }
    items[items.length - 1]?.push(line)
  }
  // 条目尾部的空行属条目间分隔，不随条目迁移
  for (const item of items) {
    while (item.length > 1 && (item[item.length - 1] ?? "").trim() === "") item.pop()
  }
  return items
}
