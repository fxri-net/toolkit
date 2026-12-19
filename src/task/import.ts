// 任务导入：读取 CSV / XLSX / JSON（兼容本工具三种导出与常见外部列名），生成任务文件
// 列映射：内置别名表 + .toolkitrc.json 的 tasks.importColumns 自定义（配置优先）
// 目标：active（默认，生成待完成任务文件）或 archive（直接写归档块）
import { existsSync, mkdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { createRequire } from "node:module"
import { readTextFile, stripBom } from "../read-text"
import { normalizeIfEnabled, reportNormalizedPaths } from "../privacy/paths"
import { isSingleSegmentName } from "../safe-remove"
import { normalizeCompleted, parseArchiveBlocks, renderArchiveFile } from "./archive-block"
import { normalizeContractVersion } from "../contract-version"
import type { ArchiveBlockInfo } from "./archive-block"
import { ALL_STATUSES, DONE_STATUSES, FRONTMATTER_KEYS, UNLABELED } from "./types"
import { toYmd, toYmdCompact, todayCompact } from "../date"
import type { ImportOptions, ImportResult } from "./types"
import { writeFileAtomic } from "../write-atomic"
import { acquireArchiveLock, releaseArchiveLock } from "./lock"
import { line } from "../term-style"
import { DEFAULT_TASK_DIR } from "./defaults"
import { displayRel } from "./paths"
import { ownerNameIssues, taskBrief } from "./name"
import { hasValidStartProof } from "./auth"
import { stripTemplateComments } from "./template-residue"

const require = createRequire(import.meta.url)

// 导入体量上限：先看文件大小与行数，超限直接拒绝，避免把超大外部数据读进内存
const MAX_IMPORT_BYTES = 20 * 1024 * 1024
const MAX_IMPORT_ROWS = 20000

// 来源格式：显式 --format 优先，其次扩展名；标准输入必须显式指定
function resolveImportFormat(source: string, format?: string): "csv" | "xlsx" | "json" {
  const supported = ["csv", "xlsx", "json"] as const
  if (format) {
    if (!(supported as readonly string[]).includes(format)) {
      throw new Error(`不支持的导入格式「${format}」，仅支持 csv / xlsx / json`)
    }
    // 显式格式与扩展名不一致时提示实际解析方式，避免静默按 --format 覆盖
    if (source !== "-") {
      const ext = source.split(".").pop()?.toLowerCase() ?? ""
      if ((supported as readonly string[]).includes(ext) && ext !== format) {
        console.warn(`⚠️ --format ${format} 与扩展名 .${ext} 不一致，按 --format 解析`)
      }
    }
    return format as "csv" | "xlsx" | "json"
  }
  if (source === "-") throw new Error("从标准输入导入需用 --format 指定格式（csv / xlsx / json）")
  const ext = source.split(".").pop()?.toLowerCase() ?? ""
  if (!(supported as readonly string[]).includes(ext)) {
    throw new Error(`无法识别导入格式「${ext}」，请用 --format 指定 csv / xlsx / json`)
  }
  return ext as "csv" | "xlsx" | "json"
}

// 读取标准输入原始字节：与文件同口径限制体积，超限立即中止
async function readStdin(): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > MAX_IMPORT_BYTES) {
      throw new Error(`导入内容过大：超过 ${MAX_IMPORT_BYTES / 1024 / 1024} MB（上限 20 MB）`)
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}

// 内置列别名表：列名（小写后匹配）→ 标准字段；空字符串 = 元信息列（忽略）
const COLUMN_ALIASES: Record<string, string> = {
  // 任务名
  "任务名": "title", "标题": "title", "事项": "title", "任务": "title", "任务标题": "title", "事项名称": "title",
  title: "title", name: "title", task: "title", subject: "title", summary: "title",
  // 状态
  "状态": "status", status: "status", state: "status",
  // 负责人
  "负责人": "owner", "经办人": "owner", "处理人": "owner", "执行人": "owner", "指派给": "owner",
  owner: "owner", assignee: "owner", handler: "owner",
  // 范围
  "范围": "scope", "项目": "scope", "模块": "scope", scope: "scope", project: "scope",
  // 创建
  "创建日期": "created", "创建时间": "created", created: "created", created_at: "created", createdat: "created",
  // 更新
  "更新日期": "updated", "更新时间": "updated", updated: "updated", updated_at: "updated", updatedat: "updated",
  // 完成 / 截止
  "完成时间": "completed", "完成日期": "completed", "截止时间": "completed", "截止日期": "completed", "结束时间": "completed",
  completed: "completed", done: "completed", finished: "completed", completedat: "completed", due: "completed",
  // 依赖
  "依赖": "depends", "依赖任务": "depends", depends: "depends", depends_on: "depends", dependency: "depends", dependencies: "depends",
  // 描述（写入正文）
  "备注": "body", "描述": "body", "正文": "body", "说明": "body", description: "body", body: "body", note: "body", notes: "body",
  // 元信息列：忽略
  "视图": "", "来源文件": "", "文件": "", view: "", file: "", path: "",
}

