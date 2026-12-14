// 进度汇报：简报只汇报当前任务阶段结束时的状态；统计行只做计划内状态统计；两者都不参与业务逻辑
import { basename } from "node:path"
import { titleOf } from "./parse"
import { PLAN_TYPES, parsePlanTable, planRowBehavior, type PlanRow, type PlanRowType } from "./plan"
import type { PlanTask } from "./plan-progress"
import { DONE_STATUSES, OPEN_STATUSES, STATUS_ORDER, type TaskStatus } from "./types"

// 简报：进度 = 任务行结束数量 / 本次授权执行的任务行总数；提交号可为空（无提交）
export interface BriefReport {
  kind: "brief"
  ended: number
  total: number
  commit: string
  task: string
  // 当前任务实际状态；读不到时省略
  status?: string
  next: string
  // 非任务行（仅建档 / 过程 / 分析）收口情况：只作补充展示，不改变任务行进度分母
  nonTask?: { ended: number; total: number }
}

// 统计行：在简报后追加一行纯统计，按全部计划行的类型与真实状态计数
export interface StatisticsReport extends Omit<BriefReport, "kind"> {
  kind: "statistics"
  typeCounts: Array<{ type: PlanRowType; count: number }>
  statusCounts: Array<{ status: string; count: number }>
}

export type ProgressReport = BriefReport | StatisticsReport

export interface ReportInput {
  file: string
  // 归档块正文（含计划位置）
  content: string
  // 提交短哈希；无提交的阶段汇报传空串
  commit: string
  // 按计划哈希扫描到的任务块
  planTasks?: PlanTask[] | null
  // 计划表原文：任务行驱动进度与下一步，全部行进入统计
  planTable?: string | null
}

export interface PlanPosition {
  current: number
  total: number
  next: string
}

// 统计行状态展示顺序：已完成、已放弃、阻塞、搁置、进行中、待办；索引取自 STATUS_ORDER，避免内联状态数组
const STAT_COUNT_ORDER = [4, 5, 2, 3, 1, 0].map((index) => STATUS_ORDER[index]!)

// 任务行简报口径：待办与进行中视为未结束；阻塞 / 搁置按阶段结束处理
const ACTIVE_TASK_STATUSES = new Set<string>(OPEN_STATUSES.filter((status) => status !== "阻塞"))

// 任务行是否仍处于未结束状态
function isActiveTask(status: string): boolean {
  return ACTIVE_TASK_STATUSES.has(status)
}

// 非任务行收口：只认终态（已完成 / 已放弃），阻塞 / 搁置仍属未收口
function isNonTaskClosed(status: string): boolean {
  return DONE_STATUSES.includes(status as TaskStatus)
}

// 计划表「待执行」与任务状态「待办」同义，统计统一使用任务状态闭集
function normalizeStatus(status: string): string {
  return status === "待执行" ? "待办" : status || "待办"
}

// 单行状态：任务 / 仅建档取任务档状态，过程 / 分析取计划表状态
function rowStatus(row: PlanRow, found: PlanTask[]): string {
  if (planRowBehavior(row.type).hasTaskFile) {
    const current = found.find((task) => task.title === row.task)?.status
    if (current) return normalizeStatus(current)
  }
  return normalizeStatus(row.status)
}

// 从「计划位置：第 N 个（共 M 个）；…后继：X」读出进度；缺失或数值非法返回 null
export function parsePlanPosition(content: string): PlanPosition | null {
  const matched = /^\s*>?\s*计划位置：第\s*(\d+)\s*个（共\s*(\d+)\s*个）[^\n]*?后继：([^；\n]+)/m.exec(content)
  if (!matched) return null
  const current = Number(matched[1])
  const total = Number(matched[2])
  if (!Number.isInteger(current) || !Number.isInteger(total) || current < 1 || total < 1 || current > total) return null
  return { current, total, next: (matched[3] ?? "").trim() }
}

// 按固定顺序统计状态数量，跳过 0
function countStatuses(statuses: string[]): Array<{ status: string; count: number }> {
  const map = new Map<string, number>()
  for (const status of statuses) map.set(status, (map.get(status) ?? 0) + 1)
  return STAT_COUNT_ORDER.filter((status) => (map.get(status) ?? 0) > 0).map((status) => ({
    status,
    count: map.get(status) ?? 0,
  }))
}

// 按计划类型固定顺序统计数量，跳过 0
function countTypes(rows: PlanRow[]): Array<{ type: PlanRowType; count: number }> {
  return PLAN_TYPES.map((type) => ({
    type,
    count: rows.filter((row) => row.type === type).length,
  })).filter((item) => item.count > 0)
}

