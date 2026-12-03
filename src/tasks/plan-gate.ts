// 计划门禁：建档 / 转进行中 / 验收 / 提交共用的单份计划表校验；
// 开始要求计划新鲜且为最新，恢复由 `task plan --show` 重印续租，验收与提交校验结构与任务档一致。
import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { findProjectRoot } from "../scope/paths"
import { isInside } from "../skills/source/paths"
import {
  collectFiledPlanTasks,
  isPlanShown,
  latestPlanHash,
  normalizePlanHash,
  parsePlanHash,
  parsePlanId,
  parsePlanPositionLine,
  parsePlanTable,
  planIdFor,
  readPlanTable,
  showPlanTable,
  type PlanRow,
} from "./plan"
import { titleOf } from "./parse"

// 计划表列结构：列名、列序与执行方式闭集一次校验，失败即要求重出
function planRowsOrThrow(table: string): PlanRow[] {
  const parsed = parsePlanTable(table)
  if (parsed.error) throw new Error(`${parsed.error}；先运行 toolkit task plan 重新出表`)
  return parsed.rows
}

// 计划表授权列：只有开工闸门确认后才写「已授权」；落档 / 复核 / 方案接受仍是待授权
function assertPlanAuthorized(rows: PlanRow[], content: string): void {
  const title = titleOf(content)
  let matched = title ? rows.find((row) => row.task === title) : undefined
  if (!matched && title) matched = rows.find((row) => row.task.includes(title) || title.includes(row.task))
  if (!matched && !title && rows.length === 1) matched = rows[0]
  if (!matched) throw new Error("计划表中未找到本任务行；先重出计划表并确认任务名一致")
  if (matched.authorization !== "已授权") {
    throw new Error(`计划表授权仍为「${matched.authorization || "待授权"}」：授权到达后先重出并在回复正文展示计划表，再转「进行中」`)
  }
}

// 整表预建档：执行 / 仅建档行必须已有任务档，active 档的哈希与位置须与当前表一致；
// 归档档只核对存在（历史哈希与计划位置不追溯，归档块不可变）
export function checkPlanPrefiling(rows: PlanRow[], tableHash: string, tasksDir: string): { ok: boolean; detail?: string } {
  const filed = collectFiledPlanTasks(tasksDir)
  const missing: string[] = []
  const mismatched: string[] = []
  for (const row of rows) {
    if (row.action !== "执行" && row.action !== "仅建档") continue
    const entries = filed.filter((entry) => entry.title === row.task)
    if (entries.length === 0) {
      missing.push(row.task)
      continue
    }
    const active = entries.find((entry) => entry.active)
    if (!active) continue
    if (!active.hash) mismatched.push(`${row.task}（任务档缺计划哈希）`)
    else if (active.hash !== tableHash) mismatched.push(`${row.task}（任务档 ${active.hash}，当前表 ${tableHash}）`)
    else if (!active.position) mismatched.push(`${row.task}（任务档缺计划位置）`)
    else if (active.position.current !== row.order || active.position.total !== rows.length) {
      mismatched.push(`${row.task}（任务档第 ${active.position.current} 个共 ${active.position.total} 个，表为第 ${row.order} 个共 ${rows.length} 个）`)
    }
  }
  if (missing.length === 0 && mismatched.length === 0) return { ok: true }
  const parts: string[] = []
  if (missing.length > 0) parts.push(`未建档：${missing.join("、")}`)
  if (mismatched.length > 0) parts.push(`与当前表不一致：${mismatched.join("、")}`)
  return { ok: false, detail: `整表预建档未完成（${parts.join("；")}）；先按计划表一次建完全部执行 / 仅建档行，再转进行中` }
}

// 预建档断言：转进行中前调用
function assertPlanPrefiled(rows: PlanRow[], tableHash: string, tasksDir: string): void {
  const result = checkPlanPrefiling(rows, tableHash, tasksDir)
  if (!result.ok) throw new Error(result.detail ?? "整表预建档未完成")
}

// 任务目录是否在当前项目之外：项目外没有缓存可查，只校验哈希一致
export function isExternalTasksDir(tasksDir: string, cwd: string): boolean {
  return !isInside(resolve(tasksDir), resolve(findProjectRoot(cwd)))
}

