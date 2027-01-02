// 计划门禁：建档 / 转进行中 / 验收 / 提交共用的单份计划表校验；
// 开始要求计划新鲜且为最新，恢复由 `task plan --show` 重印续租，验收与提交校验结构与任务档一致。
import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { findProjectRoot } from "../scope/paths"
import { isInside } from "../skill/source/paths"
import {
  collectFiledPlanTasks,
  normalizePlanHash,
  normalizeTaskTitle,
  parsePlanHash,
  parsePlanId,
  parsePlanTable,
  planDisplayStatus,
  planIdFor,
  planRowBehavior,
  readPlanDisplay,
  readPlanGrants,
  readPlanTable,
  requirementItemOf,
  showPlanTable,
  type PlanRow,
  type PlanRowType,
} from "./plan"
import { collectPlanTasks, isResolved } from "./plan-progress"
import { titleOf } from "./parse"

// 计划表列结构：列名、列序与类型闭集一次校验，失败即要求重出
function planRowsOrThrow(table: string): PlanRow[] {
  const parsed = parsePlanTable(table)
  if (parsed.error) throw new Error(`${parsed.error}；先运行 toolkit task plan 重新出表`)
  return parsed.rows
}

// 计划表授权列：只有用户确认后才写「已授权」；不可逆风险由表下披露块表达，不占授权列。
// 已授权行还必须带授权凭据（--grant 记录的用户原话），防止出表方自行填「已授权」
function assertPlanAuthorized(rows: PlanRow[], content: string, cwd: string, planId: string): PlanRow {
  const title = titleOf(content)
  let matched = title ? rows.find((row) => row.task === title) : undefined
  if (!matched && title) matched = rows.find((row) => row.task.includes(title) || title.includes(row.task))
  if (!matched && !title && rows.length === 1) matched = rows[0]
  if (!matched) throw new Error("计划表中未找到本任务所在行；先重出计划表并确认任务名一致")
  // 类型一致性：过程 / 分析行不建档、不提交；出现任务档说明出表时类型选错
  if (!planRowBehavior(matched.type).hasTaskFile) {
    throw new Error(`计划行类型为「${matched.type}」：该类型不建档、不提交；请把该行改为「任务」，或删掉多余的任务档`)
  }
  if (matched.authorization !== "已授权") {
    throw new Error(`计划表授权仍为「${matched.authorization || "待授权"}」：授权到达后运行 toolkit task plan --revise ${planId} --grant ${matched.requirement} --user-message "<用户原话>" 记录并重出计划表，再转「进行中」`)
  }
  const grant = readPlanGrants(cwd, normalizePlanHash(planId))[matched.requirement]
  if (!grant || !grant.message.trim()) {
    throw new Error(
      `计划表本行已授权但缺少用户原话记录：运行 toolkit task plan --revise ${planId} --grant ${matched.requirement} --user-message "<用户原话>" 记录开工授权原话后再转「进行中」`,
    )
  }
  return matched
}

// 整表预建档：任务 / 仅建档行必须已有任务档，active 档的哈希须与当前表一致；
// 归档档只核对存在（历史哈希与计划位置不追溯，归档块不可变）；顺序与位置由计划表派生，不作硬校验
export function checkPlanPrefiling(rows: PlanRow[], tableHash: string, taskDir: string): { ok: boolean; detail?: string } {
  const filed = collectFiledPlanTasks(taskDir)
  const missing: string[] = []
  const mismatched: string[] = []
  for (const row of rows) {
    if (!planRowBehavior(row.type).hasTaskFile) continue
    const entries = filed.filter((entry) => normalizeTaskTitle(entry.title) === normalizeTaskTitle(row.task))
    if (entries.length === 0) {
      missing.push(row.task)
      continue
    }
    const active = entries.find((entry) => entry.active)
    if (!active) continue
    if (!active.hash) mismatched.push(`${row.task}（任务档缺计划哈希）`)
    else if (active.hash !== tableHash) mismatched.push(`${row.task}（任务档 ${active.hash}，当前表 ${tableHash}）`)
  }
  if (missing.length === 0 && mismatched.length === 0) return { ok: true }
  const parts: string[] = []
  if (missing.length > 0) parts.push(`未建档：${missing.join("、")}`)
  if (mismatched.length > 0) parts.push(`与当前表不一致：${mismatched.join("、")}`)
  return { ok: false, detail: `整表预建档未完成（${parts.join("；")}）；先按计划表一次建完全部任务 / 仅建档行，再转进行中` }
}

