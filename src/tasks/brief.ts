// 进度汇报：中间执行行输出一行简报，末位执行行结束输出结束汇报，非执行行不参与
import { basename } from "node:path"
import { titleOf } from "./parse"
import { parsePlanTable } from "./plan"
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

// 结束汇报：全部执行行任务与最终提交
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
  // 按计划哈希扫描到的任务块；与计划表执行方式共同决定结束判定与状态
  planTasks?: PlanTask[] | null
  // 计划表原文：按执行方式取出「执行」行，末位执行行结束即出结束汇报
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

// 计划表缺失或当前任务不在执行行时，按任务块齐全、全部归档且全部终结兜底；否则出简报；无计划位置返回 null
export function buildReport(input: ReportInput): ProgressReport | null {
  const position = parsePlanPosition(input.content)
  if (!position) return null
  const title = titleOf(input.content) || basename(input.file, ".md")
  const found = input.planTasks ?? []
  // 计划表存在且当前任务落在「执行」行时，只按执行行判定：
  // 只读 / 仅建档 / 单独授权行不归档，不能拖住结束汇报
  const execRows = (input.planTable ? parsePlanTable(input.planTable).rows : []).filter((row) => row.action === "执行")
  const execIndex = execRows.findIndex((row) => row.order === position.current && row.task === title)
  if (execIndex >= 0) {
    const execTasks = execRows.map((row) => found.find((task) => task.current === row.order && task.title === row.task))
    const allExecResolved = execTasks.every((task) => task !== undefined && task.archived && isResolved(task))
    const lastExec = execRows[execRows.length - 1]!
    // 末位执行行结束即出结束汇报，不等待非执行行
    if (position.current === lastExec.order && allExecResolved) {
      const tasks = execTasks.map((task) => (task?.status === "已放弃" ? `${task.title}（已放弃）` : (task?.title ?? "")))
      const abandoned = execTasks.filter((task) => task?.status === "已放弃").length
      const resolved = execTasks.filter((task) => task?.status === "已完成").length
      return { kind: "final", total: execRows.length, resolved, abandoned, commit: input.commit, tasks }
    }
    const nextRow = execRows.find((row) => row.order > position.current)
    const current = found.find((task) => task.title === title)
    return {
      kind: "brief",
      current: execIndex + 1,
      total: execRows.length,
      task: title,
      status: current?.status,
      commit: input.commit,
      next: nextRow?.task ?? "",
    }
  }
  // 无计划表或当前任务不在执行行内：沿用计划位置与全量任务块的兜底判定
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