// 来源列专用字段：已由固定逻辑消费，不作为 frontmatter 扩展字段透传
const SOURCE_ONLY_FIELDS = new Set(["title", "depends", "body"])

// 扩展字段名合法形态：字母开头 + 字母/数字/下划线/中划线/点，避免脏列名破坏 frontmatter 结构
const EXTRA_KEY_RE = /^[A-Za-z][A-Za-z0-9_.-]*$/

// 表头 → 标准字段映射（自定义配置优先于内置别名）
function mapHeaders(headers: string[], custom: Record<string, string> = {}): Map<string, number> {
  const map = new Map<string, number>()
  headers.forEach((raw, idx) => {
    const key = String(raw ?? "").trim().toLowerCase()
    if (!key) return
    let field: string | undefined
    if (custom[key] !== undefined) field = custom[key]
    if (field === undefined) field = COLUMN_ALIASES[key]
    if (field === "") return
    if (field && !map.has(field)) map.set(field, idx)
  })
  return map
}

// 简易 CSV 解析（支持引号 / 转义引号 / 逗号 / 换行）
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  const s = stripBom(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  let row: string[] = []
  let cur = ""
  let inQ = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (inQ) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cur += '"'
          i++
        } else inQ = false
      } else cur += ch
    } else if (ch === '"') inQ = true
    else if (ch === ",") {
      row.push(cur)
      cur = ""
    } else if (ch === "\n") {
      row.push(cur)
      rows.push(row)
      row = []
      cur = ""
    } else cur += ch
  }
  if (cur !== "" || row.length > 0) {
    row.push(cur)
    rows.push(row)
  }
  return rows.filter((r) => r.length > 1 || (r[0] || "").trim() !== "")
}

// CSV 行 → 标准记录数组
function readRowsCSV(content: string, custom: Record<string, string>): Record<string, string>[] {
  const rows = parseCsv(content)
  if (rows.length === 0) return []
  const map = mapHeaders(rows[0] ?? [], custom)
  const out: Record<string, string>[] = []
  for (let i = 1; i < rows.length; i++) {
    const rec: Record<string, string> = {}
    const row = rows[i] ?? []
    for (const [field, idx] of map) rec[field] = (row[idx] ?? "").trim()
    if (rec.title || Object.keys(rec).length > 0) out.push(rec)
  }
  return out
}

// 文本表读取：定位含「任务名」映射列的表头行（兼容表头不在首行），返回其下记录
function readRowsWorksheet(ws: any, custom: Record<string, string>): Record<string, string>[] {
  const found: Record<string, string>[] = []
  for (let r = 1; r <= (ws.rowCount || 0); r++) {
    const row = ws.getRow(r)
    const cells: string[] = []
    for (let c = 1; c <= (row.cellCount || 0); c++) cells.push(row.getCell(c).text ?? "")
    if (cells.every((v) => v.trim() === "")) continue
    const map = mapHeaders(cells, custom)
    if (!map.has("title")) continue // 非任务表行，跳过
    // 数据行从表头下一行读到末尾
    for (let r2 = r + 1; r2 <= ws.rowCount; r2++) {
      const row2 = ws.getRow(r2)
      const rec: Record<string, string> = {}
      let empty = true
      for (const [field, idx] of map) {
        const v = (row2.getCell(idx + 1).text ?? "").trim()
        if (v) empty = false
        rec[field] = v
      }
      if (!empty && (rec.title || Object.keys(rec).length > 0)) found.push(rec)
    }
    break
  }
  return found
}