// 预建档断言：转进行中前调用
function assertPlanPrefiled(rows: PlanRow[], tableHash: string, taskDir: string): void {
  const result = checkPlanPrefiling(rows, tableHash, taskDir)
  if (!result.ok) throw new Error(result.detail ?? "整表预建档未完成")
}

// 需求项门禁：一条用户消息可含多个需求项，各自建任务；多需求项计划里需求 ID 唯一，
// 任务档用「> 需求项：R<n> <用户可见结果>」声明对应项。单任务计划不要求。
export function checkPlanRequirements(rows: PlanRow[], content?: string): { ok: boolean; detail?: string } {
  const executable = rows.filter((row) => planRowBehavior(row.type).hasTaskFile)
  if (executable.length <= 1) return { ok: true }
  const ids = executable.map((row) => row.requirement.trim())
  if (ids.some((id) => !/^R\d+$/.test(id))) {
    return { ok: false, detail: "计划表需求 ID 须为非空 R<n>：一行对应一个可独立交付的需求项" }
  }
  if (new Set(ids).size !== ids.length) {
    return { ok: false, detail: `计划表需求 ID 重复：${ids.join("、")}；同一需求项只保留一行，不得按完成面拆成多行` }
  }
  if (content === undefined) return { ok: true }
  const item = requirementItemOf(content)
  if (!item) {
    return { ok: false, detail: "多需求项计划的任务档须写「> 需求项：R<n> <一句话用户可见结果>」；一条消息可含多个需求项，各自建任务" }
  }
  if (!ids.includes(item.id)) {
    return { ok: false, detail: `任务档需求项 ${item.id} 不在计划表中；需求项须与所在行需求 ID 一致` }
  }
  const title = titleOf(content)
  const row = title ? executable.find((item) => item.task === title) : undefined
  if (row && row.requirement !== item.id) {
    return { ok: false, detail: `任务档需求项 ${item.id} 与计划行 ${row.requirement} 不一致；需求项须与所在行需求 ID 一致` }
  }
  return { ok: true }
}

// 任务目录是否在当前项目之外：项目外没有缓存可查，只校验哈希一致
export function isExternalTaskDir(taskDir: string, cwd: string): boolean {
  return !isInside(resolve(taskDir), resolve(findProjectRoot(cwd)))
}

export interface PlanStartInput {
  cwd: string
  taskDir: string
  planId?: string
  // 已有任务档正文；建档时省略
  content?: string
  // 建档时用于按标题定位计划行（校验类型是否允许建档）
  title?: string
}

// 计划行类型定位：按任务档标题或建档标题在已缓存计划表里找唯一行；缓存缺失 / 外部任务区返回 undefined
export function planRowTypeForTitle(input: { cwd: string; taskDir: string; planId: string; title?: string }): PlanRowType | undefined {
  if (isExternalTaskDir(input.taskDir, input.cwd)) return undefined
  const hash = normalizePlanHash(input.planId)
  const table = hash ? readPlanTable(input.cwd, hash) : null
  if (!table) return undefined
  const parsed = parsePlanTable(table)
  if (parsed.error) return undefined
  const wanted = input.title?.trim()
  if (!wanted) return undefined
  const normalized = normalizeTaskTitle(wanted)
  const matched = parsed.rows.filter((row) => normalizeTaskTitle(row.task) === normalized)
  return matched.length === 1 ? matched[0]!.type : undefined
}

