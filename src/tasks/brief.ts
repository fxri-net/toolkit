// 进度汇报：进度按计划表顺序计，当前为本行，下一步为下一行；不再输出提交号
import { basename } from "node:path"
import { titleOf } from "./parse"
import { normalizeTaskTitle, parsePlanTable, planRowBehavior, type PlanRow } from "./plan"
import type { PlanTask } from "./plan-progress"

// 简报：进度 = 本行在计划中的顺序 / 计划行数；当前为本行，下一步为计划里的下一行
export interface BriefReport {
  kind: "brief"
  order: number
  total: number
  // 当前行（本次汇报对应的行）
  task: string
  // 当前行实际状态
  status: string
  next: string
}

export interface ReportInput {
  file: string
  // 归档块正文（含计划位置与计划标识）
  content: string
  // 同一计划已落档的任务块：只用于取本行真实状态
  planTasks?: PlanTask[] | null
  // 计划表原文：顺序与总行数的唯一真源
  planTable?: string | null
}

export interface PlanPosition {
  current: number
  total: number
  next: string
}

// 计划表「待执行」与任务状态「待办」同义，统一使用任务状态闭集
function normalizeStatus(status: string): string {
  return status === "待执行" ? "待办" : status || "待办"
}

// 单行状态：任务 / 仅建档取任务档状态，过程 / 分析取计划表状态；标题比较与计划定位同一口径
function rowStatus(row: PlanRow, found: PlanTask[]): string {
  if (planRowBehavior(row.type).hasTaskFile) {
    const target = normalizeTaskTitle(row.task)
    const current = found.find((task) => normalizeTaskTitle(task.title) === target)?.status
    if (current) return normalizeStatus(current)
  }
  return normalizeStatus(row.status)
}

// 从「计划位置：第 N 个（共 M 个）；…后继：X」读出位置；缺失或数值非法返回 null
export function parsePlanPosition(content: string): PlanPosition | null {
  const matched = /^\s*>?\s*计划位置：第\s*(\d+)\s*个（共\s*(\d+)\s*个）[^\n]*?后继：([^；\n]+)/m.exec(content)
  if (!matched) return null
  const current = Number(matched[1])
  const total = Number(matched[2])
  if (!Number.isInteger(current) || !Number.isInteger(total) || current < 1 || total < 1 || current > total) return null
  return { current, total, next: (matched[3] ?? "").trim() }
}

// 生成简报：有表按表内顺序取本行与下一行；无表或标题未命中按任务档计划位置；两处都缺则不产出
export function buildReport(input: ReportInput): BriefReport | null {
  const position = parsePlanPosition(input.content)
  const title = titleOf(input.content) || basename(input.file, ".md")
  const found = input.planTasks ?? []
  const rows = input.planTable ? parsePlanTable(input.planTable).rows : []
  const matched = rows.find((row) => normalizeTaskTitle(row.task) === normalizeTaskTitle(title))
  if (matched) {
    // 表是计划快照，行序即执行顺序：下一步直接取顺序更大的第一行，不按状态筛选
    const next = rows.find((row) => row.order > matched.order)
    return {
      kind: "brief",
      order: matched.order,
      total: rows.length,
      task: matched.task,
      status: rowStatus(matched, found),
      next: next?.task ?? "",
    }
  }
  // 无表或标题未命中：任务档自带的位置行与有表时同义，状态取本任务
  if (!position) return null
  return {
    kind: "brief",
    order: position.current,
    total: position.total,
    task: title,
    status: normalizeStatus(found.find((item) => normalizeTaskTitle(item.title) === normalizeTaskTitle(title))?.status ?? "待办"),
    next: position.next === "无" ? "" : position.next,
  }
}

// 简报行：纯文本单行，三段固定顺序
function briefLine(report: BriefReport): string {
  return [
    `进度：${report.order}/${report.total}`,
    `当前：${report.task}（${report.status}）`,
    `下一步：${report.next || "无"}`,
  ].join(" · ")
}

// 文本输出：简报固定单行
export function renderReport(report: BriefReport): string[] {
  return [briefLine(report)]
}

// 展示文本：多行之间留空行；纯文本不加列表符
export function formatReportText(lines: string[]): string {
  return lines.join("\n\n")
}
