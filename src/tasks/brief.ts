// 进度汇报：简报只汇报当前任务阶段结束时的状态；汇总只做计划内状态统计；两者都不参与业务逻辑
import { basename } from "node:path"
import { titleOf } from "./parse"
import { parsePlanTable, planRowBehavior } from "./plan"
import type { PlanTask } from "./plan-progress"
import { DONE_STATUSES, OPEN_STATUSES, STATUS_ORDER, type TaskStatus } from "./types"

// 简报：进度 = 任务结束数量 / 本次授权执行的任务总数；提交号可为空（无提交）
export interface BriefReport {
  kind: "brief"
  ended: number
  total: number
  commit: string
  task: string
  // 当前任务实际状态；读不到时省略
  status?: string
  next: string
  // 过程 / 分析行收口情况：只作补充展示，不改变任务行进度分母
  process?: { ended: number; total: number }
}

// 汇总：在简报后追加一行纯统计，按真实状态计数
export interface FinalReport extends Omit<BriefReport, "kind"> {
  kind: "final"
  counts: Array<{ status: string; count: number }>
}

export type ProgressReport = BriefReport | FinalReport

export interface ReportInput {
  file: string
  // 归档块正文（含计划位置）
  content: string
  // 提交短哈希；无提交的阶段汇报传空串
  commit: string
  // 按计划哈希扫描到的任务块
  planTasks?: PlanTask[] | null
  // 计划表原文：只取任务行作为本次授权执行的任务
  planTable?: string | null
}

export interface PlanPosition {
  current: number
  total: number
  next: string
}

// 汇总展示顺序：已完成、已放弃、阻塞、搁置、进行中、待办；索引取自 STATUS_ORDER，避免内联状态数组
const SUMMARY_ORDER = [4, 5, 2, 3, 1, 0].map((index) => STATUS_ORDER[index]!)

// 简报口径：待办与进行中视为未结束；阻塞 / 搁置按阶段结束处理
const ACTIVE_STATUSES = new Set<string>(OPEN_STATUSES.filter((status) => status !== "阻塞"))

// 是否仍处于未结束状态
function isActive(status: string): boolean {
  return ACTIVE_STATUSES.has(status)
}

// 过程 / 分析行没有任务档：走终结态分类，阻塞 / 搁置仍属未收口
function isProcessEnded(status: string): boolean {
  return DONE_STATUSES.includes(status as TaskStatus)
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
  return SUMMARY_ORDER.filter((status) => (map.get(status) ?? 0) > 0).map((status) => ({
    status,
    count: map.get(status) ?? 0,
  }))
}

// 生成汇报：有计划表时按任务行统计；缺表时按计划位置与任务块兜底
export function buildReport(input: ReportInput): ProgressReport | null {
  const position = parsePlanPosition(input.content)
  const title = titleOf(input.content) || basename(input.file, ".md")
  const found = input.planTasks ?? []
  const parsedRows = input.planTable ? parsePlanTable(input.planTable).rows : []
  // 只有「任务」行计入本次授权执行的进度；仅建档 / 过程 / 分析不计
  const execRows = parsedRows.filter((row) => planRowBehavior(row.type).countsProgress)
  const processRows = parsedRows.filter((row) => !planRowBehavior(row.type).hasTaskFile)
  const process = processRows.length > 0
    ? { ended: processRows.filter((row) => isProcessEnded(row.status)).length, total: processRows.length }
    : undefined
  const rowIndex = execRows.findIndex((row) => row.task === title)
  if (execRows.length > 0 && rowIndex >= 0) {
    const statuses = execRows.map((row) => found.find((task) => task.title === row.task)?.status || row.status || "待办")
    const total = execRows.length
    const ended = statuses.filter((status) => !isActive(status)).length
    const nextIndex = statuses.findIndex((status) => isActive(status))
    const currentTask = found.find((task) => task.title === title)
    const base: Omit<BriefReport, "kind"> = {
      ended,
      total,
      commit: input.commit,
      task: title,
      status: currentTask?.status || execRows[rowIndex]?.status || "待办",
      next: nextIndex >= 0 ? execRows[nextIndex]!.task : "",
      ...(process ? { process } : {}),
    }
    return ended === total
      ? { ...base, kind: "final", counts: countStatuses(statuses) }
      : { ...base, kind: "brief" }
  }
  // 无计划表或当前任务不在任务行内：沿用计划位置与任务块兜底
  if (!position) return null
  const total = Math.max(position.total, found.length, 1)
  const statuses = found.map((task) => task.status || "待办")
  const ended = statuses.filter((status) => !isActive(status)).length
  const nextTask = found.find((task) => isActive(task.status))
  const currentTask = found.find((task) => task.title === title)
  const base: Omit<BriefReport, "kind"> = {
    ended,
    total,
    commit: input.commit,
    task: title,
    status: currentTask?.status,
    next: nextTask?.title ?? (position.next === "无" ? "" : position.next),
    ...(process ? { process } : {}),
  }
  return ended >= total
    ? { ...base, kind: "final", counts: countStatuses(statuses) }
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

// 文本输出：简报一行；有过程 / 分析行时补一行收口情况；汇总时追加纯统计
export function renderReport(report: ProgressReport): string[] {
  const line = briefLine(report)
  const processLine = report.process && report.process.total > 0
    ? `过程行：${report.process.ended}/${report.process.total}${report.process.ended < report.process.total ? `（未收口 ${report.process.total - report.process.ended}）` : ""}`
    : null
  if (report.kind === "brief") return processLine ? [line, processLine] : [line]
  const parts = [`任务（${report.total}）`, ...report.counts.map((item) => `${item.status}（${item.count}）`)]
  const summary = `计划结束：${parts.join(" · ")}`
  return processLine ? [line, processLine, summary] : [line, summary]
}

// 展示文本：两行之间留空行；纯文本不加列表符
export function formatReportText(lines: string[]): string {
  return lines.join("\n\n")
}