export function planRowTypeForContent(input: { cwd: string; taskDir: string; content: string }): PlanRowType | undefined {
  const hash = parsePlanHash(input.content)
  const title = titleOf(input.content)
  if (!hash || !title) return undefined
  return planRowTypeForTitle({ cwd: input.cwd, taskDir: input.taskDir, planId: hash, title })
}

// 开始门禁：建档与转进行中共用；返回跨目录标记、带日期的计划标识与命中的计划行类型
export function assertPlanStart(input: PlanStartInput): { external: boolean; planId: string; rowType?: PlanRowType } {
  const raw = input.planId?.trim() ?? ""
  if (raw && !parsePlanId(raw)) throw new Error(`计划标识格式非法：${raw}；应为 YYYYMMDD-<hash>`)
  const provided = normalizePlanHash(raw)
  const external = isExternalTaskDir(input.taskDir, input.cwd)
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
  let rowType: PlanRowType | undefined
  if (!external) {
    const table = readPlanTable(input.cwd, provided)
    if (!table) {
      throw new Error(`计划表不存在或已过期：${provided}；先运行 toolkit task plan 重新出表（默认文本输出即展示位）`)
    }
    const rows = planRowsOrThrow(table)
    // 展示确认先于授权：未贴出的表谈不上授权，错误提示先指向展示
    const display = planDisplayStatus(input.cwd, provided)
    if (display !== "confirmed") {
      const reason = display === "stale" ? "计划表展示确认已失效（授权 / 重印 / 修订后须重贴一次）" : "计划表未确认展示"
      throw new Error(
        `${reason}：先运行 toolkit task resume <键> 或 toolkit task plan --show ${planIdFor(input.cwd, provided)} 重印，贴入回复正文后运行 toolkit task plan --shown ${planIdFor(input.cwd, provided)} --pasted "<表格原文>"，再重试`,
      )
    }
    // 建档只登记待授权表；转进行中要求本任务所在行已授权且带用户原话凭据，且整表任务 / 仅建档行已建档
    if (input.content !== undefined) {
      rowType = assertPlanAuthorized(rows, input.content, input.cwd, provided).type
    } else if (input.title?.trim()) {
      const normalized = normalizeTaskTitle(input.title)
      const matched = rows.filter((row) => normalizeTaskTitle(row.task) === normalized)
      if (matched.length === 1) {
        rowType = matched[0]!.type
        if (!planRowBehavior(rowType).hasTaskFile) {
          throw new Error(`计划行类型为「${rowType}」：该类型不建档、不提交；确有交付物请先用 task plan --revise 改为「任务」`)
        }
      }
    }
    if (input.content !== undefined && titleOf(input.content)) {
      assertPlanPrefiled(rows, provided, input.taskDir)
      const requirements = checkPlanRequirements(rows, input.content)
      if (!requirements.ok) throw new Error(requirements.detail ?? "多需求项计划缺少需求项声明")
      assertPlanSerialOrder({ cwd: input.cwd, taskDir: input.taskDir, content: input.content })
    }
  }
  return { external, planId: planIdFor(input.cwd, provided), rowType }
}

// 计划内串行门控：同一计划内更早的任务行未终结时，后项不得开工；并行请另建计划
export function checkPlanSerialOrder(input: { cwd: string; taskDir: string; content: string }): { ok: boolean; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: true }
  if (isExternalTaskDir(input.taskDir, input.cwd)) return { ok: true }
  const table = readPlanTable(input.cwd, hash)
  if (!table) return { ok: true }
  const parsed = parsePlanTable(table)
  if (parsed.error) return { ok: false, detail: `${parsed.error}；先运行 toolkit task plan 重新出表` }
  const title = titleOf(input.content)
  if (!title) return { ok: true }
  const current = parsed.rows.find((row) => row.task === title)
  if (!current) return { ok: true }
  const tasks = collectPlanTasks(input.taskDir, hash)
  for (const row of parsed.rows) {
    if (!planRowBehavior(row.type).countsProgress || row.order >= current.order) continue
    const task = tasks.find((item) => item.title === row.task)
    if (!task) continue
    if (!isResolved(task)) {
      return {
        ok: false,
        detail: `计划内第 ${row.order} 项「${row.task}」未终结（${task.status || "状态未知"}）：先完成或放弃，或另建计划并行`,
      }
    }
  }
  return { ok: true }
}

