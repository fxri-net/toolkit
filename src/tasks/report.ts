// 待交付汇报的展示与确认：先打印并标记已打印，贴入回复正文后 --shown 才删除记录
import { rmSync } from "node:fs"
import { markPendingReportPrinted, readPendingReports, type PendingReportRecord } from "./commit"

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

export interface PresentedReport {
  task: string
  commit: string
  reportText: string[]
  // true 表示此前已打印过：本次只提示「已展示，待确认」，不重复输出正文
  alreadyPrinted: boolean
}

// 展示待交付汇报：首次打印并标记已打印，不删除；重复调用只返回已展示标记
export function presentPendingReport(cwd: string, key?: string): PresentedReport | null {
  const items = readPendingReports(cwd)
  if (items.length === 0) return null
  const target = selectPendingReports(items, key)[0]!
  const alreadyPrinted = Boolean(target.printedAt)
  if (!alreadyPrinted) markPendingReportPrinted(target)
  return { task: target.task, commit: target.commit, reportText: target.reportText, alreadyPrinted }
}

// 归一传入正文：CRLF → LF、去行尾空白、去首尾空行；与记录正文比对时只容忍这类排版差异
function normalizePasted(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")
}

// 确认已贴入回复正文：必须已打印，且 pasted 与记录正文逐字一致；一致才删除记录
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
    throw new Error(`缺少 --pasted：把已贴入回复的完整正文原样传入（共 ${expectedLines} 行）后再确认`)
  }
  for (const item of targets) {
    const expected = normalizePasted(item.reportText.join("\n\n"))
    if (normalizePasted(pasted) !== expected) {
      const last = item.reportText.at(-1) ?? ""
      throw new Error(
        `汇报正文未完整贴出：${item.task} 共 ${item.reportText.length} 行，最后一行以「${last.slice(0, 6)}…」开头；把完整正文原样传入 --pasted 后重试，记录未删除`,
      )
    }
  }
  for (const item of targets) rmSync(item.file, { force: true })
  return targets.map((item) => item.task)
}
