// 任务查询层：读取待完成 / 已归档任务为统一行结构，支持过滤、排序、汇总
// 供 CLI 总览、导出（export.ts）与库 API 复用
import { readFileSync } from "node:fs"
import { join, basename } from "node:path"
import { listTaskFiles, dateFromFileName } from "./scan"
import type { MonthRange } from "./scan"
import { parseArchiveBlocks } from "./archive-block"
import { parseFrontmatter, stripFrontmatter, titleOf } from "./parse"
import { parseDepends } from "./depends"
import { parseMetaSegments } from "./meta"
import { displayRel } from "./paths"
import { asTaskDirs, DEFAULT_TASKS_DIR, type TasksDirInput } from "./defaults"
import { toYmd, todayDash } from "../date"
import { STATUS_ORDER, UNLABELED } from "./types"
import type { TaskRow, TaskView, TaskFilter, TaskSummary } from "./types"

// 读取待完成任务（active）为统一行
export function listActiveTasks(tasksDir = DEFAULT_TASKS_DIR): TaskRow[] {
  const activeDir = join(tasksDir, "active")
  return listTaskFiles(activeDir).map((file) => {
    const content = readFileSync(file, "utf8")
    const fm = parseFrontmatter(content)
    const title = titleOf(content) || basename(file, ".md")
    const status = fm.status || UNLABELED
    const held = heldInfo(status, stripFrontmatter(content), fm.updated || "")
    return {
      view: "待完成",
      title,
      status,
      owner: fm.owner || UNLABELED,
      scope: fm.scope || "-",
      created: fm.created || dateFromFileName(file),
      updated: fm.updated || "",
      completed: fm.completed || "",
      depends: parseDepends(fm.depends_on),
      file: displayRel(tasksDir, file),
      batch: parseBatch(stripFrontmatter(content)),
      heldDays: held.days ?? undefined,
      heldDaysApprox: held.approx || undefined,
    }
  })
}

// 搁置日期行：搁置节四行之一，形如 `- 搁置日期：2026-11-20`
const HELD_DATE_RE = /^\s*[-*+]\s*搁置日期\s*[：:]\s*(\d{4}-\d{1,2}-\d{1,2})\s*$/m

// 日期差（天）：两端都按 UTC 零点解析，日差不随运行环境时区变化；未来日期按 0 计（check 已就未来日期告警）
function heldDayDiff(date: string): number | null {
  const m = date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (!m) return null
  const today = todayDash().split("-").map(Number)
  const end = Date.UTC(today[0] ?? 1970, (today[1] ?? 1) - 1, today[2] ?? 1)
  const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const diff = Math.round((end - start) / 86_400_000)
  return diff > 0 ? diff : 0
}

// 搁置天数：以正文「搁置日期」为准；缺该行（旧档或不合规档）时回落 updated 并标记近似
function heldInfo(status: string, body: string, updated: string): { days: number | null; approx: boolean } {
  if (status !== "搁置") return { days: null, approx: false }
  const hit = body.match(HELD_DATE_RE)
  if (hit?.[1]) return { days: heldDayDiff(hit[1]), approx: false }
  const compact = updated.trim().match(/^(\d{4})(\d{2})(\d{2})$/)
  if (!compact) return { days: null, approx: false }
  return { days: heldDayDiff(`${compact[1]}-${compact[2]}-${compact[3]}`), approx: true }
}

// 从块元数据行提取 负责人/状态/范围（复用公共解析，缺省兜底）
function parseMetaLine(metaLine: string | null): { owner: string; status: string; scope: string } {
  const seg = parseMetaSegments(metaLine)
  return { owner: seg.owner || UNLABELED, status: seg.status || "已完成", scope: seg.scope || "-" }
}

