// 待交付汇报的展示与确认：归档后打印并标记已打印，确认正文与打印逐字一致后 --shown 才删除记录
import { rmSync } from "node:fs"
import { markPendingReportPrinted, readPendingReports, writePendingReport, type PendingReportRecord } from "./commit"
import { buildReport, renderReport } from "./brief"
import { collectPlanTasks } from "./plan-progress"
import { parsePlanHash, readPlanTable } from "./plan"
import { normalizePasted } from "./pasted"

// 选择待交付汇报：给键时按完整键或唯一片段匹配；不给键时只允许唯一一条
function selectPendingReports(items: PendingReportRecord[], key?: string): PendingReportRecord[] {
  const wanted = key?.trim()
  if (!wanted) {
    if (items.length > 1) {
      const listed = items.map((item) => item.task).join("、")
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

export interface PresentedReport {
  task: string
  reportText: string[]
  // true 表示此前已打印过：本次只提示「已打印，待确认」，不重复输出正文
  alreadyPrinted: boolean
}

// 展示待交付汇报：首次打印并标记已打印，不删除；重复调用只返回已打印标记
export function presentPendingReport(cwd: string, key?: string): PresentedReport | null {
  const items = readPendingReports(cwd)
  if (items.length === 0) return null
  const target = selectPendingReports(items, key)[0]!
  const alreadyPrinted = Boolean(target.printedAt)
  if (!alreadyPrinted) markPendingReportPrinted(target)
  return { task: target.task, reportText: target.reportText, alreadyPrinted }
}

// 标记已确认：必须已打印，且 pasted 与打印正文逐字一致；一致才删除记录
export function markReportShown(cwd: string, key?: string, pasted?: string): string[] {
  const items = readPendingReports(cwd)
  if (items.length === 0) return []
  const targets = selectPendingReports(items, key)
  const unprinted = targets.filter((item) => !item.printedAt).map((item) => item.task)
  if (unprinted.length > 0) {
    throw new Error(`汇报尚未打印：${unprinted.join("、")}；先运行 toolkit task report <任务键> 打印并贴入回复正文，再 --shown`)
  }
  const expectedLines = targets[0]!.reportText.length
  if (pasted === undefined || normalizePasted(pasted) === "") {
    throw new Error(`缺少 --pasted：把与打印正文逐字一致的完整正文原样传入（共 ${expectedLines} 行）后再确认`)
  }
  for (const item of targets) {
    const expected = normalizePasted(item.reportText.join("\n\n"))
    if (normalizePasted(pasted) !== expected) {
      const last = item.reportText.at(-1) ?? ""
      throw new Error(
        `汇报正文与打印不一致：${item.task} 共 ${item.reportText.length} 行，最后一行以「${last.slice(0, 6)}…」开头；把完整正文原样传入 --pasted 后重试，记录未删除`,
      )
    }
  }
  for (const item of targets) rmSync(item.file, { force: true })
  return targets.map((item) => item.task)
}

export interface ArchivedBrief {
  task: string
  // 计划顺序，用于批量归档时升序输出
  order: number
  text: string[]
}

// 归档成功后生成简报：按「计划 + 标题」取计划表顺序，逐任务写入待交付记录
export function emitArchiveBriefs(
  cwd: string,
  taskDir: string,
  archived: ReadonlyArray<{ key: string; block: string }>,
): ArchivedBrief[] {
  const briefs: ArchivedBrief[] = []
  for (const item of archived) {
    const hash = parsePlanHash(item.block)
    const report = buildReport({
      file: item.key,
      content: item.block,
      planTable: hash ? readPlanTable(cwd, hash) : null,
      planTasks: hash ? collectPlanTasks(taskDir, hash) : [],
    })
    if (!report) continue
    briefs.push({ task: item.key, order: report.order, text: renderReport(report) })
  }
  // 批量归档按计划顺序升序输出，与计划表执行顺序一致；tie-break 显式中文 locale，避免随环境变化
  briefs.sort((a, b) => a.order - b.order || a.task.localeCompare(b.task, "zh"))
  const createdAt = new Date().toISOString()
  for (const brief of briefs) {
    // 归档输出即唯一一次打印：记录直接带 printedAt，正文贴出后由 --shown 清除
    writePendingReport(cwd, { task: brief.task, reportText: brief.text, createdAt, printedAt: createdAt })
  }
  return briefs
}
