// 发布前综合层：从待发布变更集生成主题草案（只提示不改写），并对 CHANGELOG 版本块做体量门禁
import { existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { readTextFile } from "../read-text"
import { SKILL_PREFIX } from "../skill/prefix"
import { singletonPath } from "../runtime-artifacts"
import { assertNoConsolidatedChangesets } from "./changeset-files"
import { readChangesetSummaries } from "./audit"
import { languages } from "./languages"
import { SLOT_THEMES, typeTheme } from "./themes"

// 亮点条数上限：超过则提示合并；下限用于提示内容不足，不作为失败
export const HIGHLIGHT_MAX = 7
export const HIGHLIGHT_MIN = 3
// 版本块主区行数上限（含标题、日期、分组标题与条目）
export const BLOCK_LINE_MAX = 80

// 参与主题聚类的条目类型（文档、清理、依赖不进入亮点草案）
const NET_TYPES = ["新增", "修改", "修复", "优化"] as const
const TYPE_ALIASES: Record<string, string> = {
  Added: "新增",
  Changed: "修改",
  Fixed: "修复",
  Improved: "优化",
  Docs: "文档",
  Removed: "清理",
  Breaking: "重大",
}

// 过程性关键词：命中且无显式对象时归入噪声候选（只记账、不进主日志）
const PROCESS_MARKERS = [
  "测试", "单测", "回归", "覆盖率", "CI", "scripts/", "AGENTS.md", "变更集",
  "frontmatter", "YAML", "快照", "门禁", "自检", "fixture", "mock",
]

// 主日志过程性内容：只收明确的仓库工程短语；概念目录 / 规范载体 / 规则快照等产品能力词按对象归属与语义判断，不在此列
export const PROCESS_LOG_MARKERS = [
  "变更集登记", "仓库规则", "源仓库", "版本面", "版本增量", "门禁登记",
  "仓库自检", "派生自检", "本地自检", "快照用例", "scripts/", "AGENTS.md",
  ".trae/rules", "单测", "回归测试", "fixture", "mock",
  "scope.md", "Task:", "载体标记", "归档口径", "任务存档",
]

// 绝对风格：主题固定单行、主题行提示上限、技术细节提示；不以任何上一版本为基准
const THEME_LINE_MAX = 100
const IMPLEMENTATION_TOKEN = /`--[a-z]|\.(json|ya?ml)\b|schemas\/|canonical|surfaceAudit|COPILOT_HOME/i

// 扫描给定行中的过程性内容，返回全部命中项
export function findProcessContents(lines: string[]): Array<{ line: string; marker: string }> {
  const hits: Array<{ line: string; marker: string }> = []
  for (const line of lines) {
    const marker = PROCESS_LOG_MARKERS.find((item) => line.includes(item))
    if (marker) hits.push({ line, marker })
  }
  return hits
}

// 绝对风格硬约束：亮点区不允许缩进子项
export function findStyleBlockers(lines: string[]): Array<{ kind: "亮点含子项"; detail: string }> {
  return lines.filter((line) => /^\s{2,}- /.test(line)).map((line) => ({ kind: "亮点含子项", detail: line.trim() }))
}

// 绝对风格提示：主题行超过 100 字、技术细节偏多（命令 / 配置键作对象时保留，不判失败）
export function findStyleHints(lines: string[]): Array<{ kind: "主题行过长" | "技术细节偏多"; detail: string }> {
  const hints: Array<{ kind: "主题行过长" | "技术细节偏多"; detail: string }> = []
  for (const line of lines.filter((item) => item.startsWith("- "))) {
    const text = line.replace(/^- /, "")
    if (text.length > THEME_LINE_MAX) hints.push({ kind: "主题行过长", detail: `${text.length} 字：${text}` })
    if (IMPLEMENTATION_TOKEN.test(text)) hints.push({ kind: "技术细节偏多", detail: text })
  }
  return hints
}

// 「本仓变化」内部细节提示：只盯无价值内部信息，不限制具体技术变化与带口径数据
export const REPO_DETAIL_MARKERS: Array<{ label: string; pattern: RegExp }> = [
  { label: "内部规则编号", pattern: /\bC-\d+\b/ },
  { label: "内部脚本或步骤", pattern: /scripts\/|\.github\/|\.gitlab-ci\.yml|\bdocs-check\b/ },
  { label: "一次性调试输出", pattern: /临时调试|调试输出|控制台打印|\bTODO\b/i },
]

// 扫描「本仓变化」段顶层条目，命中内部细节时给出提示（不阻断）
export function findRepoDetailHints(lines: string[]): Array<{ kind: "本仓变化内部细节"; detail: string }> {
  const hints: Array<{ kind: "本仓变化内部细节"; detail: string }> = []
  for (const line of lines) {
    if (!line.startsWith("- ")) continue
    const hit = REPO_DETAIL_MARKERS.find((item) => item.pattern.test(line))
    if (hit) hints.push({ kind: "本仓变化内部细节", detail: `${hit.label}：${line}` })
  }
  return hints
}

// 过程动词开头：亮点区禁止以此类词开头，须改写成用户视角
const PROCESS_VERB = /^- (补齐|收敛|调整|完善|补充|重构|修改|优化|修复)([：:]|\s|[\u4e00-\u9fa5A-Za-z])/u

// 迁移动作词：破坏性条目逐条命中其一即视为写了迁移路径
export const MIGRATION_WORDS = ["迁移", "改为", "改用", "替换为", "重命名", "去掉", "不再接受", "并入", "合并为", "删除", "移除", "重排", "简化为"]
// 单段落回退：标题命中破坏性关键词才判为升级必读
const BREAKING_TITLE = /(升级|重大|破坏性)/
// 语义分组标题集合：多段且全部命中时视为风格 A，只做体量检查，不按风格 B 判段落角色
const SEMANTIC_TITLES = new Set(
  Object.values(languages).flatMap((lang) => (lang.groups ?? []).map((group) => group.title)),
)
// 本仓变化段标题：不参与用户亮点 / 升级必读的角色判定（呈现层段落，不属语义分组）
export const REPO_TITLES = new Set(["### 🏠 本仓变化", "### 🏠 Repo Changes"])

export interface DraftEntry {
  file: string
  type: string
  text: string
}

export interface DraftTheme {
  scope: string
  entries: DraftEntry[]
}

export interface DraftNoise {
  file: string
  text: string
  reason: string
}

export interface SynthesisDraft {
  themes: DraftTheme[]
  noise: DraftNoise[]
  totalEntries: number
  overLimit: boolean
}

// 从条目文本提取显式对象：反引号内容、fxri-* 技能名、toolkit 命令与 --flag
function extractScope(text: string): string[] {
  const scopes = new Set<string>()
  for (const matched of text.matchAll(/`([^`]+)`/g)) {
    if (matched[1]) scopes.add(matched[1].trim())
  }
  for (const matched of text.matchAll(new RegExp(`\\b${SKILL_PREFIX}[a-z0-9-]+\\b`, "gi"))) {
    scopes.add(matched[0])
  }
  for (const matched of text.matchAll(/\btoolkit\s+([a-z][a-z0-9-]*)/gi)) {
    if (matched[1]) scopes.add(`toolkit ${matched[1]}`)
  }
  for (const matched of text.matchAll(/(?<!\w)(--[a-z][a-z0-9-]+)/gi)) {
    if (matched[1]) scopes.add(matched[1])
  }
  return [...scopes]
}

