// 计划表临时渲染：固定列渲染、内容哈希与带日期的缓存文件；
// 缓存落项目已忽略的 .toolkit/cache/plan，任务档只登记哈希。
import { createHash, randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { compactDate } from "../date"
import { artifactDir, entityNameFromKey, entityPath } from "../runtime-artifacts"
import { findProjectRoot } from "../scope/paths"
import { parseFrontmatter } from "./parse"
import { normalizePasted } from "./pasted"
import { listTaskFiles } from "./scan"
import { ALL_STATUSES, DONE_STATUSES, type TaskStatus } from "./types"

export interface PlanRow {
  order: number
  requirement: string
  task: string
  instruction: string
  type: PlanRowType
  authorization: string
  status: string
}

// 计划表列名与列序的单一真源：渲染、解析、文档断言与 golden 均以此为准
export const PLAN_COLUMNS = ["顺序", "需求 ID", "工作项", "原始指令", "类型", "授权", "状态"] as const

// 类型闭集：只表达交付形态；建档、提交、计进度与交付物要求由此派生，不在各模块内联判断
export const PLAN_TYPES = ["任务", "仅建档", "过程", "分析"] as const
export type PlanRowType = (typeof PLAN_TYPES)[number]

export interface PlanRowBehavior {
  // 是否需要任务档（任务 / 仅建档）
  hasTaskFile: boolean
  // 是否单独提交（仅任务；仅建档与相邻业务提交合并）
  commits: boolean
  // 是否计入进度汇报（仅任务）
  countsProgress: boolean
  // 是否要求可核验交付物
  requiresDeliverable: boolean
}

export const PLAN_ROW_BEHAVIORS: Record<PlanRowType, PlanRowBehavior> = {
  任务: { hasTaskFile: true, commits: true, countsProgress: true, requiresDeliverable: true },
  仅建档: { hasTaskFile: true, commits: false, countsProgress: false, requiresDeliverable: false },
  过程: { hasTaskFile: false, commits: false, countsProgress: false, requiresDeliverable: false },
  分析: { hasTaskFile: false, commits: false, countsProgress: false, requiresDeliverable: false },
}

export function planRowBehavior(type: PlanRowType): PlanRowBehavior {
  return PLAN_ROW_BEHAVIORS[type]
}
// 授权列闭集：只表达「用户是否确认」，不承载风险类别；不可逆风险由表下披露块表达
export const PLAN_AUTHORIZATIONS = ["待授权", "已授权"] as const
// 状态闭集：只作展示，真源是任务档 frontmatter；词表从状态真源派生，未开工的「待办」在表内写作「待执行」
export const PLAN_STATUSES = ALL_STATUSES.map((status) => (status === "待办" ? "待执行" : status))

// 需求项行：多需求项计划里，每条任务用「> 需求项：R<n> <用户可见结果>」声明对应的需求项
export interface RequirementItem {
  id: string
  outcome: string
}

export function requirementItemOf(content: string): RequirementItem | null {
  const matched = /^> 需求项：\s*(R\d+)\s+(.+)$/m.exec(content.replace(/\r\n?/g, "\n"))
  return matched ? { id: matched[1]!, outcome: matched[2]!.trim() } : null
}

// 渲染固定列 Markdown 表：顺序从 1 连续、行序即执行顺序
export function renderPlanTable(rows: PlanRow[]): string {
  const header = `| ${PLAN_COLUMNS.join(" | ")} |`
  const divider = `| ${PLAN_COLUMNS.map(() => "---").join(" | ")} |`
  const body = rows.map((row) =>
    `| ${[row.order, row.requirement, row.task, row.instruction, row.type, row.authorization, row.status].join(" | ")} |`,
  )
  return [header, divider, ...body].join("\n")
}

// 拆分计划表行：去掉首尾竖线后按竖线取单元格
function tableCells(line: string): string[] {
  return line.split("|").slice(1, -1).map((cell) => cell.trim())
}

// 解析计划表为结构化行：列名与列序必须与 PLAN_COLUMNS 完全一致，类型 / 授权 / 状态须在闭集内
export function parsePlanTable(table: string): { rows: PlanRow[]; error?: string } {
  const lines = table.replace(/\r\n?/g, "\n").split("\n")
  const headerIndex = lines.findIndex((line) => /^\|\s*顺序\s*\|/.test(line))
  if (headerIndex < 0) return { rows: [], error: "计划表缺少表头" }
  const header = tableCells(lines[headerIndex] ?? "")
  if (header.length !== PLAN_COLUMNS.length || header.some((cell, index) => cell !== PLAN_COLUMNS[index])) {
    // 旧结构不留双格式：列名命中旧写法时给出升级提示，按租约自然过期后重出
    if (header.length === PLAN_COLUMNS.length && (header[2] === "任务" || header[4] === "执行方式")) {
      return { rows: [], error: "计划表列已升级（任务 → 工作项、执行方式 → 类型 / 授权 / 状态），请重新出表" }
    }
    return { rows: [], error: `计划表列结构不符：${header.join(" | ")}；应为 ${PLAN_COLUMNS.join(" | ")}` }
  }
  const rows: PlanRow[] = []
  for (let i = headerIndex + 2; i < lines.length; i += 1) {
    const line = lines[i] ?? ""
    if (!line.startsWith("|")) break
    const cells = tableCells(line)
    if (cells.length !== PLAN_COLUMNS.length) return { rows: [], error: `计划表行列数不符：${line.trim()}` }
    const order = Number(cells[0])
    if (!Number.isInteger(order) || order <= 0) return { rows: [], error: `计划表顺序非法：${cells[0]}` }
    const type = cells[4] ?? ""
    if (!PLAN_TYPES.includes(type as (typeof PLAN_TYPES)[number])) {
      return { rows: [], error: `计划表类型非法：${type || "空"}；可选 ${PLAN_TYPES.join(" / ")}` }
    }
    const authorization = cells[5] ?? ""
    if (authorization === "单独授权") {
      return { rows: [], error: "计划表授权值「单独授权」已移除：远端/全局或不可恢复动作改为在表下列出风险披露（对象 / 不可恢复 / 回滚），本地可恢复动作先建恢复物后写「已授权」；请重新出表" }
    }
    if (!PLAN_AUTHORIZATIONS.includes(authorization as (typeof PLAN_AUTHORIZATIONS)[number])) {
      return { rows: [], error: `计划表授权非法：${authorization || "空"}；可选 ${PLAN_AUTHORIZATIONS.join(" / ")}` }
    }
    const status = cells[6] ?? ""
    if (!PLAN_STATUSES.includes(status as (typeof PLAN_STATUSES)[number])) {
      return { rows: [], error: `计划表状态非法：${status || "空"}；可选 ${PLAN_STATUSES.join(" / ")}` }
    }
    rows.push({
      order,
      requirement: cells[1] ?? "",
      task: cells[2] ?? "",
      instruction: cells[3] ?? "",
      type: type as PlanRowType,
      authorization,
      status,
    })
  }
  return { rows }
}

// 计划表正文比对：贴出的表格与缓存表只容忍 CRLF / 行尾空白 / 首尾空行差异
export function samePlanPasted(table: string, pasted: string): boolean {
  return normalizePasted(table) === normalizePasted(pasted)
}

// 计划是否仍有未收口的非任务行：过程 / 分析行没有任务档，缓存需保留到它们终结；解析失败保守保留
export function hasUnresolvedNonTaskRows(table: string): boolean {
  const parsed = parsePlanTable(table)
  if (parsed.error) return true
  return parsed.rows.some(
    (row) => !planRowBehavior(row.type).hasTaskFile && !DONE_STATUSES.includes(row.status as TaskStatus),
  )
}

// 非任务行状态更新：只允许过程 / 分析行，按需求 ID 定位；任务 / 仅建档行状态真源在任务档，拒绝改写
export interface PlanRowStatusUpdate {
  requirement: string
  status: string
}

export interface PlanRowStatusChange {
  requirement: string
  task: string
  type: PlanRowType
  from: string
  to: string
}

export function applyRowStatusUpdates(
  table: string,
  updates: PlanRowStatusUpdate[],
): { table: string; changed: PlanRowStatusChange[] } {
  const parsed = parsePlanTable(table)
  if (parsed.error) throw new Error(`${parsed.error}；先重出计划表`)
  const changed: PlanRowStatusChange[] = []
  for (const update of updates) {
    const requirement = update.requirement.trim()
    const status = update.status.trim()
    if (!/^R\d+$/.test(requirement)) throw new Error(`需求 ID 非法：${requirement || "空"}；应为 R<n>`)
    if (!(PLAN_STATUSES as readonly string[]).includes(status)) {
      throw new Error(`状态值非法：${status || "空"}；可选 ${PLAN_STATUSES.join(" / ")}`)
    }
    const row = parsed.rows.find((item) => item.requirement === requirement)
    if (!row) throw new Error(`计划表中未找到需求 ID：${requirement}`)
    if (planRowBehavior(row.type).hasTaskFile) {
      throw new Error(`计划行 ${requirement} 类型为「${row.type}」：状态真源在任务档，请用 task update 或 task plan --revise 刷新`)
    }
    const from = row.status
    row.status = status
    if (from !== status) changed.push({ requirement, task: row.task, type: row.type, from, to: status })
  }
  return { table: renderPlanTable(parsed.rows), changed }
}

// 计划修订比较：去掉「状态」列后逐格一致，视为仅状态推进；结构不合法按实质变更处理
export function samePlanExceptStatus(before: string, after: string): boolean {
  const stripStatus = (table: string): string[] | null => {
    const lines = table.replace(/\r\n?/g, "\n").split("\n")
    const headerIndex = lines.findIndex((line) => /^\|\s*顺序\s*\|/.test(line))
    if (headerIndex < 0) return null
    const header = tableCells(lines[headerIndex] ?? "")
    const statusIndex = header.indexOf("状态")
    if (statusIndex < 0) return null
    const rows: string[] = []
    for (let i = headerIndex; i < lines.length; i += 1) {
      const line = lines[i] ?? ""
      if (!line.startsWith("|")) break
      const cells = tableCells(line)
      if (cells.length !== PLAN_COLUMNS.length) return null
      cells.splice(statusIndex, 1)
      rows.push(cells.join("|"))
    }
    return rows
  }
  const beforeRows = stripStatus(before)
  const afterRows = stripStatus(after)
  if (!beforeRows || !afterRows) return false
  return beforeRows.length === afterRows.length && beforeRows.every((row, index) => row === afterRows[index])
}

// 从计划表按顺序取工作项名；表缺失或列不匹配时返回空数组
export function planTasks(planTable: string | null | undefined): string[] {
  if (!planTable) return []
  const lines = planTable.replace(/\r\n?/g, "\n").split("\n")
  const headerIndex = lines.findIndex((line) => /^\|\s*顺序\s*\|/.test(line))
  if (headerIndex < 0) return []
  const taskIndex = tableCells(lines[headerIndex] ?? "").indexOf("工作项")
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

// 任务标题比较口径：NFC 归一后忽略空白差异，避免「CI 双平台」与「CI双平台」被判成两个任务
export function normalizeTaskTitle(title: string): string {
  return title.normalize("NFC").replace(/\s+/g, "").trim()
}

// 由计划表任务名生成计划位置行：标题唯一命中才返回，找不到或重名返回 null
export function positionFromTasks(tasks: string[], title: string): string | null {
  const target = normalizeTaskTitle(title)
  const indexes = tasks.map((task, index) => (normalizeTaskTitle(task) === target ? index : -1)).filter((index) => index >= 0)
  if (indexes.length !== 1) return null
  const index = indexes[0]!
  const prev = index > 0 ? tasks[index - 1]! : "无"
  const next = index + 1 < tasks.length ? tasks[index + 1]! : "无"
  return `> 计划位置：第 ${index + 1} 个（共 ${tasks.length} 个）；前置：${prev}；后继：${next}`
}

// 从计划缓存补全计划位置：task add 只给 --plan-hash 时使用，避免汇报因缺位置而静默不生成
export function planPositionFor(cwd: string, planId: string, title: string): string | null {
  return positionFromTasks(planTasks(readPlanTable(cwd, planId)), title)
}

// 计划哈希：取表格内容的 sha256 前 12 位，作为当前修订标识（不是计划身份）
export function planHash(table: string): string {
  return createHash("sha256").update(table).digest("hex").slice(0, 12)
}

// 新计划标识：随机 12 位哈希，一经生成不随表格内容变化；冲突时重新生成
export function newPlanHash(cwd: string): string {
  for (;;) {
    const hash = randomBytes(6).toString("hex")
    if (!findPlanTemp(cwd, hash)) return hash
  }
}

// 计划读取租约：同一执行会话按 1 天算，超期需重印续租；缓存本身在计划结束后即清理
export const PLAN_TTL_MS = 24 * 60 * 60 * 1000

// 缓存目录：.toolkit/cache/plan（该目录被忽略片段覆盖）
function planDir(cwd: string): string {
  return artifactDir(findProjectRoot(cwd), "plan")
}

// 展示凭据：确认绑定「表语义键 + 边界序号」；授权、重印、实质修订与合并都会递增边界序号，
// 旧确认因此自动失效——失效由状态机统一产生，调用点不再各自清除标记。
export interface PlanDisplayState {
  schemaVersion: string
  boundary: number
  confirmed: { boundary: number; revision: string; at: number } | null
}

const DISPLAY_SCHEMA = "1.0"

function emptyDisplay(): PlanDisplayState {
  return { schemaVersion: DISPLAY_SCHEMA, boundary: 0, confirmed: null }
}

// 展示凭据文件：与计划表同款 `<YYYYMMDD>-<hash>.shown`，正文是状态 JSON
function shownFile(cwd: string, hash: string): string {
  const planFile = findPlanTemp(cwd, hash)
  const id = planFile ? basename(planFile, ".md") : planIdFor(cwd, hash)
  return join(planDir(cwd), entityNameFromKey(id, "shown"))
}

// 表语义键：除状态列外的全部列取哈希；状态列变化不产生需要重贴的新版本
export function planSemanticKey(table: string): string {
  const parsed = parsePlanTable(table)
  const rows = parsed.error
    ? [table.replace(/\r\n?/g, "\n").trim()]
    : parsed.rows.map((row) => [row.order, row.requirement, row.task, row.instruction, row.type, row.authorization].join("|"))
  return createHash("sha256").update(rows.join("\n")).digest("hex").slice(0, 12)
}

// 缓存表原文（不看租约）：语义键与贴出比对都按原文派生
function rawCachedTable(cwd: string, hash: string): string | null {
  const file = findPlanTemp(cwd, hash)
  if (!file) return null
  try {
    const text = readFileSync(file, "utf8").trim()
    return text || null
  } catch {
    return null
  }
}

// 读取展示状态；旧版纯时间戳标记按「无语义键的旧确认」处理，有缓存表时需重新确认一次
export function readPlanDisplay(cwd: string, hash: string): PlanDisplayState {
  const normalized = normalizePlanHash(hash)
  if (!normalized) return emptyDisplay()
  try {
    const raw = readFileSync(shownFile(cwd, normalized), "utf8").trim()
    if (!raw) return emptyDisplay()
    if (/^\d+$/.test(raw)) {
      return { schemaVersion: DISPLAY_SCHEMA, boundary: 0, confirmed: { boundary: 0, revision: "", at: Number(raw) } }
    }
    const data = JSON.parse(raw) as Partial<PlanDisplayState>
    const confirmed =
      data.confirmed && typeof data.confirmed === "object"
        ? {
            boundary: Number(data.confirmed.boundary ?? 0) || 0,
            revision: typeof data.confirmed.revision === "string" ? data.confirmed.revision : "",
            at: Number(data.confirmed.at ?? 0) || 0,
          }
        : null
    return { schemaVersion: DISPLAY_SCHEMA, boundary: Number(data.boundary ?? 0) || 0, confirmed }
  } catch {
    return emptyDisplay()
  }
}

function writePlanDisplay(cwd: string, hash: string, state: PlanDisplayState): void {
  const normalized = normalizePlanHash(hash)
  if (!normalized) return
  mkdirSync(planDir(cwd), { recursive: true })
  writeFileSync(shownFile(cwd, normalized), `${JSON.stringify(state, null, 2)}\n`, "utf8")
}

// 递增边界序号：宣告新的展示边界（授权 / 重印 / 实质修订 / 合并），旧确认随之失效
export function bumpPlanBoundary(cwd: string, hash: string): number {
  const state = readPlanDisplay(cwd, hash)
  state.boundary += 1
  writePlanDisplay(cwd, hash, state)
  return state.boundary
}

// 标记计划表已在回复正文展示：确认当前语义键与当前边界序号
export function markPlanShown(cwd: string, hash: string): void {
  const normalized = normalizePlanHash(hash)
  if (!normalized) return
  const state = readPlanDisplay(cwd, normalized)
  const table = rawCachedTable(cwd, normalized)
  state.confirmed = { boundary: state.boundary, revision: table ? planSemanticKey(table) : "", at: Date.now() }
  writePlanDisplay(cwd, normalized, state)
}

// 确认状态：confirmed 可继续；stale 已有确认因版本 / 边界变化或租约过期失效；none 从未确认
export type PlanDisplayStatus = "confirmed" | "stale" | "none"

export function planDisplayStatus(cwd: string, hash: string, now = Date.now()): PlanDisplayStatus {
  const state = readPlanDisplay(cwd, hash)
  if (!state.confirmed) return "none"
  if (state.confirmed.boundary !== state.boundary) return "stale"
  const table = rawCachedTable(cwd, hash)
  const revision = table ? planSemanticKey(table) : ""
  if (state.confirmed.revision !== revision) return "stale"
  return now - state.confirmed.at <= PLAN_TTL_MS ? "confirmed" : "stale"
}

// 是否已展示过：确认与当前版本一致且在租约内
export function isPlanShown(cwd: string, hash: string, now = Date.now()): boolean {
  return planDisplayStatus(cwd, hash, now) === "confirmed"
}

// 展示状态快照：JSON 输出与门禁提示共用，指明是否需要重贴
export interface PlanDisplayInfo {
  boundary: number
  confirmed: boolean
  needsDisplay: boolean
}

export function planDisplayInfo(cwd: string, hash: string): PlanDisplayInfo {
  const state = readPlanDisplay(cwd, hash)
  const status = planDisplayStatus(cwd, hash)
  return { boundary: state.boundary, confirmed: status === "confirmed", needsDisplay: status !== "confirmed" }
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
  const normalized = normalizePlanHash(hash)
  return entityPath(findProjectRoot(cwd), "plan", normalized, now)
}

// 计划便笺：与计划表同键的 `.note` 缓存，随计划一起清理；不存在时不报错
export function planNotePath(cwd: string, hash: string, now = new Date()): string {
  const id = planIdFor(cwd, hash, now)
  return join(planDir(cwd), entityNameFromKey(id, "note"))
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

// 授权凭据：需求 ID → 用户开工授权原话与记录时间；不能由 --row 预填，只能经 --grant 落盘
export interface PlanGrant {
  message: string
  at: string
}

// 授权凭据文件：与计划表同目录同键、.grants.json 后缀
export function planGrantsFile(cwd: string, hash: string): string {
  const planFile = findPlanTemp(cwd, hash) ?? planTempFile(cwd, hash)
  return planFile.replace(/\.md$/, ".grants.json")
}

// 读取授权凭据；文件缺失或损坏时按空表处理
export function readPlanGrants(cwd: string, hash: string): Record<string, PlanGrant> {
  try {
    const data = JSON.parse(readFileSync(planGrantsFile(cwd, hash), "utf8")) as Record<string, PlanGrant>
    return data && typeof data === "object" ? data : {}
  } catch {
    return {}
  }
}

// 记录某行的开工授权原话：只追加到本计划授权凭据，不改其它行
export function recordPlanGrant(cwd: string, hash: string, requirement: string, message: string, now = new Date()): void {
  const file = planGrantsFile(cwd, hash)
  const all = readPlanGrants(cwd, hash)
  all[requirement] = { message: message.trim(), at: now.toISOString() }
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`, "utf8")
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
function currentStatuses(taskDir: string, planId: string): Map<string, string> {
  const statuses = new Map<string, string>()
  const wanted = normalizePlanHash(planId)
  const collect = (content: string, status: string, title: string | undefined, plan: string | undefined): void => {
    if (!title || !wanted || normalizePlanHash(plan ?? "") !== wanted || !status) return
    statuses.set(title.trim(), status.trim())
  }
  for (const file of listTaskFiles(join(taskDir, "active"))) {
    const content = readFileSync(file, "utf8")
    collect(content, parseFrontmatter(content).status ?? "", /^# (.+)$/m.exec(content)?.[1], /^> 计划：(\S+)/m.exec(content)?.[1])
  }
  for (const file of listTaskFiles(join(taskDir, "archive"))) {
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

// 计划位置：`> 计划位置：第 N 个（共 M 个）；…`；缺失或非法返回 null
export function parsePlanPositionLine(content: string): { current: number; total: number } | null {
  const matched = /^>\s*计划位置：第\s*(\d+)\s*个（共\s*(\d+)\s*个）/m.exec(content)
  if (!matched) return null
  const current = Number(matched[1])
  const total = Number(matched[2])
  if (!Number.isInteger(current) || !Number.isInteger(total) || current <= 0 || total < current) return null
  return { current, total }
}

// 已落档任务：标题、计划哈希、是否仍在 active、计划位置；整表预建档与一致性校验共用
export interface FiledPlanTask {
  title: string
  hash: string
  active: boolean
  position: { current: number; total: number } | null
}

// 收集 active 与归档中已落档的全部任务，按标题供计划表逐行核对
export function collectFiledPlanTasks(taskDir: string): FiledPlanTask[] {
  const filed: FiledPlanTask[] = []
  for (const file of listTaskFiles(join(taskDir, "active"))) {
    const content = readFileSync(file, "utf8")
    const title = /^# (.+)$/m.exec(content)?.[1]?.trim()
    if (!title) continue
    filed.push({ title, hash: parsePlanHash(content), active: true, position: parsePlanPositionLine(content) })
  }
  for (const file of listTaskFiles(join(taskDir, "archive"))) {
    const content = readFileSync(file, "utf8")
    for (const block of content.split(/\n(?=## )/)) {
      // 真实归档块首行是 `## 日期-负责人-简述`，任务标题在 `# …`；测试夹具可直接用 `## 标题`
      const title = (/^# (.+)$/m.exec(block)?.[1] ?? /^## (.+)$/m.exec(block)?.[1])?.trim()
      if (!title) continue
      filed.push({ title, hash: parsePlanHash(block), active: false, position: parsePlanPositionLine(block) })
    }
  }
  return filed
}

// 重印前刷新「状态」列：计划表缓存是计划时快照，恢复时按任务档当前状态覆盖
export function refreshPlanStatuses(table: string, taskDir: string, planId: string): string {
  const statuses = currentStatuses(taskDir, planId)
  if (statuses.size === 0) return table
  const lines = table.split("\n")
  const headerIndex = lines.findIndex((line) => /^\|\s*顺序\s*\|/.test(line))
  if (headerIndex < 0) return table
  const header = (lines[headerIndex] ?? "").split("|").slice(1, -1).map((cell) => cell.trim())
  const taskIndex = header.indexOf("工作项")
  const statusIndex = header.indexOf("状态")
  if (taskIndex < 0 || statusIndex < 0) return table
  for (let index = headerIndex + 2; index < lines.length; index++) {
    const line = lines[index] ?? ""
    if (!line.startsWith("|")) break
    const cells = line.split("|").slice(1, -1).map((cell) => cell.trim())
    const task = cells[taskIndex]
    const status = task ? statuses.get(task) : undefined
    if (!status) continue
    // 任务档用「待办」表示未开工，计划状态列用「待执行」，展示口径按此映射
    cells[statusIndex] = status === "待办" ? "待执行" : status
    lines[index] = `| ${cells.join(" | ")} |`
  }
  return lines.join("\n")
}

// 重印用读取：忽略有效期，并把 mtime 续到当前时刻（恢复执行时续租）
export function showPlanTable(cwd: string, hash: string, now = new Date(), taskDir?: string): string | null {
  const file = findPlanTemp(cwd, hash)
  if (!file) return null
  try {
    const cached = readFileSync(file, "utf8").trim()
    if (!cached) return null
    utimesSync(file, now, now)
    return taskDir ? refreshPlanStatuses(cached, taskDir, hash) : cached
  } catch {
    return null
  }
}

// 展示确认校验用表：读取缓存后按任务档当前状态刷新，与 --show / resume 重印保持同一口径
export function refreshedPlanTable(cwd: string, hash: string, taskDir?: string): string | null {
  const table = readPlanTable(cwd, hash)
  if (!table) return null
  return taskDir ? refreshPlanStatuses(table, taskDir, hash) : table
}

// 清理计划缓存与展示标记：被 active 任务引用的一律保留；未引用的计划表保留一个租约期，
// 给「刚出表、尚未建档」留窗口，超期再删；孤儿展示标记与临时文件一并清除
export function sweepPlanTemps(cwd: string, referenced: ReadonlySet<string> = new Set()): void {
  const dir = planDir(cwd)
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  const now = Date.now()
  const planFiles = new Set<string>()
  for (const name of names) {
    const matched = /^\d{8}-([0-9a-f]{12})\.md$/.exec(name)
    if (matched?.[1]) planFiles.add(matched[1])
  }
  for (const name of names) {
    const file = join(dir, name)
    if (name.startsWith(".tmp-")) {
      rmSync(file, { force: true })
      continue
    }
    const matched = /^\d{8}-([0-9a-f]{12})\.(md|shown|note|grants\.json)$/.exec(name)
    if (!matched || !matched[1]) continue
    const hash = matched[1]
    if (referenced.has(hash)) continue
    if (matched[2] === "shown") {
      if (!planFiles.has(hash)) rmSync(file, { force: true })
      continue
    }
    // 便笺与授权凭据依附计划表：表没了即删；表还在则按表的租约判断，不看自身 mtime
    if (matched[2] === "note" || matched[2] === "grants.json") {
      if (!planFiles.has(hash)) {
        rmSync(file, { force: true })
        continue
      }
      const tableFile = join(dir, name.replace(/\.(note|grants\.json)$/, ".md"))
      try {
        if (now - statSync(tableFile).mtimeMs <= PLAN_TTL_MS) continue
      } catch {
        // 表已被本轮删除或不可读：便笺一并清理
        rmSync(file, { force: true })
        continue
      }
      rmSync(file, { force: true })
      continue
    }
    try {
      if (now - statSync(file).mtimeMs <= PLAN_TTL_MS) continue
    } catch {
      continue
    }
    rmSync(file, { force: true })
  }
}

// 计划结束清理：删除该计划的表、展示标记、便笺与授权凭据
export function clearPlanCache(cwd: string, hash: string): void {
  const normalized = normalizePlanHash(hash)
  if (!normalized) return
  const dir = planDir(cwd)
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) {
    if (
      name.endsWith(`-${normalized}.md`) ||
      name.endsWith(`-${normalized}.shown`) ||
      name.endsWith(`-${normalized}.note`) ||
      name.endsWith(`-${normalized}.grants.json`)
    ) {
      rmSync(join(dir, name), { force: true })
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

// 合并计划行：目标行在前、来源行依次追加并重新编号；标题冲突单独返回，由调用方拒绝
export function mergePlanRows(target: PlanRow[], sources: PlanRow[][]): { rows: PlanRow[]; conflicts: string[] } {
  const rows = [...target]
  const seen = new Set(rows.map((row) => row.task))
  const conflicts: string[] = []
  for (const source of sources) {
    for (const row of source) {
      if (seen.has(row.task)) {
        conflicts.push(row.task)
        continue
      }
      seen.add(row.task)
      rows.push(row)
    }
  }
  return { rows: rows.map((row, index) => ({ ...row, order: index + 1 })), conflicts }
}

// 解析 --row：需求ID|工作项|原始指令|类型|授权|状态；顺序按传入次序自动编号
export function parsePlanRows(values: string[]): PlanRow[] {
  return values.map((value, index) => {
    const [requirement = "", task = "", instruction = "", type = "", authorization = "", status = "待执行"] = value
      .split("|")
      .map((item) => item.trim())
    if (!requirement || !instruction || !task) {
      throw new Error(`计划行缺少必填列（需求 ID / 工作项 / 原始指令）：${value}`)
    }
    if (!PLAN_TYPES.includes(type as (typeof PLAN_TYPES)[number])) {
      throw new Error(`计划行类型非法：${type || "空"}；可选 ${PLAN_TYPES.join(" / ")}（${value}）`)
    }
    if (!PLAN_AUTHORIZATIONS.includes(authorization as (typeof PLAN_AUTHORIZATIONS)[number])) {
      throw new Error(`计划行授权非法：${authorization || "空"}；可选 ${PLAN_AUTHORIZATIONS.join(" / ")}（${value}）`)
    }
    // 授权列不得由出表方预填：先出「待授权」表展示，授权到达后经 --grant 记录用户原话再改列
    if (authorization === "已授权") {
      throw new Error(
        `计划行授权不能预填「已授权」：先用「待授权」出表并展示，授权到达后运行 toolkit task plan --revise <计划标识> --grant ${requirement} --user-message "<用户原话>" 记录授权（${value}）`,
      )
    }
    if (!PLAN_STATUSES.includes(status as (typeof PLAN_STATUSES)[number])) {
      throw new Error(`计划行状态非法：${status || "空"}；可选 ${PLAN_STATUSES.join(" / ")}（${value}）`)
    }
    return { order: index + 1, requirement, task, instruction, type: type as PlanRowType, authorization, status }
  })
}
