// 计划表临时渲染：固定列渲染、内容哈希与带日期的缓存文件；
// 缓存落项目已忽略的 .toolkit/cache/plan，任务档只登记哈希。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { compactDate } from "../date"
import { findProjectRoot } from "../scope/paths"
import { parseFrontmatter } from "./parse"
import { listTaskFiles } from "./scan"

export interface PlanRow {
  order: number
  requirement: string
  task: string
  instruction: string
  authorization: string
  status: string
}

const PLAN_COLUMNS = ["顺序", "需求 ID", "任务", "原始指令", "授权", "状态"] as const

// 渲染固定列 Markdown 表：顺序从 1 连续、行序即执行顺序
export function renderPlanTable(rows: PlanRow[]): string {
  const header = `| ${PLAN_COLUMNS.join(" | ")} |`
  const divider = `| ${PLAN_COLUMNS.map(() => "---").join(" | ")} |`
  const body = rows.map((row) =>
    `| ${[row.order, row.requirement, row.task, row.instruction, row.authorization, row.status].join(" | ")} |`,
  )
  return [header, divider, ...body].join("\n")
}

// 拆分计划表行：去掉首尾竖线后按竖线取单元格
function tableCells(line: string): string[] {
  return line.split("|").slice(1, -1).map((cell) => cell.trim())
}

// 从计划表按顺序取任务名；表缺失或列不匹配时返回空数组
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

// 由计划表任务名生成计划位置行：标题唯一命中才返回，找不到或重名返回 null
export function positionFromTasks(tasks: string[], title: string): string | null {
  const index = tasks.indexOf(title)
  if (index < 0 || tasks.indexOf(title, index + 1) !== -1) return null
  const prev = index > 0 ? tasks[index - 1]! : "无"
  const next = index + 1 < tasks.length ? tasks[index + 1]! : "无"
  return `> 计划位置：第 ${index + 1} 个（共 ${tasks.length} 个）；前置：${prev}；后继：${next}`
}

// 从计划缓存补全计划位置：task add 只给 --plan-hash 时使用，避免汇报因缺位置而静默不生成
export function planPositionFor(cwd: string, planId: string, title: string): string | null {
  return positionFromTasks(planTasks(readPlanTable(cwd, planId)), title)
}

// 计划哈希：取表格内容的 sha256 前 12 位，任务档只记这个值
export function planHash(table: string): string {
  return createHash("sha256").update(table).digest("hex").slice(0, 12)
}

// 计划缓存有效期：同一执行会话按 1 天算；超期且无人引用时由下次 plan / add 清理
export const PLAN_TTL_MS = 24 * 60 * 60 * 1000

// 缓存目录：.toolkit/cache/plan（该目录被忽略片段覆盖）
function planDir(cwd: string): string {
  return join(findProjectRoot(cwd), ".toolkit", "cache", "plan")
}

// 计划标识：`YYYYMMDD-<hash>` 才算合法；任务档与 CLI 只接受这一种
export function parsePlanId(value: string): string {
  const trimmed = value.trim().replace(/\.md$/i, "")
  return /^\d{8}-[0-9a-fA-F]{6,}$/.test(trimmed) ? trimmed : ""
}

// 取哈希部分：内部计算值可能是不带日期的裸哈希，两种写法都归一为哈希
export function normalizePlanHash(value: string): string {
  const trimmed = value.trim().replace(/\.md$/i, "")
  const dated = /^\d{8}-([0-9a-fA-F]{6,})$/.exec(trimmed)
  if (dated) return dated[1]!
  return /^[0-9a-fA-F]{6,}$/.test(trimmed) ? trimmed : ""
}

// 计划标识（带日期）：优先取缓存文件名，缺失时按当天补日期
export function planIdFor(cwd: string, hash: string, now = new Date()): string {
  const normalized = normalizePlanHash(hash)
  if (!normalized) return ""
  const file = findPlanTemp(cwd, normalized)
  return file ? basename(file, ".md") : `${compactDate(now)}-${normalized}`
}

// 缓存文件路径：`YYYYMMDD-<hash>.md`，日期归属可辨
export function planTempFile(cwd: string, hash: string, now = new Date()): string {
  return join(planDir(cwd), `${compactDate(now)}-${normalizePlanHash(hash)}.md`)
}

// 按哈希定位缓存：只认 `YYYYMMDD-<hash>.md`
function findPlanTemp(cwd: string, hash: string): string | null {
  const normalized = normalizePlanHash(hash)
  if (!normalized) return null
  const dir = planDir(cwd)
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return null
  }
  const hit = names.find((name) => name.endsWith(`-${normalized}.md`))
  return hit ? join(dir, hit) : null
}

// 写缓存文件；调用方打印后保留，供校验与恢复重印，超期且无人引用后由 sweep 清理
export function writePlanTemp(cwd: string, hash: string, table: string, now = new Date()): string {
  const file = planTempFile(cwd, hash, now)
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, `${table}\n`, "utf8")
  return file
}