// 生成汇报：任务行驱动进度与下一步，全部计划行进入统计行
export function buildReport(input: ReportInput): ProgressReport | null {
  const position = parsePlanPosition(input.content)
  const title = titleOf(input.content) || basename(input.file, ".md")
  const found = input.planTasks ?? []
  const parsedRows = input.planTable ? parsePlanTable(input.planTable).rows : []
  const execRows = parsedRows.filter((row) => planRowBehavior(row.type).countsProgress)
  const nonTaskRows = parsedRows.filter((row) => !planRowBehavior(row.type).countsProgress)
  const nonTask = nonTaskRows.length > 0
    ? {
        ended: nonTaskRows.filter((row) => isNonTaskClosed(rowStatus(row, found))).length,
        total: nonTaskRows.length,
      }
    : undefined
  const rowIndex = execRows.findIndex((row) => row.task === title)
  if (execRows.length > 0 && rowIndex >= 0) {
    const statuses = execRows.map((row) => found.find((task) => task.title === row.task)?.status || rowStatus(row, found))
    const total = execRows.length
    const ended = statuses.filter((status) => !isActiveTask(status)).length
    const nextIndex = statuses.findIndex((status) => isActiveTask(status))
    const currentTask = found.find((task) => task.title === title)
    const base: Omit<BriefReport, "kind"> = {
      ended,
      total,
      commit: input.commit,
      task: title,
      status: currentTask?.status || execRows[rowIndex]?.status || "待办",
      next: nextIndex >= 0 ? execRows[nextIndex]!.task : "",
      ...(nonTask ? { nonTask } : {}),
    }
    return ended === total
      ? {
          ...base,
          kind: "statistics",
          typeCounts: countTypes(parsedRows),
          statusCounts: countStatuses(parsedRows.map((row) => rowStatus(row, found))),
        }
      : { ...base, kind: "brief" }
  }
  // 无计划表或当前任务不在任务行内：沿用计划位置与任务块兜底
  if (!position) return null
  const total = Math.max(position.total, found.length, 1)
  const statuses = found.map((task) => normalizeStatus(task.status || "待办"))
  const ended = statuses.filter((status) => !isActiveTask(status)).length
  const nextTask = found.find((task) => isActiveTask(task.status))
  const currentTask = found.find((task) => task.title === title)
  const base: Omit<BriefReport, "kind"> = {
    ended,
    total,
    commit: input.commit,
    task: title,
    status: currentTask?.status,
    next: nextTask?.title ?? (position.next === "无" ? "" : position.next),
    ...(nonTask ? { nonTask } : {}),
  }
  return ended >= total
    ? { ...base, kind: "statistics", typeCounts: [{ type: "任务", count: total }], statusCounts: countStatuses(statuses) }
    : { ...base, kind: "brief" }
}

// 简报行：纯文本单行；提交为空写「无」
function briefLine(report: ProgressReport): string {
  const status = report.status ? `（${report.status}）` : ""
  const parts = [
    `进度：${report.ended}/${report.total}`,
    `提交：${report.commit || "无"}`,
    `当前：${report.task}${status}`,
    `下一步：${report.next || "无"}`,
  ]
  return parts.join(" · ")
}

// 文本输出：简报一行；有非任务行时补一行收口情况；统计时追加纯统计行
export function renderReport(report: ProgressReport): string[] {
  const line = briefLine(report)
  const nonTaskLine = report.nonTask && report.nonTask.total > 0
    ? `非任务行：${report.nonTask.ended}/${report.nonTask.total}${report.nonTask.ended < report.nonTask.total ? `（未收口 ${report.nonTask.total - report.nonTask.ended}）` : ""}`
    : null
  if (report.kind === "brief") return nonTaskLine ? [line, nonTaskLine] : [line]
  const typeTotal = report.typeCounts.reduce((sum, item) => sum + item.count, 0)
  const parts = [
    `共（${typeTotal}）`,
    ...report.typeCounts.map((item) => `${item.type}（${item.count}）`),
    ...report.statusCounts.map((item) => `${item.status}（${item.count}）`),
  ]
  const statistics = `计划统计：${parts.join(" · ")}`
  return nonTaskLine ? [line, nonTaskLine, statistics] : [line, statistics]
}

// 展示文本：两行之间留空行；纯文本不加列表符
export function formatReportText(lines: string[]): string {
  return lines.join("\n\n")
}
