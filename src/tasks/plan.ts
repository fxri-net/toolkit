// 计划表临时渲染：固定列渲染、内容哈希与「展示即删」的临时文件；
// 临时文件落项目已忽略的 .toolkit/cache/plan，任务档只登记哈希。
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { findProjectRoot } from "../scope/paths"

export interface PlanRow {
  order: number
  requirement: string
  instruction: string
  task: string
  authorization: string
  status: string
}

const PLAN_COLUMNS = ["顺序", "需求 ID", "原始指令", "任务", "授权", "状态"] as const

// 渲染固定列 Markdown 表：顺序从 1 连续、行序即执行顺序
export function renderPlanTable(rows: PlanRow[]): string {
  const header = `| ${PLAN_COLUMNS.join(" | ")} |`
  const divider = `| ${PLAN_COLUMNS.map(() => "---").join(" | ")} |`
  const body = rows.map((row) =>
    `| ${[row.order, row.requirement, row.instruction, row.task, row.authorization, row.status].join(" | ")} |`,
  )
  return [header, divider, ...body].join("\n")
}

// 计划哈希：取表格内容的 sha256 前 12 位，任务档只记这个值
export function planHash(table: string): string {
  return createHash("sha256").update(table).digest("hex").slice(0, 12)
}

// 计划缓存有效期：展示后保留供 task add 校验；超期由下次 plan / add 清理
export const PLAN_TTL_MS = 2 * 60 * 60 * 1000

// 临时文件路径：.toolkit/cache/plan/<hash>.md（该目录被忽略片段覆盖）
export function planTempFile(cwd: string, hash: string): string {
  return join(findProjectRoot(cwd), ".toolkit", "cache", "plan", `${hash}.md`)
}

// 写临时文件；调用方打印后保留，供 task add 校验，超期后由 sweep 清理
export function writePlanTemp(cwd: string, hash: string, table: string): string {
  const file = planTempFile(cwd, hash)
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, `${table}\n`, "utf8")
  return file
}

// 读取未过期的计划表；缺失或已过期返回 null
export function readPlanTable(cwd: string, hash: string, now = Date.now()): string | null {
  const file = planTempFile(cwd, hash)
  try {
    if (now - statSync(file).mtimeMs > PLAN_TTL_MS) return null
    return readFileSync(file, "utf8").trim() || null
  } catch {
    return null
  }
}

// 清理过期计划缓存；目录不存在或无过期文件时静默
export function sweepPlanTemps(cwd: string, now = Date.now()): void {
  const dir = join(findProjectRoot(cwd), ".toolkit", "cache", "plan")
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) {
    if (!name.endsWith(".md")) continue
    const file = join(dir, name)
    try {
      if (now - statSync(file).mtimeMs > PLAN_TTL_MS) rmSync(file, { force: true })
    } catch {
      // 并发清理或文件已删除，忽略
    }
  }
}

// 删除临时文件：计划表只在会话中展示，不在仓库留存
export function removePlanTemp(file: string): void {
  rmSync(file, { force: true })
}

// 解析 --row：需求ID|原始指令|任务|授权|状态；顺序按传入次序自动编号
export function parsePlanRows(values: string[]): PlanRow[] {
  return values.map((value, index) => {
    const [requirement = "", instruction = "", task = "", authorization = "", status = "待执行"] = value
      .split("|")
      .map((item) => item.trim())
    if (!requirement || !instruction || !task) {
      throw new Error(`计划行缺少必填列（需求 ID / 原始指令 / 任务）：${value}`)
    }
    return { order: index + 1, requirement, instruction, task, authorization, status }
  })
}
