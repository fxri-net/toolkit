// 计划进度：按计划哈希汇总 active 与 archive 中的任务块，供结束汇报使用
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { listTaskFiles } from "./scan"
import { parseFrontmatter } from "./parse"
import { DONE_STATUSES } from "./types"
import { normalizePlanHash, parsePlanHash } from "./plan"

export interface PlanTask {
  title: string
  current: number
  total: number
  status: string
  // true 表示已归档；active 任务为 false
  archived: boolean
}

// 计划位置：第 N 个（共 M 个）；缺失或数值非法返回 null
function parsePosition(text: string): { current: number; total: number } | null {
  const matched = /^\s*>?\s*计划位置：第\s*(\d+)\s*个（共\s*(\d+)\s*个）/m.exec(text)
  if (!matched) return null
  const current = Number(matched[1])
  const total = Number(matched[2])
  if (!Number.isInteger(current) || !Number.isInteger(total) || current < 1 || total < 1) return null
  return { current, total }
}

// 任务标题：正文首个一级标题
function titleOfBlock(text: string): string {
  return /^# (.+)$/m.exec(text)?.[1]?.trim() ?? ""
}

// 归档块状态：元数据行「负责人：… 状态：… 范围：…」
function archivedStatus(block: string): string {
  return /^>\s*负责人：[^\n]*?状态：([^\s　]+)/m.exec(block)?.[1] ?? ""
}

// 是否终结：状态属于终结态（已完成 / 已放弃）
export function isResolved(task: PlanTask): boolean {
  return (DONE_STATUSES as readonly string[]).includes(task.status)
}

// 汇总同一计划的任务：只按 planId 归属，不再按同日 / 负责人做启发式补齐
export function collectPlanTasks(tasksDir: string, planHash: string): PlanTask[] {
  const wanted = normalizePlanHash(planHash)
  if (!wanted) return []
  const found = new Map<string, PlanTask>()
  const add = (task: PlanTask): void => {
    const key = `${task.current}\u0000${task.title}`
    const previous = found.get(key)
    if (!previous || (!previous.archived && task.archived)) found.set(key, task)
  }
  for (const file of listTaskFiles(join(tasksDir, "active"))) {
    const content = readFileSync(file, "utf8")
    if (normalizePlanHash(parsePlanHash(content)) !== wanted) continue
    const position = parsePosition(content) ?? { current: 0, total: 0 }
    const title = titleOfBlock(content)
    if (!title) continue
    add({ title, ...position, status: parseFrontmatter(content).status ?? "", archived: false })
  }
  for (const file of listTaskFiles(join(tasksDir, "archive"))) {
    const content = readFileSync(file, "utf8")
    for (const block of content.split(/\n(?=## \d{8}-)/)) {
      if (normalizePlanHash(parsePlanHash(block)) !== wanted) continue
      const position = parsePosition(block) ?? { current: 0, total: 0 }
      const title = titleOfBlock(block)
      if (!title) continue
      add({ title, ...position, status: archivedStatus(block), archived: true })
    }
  }
  // 标题 tie-break 显式中文 locale，避免不同环境默认 locale 下次序反转
  return [...found.values()].sort((a, b) => a.current - b.current || a.title.localeCompare(b.title, "zh"))
}