// XLSX 读取：遍历数据 sheet（跳过汇总），各自定位表头合并记录；支持文件路径与标准输入缓冲
async function readRowsXLSX(input: string | Buffer, custom: Record<string, string>): Promise<Record<string, string>[]> {
  // exceljs 为 CJS 运行时依赖，类型与模块 namespace 有差异，显式 any 规避
  const ExcelJS: any = require("exceljs")
  const wb = new ExcelJS.Workbook()
  if (typeof input === "string") await wb.xlsx.readFile(input)
  else await wb.xlsx.load(input)
  const out: Record<string, string>[] = []
  for (const ws of wb.worksheets) {
    if (ws.name.includes("汇总")) continue
    out.push(...readRowsWorksheet(ws, custom))
  }
  return out
}

// JSON 读取：兼容 { schemaVersion, summary, items } / { summary, items } 与裸数组，字段英文 key + 中文别名（小写）
function readRowsJSON(content: string, custom: Record<string, string>): Record<string, string>[] {
  const data = JSON.parse(content) as { schemaVersion?: unknown; items?: unknown } | unknown[]
  // 导出自更高主版本时提示（仍尽力按当前字段映射解析）；历史整数写法按 N.0 归一
  if (!Array.isArray(data)) {
    const version = normalizeContractVersion((data as { schemaVersion?: unknown }).schemaVersion)
    const major = version === null ? 0 : Number(version.split(".")[0])
    if (major > 1) console.warn(`⚠️ 导入 JSON 来自更高契约版本 v${version}，字段解析可能不完整`)
  }
  const items = Array.isArray(data) ? data : Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : []
  const out: Record<string, string>[] = []
  for (const it of items) {
    if (!it || typeof it !== "object") continue
    const rec: Record<string, string> = {}
    for (const [key, val] of Object.entries(it as Record<string, unknown>)) {
      const k = key.trim().toLowerCase()
      let field: string | undefined
      if (custom[k] !== undefined) field = custom[k]
      if (field === undefined) field = COLUMN_ALIASES[k]
      if (!field) continue
      if (Array.isArray(val)) rec[field] = val.join(",")
      else if (val !== null && val !== undefined) rec[field] = String(val)
    }
    out.push(rec)
  }
  return out
}

// 收集自定义列：已知字段之外的原样透传为 frontmatter 扩展字段（键序沿用来源列序）；
// 列名非简单标识符或值含换行时不写入并告警——脏数据会破坏 frontmatter 结构
function collectExtraFields(rec: Record<string, string>, title: string, warnings: string[]): Record<string, string> {
  const extra: Record<string, string> = {}
  for (const [key, raw] of Object.entries(rec)) {
    if (SOURCE_ONLY_FIELDS.has(key) || (FRONTMATTER_KEYS as readonly string[]).includes(key)) continue
    const value = (raw ?? "").trim()
    if (!value) continue
    if (!EXTRA_KEY_RE.test(key)) {
      warnings.push(`任务「${title}」自定义列名「${key}」非法（须以字母开头，仅含字母/数字/下划线/中划线/点），未写入 frontmatter`)
      continue
    }
    if (/[\r\n]/.test(value)) {
      warnings.push(`任务「${title}」自定义列「${key}」值含换行，未写入 frontmatter`)
      continue
    }
    extra[key] = value
  }
  return extra
}