// 解析变更集条目行：返回类型与描述；非条目返回 null
function parseEntry(line: string): { type: string; text: string } | null {
  const matched = /^\s*-\s*([^：:\s]+)[：:]\s*(.+)$/.exec(line)
  if (!matched) return null
  const rawType = (matched[1] ?? "").trim()
  return { type: TYPE_ALIASES[rawType] ?? rawType, text: (matched[2] ?? "").trim() }
}

// 判断条目是否为过程性内容
function processReason(text: string): string | null {
  return PROCESS_MARKERS.find((marker) => text.includes(marker)) ?? null
}

// 读取全部待发布变更集条目，按显式对象聚类为草案，过程性条目单列为噪声候选
export function synthesizeDraft(dir = ".changeset"): SynthesisDraft {
  assertNoConsolidatedChangesets(dir)
  if (!existsSync(dir)) return { themes: [], noise: [], totalEntries: 0, overLimit: false }
  const entries: DraftEntry[] = []
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".md") || name === "README.md") continue
    const content = readTextFile(join(dir, name))
    for (const line of content.split(/\r?\n/)) {
      const parsed = parseEntry(line)
      if (parsed) entries.push({ file: name, type: parsed.type, text: parsed.text })
    }
  }

  const noise: DraftNoise[] = []
  const byTheme = new Map<string, DraftEntry[]>()
  for (const entry of entries) {
    if (!(NET_TYPES as readonly string[]).includes(entry.type)) continue
    const reason = processReason(entry.text)
    if (reason) {
      noise.push({ file: entry.file, text: entry.text, reason })
      continue
    }
    const scopes = extractScope(entry.text)
    // 聚类优先级：类型前缀映射的能力主题 > 显式对象标识 > 兜底
    const theme = typeTheme(entry.type) ?? scopes[0] ?? SLOT_THEMES.other
    const list = byTheme.get(theme) ?? []
    list.push(entry)
    byTheme.set(theme, list)
  }

  // 同一主题的多条条目聚为一个主题行；去重后按条目数降序、主题名升序，使草案稳定
  const themes: DraftTheme[] = [...byTheme.entries()]
    .map(([scope, list]) => ({
      scope,
      entries: [...new Map(list.map((entry) => [`${entry.file}\u0000${entry.text}`, entry])).values()],
    }))
    .sort((a, b) => b.entries.length - a.entries.length || a.scope.localeCompare(b.scope, "en"))

  return {
    themes,
    noise,
    totalEntries: entries.length,
    overLimit: themes.length > HIGHLIGHT_MAX,
  }
}

