// 任务导出：CSV(UTF-8 BOM 超集列) / XLSX(exceljs 多 sheet) / JSON 三种格式，由文件扩展名驱动
// 三种格式均为可回读结构：导入端（import.ts）内置对应解析与列映射
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import { createRequire } from "node:module"
import { toYmd } from "../date"
import { redactText } from "../privacy/redact"
import { writeFileAtomic } from "../write-atomic"
import type { TaskRow, TaskSummary } from "./types"
import type { ContractVersion } from "../contract-version"

// 任务导出 JSON 契约版本：独立升版，与 JSON 信封 / 事件等契约互不联动
export const TASKS_EXPORT_VERSION: ContractVersion = "1.0"

const require = createRequire(import.meta.url)

// 确保导出文件父目录存在（不存在自动创建），避免裸 ENOENT
function ensureExportDir(file: string): void {
  mkdirSync(dirname(file), { recursive: true })
}

// 搁置天数展示值：非搁置行留空；近似值附括注（与终端展示同一口径）
const heldCell = (r: TaskRow) => (r.heldDays == null ? "" : `${r.heldDays}${r.heldDaysApprox ? "（近似）" : ""}`)

// 超集列：统一展示/CSV/汇总明细使用（缺字段留空）；仅模块内使用，不必对外导出
const PUBLIC_COLUMNS: Array<{ label: string; value: (r: TaskRow) => string }> = [
  { label: "视图", value: (r) => (r.view === "已归档" ? "已归档" : "待完成") },
  { label: "任务名", value: (r) => r.title },
  { label: "状态", value: (r) => r.status },
  { label: "负责人", value: (r) => r.owner },
  { label: "范围", value: (r) => r.scope },
  { label: "创建日期", value: (r) => (r.created ? toYmd(r.created) : "") },
  { label: "更新日期", value: (r) => (r.updated ? toYmd(r.updated) : "") },
  { label: "完成时间", value: (r) => r.completed },
  { label: "依赖", value: (r) => r.depends.join(", ") },
  { label: "来源文件", value: (r) => r.file },
  // 派生列：搁置天数（新增列一律追加在末尾，避免既有列位次变化）
  { label: "搁置天数", value: heldCell },
]

// 待完成 sheet 列
const ACTIVE_COLUMNS: Array<{ label: string; value: (r: TaskRow) => string }> = [
  { label: "任务名", value: (r) => r.title },
  { label: "状态", value: (r) => r.status },
  { label: "负责人", value: (r) => r.owner },
  { label: "范围", value: (r) => r.scope },
  { label: "创建日期", value: (r) => (r.created ? toYmd(r.created) : "") },
  { label: "更新日期", value: (r) => (r.updated ? toYmd(r.updated) : "") },
  { label: "完成时间", value: (r) => r.completed },
  { label: "依赖", value: (r) => r.depends.join(", ") },
  { label: "来源文件", value: (r) => r.file },
  { label: "搁置天数", value: heldCell },
]

// 已归档 sheet 列（含创建日期，保证归档行往返导入后 created 不回落当天）
const ARCHIVED_COLUMNS: Array<{ label: string; value: (r: TaskRow) => string }> = [
  { label: "任务名", value: (r) => r.title },
  { label: "状态", value: (r) => r.status },
  { label: "负责人", value: (r) => r.owner },
  { label: "范围", value: (r) => r.scope },
  { label: "创建日期", value: (r) => (r.created ? toYmd(r.created) : "") },
  { label: "完成时间", value: (r) => r.completed },
  { label: "来源文件", value: (r) => r.file },
]

// CSV 字段转义：含分隔符/引号/换行的字段加引号并转义内部引号
function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

// 生成 CSV 文本（含 UTF-8 BOM，超集列）
export function toCSV(rows: TaskRow[], redact = true): string {
  const header = PUBLIC_COLUMNS.map((c) => c.label).join(",")
  const body = rows
    .map((r) => PUBLIC_COLUMNS.map((c) => csvCell(redactText(c.value(r), redact))).join(","))
    .join("\r\n")
  return `\uFEFF${header}${body ? `\r\n${body}` : ""}`
}

// 导出 JSON 的载荷数据：{ summary, items }，items 为英文 key 完整字段（可回读）；所有文本字段统一脱敏，避免漏网列
// 导出文件沿用该结构（数据流例外），任务总览的 --format json 则把它放进统一信封的 data
export function toJSONData(rows: TaskRow[], summary: TaskSummary, redact = true): { summary: TaskSummary; items: Array<Record<string, unknown>> } {
  const items = rows.map((r) => ({
    view: r.view === "已归档" ? "archived" : "active",
    title: redactText(r.title, redact),
    status: redactText(r.status, redact),
    owner: redactText(r.owner, redact),
    scope: redactText(r.scope, redact),
    created: redactText(r.created, redact),
    updated: redactText(r.updated, redact),
    completed: redactText(r.completed, redact),
    depends: r.depends.map((d) => redactText(d, redact)),
    file: redactText(r.file, redact),
    // 派生字段：搁置天数与近似标记（非搁置行分别为 null / false），与 CSV 列同口径
    heldDays: r.heldDays ?? null,
    heldDaysApprox: r.heldDaysApprox ?? false,
  }))
  return { summary, items }
}

// 生成 JSON 文本：{ schemaVersion, summary, items }，导出文件格式保持不变
export function toJSON(rows: TaskRow[], summary: TaskSummary, redact = true): string {
  return JSON.stringify({ schemaVersion: TASKS_EXPORT_VERSION, ...toJSONData(rows, summary, redact) }, null, 2)
}