// 规范化一条导入记录：返回可写任务字段，非法/缺失项进入 warnings
function normalizeRecord(rec: Record<string, string>, options: ImportOptions, warnings: string[]): { ok: true; t: TaskWrite } | { ok: false } {
  const title = (rec.title || "").trim()
  if (!title) {
    warnings.push(`跳过一行：缺少任务名（${Object.entries(rec).slice(0, 3).map(([k, v]) => `${k}=${v}`).join(" ")}）`)
    return { ok: false }
  }
  let status = (rec.status || "").trim() || "待办"
  if (!(ALL_STATUSES as readonly string[]).includes(status)) {
    warnings.push(`任务「${title}」状态「${status}」非法，已归为待办`)
    status = "待办"
  }
  const completed = rec.completed?.trim() ? normalizeCompleted(rec.completed.trim()) : ""
  if (completed && !DONE_STATUSES.includes(status as never)) {
    warnings.push(`任务「${title}」带完成时间但状态为「${status}」，已置为已完成`)
    status = "已完成"
  }
  let owner = (rec.owner || "").trim() || options.owner || ""
  owner = owner.replace(/\s+/g, "")
  // 负责人会拼进任务文件名：非法取值告警并回落为未标注，不静默写入越界路径
  if (owner && (!isSingleSegmentName(owner) || ownerNameIssues(owner).length > 0)) {
    warnings.push(`任务「${title}」负责人「${owner}」含路径分隔符或非法文件名段字符，已记为未标注`)
    owner = ""
  }
  const scope = (rec.scope || "").trim() || options.scope || "-"
  // 范围字段形态入口提示：表格单元格常见顿号/逗号列表写法，此处只提示不自动转换（转换存在「分隔还是内容」的语义二义）
  if (rec.scope && /[、，,()（）]/.test(rec.scope.trim())) {
    warnings.push(`任务「${title}」范围「${rec.scope.trim()}」含顿号/逗号/括号，将按单值写入；多值请用半角加号（如 web+server），括号注释请移入正文`)
  }
  const depends = (rec.depends || "").split(/[,，;；]/).map((s) => s.trim()).filter(Boolean)
  return {
    ok: true,
    t: {
      title,
      status,
      owner: owner || UNLABELED,
      scope,
      created: toYmdCompact(rec.created || ""),
      // 来源缺更新日期时留空，由写入端回退为当天（保留来源真实时间，不因导入抹平）
      updated: toYmdCompact(rec.updated || ""),
      completed,
      depends,
      body: rec.body?.trim() || "",
      extra: collectExtraFields(rec, title, warnings),
    },
  }
}

// 可写任务结构（active 与 archive 通用）
interface TaskWrite {
  title: string
  status: string
  owner: string
  scope: string
  created: string
  updated: string
  completed: string
  depends: string[]
  body: string
  // frontmatter 扩展字段（自定义列原样透传，键序沿用来源列序）；archive 目标无 frontmatter，不写入
  extra: Record<string, string>
}

// 生成 active 任务文件：默认冲突自动追加序号；skip 策略下同名文件跳过并返回 null
function writeActiveTask(
  taskDir: string,
  t: TaskWrite,
  dryRun: boolean,
  warnings: string[],
  onConflict: "rename" | "skip",
): string | null {
  const created = t.created || todayCompact()
  const monthDir = join(taskDir, "active", created.slice(0, 6))
  const { brief: slug, truncated } = taskBrief(t.title)
  if (truncated) warnings.push(`任务「${t.title}」标题过长，文件名已截断`)
  const base = `${created}-${t.owner}-${slug}`
  let file = join(monthDir, `${base}.md`)
  if (onConflict === "skip" && existsSync(file)) {
    warnings.push(`任务「${t.title}」同名文件已存在，按冲突策略跳过：${displayRel(taskDir, file)}`)
    return null
  }
  let seq = 1
  while (existsSync(file)) file = join(monthDir, `${base}-${seq++}.md`)
  const content = [
    "---",
    `owner: ${t.owner}`,
    `status: ${t.status}`,
    `created: ${created}`,
    `updated: ${t.updated || todayCompact()}`,
    `completed: ${t.completed ? `'${t.completed}'` : "''"}`,
    `depends_on: ${JSON.stringify(t.depends)}`,
    `scope: ${t.scope}`,
    // 自定义列原样透传为扩展字段：追加在已知字段之后，键序与来源列一致
    ...Object.entries(t.extra).map(([key, value]) => `${key}: ${value}`),
    "---",
    "",
    `# ${t.title}`,
  ].join("\n")
  const full = content + (t.body ? `\n\n${t.body}\n` : "\n")
  // 档位开启时归一正文里的本机路径；off 时与原行为一致
  const normalized = normalizeIfEnabled(full)
  reportNormalizedPaths(normalized.count)
  if (!dryRun) {
    mkdirSync(monthDir, { recursive: true })
    writeFileAtomic(file, normalized.text)
  }
  return file
}

