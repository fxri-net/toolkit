// 项目公约（`.toolkit/charter/`）形态识别与结构解析：以结构判据为主、首行标记为辅
// 公约数据模型见 fxri-base-charter 与 fxri-plan-task 的公约规格；本模块只做识别与解析，不写盘
import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { readTextFile } from "../read-text"
import { normalizeContractVersion } from "../contract-version"

// 公约目录固定落项目根 `.toolkit/charter/`，与任务区解耦（任务区可外置或改名）
export const CHARTER_DIR = ".toolkit/charter"
export const INDEX_FILE = "index.md"
export const HISTORY_FILE = "history.md"
export const RETIRED_FILE = "retired.md"
// 旧版 v1 单文件公约的文件名（仅迁移识别用）
export const LEGACY_FILE = "conventions.md"

// 公约结构版本：仅破坏性结构变更时抬主版本，两段式（C-61）
export const CHARTER_MARKER_VERSION = "1.0"
// 形态标记：置公约 index.md 首行
export const CHARTER_MARKER = `<!-- toolkit-charter: v${CHARTER_MARKER_VERSION} -->`
export const CHARTER_MARKER_RE = /<!--\s*toolkit-charter:\s*v(\d+(?:\.\d+)?)\s*-->/
// 旧版载体标记：仅在迁移识别与升级替换时读取（标识运行期拼接，避免与当前术语混淆）
export const LEGACY_MARKER_NAME = ["toolkit", "conventions"].join("-")
export const LEGACY_MARKER_RE = new RegExp(`<!--\\s*${LEGACY_MARKER_NAME}:\\s*v(\\d+(?:\\.\\d+)?)\\s*-->`)

// 索引表列头：`ID` 表 v2/v3 稳定标识，`#` 表 v1 序号；`当前语义` 为表格定位锚（v1/v2/v3 共有）
export const ID_HEADER = "ID"
export const SEQ_HEADER = "#"
export const INDEX_ANCHOR_HEADER = "当前语义"
// v2 独有、v3 升级时删除的两列
export const STATUS_HEADER = "状态"
export const SOURCE_TASK_HEADER = "确立来源任务"
// 索引表其余列名：规则名、归属与条文单一事实源位置
export const NAME_HEADER = "规则"
export const OWNER_HEADER = "归属"
export const SOURCE_HEADER = "单一事实源"
// 演进记录与退休台账所用列名（表头行统一由列名常量派生）
export const REVISION_HEADER = "修订内容"
export const SUCCESSOR_HEADER = "后继"
export const RETIRED_TASK_HEADER = "退休来源任务"
export const TEXT_DEST_HEADER = "条文去向"
// 端清单表格定位锚
export const ENDPOINT_ANCHOR_HEADER = "端名"
// 退休台账表格定位锚
export const RETIRED_ANCHOR_HEADER = "退休时语义（冻结）"

// 表头行与分隔行由列名集合派生：列数不手写，杜绝表头与分隔行列数脱节
function headerRow(cells: string[]): string {
  return `| ${cells.join(" | ")} |`
}
function separatorRow(count: number): string {
  return `| ${Array.from({ length: count }, () => "---").join(" | ")} |`
}
// 表格两行文本（表头 + 派生分隔行），供骨架与 init 单源拼接
function tableLines(cells: string[]): string {
  return `${headerRow(cells)}\n${separatorRow(cells.length)}`
}

// 索引表列名集合（v3 五列）：供骨架派生与形态检测复用，形态改一处即全体一致
export const INDEX_COLUMNS = [ID_HEADER, NAME_HEADER, INDEX_ANCHOR_HEADER, OWNER_HEADER, SOURCE_HEADER]
// 索引表骨架两行：表头与分隔行由列名集合单源派生
export const INDEX_TABLE_LINES = tableLines(INDEX_COLUMNS)