// 读取未过期的计划表；缺失或已过期返回 null
export function readPlanTable(cwd: string, hash: string, now = Date.now()): string | null {
  const file = findPlanTemp(cwd, hash)
  if (!file) return null
  try {
    if (now - statSync(file).mtimeMs > PLAN_TTL_MS) return null
    return readFileSync(file, "utf8").trim() || null
  } catch {
    return null
  }
}

// 计划表当前状态：按任务标题匹配同计划标识的任务档，归档块与 active 都读
function currentStatuses(tasksDir: string, planId: string): Map<string, string> {
  const statuses = new Map<string, string>()
  const wanted = normalizePlanHash(planId)
  const collect = (content: string, status: string, title: string | undefined, plan: string | undefined): void => {
    if (!title || !wanted || normalizePlanHash(plan ?? "") !== wanted || !status) return
    statuses.set(title.trim(), status.trim())
  }
  for (const file of listTaskFiles(join(tasksDir, "active"))) {
    const content = readFileSync(file, "utf8")
    collect(content, parseFrontmatter(content).status ?? "", /^# (.+)$/m.exec(content)?.[1], /^> 计划：(\S+)/m.exec(content)?.[1])
  }
  for (const file of listTaskFiles(join(tasksDir, "archive"))) {
    const content = readFileSync(file, "utf8")
    for (const block of content.split(/\n(?=## )/)) {
      const status = /状态：([^\s　]+)/.exec(block)?.[1]
      // 真实归档块首行是 `## 日期-负责人-简述`，任务标题在 `# …`；测试夹具可直接用 `## 标题`
      const title = /^# (.+)$/m.exec(block)?.[1] ?? /^## (.+)$/m.exec(block)?.[1]
      collect(block, status ?? "", title, /^> 计划：(\S+)/m.exec(block)?.[1])
    }
  }
  return statuses
}

// 重印前刷新「状态」列：计划表缓存是计划时快照，恢复时按任务档当前状态覆盖
export function refreshPlanStatuses(table: string, tasksDir: string, planId: string): string {
  const statuses = currentStatuses(tasksDir, planId)
  if (statuses.size === 0) return table
  const lines = table.split("\n")
  const headerIndex = lines.findIndex((line) => /^\|\s*顺序\s*\|/.test(line))
  if (headerIndex < 0) return table
  const header = (lines[headerIndex] ?? "").split("|").slice(1, -1).map((cell) => cell.trim())
  const taskIndex = header.indexOf("任务")
  const statusIndex = header.indexOf("状态")
  if (taskIndex < 0 || statusIndex < 0) return table
  for (let index = headerIndex + 2; index < lines.length; index++) {
    const line = lines[index] ?? ""
    if (!line.startsWith("|")) break
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim())
    const task = cells[taskIndex]
    const status = task ? statuses.get(task) : undefined
    if (!status) continue
    cells[statusIndex] = status
    lines[index] = `| ${cells.join(" | ")} |`
  }
  return lines.join("\n")
}

// 重印用读取：忽略有效期，并把 mtime 续到当前时刻（恢复执行时续租）
export function showPlanTable(cwd: string, hash: string, now = new Date(), tasksDir?: string): string | null {
  const file = findPlanTemp(cwd, hash)
  if (!file) return null
  try {
    const cached = readFileSync(file, "utf8").trim()
    if (!cached) return null
    utimesSync(file, now, now)
    return tasksDir ? refreshPlanStatuses(cached, tasksDir, hash) : cached
  } catch {
    return null
  }
}

// 清理过期且未被 active 任务引用的缓存；目录不存在或无匹配文件时静默
export function sweepPlanTemps(cwd: string, now = Date.now(), referenced: ReadonlySet<string> = new Set()): void {
  const dir = planDir(cwd)
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) {
    if (!name.endsWith(".md")) continue
    // 文件名里的哈希：去掉 .md 与可选的 YYYYMMDD- 前缀
    const hash = name.replace(/\.md$/, "").replace(/^\d{8}-/, "")
    if (referenced.has(hash)) continue
    const file = join(dir, name)
    try {
      if (now - statSync(file).mtimeMs > PLAN_TTL_MS) rmSync(file, { force: true })
    } catch {
      // 并发清理或文件已删除，忽略
    }
  }
}

// 从任务档正文提取计划哈希：只认 `YYYYMMDD-<hash>`
export function parsePlanHash(content: string): string {
  const value = /^\s*>\s*计划\s*[：:]\s*(\S+)\s*$/m.exec(content)?.[1] ?? ""
  return parsePlanId(value) ? normalizePlanHash(value) : ""
}

// 删除临时文件：计划表只在会话中展示，不在仓库留存
export function removePlanTemp(file: string): void {
  rmSync(file, { force: true })
}

// 解析 --row：需求ID|任务|原始指令|授权|状态；顺序按传入次序自动编号
export function parsePlanRows(values: string[]): PlanRow[] {
  return values.map((value, index) => {
    const [requirement = "", task = "", instruction = "", authorization = "", status = "待执行"] = value
      .split("|")
      .map((item) => item.trim())
    if (!requirement || !instruction || !task) {
      throw new Error(`计划行缺少必填列（需求 ID / 任务 / 原始指令）：${value}`)
    }
    return { order: index + 1, requirement, task, instruction, authorization, status }
  })
}