// 串行断言：转进行中时调用
export function assertPlanSerialOrder(input: { cwd: string; taskDir: string; content: string }): void {
  const result = checkPlanSerialOrder(input)
  if (!result.ok) throw new Error(result.detail ?? "计划内前序任务未完成")
}

// 计划展示检查：任务登记了计划表时，必须先重印、贴入回复正文并标记已展示，才能继续任何写操作；
// 全新开始、中断后重启与中断后继续共用这一份判定，避免只在状态流转处设卡
export function checkPlanDisplayed(input: { cwd: string; taskDir: string; content: string }): { ok: boolean; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: true }
  if (isExternalTaskDir(input.taskDir, input.cwd)) return { ok: true }
  const display = planDisplayStatus(input.cwd, hash)
  if (display === "confirmed") return { ok: true }
  const reason = display === "stale" ? "展示确认已失效（授权 / 重印 / 修订后须重贴一次）" : "未确认展示"
  return {
    ok: false,
    detail: `${reason}：先运行 toolkit task resume <键> 或 toolkit task plan --show ${planIdFor(input.cwd, hash)} 重印，贴入回复正文后运行 toolkit task plan --shown ${planIdFor(input.cwd, hash)} --pasted "<表格原文>"，再重试`,
  }
}

// 展示断言：verify / commit 等必经路径用，失败即抛错由调用方统一捕获
export function assertPlanDisplayed(input: { cwd: string; taskDir: string; content: string }): void {
  const result = checkPlanDisplayed(input)
  if (!result.ok) throw new Error(`计划表${result.detail ?? "未确认展示"}`)
}

// 租约检查：验收 / 提交前计划表须仍在有效期内；存量任务无「> 计划」时跳过
export function checkPlanLease(input: { cwd: string; taskDir: string; content: string }): { ok: boolean; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: true }
  if (isExternalTaskDir(input.taskDir, input.cwd)) return { ok: true }
  if (readPlanTable(input.cwd, hash)) return { ok: true }
  return { ok: false, detail: `计划表租约已过期或缓存缺失：${hash}；先运行 toolkit task plan --show ${hash} 重印表格并续租，贴入回复正文后运行 toolkit task plan --shown ${planIdFor(input.cwd, hash)} --pasted "<表格原文>"` }
}

// 租约断言：提交路径用，失败即抛错由调用方统一捕获
export function assertPlanLease(input: { cwd: string; taskDir: string; content: string }): void {
  const result = checkPlanLease(input)
  if (!result.ok) throw new Error(result.detail ?? "计划表租约已过期")
}

