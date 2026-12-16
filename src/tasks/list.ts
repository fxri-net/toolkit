import { readFileSync } from "node:fs"
import { join, basename } from "node:path"
import { parseFrontmatter, stripFrontmatter, titleOf } from "./parse"
import { listTaskFiles, dateFromFileName } from "./scan"
import { redactText } from "../privacy/redact"
import { queryTasks, displayDate } from "./query"
import { STATUS_ORDER, UNLABELED } from "./types"
import type { Task, TaskRow, TaskView, TaskFilter, TaskSummary } from "./types"
import { line } from "../term-style"
import { asTaskDirs, DEFAULT_TASKS_DIR, type TasksDirInput } from "./defaults"
import { displayRel } from "./paths"

// 读取 active 目录下的任务列表；多目录合并时同名任务以先出现的目录为准
export function listTasks(tasksDir: TasksDirInput = DEFAULT_TASKS_DIR): Task[] {
  const tasks: Task[] = []
  const seen = new Set<string>()
  for (const dir of asTaskDirs(tasksDir)) {
    const activeDir = join(dir, "active")
    for (const file of listTaskFiles(activeDir)) {
      const rel = displayRel(dir, file)
      if (seen.has(rel)) continue
      seen.add(rel)
      const content = readFileSync(file, "utf8")
      const fm = parseFrontmatter(content)
      const title = titleOf(content) || basename(file, ".md")
      tasks.push({
        file,
        name: basename(file, ".md"),
        date: dateFromFileName(file),
        title,
        frontmatter: fm as Task["frontmatter"],
        body: stripFrontmatter(content).trim(),
      })
    }
  }
  return tasks
}

// 输出任务总览（active）：复用 board 渲染，保证分组顺序/日期口径/文案与 CLI 一致
export function printTasks(tasksDir: TasksDirInput = DEFAULT_TASKS_DIR, redact = true): void {
  printTaskBoard(tasksDir, "active", {}, redact)
}

// 按视图打印任务（分组展示 + 汇总）；视图过滤结果为空时区分「有过滤」与「视图本身为空」
export function printTaskBoard(tasksDir: TasksDirInput = DEFAULT_TASKS_DIR, view: TaskView = "active", filter: TaskFilter = {}, redact = true): void {
  const { rows, summary } = queryTasks(tasksDir, view, filter)
  renderTaskBoard(rows, summary, view, filter, redact)
}

// 搁置天数阈值：超过前者加警示，超过后者建议终结（文档与台账按此口径引用）
export const HELD_WARN_DAYS = 90
export const HELD_TERMINATE_DAYS = 365

// 搁置行后缀：仅待完成视图中的搁置行显示天数；超过阈值时附警示
function heldSuffix(r: TaskRow): string {
  if (r.view === "已归档" || r.heldDays == null) return ""
  const approx = r.heldDaysApprox ? "（近似）" : ""
  const flag = r.heldDays > HELD_TERMINATE_DAYS ? " ⚠️ 建议终结" : r.heldDays > HELD_WARN_DAYS ? " ⚠️" : ""
  return `　搁置 ${r.heldDays} 天${approx}${flag}`
}

// 总览渲染选项：工作区聚合时由调用方统一打印项目标题与合并汇总，分段内不再重复
export interface BoardRenderOptions {
  heading?: boolean
  summary?: boolean
}

// 渲染任务总览：接收已算好的查询结果，供调用方复用（避免同一视图重复查询）
export function renderTaskBoard(
  rows: TaskRow[],
  summary: TaskSummary,
  view: TaskView = "active",
  filter: TaskFilter = {},
  redact = true,
  options: BoardRenderOptions = {},
): void {
  const viewName = view === "active" ? "待完成" : view === "archived" ? "已归档" : "待完成 + 已归档"
  if (options.heading !== false) console.log(`任务总览（${viewName}）：\n`)
  if (rows.length === 0) {
    const hasFilter = Object.values(filter).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v)))
    if (hasFilter) console.log(line.hint("无匹配任务"))
    else if (view === "archived") console.log(line.hint("当前无已归档任务"))
    else if (view === "all") console.log(line.hint("当前无任务"))
    else console.log(line.hint("当前无待完成任务"))
    return
  }
  const grouped: Record<string, TaskRow[]> = {}
  for (const r of rows) (grouped[r.status] ||= []).push(r)
  // 已知状态按 STATUS_ORDER 顺序展示，未知状态（如笔误）按字典序兜底分组，避免静默丢弃
  const extras = Object.keys(grouped).filter((s) => !STATUS_ORDER.includes(s)).sort()
  for (const status of [...STATUS_ORDER, ...extras]) {
    const list = grouped[status] || []
    if (list.length === 0) continue
    console.log(`【${status}】${list.length} 项`)
    for (const r of list) {
      const tag = view === "all" ? `${r.view} ` : ""
      console.log(`  ${displayDate(r)}  ${tag}${(r.owner || UNLABELED).padEnd(8)}  ${redactText(r.title, redact)}（${r.scope || "-"}）${heldSuffix(r)}`)
    }
    console.log("")
  }
  if (options.summary !== false) printBoardSummary(summary)
}

// 汇总渲染：状态 / 负责人 / 范围 / 批次四类分布，看板与 stats 共用同一维度；
// includeTotal 控制是否输出总数行（stats 已有自己的样本口径，避免重复）
export function renderSummaryLines(summary: TaskSummary, includeTotal = true): string[] {
  const lines: string[] = []
  if (includeTotal) lines.push(`共 ${summary.total} 个任务`)
  const statuses = STATUS_ORDER.filter((s) => summary.byStatus[s])
  const extras = Object.keys(summary.byStatus).filter((s) => !STATUS_ORDER.includes(s))
  const parts = statuses.map((s) => `${s} ${summary.byStatus[s]}`)
  if (extras.length > 0) parts.push(`其他 ${extras.reduce((a, k) => a + (summary.byStatus[k] ?? 0), 0)}`)
  if (parts.length > 0) lines.push(`按状态：${parts.join("　")}`)
  // 各维度按计数降序展示，计数相同保持插入顺序
  const desc = (map?: Record<string, number>) =>
    Object.entries(map ?? {})
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join("　")
  const owner = desc(summary.byOwner)
  if (owner) lines.push(`按负责人：${owner}`)
  const scope = desc(summary.byScope)
  if (scope) lines.push(`按范围：${scope}`)
  const batch = desc(summary.byBatch)
  if (batch) lines.push(`按批次：${batch}`)
  return lines
}

// 打印汇总统计（终端末尾）
function printBoardSummary(summary: TaskSummary): void {
  for (const text of renderSummaryLines(summary)) console.log(text)
}
