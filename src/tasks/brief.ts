// 进度汇报：多任务中间任务输出一行简报，计划内任务全部归档后输出完成总结
import { basename } from "node:path"
import { titleOf } from "./parse"
import { isResolved, type PlanTask } from "./plan-progress"

// 一行简报：当前进度、完成任务、提交与下一步
export interface BriefReport {
  kind: "brief"
  current: number
  total: number
  task: string
  commit: string
  next: string
}

// 完成总结：计划内全部任务与最终提交
export interface SummaryReport {
  kind: "summary"
  total: number
  resolved: number
  abandoned: number
  commit: string
  tasks: string[]
}

export type ProgressReport = BriefReport | SummaryReport

export interface ReportInput {
  file: string
  // 归档块正文（含计划位置）
  content: string
  commit: string
  // 计划表缓存内容；任务块扫描不可用时兜底
  planTable?: string | null
  // 按计划哈希扫描到的任务列表；优先于缓存
  planTasks?: PlanTask[] | null
}

export interface PlanPosition {
  current: number
  total: number
  next: string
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

// 拆分计划表行：去掉首尾竖线后按竖线取单元格
function tableCells(line: string): string[] {
  return line.split("|").slice(1, -1).map((cell) => cell.trim())
}

// 从计划表缓存按顺序取任务名；表缺失或列不匹配时返回空数组
export function planTasks(planTable: string | null | undefined): string[] {
  if (!planTable) return []
  const lines = planTable.replace(/\r\n?/g, "\n").split("\n")
  const headerIndex = lines.findIndex((line) => /^\|\s*顺序\s*\|/.test(line))
  if (headerIndex < 0) return []
  const taskIndex = tableCells(lines[headerIndex] ?? "").indexOf("任务")
  if (taskIndex < 0) return []
  const tasks: string[] = []
  for (let i = headerIndex + 2; i < lines.length; i += 1) {
    const line = lines[i] ?? ""
    if (!line.startsWith("|")) break
    const task = tableCells(line)[taskIndex]?.trim()
    if (task) tasks.push(task)
  }
  return tasks
}

// 计划内任务全部归档且已终结时出总结；其余出一行简报；无计划位置返回 null
export function buildReport(input: ReportInput): ProgressReport | null {
  const position = parsePlanPosition(input.content)
  if (!position) return null
  const title = titleOf(input.content) || basename(input.file, ".md")
  const found = input.planTasks ?? []
  const total = Math.max(position.total, ...found.map((task) => task.total), 1)
  const fullSet = found.length >= total
  const allArchived = found.length > 0 && found.every((task) => task.archived)
  const allResolved = allArchived && found.every(isResolved)
  // 无任务块可扫描时退回旧口径：单任务或 N=M 即视为最后一项
  const isSummary = total === 1 || (fullSet && allResolved) || (found.length === 0 && position.current === position.total)
  if (!isSummary) {
    const nextTask =
      found.find((task) => !task.archived && !isResolved(task) && task.current > position.current) ??
      found.find((task) => !task.archived && !isResolved(task))
    const next = nextTask?.title ?? (position.next === "无" ? "" : position.next)
    return { kind: "brief", current: position.current, total, task: title, commit: input.commit, next }
  }
  const fallback = found.length > 0 ? [] : planTasks(input.planTable)
  const names = fallback.length > 0 ? fallback : [title]
  const tasks = found.length > 0 ? found.map((task) => (task.status === "已放弃" ? `${task.title}（已放弃）` : task.title)) : names
  const abandoned = found.filter((task) => task.status === "已放弃").length
  // 「已完成」只计完成态；已放弃单独计数
  const resolved = found.length > 0 ? found.filter((task) => task.status === "已完成").length : tasks.length
  return { kind: "summary", total: Math.max(total, tasks.length), resolved, abandoned, commit: input.commit, tasks }
}

// 文本输出：简报一行；总结为标题 + 任务清单 + 验证与收尾
export function renderReport(report: ProgressReport): string[] {
  if (report.kind === "brief") {
    const next = report.next ? `；下一步：${report.next}` : ""
    return [`进度 ${report.current}/${report.total}：${report.task} 已完成（${report.commit}）${next}`]
  }
  const head =
    report.abandoned > 0
      ? `计划结束：${report.tasks.length}/${report.total}（已完成 ${report.resolved}，已放弃 ${report.abandoned}）`
      : `计划完成：${report.resolved}/${report.total}`
  return [
    `${head}（最近提交 ${report.commit}）`,
    ...report.tasks.map((task) => `- ${task}`),
    "验证：有交付物的任务提交前均通过 task verify（提交门禁校验）",
    "收尾：计划内任务已全部归档，推送 / 发版按需执行",
  ]
}