// 一致性：列结构、本任务所在行唯一；归属按「计划 + 标题」判定，顺序与位置从表派生，不作硬校验
export function checkPlanConsistency(input: { cwd: string; taskDir: string; content: string }): { ok: boolean; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: true }
  if (isExternalTaskDir(input.taskDir, input.cwd)) return { ok: true }
  const table = readPlanTable(input.cwd, hash)
  // 缓存缺失 / 过期由租约检查提醒，不升级为一致性硬门；一致性只校验已取到的表
  if (!table) return { ok: true }
  const parsed = parsePlanTable(table)
  if (parsed.error) return { ok: false, detail: `${parsed.error}；先运行 toolkit task plan 重新出表` }
  const title = titleOf(input.content)
  if (!title) return { ok: true }
  const matched = parsed.rows.filter((row) => row.task === title)
  if (matched.length !== 1) return { ok: false, detail: `计划表中未唯一定位到任务「${title}」；先重出计划表并核对标题` }
  const row = matched[0]!
  if (row.authorization !== "已授权") {
    return { ok: false, detail: `计划表本行仍为「${row.authorization}」：先完成授权并重出计划表，再验收或提交` }
  }
  // 授权须有用户原话凭据：出表方自行写「已授权」不构成授权
  const grant = readPlanGrants(input.cwd, hash)[row.requirement]
  if (!grant || !grant.message.trim()) {
    return {
      ok: false,
      detail: `计划表本行缺少用户授权原话：运行 toolkit task plan --revise ${planIdFor(input.cwd, hash)} --grant ${row.requirement} --user-message "<用户原话>" 记录后再验收或提交`,
    }
  }
  return { ok: true }
}

// 一致性断言：验收路径用，失败即抛出
export function assertPlanConsistency(input: { cwd: string; taskDir: string; content: string }): void {
  const result = checkPlanConsistency(input)
  if (!result.ok) throw new Error(result.detail ?? "任务档与最新计划表不一致")
}

// 重印计划表并续租；返回 null 表示缓存不存在
export function showPlan(cwd: string, hash: string, taskDir?: string): string | null {
  return showPlanTable(cwd, hash, new Date(), taskDir)
}

// 授权前置：被授权的待授权版必须已通过展示确认；从未确认即拒绝，杜绝同一轮先出待授权表、
// 未经用户答复又紧跟一张已授权表。stale（确认过但过期 / 重印）放行，由后续提示重印。
export function checkPlanGrantDisplayed(input: { cwd: string; hash: string }): { ok: boolean; detail?: string } {
  const hash = normalizePlanHash(input.hash)
  if (!hash) return { ok: false, detail: "计划标识非法：先运行 toolkit task plan 出表" }
  const state = readPlanDisplay(input.cwd, hash)
  if (state.confirmed) return { ok: true }
  const planId = planIdFor(input.cwd, hash)
  return {
    ok: false,
    detail:
      `待授权计划表尚未确认展示：先贴出待授权表并运行 toolkit task plan --shown ${planId} --pasted "<表格原文>"，` +
      `结束本轮等用户对开工闸门的肯定答复后再 --grant；若用户本轮消息已给出开工授权，` +
      `改用 toolkit task plan --grant <需求ID> --row "<计划行>" --user-message "<原话>" 一次输出已授权表（只贴一张，不要先出待授权表）`,
  }
}

// 授权前置断言：--grant 记录授权前调用，失败即抛出
export function assertPlanGrantDisplayed(input: { cwd: string; hash: string }): void {
  const result = checkPlanGrantDisplayed(input)
  if (!result.ok) throw new Error(result.detail ?? "待授权计划表尚未确认展示")
}

// 恢复执行：按任务档登记的计划标识重印并续租；失败时给出可照做的原因
export function resumePlan(input: { cwd: string; taskDir: string; content: string }): { ok: boolean; table?: string; detail?: string } {
  const hash = parsePlanHash(input.content)
  if (!hash) return { ok: false, detail: "任务档未登记计划标识：先运行 toolkit task plan 出表，并用 --plan-hash 登记" }
  if (isExternalTaskDir(input.taskDir, input.cwd)) {
    return { ok: false, detail: "任务区在当前项目外：请在目标任务项目内运行 toolkit task resume <键>" }
  }
  const table = showPlanTable(input.cwd, hash, new Date(), input.taskDir)
  if (!table) return { ok: false, detail: `计划表缓存缺失或已过期：${hash}；先运行 toolkit task plan 重新出表` }
  return { ok: true, table }
}

// 收集 active 任务引用的计划哈希：清理只删无人引用的缓存
export function collectReferencedPlanHashes(taskDir: string): Set<string> {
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
  walk(join(taskDir, "active"))
  return hashes
}