export interface PlanStartInput {
  cwd: string
  tasksDir: string
  planId?: string
  // 已有任务档正文；建档时省略
  content?: string
}

// 开始门禁：建档与转进行中共用；返回跨目录标记与带日期的计划标识
export function assertPlanStart(input: PlanStartInput): { external: boolean; planId: string } {
  const raw = input.planId?.trim() ?? ""
  if (raw && !parsePlanId(raw)) throw new Error(`计划标识格式非法：${raw}；应为 YYYYMMDD-<hash>`)
  const provided = normalizePlanHash(raw)
  const external = isExternalTasksDir(input.tasksDir, input.cwd)
  if (input.content === undefined) {
    if (!provided) throw new Error("新建任务须先运行 toolkit task plan，并用 --plan-hash <YYYYMMDD>-<hash> 登记计划表")
  } else {
    const planned = parsePlanHash(input.content)
    if (!planned) throw new Error("任务档未登记计划标识：先运行 toolkit task plan，并在正文补「> 计划：<YYYYMMDD>-<hash>」")
    if (!provided) throw new Error(`转「进行中」须提供 --plan-hash <YYYYMMDD>-<hash>（任务档登记：${planned}）`)
    if (provided !== planned) {
      throw new Error(`计划哈希与任务档不一致：--plan-hash ${provided}，任务档 ${planned}；确认展示的是同一张计划表`)
    }
  }
  if (!external) {
    const latest = latestPlanHash(input.cwd)
    if (latest && provided && latest !== provided) {
      throw new Error(`计划表已被新表取代：登记 ${provided}，最新 ${latest}；先重算计划表、重新授权并回写任务档`)
    }
    const table = readPlanTable(input.cwd, provided)
    if (!table) {
      throw new Error(`计划表不存在或已过期：${provided}；先运行 toolkit task plan 重新出表（默认文本输出即展示位）`)
    }
    const rows = planRowsOrThrow(table)
    // 建档只登记待授权表；转进行中要求该任务行已授权，且整表执行 / 仅建档行已建档；
    // 两种入口都要求计划表已在回复正文确认展示，覆盖全新开始与中断后重启
    if (input.content !== undefined) assertPlanAuthorized(rows, input.content)
    if (!isPlanShown(input.cwd, provided)) {
      throw new Error(
        `计划表未确认展示：先运行 toolkit task resume <键> 或 toolkit task plan --show ${planIdFor(input.cwd, provided)} 重印，贴入回复正文后运行 toolkit task plan --shown ${planIdFor(input.cwd, provided)}，再重试`,
      )
    }
    if (input.content !== undefined && titleOf(input.content)) assertPlanPrefiled(rows, provided, input.tasksDir)
  }
  return { external, planId: planIdFor(input.cwd, provided) }
}

// 计划展示检查：任务登记了计划表时，必须先重印、贴入回复正文并标记已展示，才能继续任何写操作；
// 全新开始、中断后重启与中断后继续共用这一份判定，避免只在状态流转处设卡
export function checkPlanDisplayed(input: { cwd: string; tasksDir: string; content: string }): { ok: boolean; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: true }
  if (isExternalTasksDir(input.tasksDir, input.cwd)) return { ok: true }
  if (isPlanShown(input.cwd, hash)) return { ok: true }
  return {
    ok: false,
    detail: `未确认展示：先运行 toolkit task resume <键> 或 toolkit task plan --show ${planIdFor(input.cwd, hash)} 重印，贴入回复正文后运行 toolkit task plan --shown ${planIdFor(input.cwd, hash)}，再重试`,
  }
}

// 展示断言：verify / commit 等必经路径用，失败即抛错由调用方统一捕获
export function assertPlanDisplayed(input: { cwd: string; tasksDir: string; content: string }): void {
  const result = checkPlanDisplayed(input)
  if (!result.ok) throw new Error(`计划表${result.detail ?? "未确认展示"}`)
}

