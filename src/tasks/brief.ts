// 进度汇报：多任务中间任务输出一行简报，计划内任务全部归档后输出结束汇报
import { basename } from "node:path"
import { titleOf } from "./parse"
import { isResolved, type PlanTask } from "./plan-progress"

// 一行简报：当前进度、完成任务、提交与下一步
export interface BriefReport {
  kind: "brief"
  current: number
  total: number
  task: string
  // 当前任务实际状态；读不到时省略
  status?: string
  commit: string
  next: string
}

// 结束汇报：计划内全部任务与最终提交
export interface FinalReport {
  kind: "final"
  total: number
  resolved: number
  abandoned: number
  commit: string
  tasks: string[]
}

export type ProgressReport = BriefReport | FinalReport

export interface ReportInput {
  file: string
  // 归档块正文（含计划位置）
  content: string
  commit: string
  // 按计划哈希扫描到的任务列表；结束判定与状态都以此为准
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

// 只有任务块齐全、全部归档且全部终结时才出结束汇报；其余出一行简报；无计划位置返回 null
export function buildReport(input: ReportInput): ProgressReport | null {
  const position = parsePlanPosition(input.content)
  if (!position) return null
  const title = titleOf(input.content) || basename(input.file, ".md")
  const found = input.planTasks ?? []
  const total = Math.max(position.total, ...found.map((task) => task.total), 1)
  const fullSet = found.length >= total
  const allArchived = found.length > 0 && found.every((task) => task.archived)
  const allResolved = allArchived && found.every(isResolved)
  if (!(fullSet && allResolved)) {
    const nextTask =
      found.find((task) => !task.archived && !isResolved(task) && task.current > position.current) ??
      found.find((task) => !task.archived && !isResolved(task))
    const next = nextTask?.title ?? (position.next === "无" ? "" : position.next)
    const current = found.find((task) => task.title === title)
    return { kind: "brief", current: position.current, total, task: title, status: current?.status, commit: input.commit, next }
  }
  const tasks = found.map((task) => (task.status === "已放弃" ? `${task.title}（已放弃）` : task.title))
  const abandoned = found.filter((task) => task.status === "已放弃").length
  // 「已完成」只计完成态；已放弃单独计数
  const resolved = found.filter((task) => task.status === "已完成").length
  return { kind: "final", total: Math.max(total, tasks.length), resolved, abandoned, commit: input.commit, tasks }
}

// 文本输出：简报一行；结束汇报固定两行，第二行固定以「计划结束」开头，只给状态计数，不展开任务名
export function renderReport(report: ProgressReport): string[] {
  if (report.kind === "brief") {
    const status = report.status ? `（${report.status}）` : ""
    return [`进度：${report.current}/${report.total} · 提交：${report.commit} · 任务：${report.task}${status} · 下一步：${report.next || "无"}`]
  }
  const last = report.tasks[report.tasks.length - 1] ?? ""
  const lastStatus = last.endsWith("（已放弃）") ? "已放弃" : "已完成"
  const lastTitle = last.replace(/（已放弃）$/, "")
  const statuses = [`已完成（${report.resolved}）`]
  if (report.abandoned > 0) statuses.push(`已放弃（${report.abandoned}）`)
  return [
    `进度：${report.resolved}/${report.total} · 提交：${report.commit} · 任务：${lastTitle}（${lastStatus}）`,
    `计划结束：${statuses.join(" · ")}`,
  ]
}

// 展示文本：中间任务一行；结束汇报两行之间留空行，避免 Markdown 把两行并成一段
export function formatReportText(lines: string[]): string {
  return lines.join("\n\n")
}