// 渲染综合草案：主题 + 噪声候选 + 超限提示，全部只提示不改文件
export function formatSynthesisDraft(draft: SynthesisDraft): string {
  if (draft.themes.length === 0 && draft.noise.length === 0) return "未发现需要综合的候选"
  const lines: string[] = [`综合草案：${draft.totalEntries} 条变更集条目（只提示，不自动改写）`]
  lines.push("")
  lines.push("主题候选：")
  if (draft.themes.length === 0) lines.push("  （无）")
  for (const theme of draft.themes) {
    lines.push(`- ${theme.scope}（${theme.entries.length} 条）`)
    for (const entry of theme.entries) lines.push(`  - ${entry.text}（${entry.file}｜${entry.type}）`)
  }
  lines.push("")
  lines.push(`噪声候选（过程性，不进主日志）：${draft.noise.length} 条`)
  for (const item of draft.noise) lines.push(`  ${item.file}｜${item.reason}：${item.text}`)
  if (draft.overLimit) {
    lines.push("")
    lines.push(`⚠️ 主题候选超过 ${HIGHLIGHT_MAX} 个，须合并为能力主题后再发版`)
  }
  return lines.join("\n")
}

export interface ReleaseCheckProblem {
  kind: "亮点超限" | "亮点不足" | "破坏性缺迁移" | "过程动词开头" | "过程性内容" | "亮点含子项" | "主区超限" | "概述行不合规" | "版本意图不合规" | "载体结构不合规" | "说明与日志不一致"
  detail: string
}

export interface ReleaseCheckHint {
  kind: "亮点不足" | "主题行过长" | "技术细节偏多" | "本仓变化内部细节"
  detail: string
}