// 构造归档块：缺完成时间无法落到日期文件、自定义列在归档块无承载位时告警并返回 null（跳过该条）
function buildArchiveBlock(t: TaskWrite, warnings: string[]): { date: string; block: ArchiveBlockInfo } | null {
  const completed = t.completed || ""
  const dateStr = completed ? toYmd(completed) : ""
  if (!dateStr) {
    warnings.push(`任务「${t.title}」缺少完成时间，无法直接归档（可改用 active 目标）`)
    return null
  }
  // 归档块只有元数据四字段，无 frontmatter 承载位：自定义列不落盘，显式告知避免静默丢字段
  const extraKeys = Object.keys(t.extra)
  if (extraKeys.length > 0) {
    warnings.push(`任务「${t.title}」自定义列「${extraKeys.join("、")}」在 archive 目标无承载位置，未写入（需保留请改用 active 目标）`)
  }
  const date = dateStr.replace(/-/g, "")
  const metaLine = `> 负责人：${t.owner}　状态：${t.status}　范围：${t.scope}　完成时间：${completed}`
  // 块标题已由 renderBlock 以 `## {title}` 渲染，正文只保留描述，避免重复 H1 标题
  return { date, block: { title: t.title, metaLine, completed, body: stripTemplateComments(t.body ?? "") } }
}

// 归档块目标文件路径（按完成日期落到 archive/<YYYYMM>/<YYYYMMDD>.md）
function archiveFilePath(taskDir: string, date: string): string {
  return join(taskDir, "archive", date.slice(0, 6), `${date}.md`)
}

// 写入同一目标日期的一批归档块：整文件只读一次、改写一次，与旧块合并排序
function writeArchiveGroup(taskDir: string, date: string, incoming: ArchiveBlockInfo[]): void {
  const monthDir = join(taskDir, "archive", date.slice(0, 6))
  const file = join(monthDir, `${date}.md`)
  mkdirSync(monthDir, { recursive: true })
  let header = `# ${date} 归档\n\n> 本文件由 toolkit 生成，勿手改（更新请运行 \`toolkit task import --target archive\`；项目内安装优先，未安装时用全局 \`toolkit\`）。\n`
  let blocks: ArchiveBlockInfo[] = []
  if (existsSync(file)) {
    const parsed = parseArchiveBlocks(readTextFile(file))
    if (parsed.header) header = parsed.header
    blocks = parsed.blocks
  }
  // 按标题去重 + 完成时间降序 + 块间 `---` 分隔统一由 renderArchiveFile 保证（重复导入同名任务幂等）
  blocks.push(...incoming)
  const rendered = renderArchiveFile(header, blocks)
  // 档位开启时归一归档块正文里的本机路径（属事实更正类最小改写）
  const normalized = normalizeIfEnabled(rendered)
  reportNormalizedPaths(normalized.count)
  writeFileAtomic(file, normalized.text)
}

