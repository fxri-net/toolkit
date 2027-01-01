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

// 仓库过程短语：无一次性对象可辨、只在过程语境出现的工程短语，只作用于面向用户的概述行与亮点
// 「单测」「回归测试」「快照用例」这类交付物词不入列——它们是升级后仍存在的交付，按判据允许
export const PROCESS_LOG_MARKERS = [
  "变更集登记", "仓库规则", "源仓库", "版本面", "版本增量", "门禁登记",
  "仓库自检", "派生自检", "本地自检", "scripts/", "AGENTS.md",
  ".trae/rules", "fixture", "mock",
  "scope.md", "Task:", "载体标记", "归档口径", "任务存档",
]

// 绝对风格：主题固定单行、主题行提示上限、技术细节提示；不以任何上一版本为基准
const THEME_LINE_MAX = 100
const IMPLEMENTATION_TOKEN = /`--[a-z]|\.(json|ya?ml)\b|schemas\/|canonical|surfaceAudit|COPILOT_HOME/i

// 发布说明检查规则：结构项固定阻断；内容项按规则级别生效，缺省全部提示，项目可按规则调级
export const LINT_RULES = ["process-record", "repo-asset", "internal-detail", "theme-length"] as const
export type LintRule = (typeof LINT_RULES)[number]
export type LintLevel = "off" | "warn" | "error"
const LINT_LEVELS: readonly string[] = ["off", "warn", "error"]

export interface LintPolicy {
  levels: Record<LintRule, LintLevel>
}

// 发布面：文件精确匹配 + 目录前缀匹配；null 表示无来源，repo-asset 规则跳过
export interface SurfaceRules {
  files: Set<string>
  prefixes: string[]
}

// 规则输入：策略与发布面由调用方从项目配置解析，纯函数便于测试
export interface LintInput {
  policy?: LintPolicy
  surface?: SurfaceRules | null
  // 过程记录与仓库资产 / 内部细节是否检查（已发布块可关）；主题行长度由 style 控制
  process?: boolean
  style?: boolean
}

export function defaultLintPolicy(): LintPolicy {
  return { levels: { "process-record": "warn", "repo-asset": "warn", "internal-detail": "warn", "theme-length": "warn" } }
}

// 解析 changelog.lint：规则名 → 级别的对象映射；未知规则、非法级别或非对象均告警后忽略（C-26）
export function resolveLintPolicy(raw?: unknown): LintPolicy {
  const policy = defaultLintPolicy()
  if (raw === undefined) return policy
  if (Array.isArray(raw) || typeof raw !== "object" || raw === null) {
    console.warn("⚠️ changelog.lint 须为「规则: 级别」对象，已按缺省级别处理")
    return policy
  }
  for (const [rule, level] of Object.entries(raw as Record<string, unknown>)) {
    if (!(LINT_RULES as readonly string[]).includes(rule)) {
      console.warn(`⚠️ 未知发布说明检查规则「${rule}」，已忽略（可用：${LINT_RULES.join(" / ")}）`)
      continue
    }
    if (typeof level !== "string" || !LINT_LEVELS.includes(level)) {
      console.warn(`⚠️ 规则「${rule}」的级别不合法，已忽略（可用：off / warn / error）`)
      continue
    }
    policy.levels[rule as LintRule] = level as LintLevel
  }
  return policy
}

// 发布面来源：配置条目与 package.json files 合并（配置用于非 Node 项目与补充源码 / 文档目录）；都无则返回 null
export function resolveSurface(configured: unknown, root: string): SurfaceRules | null {
  const entries: string[] = []
  if (configured !== undefined) {
    if (Array.isArray(configured)) entries.push(...configured.filter((item): item is string => typeof item === "string"))
    else console.warn("⚠️ changelog.surface 须为字符串数组，已忽略")
  }
  const manifest = join(root, "package.json")
  if (existsSync(manifest)) {
    try {
      const parsed = JSON.parse(readTextFile(manifest).replace(/^\uFEFF/, "")) as { files?: unknown }
      if (Array.isArray(parsed.files)) entries.push(...parsed.files.filter((item): item is string => typeof item === "string"))
    } catch {
      // 清单损坏不阻断：只按配置条目判定
    }
  }
  const files = new Set<string>()
  const prefixes: string[] = []
  for (const raw of entries) {
    const entry = String(raw).replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "").trim()
    if (!entry) continue
    if (/\.[^/]+$/.test(entry)) files.add(entry)
    else prefixes.push(`${entry}/`)
  }
  if (files.size === 0 && prefixes.length === 0) return null
  return { files, prefixes }
}

// 行内豁免：条目末尾 <!-- lint-ignore: 规则名[,规则名] -->，写入与展示前剥离；* 表示整行豁免
const LINT_IGNORE_RE = /<!--\s*lint-ignore:\s*([^>]+?)\s*-->\s*$/

export function stripLintIgnore(line: string): { text: string; ignored: Set<string> } {
  const matched = LINT_IGNORE_RE.exec(line)
  if (!matched) return { text: line, ignored: new Set() }
  const ignored = new Set((matched[1] ?? "").split(/[,\s]+/).filter(Boolean))
  return { text: line.slice(0, matched.index).trimEnd(), ignored }
}

// —— 过程判定声明块：判据、闭集与角色策略只在这里维护，判定函数不写特例 ——
// 判据：日志只写升级后仍成立的持久事实（产物、指标、行为）；一次性对象及其加工、一次性状态属过程
// 一次性对象：只在某一次操作里出现、终态产物中不保留的东西；量词取阿拉伯数字，避免把「一次 / 三条」这类口语计数当成实例
// 「未提交」描述状态而非产物，用零宽断言排除
const ONCE_OBJECTS = ["(?<!未)提交", "变更集", "版本块", "归档块", "日志块", "任务档"]
// 加工动作：只收不会出现在能力描述里的词；合并 / 迁移 / 拆分在能力句里同样常见，不入列
const ONCE_ACTIONS = ["整理", "压缩", "重写", "收敛", "整合", "重排"]
const alt = (items: string[]) => items.join("|")
// 一次性状态：测试类主体的完成态；后接 文件 / 用例 / 项 时是名词短语，不算状态断言
const STATE_SUBJECT = /(测试|单测|用例|断言)/
const STATE_WORDS = /(通过|全绿|转绿)|失败(?!文件|用例|项)/
// 量化证据：数字加通用量词或单位，指标与计数都适用，不枚举具体指标
const QUANTITY = /\d+(?:\.\d+)?\s*(?:个|条|项|次|行|%|s|ms|秒|分钟|倍)|全量|全部/

export interface ProcessSignal {
  label: string
  match: (body: string) => boolean
}

export const PROCESS_RECORD_SIGNALS: ProcessSignal[] = [
  {
    label: "一次性对象计数",
    match: (body) =>
      new RegExp(`\\d+\\s*(?:条|个|次)[^。；]{0,6}(?:${alt(ONCE_OBJECTS)})`).test(body) ||
      new RegExp(`(?:${alt(ONCE_OBJECTS)})[^。；]{0,6}\\d+\\s*(?:条|个|次)`).test(body),
  },
  {
    label: "一次性产物加工",
    match: (body) =>
      new RegExp(`(?:${alt(ONCE_ACTIONS)})[^。；]{0,2}(?:${alt(ONCE_OBJECTS)})`).test(body) ||
      new RegExp(`(?:${alt(ONCE_OBJECTS)})[^。；]{0,2}(?:${alt(ONCE_ACTIONS)})`).test(body),
  },
  { label: "一次性状态", match: (body) => STATE_SUBJECT.test(body) && STATE_WORDS.test(body) && QUANTITY.test(body) },
  { label: "内部技能版本号", match: (body) => /`fxri-[a-z0-9-]+`[^。；]{0,24}\d+\.\d+\.\d+/.test(body) },
  { label: "仓库过程短语", match: (body) => PROCESS_LOG_MARKERS.some((item) => body.includes(item)) },
]

// 分区角色：概述行、亮点、本仓变化共用同一信号目录；仓库过程短语只作用于面向用户的亮点（工程词不进用户段，
// 概述行与本仓变化本就允许工程语汇）；升级必读写用户迁移动作（含脚本与断言），只判一次性对象计数与内部版本号
export type LintRole = "overview" | "highlights" | "repo" | "breaking"
const ALL_SIGNALS = PROCESS_RECORD_SIGNALS.map((signal) => signal.label)
const WITHOUT_PHRASES = new Set(ALL_SIGNALS.filter((label) => label !== "仓库过程短语"))
const ROLE_SIGNALS: Record<LintRole, Set<string>> = {
  overview: WITHOUT_PHRASES,
  highlights: new Set(ALL_SIGNALS),
  repo: WITHOUT_PHRASES,
  breaking: new Set(["一次性对象计数", "内部技能版本号"]),
}

function processDetail(body: string, role: LintRole): string | null {
  for (const signal of PROCESS_RECORD_SIGNALS) {
    if (!ROLE_SIGNALS[role].has(signal.label)) continue
    if (signal.match(body)) return `${signal.label}：${body}`
  }
  return null
}

// 条目中的路径形态对象：反引号内且含路径分隔符，用于发布面归属判定
function pathTokens(text: string): string[] {
  const tokens: string[] = []
  for (const matched of text.matchAll(/`([^`\n]+)`/g)) {
    const token = (matched[1] ?? "").trim().replace(/^\.\//, "")
    if (!token.includes("/") || /^[a-z]+:\/\//i.test(token)) continue
    tokens.push(token)
  }
  return tokens
}

// 发布面归属：文件精确匹配或目录前缀匹配
function inSurface(token: string, surface: SurfaceRules): boolean {
  return surface.files.has(token) || surface.prefixes.some((prefix) => token.startsWith(prefix))
}

// 统一判定入口：概述行、亮点、本仓变化与升级必读共用同一套过程信号；载体校验与日志块校验都调用这里
export function lintReleaseSections(
  sections: { overview?: string[]; highlights?: string[]; repo?: string[]; breaking?: string[] },
  input: LintInput = {},
): { problems: ReleaseCheckProblem[]; hints: ReleaseCheckHint[] } {
  const policy = input.policy ?? defaultLintPolicy()
  const problems: ReleaseCheckProblem[] = []
  const hints: ReleaseCheckHint[] = []
  type LintKind = "过程性内容" | "仓库资产混入" | "本仓变化内部细节" | "主题行过长"
  const emit = (rule: LintRule, kind: LintKind, detail: string): void => {
    const level = policy.levels[rule]
    if (level === "off") return
    if (level === "error") problems.push({ kind, detail: `${rule}：${detail}` })
    else hints.push({ kind, detail: `${rule}：${detail}` })
  }
  const process = input.process !== false
  const style = input.style !== false
  const checkProcess = (raw: string, role: LintRole): void => {
    if (!process) return
    const { text, ignored } = stripLintIgnore(raw)
    const body = text.replace(/^- /, "").trim()
    if (!body || ignored.has("*") || ignored.has("process-record")) return
    const detail = processDetail(body, role)
    if (detail) emit("process-record", "过程性内容", detail)
  }
  for (const raw of sections.overview ?? []) checkProcess(raw, "overview")
  for (const raw of sections.breaking ?? []) checkProcess(raw, "breaking")
  for (const raw of sections.highlights ?? []) {
    const { text, ignored } = stripLintIgnore(raw)
    const body = text.replace(/^- /, "").trim()
    if (!body || ignored.has("*")) continue
    checkProcess(raw, "highlights")
    if (process && input.surface && !ignored.has("repo-asset")) {
      const outside = pathTokens(body).find((token) => !inSurface(token, input.surface!))
      if (outside) emit("repo-asset", "仓库资产混入", `${outside}：${body}`)
    }
    if (style && raw.startsWith("- ") && !ignored.has("theme-length") && body.length > THEME_LINE_MAX) {
      emit("theme-length", "主题行过长", `${body.length} 字：${body}`)
    }
  }
  if (process) {
    for (const raw of sections.repo ?? []) {
      const { text, ignored } = stripLintIgnore(raw)
      const body = text.replace(/^- /, "").trim()
      if (!body || ignored.has("*")) continue
      checkProcess(raw, "repo")
      if (!ignored.has("internal-detail")) {
        const hit = REPO_DETAIL_MARKERS.find((item) => item.pattern.test(body))
        if (hit) emit("internal-detail", "本仓变化内部细节", `${hit.label}：${body}`)
      }
    }
  }
  return { problems, hints }
}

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

// 绝对风格提示：技术细节偏多（命令 / 配置键作对象时保留，不判失败）；主题行长度由 theme-length 规则负责
export function findStyleHints(lines: string[]): Array<{ kind: "技术细节偏多"; detail: string }> {
  const hints: Array<{ kind: "技术细节偏多"; detail: string }> = []
  for (const line of lines.filter((item) => item.startsWith("- "))) {
    const text = line.replace(/^- /, "")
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

// 条目建议去向：有发布面时按路径对象归属给建议，无发布面不臆判
function suggestionOf(text: string, surface?: SurfaceRules | null): string {
  if (!surface) return ""
  const tokens = pathTokens(text)
  if (tokens.length === 0) return "｜建议：亮点（待综合）"
  return tokens.every((token) => inSurface(token, surface)) ? "｜建议：亮点" : "｜建议：本仓变化"
}

// 渲染综合草案：主题 + 噪声候选 + 超限提示，全部只提示不改文件
export function formatSynthesisDraft(draft: SynthesisDraft, lint: LintInput = {}): string {
  if (draft.themes.length === 0 && draft.noise.length === 0) return "未发现需要综合的候选"
  const lines: string[] = [`综合草案：${draft.totalEntries} 条变更集条目（只提示，不自动改写）`]
  lines.push("")
  lines.push("主题候选：")
  if (draft.themes.length === 0) lines.push("  （无）")
  for (const theme of draft.themes) {
    lines.push(`- ${theme.scope}（${theme.entries.length} 条）`)
    for (const entry of theme.entries) lines.push(`  - ${entry.text}（${entry.file}｜${entry.type}${suggestionOf(entry.text, lint.surface)}）`)
  }
  lines.push("")
  lines.push(`噪声候选（过程性，不进主日志）：${draft.noise.length} 条`)
  for (const item of draft.noise) lines.push(`  ${item.file}｜${item.reason}：${item.text}（建议：丢弃）`)
  if (draft.overLimit) {
    lines.push("")
    lines.push(`⚠️ 主题候选超过 ${HIGHLIGHT_MAX} 个，须合并为能力主题后再发版`)
  }
  return lines.join("\n")
}

export interface ReleaseCheckProblem {
  kind:
    | "亮点超限"
    | "亮点不足"
    | "破坏性缺迁移"
    | "过程动词开头"
    | "过程性内容"
    | "仓库资产混入"
    | "亮点含子项"
    | "主区超限"
    | "概述行不合规"
    | "版本意图不合规"
    | "载体结构不合规"
    | "说明与日志不一致"
    | "主题行过长"
    | "本仓变化内部细节"
  detail: string
}

export interface ReleaseCheckHint {
  kind: "亮点不足" | "主题行过长" | "技术细节偏多" | "本仓变化内部细节" | "过程性内容" | "仓库资产混入"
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
  // 规则级别：缺省全部提示；项目按 changelog.lint 调级
  policy?: LintPolicy
  // 发布面：缺省不判仓库资产归属（非 Node 项目与无清单项目不臆判）
  surface?: SurfaceRules | null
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
  const repoChanges = sections
    .filter((section) => REPO_TITLES.has(section.title))
    .flatMap((section) => section.lines)
  const overviewLines = block.filter((line) => line.startsWith("本次发布："))
  if (options.processContent !== false || options.style !== false) {
    const linted = lintReleaseSections(
      { overview: overviewLines, highlights: roles.highlights, repo: repoChanges, breaking: roles.breaking.flat() },
      {
        policy: options.policy,
        surface: options.surface,
        process: options.processContent !== false,
        style: options.style !== false,
      },
    )
    problems.push(...linted.problems)
    hints.push(...linted.hints)
  }
  if (options.style !== false) {
    problems.push(...findStyleBlockers(roles.highlights))
    hints.push(...findStyleHints(roles.highlights))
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

// 全历史审计的规则级别：内容规则最高只到提示——已发布块是不可变快照，审计只暴露口径偏差，不为历史事实改写版本块
function capContentPolicy(policy?: LintPolicy): LintPolicy {
  const levels = { ...(policy ?? defaultLintPolicy()).levels }
  for (const rule of LINT_RULES) if (levels[rule] === "error") levels[rule] = "warn"
  return { levels }
}

// 全历史审计：逐版本块按完整口径检查（过程性内容与风格均检查），不校验版本意图与发布说明载体
export function checkReleaseHistory(file: string, options: ReleaseCheckOptions = {}): ReleaseHistoryAuditResult {
  if (!existsSync(file)) return { ok: true, total: 0, problemCount: 0, hintCount: 0, entries: [] }
  const entries: ReleaseHistoryEntry[] = versionBlocksOf(readTextFile(file)).map(({ version, lines }) => {
    const result = checkReleaseBlock(lines, { processContent: true, style: true, ...options, policy: capContentPolicy(options.policy) }, `版本块 ${version}`)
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
export function formatReleaseCheck(result: ReleaseCheckResult, subject = "CHANGELOG 版本块"): string {
  const lines = result.ok
    ? [`${subject}检查通过`]
    : [`${subject}检查未通过：${result.problems.length} 项`]
  for (const problem of result.problems) lines.push(`  ${problem.kind}：${problem.detail}`)
  if (result.hints.length > 0) {
    lines.push(`提示：${result.hints.length} 项（不影响通过）`)
    for (const hint of result.hints) lines.push(`  ${hint.kind}：${hint.detail}`)
  }
  return lines.join("\n")
}