// 读取已归档任务（archive/**/*.md 的任务块）为统一行；months 为月份目录白名单（日期过滤下推，跳过范围外目录）
export function listArchivedTasks(tasksDir = DEFAULT_TASKS_DIR, months?: MonthRange): TaskRow[] {
  const archiveDir = join(tasksDir, "archive")
  const rows: TaskRow[] = []
  for (const file of listTaskFiles(archiveDir, months)) {
    const content = readFileSync(file, "utf8")
    for (const b of parseArchiveBlocks(content).blocks) {
      const meta = parseMetaLine(b.metaLine)
      rows.push({
        view: "已归档",
        title: b.title,
        status: meta.status,
        owner: meta.owner,
        scope: meta.scope,
        // 创建日期从块标题恢复（YYYYMMDD-负责人-简述 命名规范，与 active 行同格式）；标题不规范的块为空
        created: b.title.match(/^(\d{8})-/)?.[1] ?? "",
        updated: "",
        completed: b.completed,
        depends: [],
        file: displayRel(tasksDir, file),
        batch: parseBatch(b.body),
      })
    }
  }
  return rows
}

// 范围字段多值拆分：scope 以半角加号分隔多值（web+server），逐段去首尾空白并忽略空段
export function splitScope(value: string): string[] {
  return value.split("+").map((s) => s.trim()).filter(Boolean)
}

// 批次行解析：正文 `> 批次：第 N 批（共 M 批）`，兼容全角/半角冒号与行首空白；缺省归「未分批」
export function parseBatch(body: string): string {
  const hit = body.match(/^\s*>?\s*批次\s*[：:]\s*(第\s*\d+\s*批)/m)
  return hit ? (hit[1] as string).replace(/\s+/g, "") : "未分批"
}

// scope 命中：过滤值（CLI 侧已按逗号拆多值）与任务范围任一段相等即命中；
// 覆盖单段标签（scope: web）与加号复合标签（scope: web+server），避免整串精确匹配漏掉复合归属
function scopeHit(v: string | string[] | undefined, target: string): boolean {
  if (v === undefined) return true
  const want = Array.isArray(v) ? v : [v]
  const have = splitScope(target)
  return want.some((w) => have.includes(w))
}

// 命中集合式过滤（owner/status 整串精确；scope 走分段命中；三者均支持多值）
function inMatch(v: string | string[] | undefined, target: string): boolean {
  if (v === undefined) return true
  return Array.isArray(v) ? v.includes(target) : v === target
}

// 单行是否命中过滤条件（owner/status 精确匹配、scope 分段命中任一；时间：待完成看创建/更新，已归档看完成时间）
function matchRow(r: TaskRow, f: TaskFilter): boolean {
  if (!inMatch(f.owner, r.owner)) return false
  if (!scopeHit(f.scope, r.scope)) return false
  if (!inMatch(f.status, r.status)) return false
  if (f.date || f.since || f.until) {
    const since = f.date ? toYmd(f.date) : toYmd(f.since || "")
    const until = f.date ? toYmd(f.date) : toYmd(f.until || "")
    if (!since && !until) return false
    const cands = r.view === "已归档" ? [toYmd(r.completed)] : [toYmd(r.created), toYmd(r.updated)].filter(Boolean)
    const hit = cands.some((d) => d && (!since || d >= since) && (!until || d <= until))
    if (!hit) return false
  }
  return true
}

// 行展示日期：已归档用完成时间，待完成用创建日（无则依次回退更新/完成）
export function displayDate(r: TaskRow): string {
  if (r.view === "已归档") return toYmd(r.completed)
  return toYmd(r.created || r.updated || r.completed)
}

// 行排序时间键：yyyymmddHHmm 数字串（无时间部分补 0000），用于组内倒序
function timeKey(r: TaskRow): string {
  const raw = r.view === "已归档" ? r.completed : r.completed || r.updated || r.created
  const date = toYmd(raw)
  if (!date) return ""
  const hm = raw.match(/(\d{1,2}):(\d{2})/)
  const hh = hm?.[1] ?? ""
  const mm = hm?.[2] ?? ""
  return date.replace(/-/g, "") + (hm ? `${hh.padStart(2, "0")}${mm}` : "0000")
}

