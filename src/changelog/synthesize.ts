// 发布前综合层：从待发布变更集生成主题草案（只提示不改写），并对 CHANGELOG 版本块做体量门禁
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { readTextFile } from "../read-text"
import { SKILL_PREFIX } from "../skills/prefix"
import { assertNoConsolidatedChangesets } from "./changeset-files"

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

// 过程动词开头：亮点区禁止以此类词开头，须改写成用户视角
const PROCESS_VERB = /^- (补齐|收敛|调整|完善|补充|重构|修改|优化|修复)([：:]|\s|[\u4e00-\u9fa5A-Za-z])/u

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
  const byScope = new Map<string, DraftEntry[]>()
  for (const entry of entries) {
    if (!(NET_TYPES as readonly string[]).includes(entry.type)) continue
    const scopes = extractScope(entry.text)
    if (scopes.length === 0) {
      const reason = processReason(entry.text)
      if (reason) noise.push({ file: entry.file, text: entry.text, reason })
      continue
    }
    for (const scope of scopes) {
      const list = byScope.get(scope) ?? []
      list.push(entry)
      byScope.set(scope, list)
    }
  }

  // 同一条目可能命中多个对象，去重后按条目数降序、对象名升序，使草案稳定
  const themes: DraftTheme[] = [...byScope.entries()]
    .map(([scope, list]) => ({
      scope,
      entries: [...new Map(list.map((entry) => [`${entry.file}\u0000${entry.text}`, entry])).values()],
    }))
    .filter((theme) => theme.entries.length >= 2)
    .sort((a, b) => b.entries.length - a.entries.length || a.scope.localeCompare(b.scope, "en"))

  // 未进入主题且非过程性的条目按类型归为兜底组，避免草案静默丢内容
  const grouped = new Set(themes.flatMap((theme) => theme.entries.map((entry) => `${entry.file}\u0000${entry.text}`)))
  for (const entry of entries) {
    if (!(NET_TYPES as readonly string[]).includes(entry.type)) continue
    const key = `${entry.file}\u0000${entry.text}`
    if (grouped.has(key)) continue
    if (processReason(entry.text)) continue
    const fallback = themes.find((theme) => theme.scope === "其他") ?? { scope: "其他", entries: [] }
    fallback.entries.push(entry)
    if (!themes.includes(fallback)) themes.push(fallback)
  }

  return {
    themes,
    noise,
    totalEntries: entries.length,
    overLimit: themes.reduce((sum, theme) => sum + theme.entries.length, 0) > HIGHLIGHT_MAX,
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
    for (const entry of theme.entries) lines.push(`  ${entry.file}｜${entry.type}：${entry.text}`)
  }
  lines.push("")
  lines.push(`噪声候选（过程性，不进主日志）：${draft.noise.length} 条`)
  for (const item of draft.noise) lines.push(`  ${item.file}｜${item.reason}：${item.text}`)
  if (draft.overLimit) {
    lines.push("")
    lines.push(`⚠️ 亮点候选超过 ${HIGHLIGHT_MAX} 条，须合并为能力主题后再发版`)
  }
  return lines.join("\n")
}

export interface ReleaseCheckProblem {
  kind: "亮点超限" | "亮点不足" | "破坏性缺迁移" | "过程动词开头" | "主区超限"
  detail: string
}

export interface ReleaseCheckResult {
  ok: boolean
  problems: ReleaseCheckProblem[]
}

// 定位最新版本块：从首个版本标题起，到下一个版本标题或文件末尾
function latestBlock(text: string): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n")
  const start = lines.findIndex((line) => /^## \d+\.\d+\.\d+/.test(line))
  if (start < 0) return []
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /^## \d+\.\d+\.\d+/.test(line))
  return end < 0 ? rest : rest.slice(0, end)
}

// 取亮点条目：「升级必读」分组承载迁移信息，不计入亮点体量与过程动词口径
function highlightItems(block: string[]): string[] {
  const items: string[] = []
  let inBreaking = false
  for (const line of block) {
    if (line.startsWith("### ")) {
      inBreaking = line.includes("升级") || line.includes("重大")
      continue
    }
    if (line.startsWith("- ") && !inBreaking) items.push(line)
  }
  return items
}

// 对最新版本块做体量门禁：亮点数、破坏性迁移、过程动词、主区行数
export function checkReleaseChangelog(file: string): ReleaseCheckResult {
  const problems: ReleaseCheckProblem[] = []
  if (!existsSync(file)) return { ok: true, problems }
  const block = latestBlock(readTextFile(file))
  const items = highlightItems(block)
  const highlights = items.filter((line) => !line.startsWith("- Updated dependencies") && !line.startsWith("- 更新依赖"))

  if (highlights.length > HIGHLIGHT_MAX) {
    problems.push({ kind: "亮点超限", detail: `最新版本块 ${highlights.length} 条，上限 ${HIGHLIGHT_MAX}` })
  }
  if (highlights.length > 0 && highlights.length < HIGHLIGHT_MIN) {
    problems.push({ kind: "亮点不足", detail: `最新版本块 ${highlights.length} 条，建议至少 ${HIGHLIGHT_MIN} 条` })
  }
  for (const item of highlights) {
    if (PROCESS_VERB.test(item)) {
      problems.push({ kind: "过程动词开头", detail: item })
    }
  }
  const breaking = block.some((line) => line.startsWith("### ") && (line.includes("重大") || line.includes("升级必读")))
  if (breaking && !block.some((line) => line.includes("迁移"))) {
    problems.push({ kind: "破坏性缺迁移", detail: "含升级必读或重大变更分组但未写迁移路径" })
  }
  if (block.length > BLOCK_LINE_MAX) {
    problems.push({ kind: "主区超限", detail: `最新版本块 ${block.length} 行，上限 ${BLOCK_LINE_MAX}` })
  }
  return { ok: problems.length === 0, problems }
}

// 渲染门禁结果：通过给一行结论，失败列出全部问题
export function formatReleaseCheck(result: ReleaseCheckResult): string {
  if (result.ok) return "CHANGELOG 版本块检查通过"
  const lines = [`CHANGELOG 版本块检查未通过：${result.problems.length} 项`]
  for (const problem of result.problems) lines.push(`  ${problem.kind}：${problem.detail}`)
  return lines.join("\n")
}