// 导入主入口：来源格式由 --format 或扩展名决定（csv/xlsx/json），`-` 从标准输入读取
export async function importTasks(source: string, taskDir = DEFAULT_TASK_DIR, options: ImportOptions = {}): Promise<ImportResult> {
  const dryRun = !!options.dryRun
  const warnings: string[] = []
  // 自定义列映射与内置别名一致按小写匹配（列名不区分大小写），避免英文大写键失效
  const custom = Object.fromEntries(Object.entries(options.importColumns ?? {}).map(([k, v]) => [String(k).trim().toLowerCase(), String(v)]))
  const format = resolveImportFormat(source, options.format)
  const fromStdin = source === "-"
  // 体积检查在读入之前：超大输入直接拒绝，不进解析器
  const stdin = fromStdin ? await readStdin() : null
  if (!fromStdin) {
    const size = existsSync(source) ? statSync(source).size : 0
    if (size > MAX_IMPORT_BYTES) {
      throw new Error(`导入文件过大：${(size / 1024 / 1024).toFixed(1)} MB（上限 20 MB）`)
    }
  }
  // 标准输入无 BOM 处理通道时由解析器各自剥离；JSON 解析前统一剥离避免首字符异常
  const stdinText = stdin ? stripBom(stdin.toString("utf8")) : ""
  let records: Record<string, string>[]
  if (format === "csv") {
    records = readRowsCSV(stdin ? stdinText : readTextFile(source), custom)
  } else if (format === "xlsx") {
    records = await readRowsXLSX(stdin ?? source, custom)
  } else {
    records = readRowsJSON(stdin ? stdinText : readTextFile(source), custom)
  }
  if (records.length > MAX_IMPORT_ROWS) {
    throw new Error(`导入行数过多：${records.length} 行（上限 ${MAX_IMPORT_ROWS} 行）`)
  }
  if (records.length === 0) {
    console.log(line.hint("未识别到可导入的任务行（检查表头是否包含「任务名/标题」等列名）"))
    return { created: 0, skipped: 0, warnings, dryRun }
  }

  let created = 0
  let skipped = 0
  // 归档目标的放弃理由缺失记录：循环内只收集，循环外合并为一条告警，避免逐条刷屏
  const noAbandonReason: string[] = []
  // 已完成记录缺开工凭据：导入不阻断，后续 check / archive 会拦
  const noStartProof: string[] = []
  const target = options.target ?? "active"
  // archive 目标按目标日期聚合，循环结束后逐日期整文件写一次（同日多记录不再逐条 read→render→write）
  const archiveGroups = new Map<string, ArchiveBlockInfo[]>()

  // 非预演时获取写锁（与 archive/归一化共用 .archive.lock，陈旧锁自动清理），防止并发导入互相覆盖
  let lockFd: number | null = null
  if (!dryRun && existsSync(taskDir)) {
    lockFd = acquireArchiveLock(taskDir)
    if (lockFd === null) {
      const msg = "检测到写入锁 .archive.lock，可能有并发写入正在进行，本次已跳过"
      console.warn(`⚠️ ${msg}`)
      return { created: 0, skipped: records.length, warnings: [...warnings, msg], dryRun }
    }
  }

  try {
    for (const rec of records) {
      const norm = normalizeRecord(rec, options, warnings)
      if (!norm.ok) {
        skipped++
        continue
      }
      const t = norm.t
      if (target === "archive") {
        const built = buildArchiveBlock(t, warnings)
        if (!built) {
          skipped++
          continue
        }
        // 归档后正文即成冻结记录：已放弃却无「> 放弃原因：」时登记，循环外统一告警
        if (t.status === "已放弃" && !/^\s*>\s*放弃原因\s*[：:]\s*\S/m.test(t.body)) noAbandonReason.push(t.title)
        if (t.status === "已完成" && !hasValidStartProof(t.body)) noStartProof.push(t.title)
        // 同日期同标题以记录中的最后一条为准（与 renderArchiveFile 的「后写覆盖」口径一致）
        const group = archiveGroups.get(built.date)
        if (group) group.push(built.block)
        else archiveGroups.set(built.date, [built.block])
        const rel = displayRel(taskDir, archiveFilePath(taskDir, built.date))
        console.log(dryRun ? `[预演] 将写入归档 → ${rel}` : line.ok(`已写入归档 → ${rel}`))
      } else {
        const targetFile = writeActiveTask(taskDir, t, dryRun, warnings, options.onConflict ?? "rename")
        // skip 策略命中同名文件：不创建也不计入成功，告警已在写入函数登记
        if (targetFile === null) {
          skipped++
          continue
        }
        const rel = displayRel(taskDir, targetFile)
        if (t.status === "已完成" && !hasValidStartProof(t.body)) noStartProof.push(t.title)
        console.log(dryRun ? `[预演] 将创建 → ${rel}` : line.ok(`已创建 → ${rel}`))
      }
      created++
    }
    // 落盘：每个目标日期文件只读改写一次；锁已持有，写盘期间不会被并发导入穿插
    if (!dryRun) {
      for (const [date, blocks] of archiveGroups) writeArchiveGroup(taskDir, date, blocks)
    }
    // 文案说明「来源未提供正文」：tasks export 的 JSON 不含正文字段，回导时必然触发，属数据缺失而非用户漏写
    if (noAbandonReason.length > 0) {
      warnings.push(
        `已放弃但来源未提供正文或正文缺「> 放弃原因：」的 ${noAbandonReason.length} 条记录：${noAbandonReason.join("、")}`,
      )
    }
    if (noStartProof.length > 0) {
      warnings.push(
        `已完成但缺有效用户原话 / 意图判定的 ${noStartProof.length} 条记录：${noStartProof.join("、")}（用 toolkit task update <唯一键> --user-message "<逐字原话>" --intent 执行 补齐）`,
      )
    }
  } finally {
    if (lockFd !== null) {
      try {
        releaseArchiveLock(taskDir, lockFd)
      } catch {
        // 锁文件已被清理，忽略
      }
    }
  }
  for (const w of warnings) console.warn(`⚠️ ${w}`)
  if (dryRun) console.log(`预演可导入 ${created} 个任务，跳过 ${skipped} 行`)
  else console.log(line.ok(`已导入 ${created} 个任务，跳过 ${skipped} 行`))
  return { created, skipped, warnings, dryRun }
}
