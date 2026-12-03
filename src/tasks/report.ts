// 待交付汇报的交付与清除：一条命令完成展示与记录删除；--ack 兼容别名只清除
import { rmSync } from "node:fs"
import { readPendingReports, type PendingReportRecord } from "./commit"

// 选择待交付汇报：给键时按完整键或唯一片段匹配；不给键时只允许唯一一条
function selectPendingReports(items: PendingReportRecord[], key?: string): PendingReportRecord[] {
  const wanted = key?.trim()
  if (!wanted) {
    if (items.length > 1) {
      const listed = items.map((item) => `${item.task}（${item.commit}）`).join("、")
      throw new Error(`存在多个待交付汇报：${listed}；请指定任务键：toolkit task report <任务键>`)
    }
    return items
  }
  const exact = items.filter((item) => item.task === wanted)
  const targets = exact.length > 0 ? exact : items.filter((item) => item.task.includes(wanted))
  if (targets.length === 0) throw new Error(`未找到待交付汇报：${wanted}；运行 toolkit task report 查看`)
  if (targets.length > 1) throw new Error(`待交付汇报不唯一：${targets.map((item) => item.task).join("、")}；请写完整任务键`)
  return targets
}

export interface DeliveredReport {
  task: string
  commit: string
  reportText: string[]
}

// 交付待交付汇报：读取并删除记录，返回文本供 task report 打印
export function deliverPendingReport(cwd: string, key?: string): DeliveredReport[] {
  const items = readPendingReports(cwd)
  if (items.length === 0) return []
  const targets = selectPendingReports(items, key)
  for (const item of targets) rmSync(item.file, { force: true })
  return targets.map(({ task, commit, reportText }) => ({ task, commit, reportText }))
}

// 清除待交付：给键时按完整键或唯一片段匹配；不给键时只允许清唯一一条
export function clearPendingReport(cwd: string, key?: string): string[] {
  const items = readPendingReports(cwd)
  if (items.length === 0) return []
  const targets = selectPendingReports(items, key)
  for (const item of targets) rmSync(item.file, { force: true })
  return targets.map((item) => item.task)
}
