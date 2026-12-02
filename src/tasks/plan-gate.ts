// 计划门禁：建档 / 转进行中 / 验收 / 提交共用的单份计划表校验；
// 开始要求计划新鲜，恢复由 `task plan --show` 重印续租，验收与提交只检查租约。
import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { findProjectRoot } from "../scope/paths"
import { isInside } from "../skills/source/paths"
import { normalizePlanHash, parsePlanHash, parsePlanId, planIdFor, readPlanTable, showPlanTable } from "./plan"

// 任务目录是否在当前项目之外：项目外没有缓存可查，只校验哈希一致
function isExternal(tasksDir: string, cwd: string): boolean {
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
  const external = isExternal(input.tasksDir, input.cwd)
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
  if (!external && !readPlanTable(input.cwd, provided)) {
    throw new Error(`计划表不存在或已过期：${provided}；先运行 toolkit task plan --format json，并把 data.table 贴回回复正文一次`)
  }
  return { external, planId: planIdFor(input.cwd, provided) }
}

// 租约检查：验收 / 提交前计划表须仍在有效期内；存量任务无「> 计划」时跳过
export function checkPlanLease(input: { cwd: string; tasksDir: string; content: string }): { ok: boolean; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: true }
  if (isExternal(input.tasksDir, input.cwd)) return { ok: true }
  if (readPlanTable(input.cwd, hash)) return { ok: true }
  return { ok: false, detail: `计划表租约已过期或缓存缺失：${hash}；先运行 toolkit task plan --show ${hash} 重印表格并续租` }
}

// 租约断言：提交路径用，失败即抛错由调用方统一捕获
export function assertPlanLease(input: { cwd: string; tasksDir: string; content: string }): void {
  const result = checkPlanLease(input)
  if (!result.ok) throw new Error(result.detail ?? "计划表租约已过期")
}

// 重印计划表并续租；返回 null 表示缓存不存在
export function showPlan(cwd: string, hash: string, tasksDir?: string): string | null {
  return showPlanTable(cwd, hash, new Date(), tasksDir)
}

// 恢复执行：按任务档登记的计划标识重印并续租；失败时给出可照做的原因
export function resumePlan(input: { cwd: string; tasksDir: string; content: string }): { ok: boolean; table?: string; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: false, detail: "任务档未登记计划标识：先运行 toolkit task plan 出表，并用 --plan-hash 登记" }
  if (isExternal(input.tasksDir, input.cwd)) {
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