// 按状态分组顺序平铺（组内时间倒序），终端与导出统一使用该顺序
export function orderRows(rows: TaskRow[]): TaskRow[] {
  const order = new Map(STATUS_ORDER.map((s, i) => [s, i]))
  return [...rows].sort((a, b) => {
    const ai = order.get(a.status) ?? STATUS_ORDER.length
    const bi = order.get(b.status) ?? STATUS_ORDER.length
    if (ai !== bi) return ai - bi
    const byTime = timeKey(b).localeCompare(timeKey(a))
    if (byTime !== 0) return byTime
    // 时间并列时按文件相对路径与标题升序稳定定序，不依赖目录遍历顺序
    return a.file.localeCompare(b.file, "zh") || a.title.localeCompare(b.title, "zh")
  })
}

// 汇总统计
export function buildSummary(rows: TaskRow[]): TaskSummary {
  const byStatus: Record<string, number> = {}
  const byOwner: Record<string, number> = {}
  const byScope: Record<string, number> = {}
  const byBatch: Record<string, number> = {}
  const bump = (map: Record<string, number>, key: string) => {
    map[key] = (map[key] || 0) + 1
  }
  for (const r of rows) {
    bump(byStatus, r.status)
    bump(byOwner, r.owner)
    // 范围多值拆段各计；空值 / 缺省归「未标注」，与看板展示口径一致
    const scopes = splitScope(r.scope)
    for (const seg of scopes.length > 0 ? scopes : [UNLABELED]) bump(byScope, seg === "-" ? UNLABELED : seg)
    bump(byBatch, r.batch || "未分批")
  }
  return { total: rows.length, byStatus, byOwner, byScope, byBatch }
}

// 由时间过滤推导归档月份目录白名单（YYYYMM 闭区间）：命中判定仍由 matchRow 负责，
// 这里只做读盘范围收窄；无时间条件或条件均不可解析时返回 undefined（退回全量读取，语义不变）
function monthRangeFrom(f: TaskFilter): MonthRange | undefined {
  if (!f.date && !f.since && !f.until) return undefined
  const since = f.date ? toYmd(f.date) : toYmd(f.since || "")
  const until = f.date ? toYmd(f.date) : toYmd(f.until || "")
  if (!since && !until) return undefined
  const toMonth = (d: string) => d.slice(0, 7).replace("-", "")
  return { since: since ? toMonth(since) : undefined, until: until ? toMonth(until) : undefined }
}

// 合并视图行键：同一相对路径（归档块再加标题）视为同一对象，新目录在前时保留新目录条目
function rowMergeKey(row: TaskRow): string {
  return row.view === "已归档" ? `${row.view}:${row.file}:${row.title}` : `${row.view}:${row.file}`
}

// 查询主入口：按视图读取 + 过滤 + 排序，返回行与汇总；传入多目录时按只读合并视图去重（新目录优先）
export function queryTasks(
  tasksDir: TasksDirInput = DEFAULT_TASKS_DIR,
  view: TaskView = "active",
  filter: TaskFilter = {},
): { rows: TaskRow[]; summary: TaskSummary } {
  const dirs = asTaskDirs(tasksDir)
  const rows: TaskRow[] = []
  const seen = new Set<string>()
  const pushRows = (list: TaskRow[]): void => {
    for (const row of list) {
      const key = rowMergeKey(row)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push(row)
    }
  }
  for (const dir of dirs) {
    if (view === "active" || view === "all") pushRows(listActiveTasks(dir))
    if (view === "archived" || view === "all") pushRows(listArchivedTasks(dir, monthRangeFrom(filter)))
  }
  const filtered = rows.filter((r) => matchRow(r, filter))
  const ordered = orderRows(filtered)
  return { rows: ordered, summary: buildSummary(ordered) }
}
