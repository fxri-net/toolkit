// 进度汇报：多任务中间任务输出一行简报，单任务或末任务输出完成总结
import { basename } from "node:path"
import { titleOf } from "./parse"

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
  commit: string
  tasks: string[]
}

export type ProgressReport = BriefReport | SummaryReport

export interface ReportInput {
  file: string
  // 归档块正文（含计划位置）
  content: string
  commit: string
  // 计划表缓存内容；缺失时总结只列当前任务
  planTable?: string | null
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

// 单任务或末任务出总结，其余任务出一行简报；无计划位置返回 null（存量任务不报）
export function buildReport(input: ReportInput): ProgressReport | null {
  const position = parsePlanPosition(input.content)
  if (!position) return null
  const title = titleOf(input.content) || basename(input.file, ".md")
  if (position.total > 1 && position.current < position.total) {
    return {
      kind: "brief",
      current: position.current,
      total: position.total,
      task: title,
      commit: input.commit,
      next: position.next === "无" ? "" : position.next,
    }
  }
  const tasks = planTasks(input.planTable)
  return { kind: "summary", total: position.total, commit: input.commit, tasks: tasks.length > 0 ? tasks : [title] }
}

// 文本输出：简报一行；总结为标题 + 任务清单 + 验证与收尾
export function renderReport(report: ProgressReport): string[] {
  if (report.kind === "brief") {
    const next = report.next ? `；下一步：${report.next}` : ""
    return [`进度 ${report.current}/${report.total}：${report.task} 已完成（${report.commit}）${next}`]
  }
  return [
    `计划完成：${report.total}/${report.total}（最近提交 ${report.commit}）`,
    ...report.tasks.map((task) => `- ${task}`),
    "验证：各任务提交前均通过 task verify（提交门禁校验）",
    "收尾：计划内任务已全部完成，推送 / 发版按需执行",
  ]
}