// 租约检查：验收 / 提交前计划表须仍在有效期内；存量任务无「> 计划」时跳过
export function checkPlanLease(input: { cwd: string; tasksDir: string; content: string }): { ok: boolean; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: true }
  if (isExternalTasksDir(input.tasksDir, input.cwd)) return { ok: true }
  if (readPlanTable(input.cwd, hash)) return { ok: true }
  return { ok: false, detail: `计划表租约已过期或缓存缺失：${hash}；先运行 toolkit task plan --show ${hash} 重印表格并续租` }
}

// 租约断言：提交路径用，失败即抛错由调用方统一捕获
export function assertPlanLease(input: { cwd: string; tasksDir: string; content: string }): void {
  const result = checkPlanLease(input)
  if (!result.ok) throw new Error(result.detail ?? "计划表租约已过期")
}

// 一致性：列结构、最新哈希、当前任务行唯一、计划位置；任务档与最新计划表对齐才放行
export function checkPlanConsistency(input: { cwd: string; tasksDir: string; content: string }): { ok: boolean; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: true }
  if (isExternalTasksDir(input.tasksDir, input.cwd)) return { ok: true }
  const latest = latestPlanHash(input.cwd)
  if (latest && latest !== hash) {
    return { ok: false, detail: `计划表已被新表取代：任务登记 ${hash}，最新 ${latest}；先重算计划表并回写任务档` }
  }
  const table = readPlanTable(input.cwd, hash)
  // 缓存缺失 / 过期由租约检查提醒，不升级为一致性硬门；一致性只校验已取到的表
  if (!table) return { ok: true }
  const parsed = parsePlanTable(table)
  if (parsed.error) return { ok: false, detail: `${parsed.error}；先运行 toolkit task plan 重新出表` }
  const rows = parsed.rows
  const title = titleOf(input.content)
  if (!title) return { ok: true }
  const matched = rows.filter((row) => row.task === title)
  if (matched.length !== 1) return { ok: false, detail: `计划表中未唯一定位到任务「${title}」；先重出计划表并核对标题` }
  const row = matched[0]!
  const position = parsePlanPositionLine(input.content)
  if (!position) return { ok: false, detail: "任务档缺少「> 计划位置：第 N 个（共 M 个）」；按最新计划表补齐" }
  if (position.current !== row.order || position.total !== rows.length) {
    return {
      ok: false,
      detail: `计划位置与最新表不一致：任务档第 ${position.current} 个共 ${position.total} 个，表为第 ${row.order} 个共 ${rows.length} 个`,
    }
  }
  return { ok: true }
}

// 一致性断言：验收路径用，失败即抛出
export function assertPlanConsistency(input: { cwd: string; tasksDir: string; content: string }): void {
  const result = checkPlanConsistency(input)
  if (!result.ok) throw new Error(result.detail ?? "任务档与最新计划表不一致")
}

// 重印计划表并续租；返回 null 表示缓存不存在
export function showPlan(cwd: string, hash: string, tasksDir?: string): string | null {
  return showPlanTable(cwd, hash, new Date(), tasksDir)
}

// 恢复执行：按任务档登记的计划标识重印并续租；失败时给出可照做的原因
export function resumePlan(input: { cwd: string; tasksDir: string; content: string }): { ok: boolean; table?: string; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: false, detail: "任务档未登记计划标识：先运行 toolkit task plan 出表，并用 --plan-hash 登记" }
  if (isExternalTasksDir(input.tasksDir, input.cwd)) {
    return { ok: false, detail: "任务区在当前项目外：请在目标任务项目内运行 toolkit task resume <键>" }
  }
  const table = showPlanTable(input.cwd, hash, new Date(), input.tasksDir)
  if (!table) return { ok: false, detail: `计划表缓存缺失或已过期：${hash}；先运行 toolkit task plan 重新出表` }
  return { ok: true, table }
}

// 收集 active 任务引用的计划哈希：清理只删无人引用的缓存
export function collectReferencedPlanHashes(tasksDir: string): Set<string> {
  const hashes = new Set<string>()
  const walk = (dir: string): void => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!entry.name.endsWith(".md")) continue
      try {
        const hash = parsePlanHash(readFileSync(full, "utf8"))
        if (hash) hashes.add(hash)
      } catch {
        // 读不到的任务档按未引用处理，不阻断清理
      }
    }
  }
  walk(join(tasksDir, "active"))
  return hashes
}