// index.md 标题归一目标
export const INDEX_TITLE = "# 项目协作规范索引"
// 标题下两行说明：入口定位与命中规则、跨层冲突优先级、归档文件的读取时机；固定放在标题与端清单之间
export const INDEX_READING_LINES = [
  "本文件为项目公约唯一入口与唯一权威：按索引「当前语义」判断是否命中，命中即读归属分册或「单一事实源」，无命中即止；同一条文跨层冲突以最内层为准。",
  "`history.md` / `retired.md` 属归档面，仅审计 / 恢复时读。",
] as const
// 索引两节固定标题：端清单 → 索引；索引表之后不再设其他章节
export const ENDPOINT_SECTION_HEADER = "## 一、端清单"
export const INDEX_SECTION_HEADER = "## 二、索引"
export const ENDPOINT_NOTE_LINE = "> 端名与任务 frontmatter 的 `scope` 取值共用同一套词表；保留字 `index` / `common` 不得作端名。"
// 端清单表列名集合（端名 + 说明），与索引表同为派生行
export const ENDPOINT_COLUMNS = [ENDPOINT_ANCHOR_HEADER, "说明"]
export const ENDPOINT_TABLE_LINES = tableLines(ENDPOINT_COLUMNS)

// index.md 完整骨架：init 与形态检测共用单源，避免生成物与规范示例漂移
export function renderIndexSkeleton(): string {
  return [
    CHARTER_MARKER,
    "",
    INDEX_TITLE,
    "",
    ...INDEX_READING_LINES.map((line) => `> ${line}`),
    "",
    ENDPOINT_SECTION_HEADER,
    "",
    ENDPOINT_NOTE_LINE,
    "",
    ENDPOINT_TABLE_LINES,
    "",
    INDEX_SECTION_HEADER,
    "",
    INDEX_TABLE_LINES,
    "",
  ].join("\n")
}

// 公约形态：current 当前良构 / legacy 无标记旧形态 / abnormal 形态异常（拒绝自动处理） / none 未初始化
export type ConventionsForm = "current" | "legacy" | "abnormal" | "none"

// 表格块：表头行与数据行的 0 基行号一并返回，供改写方按行拼接
export interface TableBlock {
  headerLine: number
  separatorLine: number
  rowLines: number[]
  header: string[]
  rows: string[][]
}

// 索引条目：稳定 ID + 名称 + 原始单元格（列序随表头，便于按列名取值）
export interface IndexEntry {
  id: string
  name: string
  cells: string[]
}

// 载体存在性（轻量判据：仅文件存在性与 index.md 首行标记，不解析表）
export interface CarrierPresence {
  hasDir: boolean
  hasIndex: boolean
  hasHistory: boolean
  hasRetired: boolean
  markerVersion: string | null
}

// 载体完整状态：存在性 + 表解析结果
export interface CarrierState extends CarrierPresence {
  dir: string
  indexFile: string
  historyFile: string
  retiredFile: string
  form: ConventionsForm
  header: string[]
  entries: IndexEntry[]
  maxSeq: number
}

// 内部引用改写命中（报告用）
export interface RefHit {
  from: string
  to: string
}

// 稳定 ID 形态：`C-<n>` 去补零、不带端前缀（与 idOf 同一份约定，供校验侧复用）
// 只接受 1 起的无前导零序号：补零写法（如 C-001）属违规，规范形态为去补零写法
export const ID_RE = /^C-[1-9]\d*$/

// 补零 ID 形态（C-01 / C-001）：单独识别，供校验侧给出「应写作去补零形态」的定向提示
export const PADDED_ID_RE = /^C-0\d+$/

// 序号转稳定 ID：去补零、不带端前缀，只追加不重排不回收
export function idOf(n: number): string {
  return `C-${n}`
}

// 剥去单元格的行内代码包裹（规范要求引用以反引号包裹），供 ID 判据容忍行内代码与裸写两种形态
export function stripCode(cell: string): string {
  return cell.trim().replace(/^`+|`+$/g, "").trim()
}

// 单元格是否为稳定 ID 形态（容忍行内代码包裹）：校验侧唯一入口，避免各处以裸字符串直比而漏判合法写法
export function isIdCell(cell: string): boolean {
  return ID_RE.test(stripCode(cell))
}

// 单元格是否为补零 ID（容忍行内代码包裹）：与「形态非法」区分，便于告警给出改法而非笼统报错
export function isPaddedIdCell(cell: string): boolean {
  return PADDED_ID_RE.test(stripCode(cell))
}

// 补零 ID 的规范写法（把补零 ID 转为去补零形态），非补零输入原样返回：仅供告警文案拼装，不用于改写载体
export function canonicalId(cell: string): string {
  const id = stripCode(cell)
  return isPaddedIdCell(id) ? idOf(Number(id.slice(2))) : id
}