export interface ReleaseCheckResult {
  ok: boolean
  problems: ReleaseCheckProblem[]
  hints: ReleaseCheckHint[]
  highlightCount: number
}

// 版本意图：minor / major 的显式声明，默认 patch
export interface VersionIntent {
  bump: "minor" | "major"
  reason: string
  migration: string
  deprecation: string
}

export interface Section {
  title: string
  lines: string[]
}

// 把版本块切成 `###` 段落；标题前的概述行 / 日期行不进入段落
export function sectionsOf(block: string[]): Section[] {
  const sections: Section[] = []
  let current: Section | null = null
  for (const line of block) {
    if (line.startsWith("### ")) {
      if (current) sections.push(current)
      current = { title: line, lines: [] }
      continue
    }
    if (current) current.lines.push(line)
  }
  if (current) sections.push(current)
  return sections
}

// 段落角色：多段时最后一段是本次亮点、其前是升级必读；单段按标题回退；风格 A 不判角色；本仓变化段不参与
function sectionRoles(block: string[]): { breaking: string[][]; highlights: string[] } {
  const sections = sectionsOf(block).filter((section) => !REPO_TITLES.has(section.title))
  if (sections.length === 0) return { breaking: [], highlights: [] }
  if (sections.length >= 2 && sections.every((section) => SEMANTIC_TITLES.has(section.title))) {
    return { breaking: [], highlights: [] }
  }
  if (sections.length >= 2) {
    return {
      breaking: sections.slice(0, -1).map((section) => section.lines),
      highlights: sections[sections.length - 1]?.lines ?? [],
    }
  }
  const only = sections[0]!
  if (BREAKING_TITLE.test(only.title)) return { breaking: [only.lines], highlights: [] }
  return { breaking: [], highlights: only.lines }
}

// 切分全部版本块：返回版本号与块正文（不含版本标题行），顺序与文件一致
export function versionBlocksOf(text: string): Array<{ version: string; lines: string[] }> {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  const starts: Array<{ version: string; index: number }> = []
  for (let i = 0; i < lines.length; i++) {
    const matched = /^## (\d+\.\d+\.\d+)/.exec(lines[i] ?? "")
    if (matched?.[1]) starts.push({ version: matched[1], index: i })
  }
  return starts.map((start, idx) => {
    const end = idx + 1 < starts.length ? starts[idx + 1]!.index : lines.length
    return { version: start.version, lines: lines.slice(start.index + 1, end) }
  })
}

// 定位最新版本块：从首个版本标题起，到下一个版本标题或文件末尾
export function latestBlock(text: string): string[] {
  return versionBlocksOf(text)[0]?.lines ?? []
}

// 概述行：本次发布：…，句末句号，不超过 80 字
function checkOverview(block: string[], problems: ReleaseCheckProblem[]): void {
  const overview = block.find((line) => line.startsWith("本次发布："))
  if (!overview) {
    problems.push({ kind: "概述行不合规", detail: "缺少「本次发布：…」概述行" })
    return
  }
  if (!overview.endsWith("。")) problems.push({ kind: "概述行不合规", detail: "概述行须以句号结尾" })
  const text = overview.replace(/^本次发布：/, "")
  if (text.length > 80) problems.push({ kind: "概述行不合规", detail: `概述行 ${text.length} 字，上限 80` })
}

// 读取并校验版本意图文件；缺字段、类型不符或与 changeset bump 不一致都报出
function readVersionIntent(file: string, problems: ReleaseCheckProblem[]): VersionIntent | null {
  let raw: unknown
  try {
    raw = JSON.parse(readTextFile(file))
  } catch {
    problems.push({ kind: "版本意图不合规", detail: `${file} 不是合法 JSON` })
    return null
  }
  const data = raw as Partial<VersionIntent> | null
  if (!data || (data.bump !== "minor" && data.bump !== "major")) {
    problems.push({ kind: "版本意图不合规", detail: `${file} 的 bump 须为 minor 或 major` })
    return null
  }
  const bump = data.bump
  for (const field of ["reason", "migration", "deprecation"] as const) {
    if (!String(data[field] ?? "").trim()) {
      problems.push({ kind: "版本意图不合规", detail: `${file} 缺 ${field}` })
    }
  }
  return { bump, reason: String(data.reason ?? ""), migration: String(data.migration ?? ""), deprecation: String(data.deprecation ?? "") }
}