// 生成 xlsx 工作簿 Buffer：固定三 sheet（待完成 / 已归档 / 汇总）
async function toXLSXBuffer(rows: TaskRow[], summary: TaskSummary, redact = true): Promise<Buffer> {
  // exceljs 为 CJS 运行时依赖，延迟加载（仅导出 .xlsx 时触发）
  // exceljs 类型为 namespace 结构且无 Worksheet 顶层导出，此处显式 any 规避跨模块 interop 差异
  const ExcelJS: any = require("exceljs")
  const wb = new ExcelJS.Workbook()

  const active = rows.filter((r) => r.view === "待完成")
  const archived = rows.filter((r) => r.view === "已归档")

  const fillSheet = (
    ws: any,
    cols: typeof PUBLIC_COLUMNS,
    data: TaskRow[],
  ) => {
    ws.columns = cols.map((c) => ({ header: c.label, key: c.label, width: Math.max(c.label.length + 4, 14) }))
    ws.getRow(1).font = { bold: true }
    for (const r of data) {
      ws.addRow(cols.map((c) => redactText(c.value(r), redact)))
    }
  }

  const wsActive = wb.addWorksheet("待完成")
  fillSheet(wsActive, ACTIVE_COLUMNS, active)
  const wsArchived = wb.addWorksheet("已归档")
  fillSheet(wsArchived, ARCHIVED_COLUMNS, archived)

  // 汇总 sheet：顶部统计区 + 空行 + 公共列明细
  const wsSummary = wb.addWorksheet("汇总")
  wsSummary.columns = [
    { header: "类别", key: "k", width: 10 },
    { header: "数值", key: "v", width: 12 },
  ]
  const pushStats = (title: string, map: Record<string, number>) => {
    wsSummary.addRow([title, ""]).font = { bold: true }
    for (const [k, v] of Object.entries(map).sort((a, b) => b[1] - a[1])) wsSummary.addRow([k, v])
  }
  wsSummary.addRow(["任务总数", summary.total]).font = { bold: true }
  pushStats("按状态", summary.byStatus)
  pushStats("按负责人", summary.byOwner)
  wsSummary.addRow([])
  // 公共列明细表（表头另起）
  const headRow = wsSummary.addRow(PUBLIC_COLUMNS.map((c) => c.label))
  headRow.font = { bold: true }
  for (const r of rows) {
    wsSummary.addRow(PUBLIC_COLUMNS.map((c) => redactText(c.value(r), redact)))
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

// 导出格式与目标解析：路径缺省或 `-` 表示标准输出，格式缺省按扩展名、stdout 缺省 json
export type TaskExportFormat = "csv" | "json" | "xlsx"

const EXPORT_FORMATS: readonly TaskExportFormat[] = ["csv", "json", "xlsx"]

// 解析导出目标：显式 --format 优先于扩展名；stdout 不接受二进制 xlsx
export function resolveExportTarget(
  target: string | undefined,
  format: string | undefined,
): { format: TaskExportFormat; file: string | null; warning?: string } {
  if (format !== undefined && !EXPORT_FORMATS.includes(format as TaskExportFormat)) {
    throw new Error(`不支持的导出格式「${format}」，仅支持 csv / json / xlsx`)
  }
  const stdout = !target || target === "-"
  if (format === undefined) {
    if (stdout) return { format: "json", file: null }
    const ext = target.split(".").pop()?.toLowerCase() ?? ""
    if (!EXPORT_FORMATS.includes(ext as TaskExportFormat)) {
      throw new Error(`无法从扩展名识别导出格式「${ext}」，请用 --format 指定 csv / json / xlsx`)
    }
    return { format: ext as TaskExportFormat, file: target }
  }
  const extFormat = stdout ? undefined : target.split(".").pop()?.toLowerCase()
  const warning =
    extFormat && EXPORT_FORMATS.includes(extFormat as TaskExportFormat) && extFormat !== format
      ? `--format ${format} 覆盖扩展名 .${extFormat}（实际写出 ${format} 内容）`
      : undefined
  return { format: format as TaskExportFormat, file: stdout ? null : target, warning }
}

// 生成导出内容：文本格式直接返回字符串，xlsx 返回工作簿 Buffer
async function renderExport(format: TaskExportFormat, rows: TaskRow[], summary: TaskSummary, redact: boolean): Promise<string | Buffer> {
  if (format === "csv") return toCSV(rows, redact)
  if (format === "json") return toJSON(rows, summary, redact)
  return toXLSXBuffer(rows, summary, redact)
}

// 导出入口：按解析结果写文件或标准输出（标准输出与文件内容逐字一致，可直接回读导入）
export async function exportTasks(
  target: string | undefined,
  rows: TaskRow[],
  summary: TaskSummary,
  redact = true,
  options: { format?: string } = {},
): Promise<{ format: TaskExportFormat; file: string | null; count: number }> {
  const resolved = resolveExportTarget(target, options.format)
  if (resolved.warning) console.warn(`⚠️ ${resolved.warning}`)
  // xlsx 为二进制：仅在终端直出时拒绝，重定向到文件允许
  if (resolved.file === null && resolved.format === "xlsx" && process.stdout.isTTY) {
    throw new Error("xlsx 为二进制格式，不能输出到终端；请重定向到文件或改用 --format csv / json")
  }
  const content = await renderExport(resolved.format, rows, summary, redact)
  if (resolved.file === null) {
    process.stdout.write(content)
    return { ...resolved, count: rows.length }
  }
  ensureExportDir(resolved.file)
  writeFileAtomic(resolved.file, content)
  return { ...resolved, count: rows.length }
}