// 读首行标记版本：标记约定置首行，正文示例里的同形注释不参与判定
// 返回值统一两段式字符串（历史 v3 归一为 3.0）
function firstLineMarkerVersion(content: string, re: RegExp): string | null {
  const first = content.split(/\r?\n/, 1)[0] ?? ""
  const m = re.exec(first)
  return m ? normalizeContractVersion(m[1] ?? "") : null
}

// 读公约标记版本（只看 index.md 首行）
export function readCharterVersion(content: string): string | null {
  return firstLineMarkerVersion(content, CHARTER_MARKER_RE)
}

// 收集公约存在性与首行标记（不解析内容，供 check 等只读场景复用）
export function readCarrierPresence(root: string): CarrierPresence {
  const dir = join(root, CHARTER_DIR)
  const indexFile = join(dir, INDEX_FILE)
  const hasIndex = existsSync(indexFile)
  return {
    hasDir: existsSync(dir),
    hasIndex,
    hasHistory: existsSync(join(dir, HISTORY_FILE)),
    hasRetired: existsSync(join(dir, RETIRED_FILE)),
    markerVersion: hasIndex ? readCharterVersion(readTextFile(indexFile)) : null,
  }
}

// 形态判定（结构与标记不一致时一律判为异常，交由人工确认，不做静默归一）
export function detectForm(hasIndex: boolean, hasHistory: boolean, idColumn: boolean, markerVersion: string | null): ConventionsForm {
  if (!hasIndex) return "none"
  if (markerVersion === CHARTER_MARKER_VERSION) return hasHistory && idColumn ? "current" : "abnormal"
  if (markerVersion !== null) return "abnormal"
  if (hasHistory) return idColumn ? "abnormal" : "abnormal"
  return idColumn ? "abnormal" : "legacy"
}

// 是否为表格行（首尾带竖线）
export function isTableRow(line: string): boolean {
  const t = line.trim()
  return t.startsWith("|") && t.endsWith("|") && t.length > 1
}

// 按转义感知切分单元格正文：`\|` 为字面竖线不参与切分（数 `|` 前连续反斜杠的奇偶）
function splitCells(body: string): string[] {
  const cells: string[] = []
  let current = ""
  let backslashes = 0
  for (const ch of body) {
    if (ch === "\\") {
      backslashes += 1
      current += ch
      continue
    }
    if (ch === "|" && backslashes % 2 === 0) {
      cells.push(current.trim())
      current = ""
    } else {
      current += ch
    }
    backslashes = 0
  }
  cells.push(current.trim())
  return cells
}

// 拆表格行为单元格（去首尾竖线与各格空白；单元格内的转义竖线不切分）
export function splitRow(line: string): string[] {
  return splitCells(line.trim().replace(/^\|/, "").replace(/\|$/, ""))
}