// 版本意图门：默认 patch；minor / major 须显式意图；patch 发版不得残留意图文件
export function checkVersionIntent(projectRoot = process.cwd(), changesetDir = ".changeset"): ReleaseCheckProblem[] {
  const problems: ReleaseCheckProblem[] = []
  const intentFile = singletonPath(projectRoot, "version-intent")
  const intent = existsSync(intentFile) ? readVersionIntent(intentFile, problems) : null
  const bumps = readChangesetSummaries(changesetDir).flatMap((summary) => Object.values(summary.bumps))
  const hasMinorMajor = bumps.some((bump) => bump === "minor" || bump === "major")
  if (!intent) {
    if (hasMinorMajor) problems.push({ kind: "版本意图不合规", detail: `存在 minor / major changeset，但缺少 ${intentFile}` })
    return problems
  }
  if (!bumps.includes(intent.bump)) {
    problems.push({ kind: "版本意图不合规", detail: `版本意图为 ${intent.bump}，但 changeset 中没有对应 bump` })
  }
  return problems
}

// 对最新版本块做门禁：概述、三段式结构、亮点主题数、破坏性迁移、过程动词、主区行数、版本意图
export interface ReleaseCheckOptions {
  // 是否扫描过程性内容：已发布块（存在 v<版本> 标签）跳过，避免新门禁误报历史日志
  processContent?: boolean
  // 是否执行绝对风格检查：已发布块跳过，新块按规范判定
  style?: boolean
}

// 单个版本块的检查：概述、亮点、过程性内容、风格、破坏性迁移与行数；不校验版本意图与发布说明载体
function checkReleaseBlock(block: string[], options: ReleaseCheckOptions, label = "最新版本块"): ReleaseCheckResult {
  const problems: ReleaseCheckProblem[] = []
  const hints: ReleaseCheckHint[] = []
  const sections = sectionsOf(block)
  const styleA = sections.length >= 2 && sections.every((section) => SEMANTIC_TITLES.has(section.title))
  if (!styleA) checkOverview(block, problems)
  const roles = sectionRoles(block)

  const highlights = roles.highlights
    .filter((line) => line.startsWith("- "))
    .filter((line) => !line.startsWith("- Updated dependencies") && !line.startsWith("- 更新依赖"))
  if (highlights.length > HIGHLIGHT_MAX) {
    problems.push({ kind: "亮点超限", detail: `${label} ${highlights.length} 个主题，上限 ${HIGHLIGHT_MAX}` })
  }
  if (highlights.length > 0 && highlights.length < HIGHLIGHT_MIN) {
    hints.push({ kind: "亮点不足", detail: `${label} ${highlights.length} 个主题，建议至少 ${HIGHLIGHT_MIN} 个` })
  }
  for (const item of highlights) {
    if (PROCESS_VERB.test(item)) problems.push({ kind: "过程动词开头", detail: item })
  }
  if (options.processContent !== false) {
    for (const hit of findProcessContents(roles.highlights)) {
      problems.push({ kind: "过程性内容", detail: `${hit.marker}：${hit.line}` })
    }
  }
  if (options.style !== false) {
    problems.push(...findStyleBlockers(roles.highlights))
    hints.push(...findStyleHints(roles.highlights))
    const repoChanges = sections
      .filter((section) => REPO_TITLES.has(section.title))
      .flatMap((section) => section.lines)
    hints.push(...findRepoDetailHints(repoChanges))
  }

  for (const lines of roles.breaking) {
    for (const item of lines.filter((line) => line.startsWith("- "))) {
      if (!MIGRATION_WORDS.some((word) => item.includes(word))) {
        problems.push({ kind: "破坏性缺迁移", detail: item })
      }
    }
  }

  if (block.length > BLOCK_LINE_MAX) {
    problems.push({ kind: "主区超限", detail: `${label} ${block.length} 行，上限 ${BLOCK_LINE_MAX}` })
  }
  return { ok: problems.length === 0, problems, hints, highlightCount: highlights.length }
}