// 是否为分隔行（各格均为 :?-{2,}:? 形态）
export function isSeparatorRow(line: string): boolean {
  if (!isTableRow(line)) return false
  const cells = splitRow(line)
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

// fenced code block 起始 / 结束行判据（``` 或 ~~~，长度 ≥3）
const FENCE_RE = /^\s*(`{3,}|~{3,})/

// 读行首围栏（无则 null）：返回围栏字符与长度，闭合判据据此比对
function fenceOf(line: string): { char: string; len: number } | null {
  const token = FENCE_RE.exec(line)?.[1]
  return token ? { char: token.charAt(0), len: token.length } : null
}

// 标注各行是否位于 fenced code block 之外：代码块内的行不参与归一（表格样例须原样保留）；供归一与形态检测共用
export function buildOutsideFenceMask(lines: string[]): boolean[] {
  const mask = lines.map(() => true)
  let fence: { char: string; len: number } | null = null
  for (let i = 0; i < lines.length; i++) {
    const here = fenceOf(lines[i] ?? "")
    if (fence === null) {
      if (here) {
        fence = here
        mask[i] = false
      }
      continue
    }
    mask[i] = false
    // 闭合须同类字符且不短于起始串（CommonMark 规则）
    if (here && here.char === fence.char && here.len >= fence.len) fence = null
  }
  return mask
}

// 定位表格：表头行含指定单元格、且下一行为分隔行；数据行取到首个非表格行止
export function findTable(lines: string[], headerCell: string): TableBlock | null {
  for (let i = 0; i + 1 < lines.length; i++) {
    const head = lines[i] ?? ""
    if (!isTableRow(head) || !splitRow(head).includes(headerCell)) continue
    if (!isSeparatorRow(lines[i + 1] ?? "")) continue
    const rows: string[][] = []
    const rowLines: number[] = []
    for (let j = i + 2; j < lines.length; j++) {
      const line = lines[j] ?? ""
      if (!isTableRow(line) || isSeparatorRow(line)) break
      rows.push(splitRow(line))
      rowLines.push(j)
    }
    return { headerLine: i, separatorLine: i + 1, rowLines, header: splitRow(head), rows }
  }
  return null
}

// 索引表定位（v1 / v2 / v3 表头共有「当前语义」列，据其锚定）
export function parseIndexTable(lines: string[]): TableBlock | null {
  return findTable(lines, INDEX_ANCHOR_HEADER)
}

// 表头与分隔行列数脱节的命中：line 为表头行 1 基行号，headerCols / sepCols 为两侧列数
export interface ColumnCountMismatch {
  line: number
  headerCols: number
  sepCols: number
}

// 扫描全文「表头行 + 紧随分隔行」对，返回列数不一致者（表头列数须等于分隔行列数）
export function findColumnCountMismatches(lines: string[]): ColumnCountMismatch[] {
  const mismatches: ColumnCountMismatch[] = []
  for (let i = 0; i + 1 < lines.length; i++) {
    const head = lines[i] ?? ""
    const sep = lines[i + 1] ?? ""
    if (!isTableRow(head) || !isSeparatorRow(sep)) continue
    const headerCols = splitRow(head).length
    const sepCols = splitRow(sep).length
    if (headerCols !== sepCols) mismatches.push({ line: i + 1, headerCols, sepCols })
  }
  return mismatches
}

// 取某列在表头中的下标；列名缺失返回 -1
export function columnIndex(header: string[], name: string): number {
  return header.findIndex((h) => h === name)
}

// 改写表格行的指定单元格，写回归一形态 `| a | b |`；越界单元格追加到行尾
export function setRowCell(line: string, index: number, value: string): string {
  const cells = splitRow(line)
  cells[index] = value
  return `| ${cells.join(" | ")} |`
}

// 解析索引条目：首列即 ID（v2）或序号（v1），第二列为规则名
function parseEntries(table: TableBlock): IndexEntry[] {
  const entries: IndexEntry[] = []
  for (const cells of table.rows) {
    if (cells.every((c) => c === "")) continue
    entries.push({ id: cells[0] ?? "", name: cells[1] ?? "", cells })
  }
  return entries
}

// 读公约完整状态：root 为项目根，公约目录固定 `.toolkit/charter/`
export function readCarrier(root: string): CarrierState {
  const presence = readCarrierPresence(root)
  const dir = join(root, CHARTER_DIR)
  const indexFile = join(dir, INDEX_FILE)
  const content = presence.hasIndex ? readTextFile(indexFile) : ""
  const table = presence.hasIndex ? parseIndexTable(content.split(/\r?\n/)) : null
  const header = table?.header ?? []
  const idColumn = (header[0] ?? "") === ID_HEADER
  const entries = table ? parseEntries(table) : []
  const seqs = entries.map((e) => Number(e.id)).filter((n) => Number.isInteger(n))
  return {
    ...presence,
    dir,
    indexFile,
    historyFile: join(dir, HISTORY_FILE),
    retiredFile: join(dir, RETIRED_FILE),
    form: detectForm(presence.hasIndex, presence.hasHistory, idColumn, presence.markerVersion),
    header,
    entries,
    maxSeq: seqs.length > 0 ? Math.max(...seqs) : 0,
  }
}

// 载体内全部需扫描内部引用的文件：index.md 与各活跃分册；history.md / retired.md 属归档、只增不改故排除
export function carrierFiles(state: CarrierState): string[] {
  if (!state.hasIndex) return []
  const files = [state.indexFile]
  if (!existsSync(state.dir)) return files
  for (const entry of readdirSync(state.dir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue
    if (entry.name === INDEX_FILE || entry.name === HISTORY_FILE || entry.name === RETIRED_FILE) continue
    files.push(join(state.dir, entry.name))
  }
  return files
}

// 载体内部活引用：裸「第 N 条」且 N ≤ 索引表最大序号者指向索引条目，须改写为 `C-N`
const INTERNAL_REF_RE = /第\s*(\d+)\s*条/g
// 带外部文档限定词前缀的引用指向外部规则层（如 AGENTS.md 质量门第 5 条），一律不动
const EXTERNAL_QUALIFIER_RE = /(?:质量门|协作模型|章节|第\s*\d+\s*节|[A-Za-z0-9_./-]+\.md|`[^`\n]*`)[^。；，、\n]{0,10}$/

// 改写单行内部引用：返回改写后的行与命中清单（无命中时原样返回）
export function rewriteRefsInLine(line: string, maxSeq: number): { line: string; hits: RefHit[] } {
  const hits: RefHit[] = []
  const next = line.replace(INTERNAL_REF_RE, (match: string, digits: string, offset: number) => {
    const n = Number(digits)
    if (!Number.isInteger(n) || n < 1 || n > maxSeq) return match
    if (EXTERNAL_QUALIFIER_RE.test(line.slice(0, offset))) return match
    const to = `\`${idOf(n)}\``
    hits.push({ from: match, to })
    return to
  })
  return { line: next, hits }
}

// 演进记录标题（v2 起独立成文件）
export const HISTORY_TITLE = "# 规范演进记录"
// 演进记录表格定位锚（第三列固定为修订来源任务）
export const HISTORY_ANCHOR_HEADER = "修订来源任务"
// 演进记录表列名集合：表头行与分隔行由此单源派生，首格与索引表同为稳定 ID；导出供形态检测逐格比对
export const HISTORY_COLUMNS = [ID_HEADER, REVISION_HEADER, HISTORY_ANCHOR_HEADER]
export const HISTORY_TABLE_HEADER = headerRow(HISTORY_COLUMNS)
// 表语义边界：只记规范语义变更；结构升级、旧入口清理与条目退休均不入表（退休见 retired.md）
export const HISTORY_BOUNDARY_LINE =
  "> 表语义边界：本表只记**规范语义变更**；结构升级、旧入口清理、条目退休均不入表（退休见 `retired.md`）。"
// 元规则引语：留痕与源头变更同步机制（自包含中性文案，不引用工具源仓路径）
export const HISTORY_INTRO_LINE =
  "> 元规则：规则语义变更时不得覆盖旧语义直接丢史——在「演进记录」追加一条（规则 ID → 修订内容 → 修订来源任务；新立条目直接写其语义、语义变更写「旧语义」→「新语义」），`index.md` 只保留当前语义；规则层源头（项目规则文件、全局规则与技能条文）随该变更同批落盘。"

// 演进记录骨架（新建项目与无演进记录节时升级共用）
export const HISTORY_SKELETON = `${HISTORY_TITLE}

${HISTORY_INTRO_LINE}
${HISTORY_BOUNDARY_LINE}

${tableLines(HISTORY_COLUMNS)}
`

// 退休台账标题、元规则与表头（独立成文件，属 Z3 归档、不进常规读面）
export const RETIRED_TITLE = "# 规范退休记录"
export const RETIRED_META_LINE =
  "> 元规则：条目作废即从 `index.md` 迁出至本表并冻结退休时语义；ID 不复用、不回收；本表属归档面，仅审计 / 恢复时读。"
// 退休台账表列名集合：表头行与分隔行由此单源派生；导出供形态检测逐格比对
export const RETIRED_COLUMNS = [ID_HEADER, NAME_HEADER, RETIRED_ANCHOR_HEADER, OWNER_HEADER, SUCCESSOR_HEADER, RETIRED_TASK_HEADER, TEXT_DEST_HEADER]
export const RETIRED_TABLE_HEADER = headerRow(RETIRED_COLUMNS)

// 退休台账骨架（首个退休条目迁出时创建）
export const RETIRED_SKELETON = `${RETIRED_TITLE}

${RETIRED_META_LINE}

${tableLines(RETIRED_COLUMNS)}
`