export function checkReleaseChangelog(file: string, options: ReleaseCheckOptions = {}): ReleaseCheckResult {
  if (!existsSync(file)) return { ok: true, problems: [], hints: [], highlightCount: 0 }
  const block = latestBlock(readTextFile(file))
  const result = checkReleaseBlock(block, options)
  result.problems.push(...checkVersionIntent(dirname(file), join(dirname(file), ".changeset")))
  result.ok = result.problems.length === 0
  return result
}

export interface ReleaseHistoryEntry {
  version: string
  ok: boolean
  problems: ReleaseCheckProblem[]
  hints: ReleaseCheckHint[]
  highlightCount: number
}

export interface ReleaseHistoryAuditResult {
  ok: boolean
  total: number
  problemCount: number
  hintCount: number
  entries: ReleaseHistoryEntry[]
}

// 全历史审计：逐版本块按完整口径检查（过程性内容与风格均检查），不校验版本意图与发布说明载体
export function checkReleaseHistory(file: string, options: ReleaseCheckOptions = {}): ReleaseHistoryAuditResult {
  if (!existsSync(file)) return { ok: true, total: 0, problemCount: 0, hintCount: 0, entries: [] }
  const entries: ReleaseHistoryEntry[] = versionBlocksOf(readTextFile(file)).map(({ version, lines }) => {
    const result = checkReleaseBlock(lines, { processContent: true, style: true, ...options }, `版本块 ${version}`)
    return { version, ...result }
  })
  const problemCount = entries.reduce((sum, entry) => sum + entry.problems.length, 0)
  const hintCount = entries.reduce((sum, entry) => sum + entry.hints.length, 0)
  return { ok: problemCount === 0, total: entries.length, problemCount, hintCount, entries }
}

// 渲染全历史审计结果：按版本列问题与提示，通过时给出总块数
export function formatReleaseHistoryAudit(result: ReleaseHistoryAuditResult): string {
  const lines = result.ok
    ? [`CHANGELOG 全历史检查通过（${result.total} 个版本块）`]
    : [`CHANGELOG 全历史检查未通过：${result.problemCount} 项问题，涉及 ${result.entries.filter((entry) => !entry.ok).length} 个版本块`]
  for (const entry of result.entries) {
    if (entry.problems.length === 0 && entry.hints.length === 0) continue
    if (entry.problems.length > 0) {
      lines.push(`  ${entry.version}（问题 ${entry.problems.length} 项）`)
      for (const problem of entry.problems) lines.push(`    ${problem.kind}：${problem.detail}`)
    }
    if (entry.hints.length > 0) {
      lines.push(`  ${entry.version}（提示 ${entry.hints.length} 项）`)
      for (const hint of entry.hints) lines.push(`    ${hint.kind}：${hint.detail}`)
    }
  }
  return lines.join("\n")
}

// 渲染门禁结果：通过给结论，失败列问题，提示单列不影响退出码
export function formatReleaseCheck(result: ReleaseCheckResult): string {
  const lines = result.ok
    ? ["CHANGELOG 版本块检查通过"]
    : [`CHANGELOG 版本块检查未通过：${result.problems.length} 项`]
  for (const problem of result.problems) lines.push(`  ${problem.kind}：${problem.detail}`)
  if (result.hints.length > 0) {
    lines.push(`提示：${result.hints.length} 项（不影响通过）`)
    for (const hint of result.hints) lines.push(`  ${hint.kind}：${hint.detail}`)
  }
  return lines.join("\n")
}
