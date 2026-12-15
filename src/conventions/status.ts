// 规范载体只读体检：形态 / 索引 / 入口层三块，只报问题不修（不给 --fix），体检本身异常不阻断、退出码恒 0（非法 --format 由 CLI 层按参数错误处理）
// 判据全部走 format.ts / entry.ts 的既有实现在，不在本模块另写一份结构解析
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path"
import { existsSync } from "node:fs"
import { readTextFile } from "../read-text"
import { resolveProject } from "../scope/project-root"
import { filledTableLines, listMarkdownFiles } from "./compact"
import {
  CONVENTIONS_DIR,
  ENDPOINT_ANCHOR_HEADER,
  HISTORY_ANCHOR_HEADER,
  HISTORY_FILE,
  ID_HEADER,
  INDEX_ANCHOR_HEADER,
  INDEX_FILE,
  LEGACY_FILE,
  OWNER_HEADER,
  RETIRED_ANCHOR_HEADER,
  RETIRED_FILE,
  SOURCE_HEADER,
  carrierFiles,
  canonicalId,
  columnIndex,
  findTable,
  isIdCell,
  isPaddedIdCell,
  readCarrier,
  type CarrierState,
  type ConventionsForm,
} from "./format"
import { detectShapeDefects } from "./shape"
import { ENTRY_SHELL_NAME, PROJECT_SKILL_DIRS, findEntryShells, ignoredShellAlert, isCurrentEntryVersion, mismatchedShellAlert, staleShellAlert, type EntryShell } from "./entry"
import { gitIgnoredSet } from "../git-ignore"

// 体检项：level 只分「待处理（warn）」与「提示（info）」，info 不计入问题数
export interface ConventionsStatusItem {
  level: "warn" | "info"
  scope: "形态" | "索引" | "入口层"
  message: string
}

// 入口壳现场 + 是否被 git 忽略（被忽略的壳不会随 git 分发，等于只在生成者本机生效）
// version 为主版本（保持既有 JSON 契约），minor 为次版本，textStale 表正文与当前模板不一致
export interface EntryShellState {
  file: string
  version: number | null
  minor: number
  textStale: boolean
  ignored: boolean
}

export interface ConventionsStatusReport {
  initialized: boolean
  tasksDir: string
  dir: string
  form: ConventionsForm
  carrierVersion: string | null
  entries: number
  shells: EntryShellState[]
  items: ConventionsStatusItem[]
  warnings: number
  summary: string
}

// 独占一行的分册小节标题：`## C-23. 名称` 或 v1 的 `## 23. 名称`
const SUBHEAD_RE = /^##\s+([^\s.]+)\.\s/
// 保留归属：`common` 恒合法（不进端清单），`index` 为载体内保留字
const RESERVED_OWNERS = new Set(["common", "index"])
// 端限定语：语义含这些词时才视为「限定在某端」，用于 common 下沉提示的判据收窄，避开举例式提及的假阳性
const END_QUALIFIER_RE = /仅|只|专属|适用于/

// 一句话结论：问题数 0 时给正结论，非 0 时报待处理项数
function summarize(form: ConventionsForm, entries: number, shells: number, warnings: number): string {
  const head = `载体 ${form}，${entries} 条规范，入口壳 ${shells} 个`
  return warnings === 0 ? `${head}，无待处理项` : `${head}，${warnings} 项待处理`
}

// 载体形态块：v3 无项；v1 提示可升级；形态异常与旧单文件并存各报一条
function checkForm(state: CarrierState, items: ConventionsStatusItem[]): void {
  if (state.form === "v1") {
    items.push({
      level: "warn",
      scope: "形态",
      message: `载体为 v1 形态（无形态标记、无 ${HISTORY_FILE}）：可执行 toolkit convention upgrade 升为 v3`,
    })
  } else if (state.form === "abnormal") {
    items.push({
      level: "warn",
      scope: "形态",
      message: `载体形态异常（形态标记、${HISTORY_FILE} 与索引表首列三者不一致）：核对 ${state.dir} 首行形态标记、${HISTORY_FILE} 是否存在、索引表首列是否为 ID，补齐缺失项后重跑 toolkit convention status（请人工确认，不要直接升级）`,
    })
  }
  if (state.hasLegacy) {
    items.push({
      level: "warn",
      scope: "形态",
      message: `旧单文件 ${LEGACY_FILE} 与目录形态并存：确认内容已迁入 ${state.dir}/${INDEX_FILE} 后删除 ${state.dir}/${LEGACY_FILE}`,
    })
  }
}

// 索引完整性：ID 形态 / 重复、归属悬空、分册孤立、退休台账、单一事实源断链
// 与任务体检共用：status 全量输出，task check 只取 integrity（建议性提示留在 advisory）
export interface IndexFindings {
  integrity: ConventionsStatusItem[]
  advisory: ConventionsStatusItem[]
}
export function collectIndexFindings(state: CarrierState): IndexFindings {
  const integrity: ConventionsStatusItem[] = []
  const advisory: ConventionsStatusItem[] = []
  const items = integrity
  const indexContent = state.hasIndex ? readTextFile(state.indexFile) : ""
  const lines = indexContent.split(/\r?\n/)
  const ids = state.entries.map((e) => e.id).filter((id) => id !== "")
  const idSet = new Set(ids)

  // ID 形态与重复：首列为 ID 时（v2 / v3）校验；v1 首列为序号，不做此检查
  if ((state.header[0] ?? "") === ID_HEADER) {
    for (const id of ids) {
      if (isIdCell(id)) continue
      // 补零与形态非法分开报：前者给出改法，后者才是命名不合规范
      if (isPaddedIdCell(id)) {
        items.push({ level: "warn", scope: "索引", message: `索引表首列「${id}」为补零写法，稳定 ID 去补零（应写作 ${canonicalId(id)}，改 ${INDEX_FILE} 该行首列）` })
        continue
      }
      items.push({ level: "warn", scope: "索引", message: `索引表首列「${id}」不合稳定 ID 形态 C-<n>（改为与 ${HISTORY_FILE} 一致的 ID）` })
    }
    const seen = new Set<string>()
    for (const id of ids) {
      if (seen.has(id)) items.push({ level: "warn", scope: "索引", message: `索引表存在重复 ID ${id}（保留一条，另一条改用未占用的新 ID，并同步 ${HISTORY_FILE}）` })
      seen.add(id)
    }
  }

  // 载体分册名集合（含分类标签分册），供归属合法性与孤立判定复用
  const volumeNames = new Set<string>()
  for (const file of carrierFiles(state)) {
    if (file === state.indexFile) continue
    volumeNames.add(basename(file, ".md"))
  }

  // 归属列取值须落在端清单、保留归属 common 或已存在的分类标签分册名内，否则为悬空指针
  const ownerIdx = columnIndex(state.header, OWNER_HEADER)
  const endpoints = findTable(lines, ENDPOINT_ANCHOR_HEADER)
  const nameIdx = endpoints ? columnIndex(endpoints.header, "端名") : -1
  const declared = new Set<string>()
  if (endpoints) {
    for (const row of endpoints.rows) {
      const name = nameIdx === -1 ? "" : (row[nameIdx] ?? "")
      if (name !== "") declared.add(name)
    }
  }
  const semanticIdx = columnIndex(state.header, INDEX_ANCHOR_HEADER)
  if (ownerIdx !== -1 && endpoints) {
    for (const entry of state.entries) {
      const owners = (entry.cells[ownerIdx] ?? "").split(/[、,，\s]+/).filter((o) => o !== "")
      for (const owner of owners) {
        if (!declared.has(owner) && !RESERVED_OWNERS.has(owner) && !volumeNames.has(owner)) {
          items.push({ level: "warn", scope: "索引", message: `条目 ${entry.id} 的归属「${owner}」不在端清单、保留归属或分类标签分册中（在 ${INDEX_FILE} 端清单登记该端名，或把该条归属改为已登记端名 / common / 已有分册名）` })
        }
      }
      // common 锁死为「所有端都适用」：语义含端限定语且提及具体端名时（大小写不敏感）提示确认是否应下沉为端归属
      if (owners.length === 1 && owners[0] === "common" && semanticIdx !== -1) {
        const semantic = entry.cells[semanticIdx] ?? ""
        const lower = semantic.toLowerCase()
        const hit = END_QUALIFIER_RE.test(semantic)
          ? [...declared].find((name) => name !== "" && lower.includes(name.toLowerCase()))
          : undefined
        if (hit) advisory.push({ level: "warn", scope: "索引", message: `条目 ${entry.id} 归属 common 但语义提及端「${hit}」，确认是否应下沉为端归属（改归属列为 ${hit}，并把条文移入 ${hit}.md）` })
      }
    }
  }

  // 分册孤立：分册小节 ID 在索引表中无对应条目
  for (const file of carrierFiles(state)) {
    if (file === state.indexFile) continue
    const name = basename(file, ".md")
    for (const line of readTextFile(file).split(/\r?\n/)) {
      const m = SUBHEAD_RE.exec(line)
      if (m && !idSet.has(m[1] ?? "")) {
        items.push({ level: "warn", scope: "索引", message: `分册 ${name}.md 的小节 ${m[1]} 在索引表中无对应条目（在 ${INDEX_FILE} 补该 ID 条目，或删除分册内该小节）` })
      }
    }
  }

  // 退休台账：存在时须能定位退休表；其 ID 不得与 Z1 活跃条目重叠（I1 / I2）
  if (state.hasRetired) {
    const retiredTable = findTable(readTextFile(state.retiredFile).split(/\r?\n/), RETIRED_ANCHOR_HEADER)
    if (!retiredTable) {
      items.push({ level: "warn", scope: "索引", message: `${RETIRED_FILE} 未定位到退休表（表头须含「${RETIRED_ANCHOR_HEADER}」）：在 ${RETIRED_FILE} 补建表头含该列的表格）` })
    } else {
      const idIdx = columnIndex(retiredTable.header, ID_HEADER)
      for (const row of retiredTable.rows) {
        const id = idIdx === -1 ? "" : (row[idIdx] ?? "")
        if (id !== "" && idSet.has(id)) {
          items.push({ level: "warn", scope: "索引", message: `条目 ${id} 同时存在于索引表与 ${RETIRED_FILE}（退休条目须已迁出常驻索引：从 ${INDEX_FILE} 删除该条，条文移入 ${RETIRED_FILE}）` })
        }
      }
    }
  }
  checkSourceLinks(state, items)
  return { integrity, advisory }
}

// 索引块包装：status 输出完整结果，任务体检只消费 integrity
function checkIndex(state: CarrierState, items: ConventionsStatusItem[]): void {
  const { integrity, advisory } = collectIndexFindings(state)
  items.push(...integrity, ...advisory)
}

// 路由质量块：索引「当前语义」是读取侧的唯一判据，写成整段要求会让路由失焦、命中率下降
// 长度可机器检出，只提示不阻断；改写措辞（何时适用 + 一句话要求）仍需人工按 conventions 文档的归一清单核对
export const SEMANTIC_MAX_CHARS = 120

// 超限条目：convention status 与任务体检共用同一判定，阈值只在此处声明
export interface SemanticOverLimit {
  id: string
  length: number
}

export function findSemanticOverLimit(state: CarrierState): SemanticOverLimit[] {
  const semanticIdx = columnIndex(state.header, INDEX_ANCHOR_HEADER)
  if (semanticIdx === -1) return []
  return state.entries
    .map((entry) => ({ id: entry.id, length: [...(entry.cells[semanticIdx] ?? "")].length }))
    .filter((item) => item.length > SEMANTIC_MAX_CHARS)
}

function checkSemanticRouting(state: CarrierState, items: ConventionsStatusItem[]): void {
  for (const entry of findSemanticOverLimit(state)) {
    items.push({
      level: "warn",
      scope: "索引",
      message: `条目 ${entry.id} 的「${INDEX_ANCHOR_HEADER}」${entry.length} 字符（上限 ${SEMANTIC_MAX_CHARS}）：把 ${INDEX_FILE} 该条改写为路由写法（何时适用 + 一句话要求），条文细节移入归属分册；改写后确认是否属于语义变更，必要时在 ${HISTORY_FILE} 追加`,
    })
  }
}

// 单一事实源链接块：索引里登记的相对链接须能落到真实文件，断链会让读者按图索骥失败
const MD_LINK_RE = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
function checkSourceLinks(state: CarrierState, items: ConventionsStatusItem[]): void {
  const sourceIdx = columnIndex(state.header, SOURCE_HEADER)
  if (sourceIdx === -1) return
  const baseDir = dirname(state.indexFile)
  for (const entry of state.entries) {
    const cell = entry.cells[sourceIdx] ?? ""
    for (const match of cell.matchAll(MD_LINK_RE)) {
      const raw = (match[1] ?? "").trim()
      if (raw === "" || /^(?:https?:|mailto:|#)/i.test(raw)) continue
      const target = raw.split("#")[0] ?? ""
      if (target === "") continue
      if (!existsSync(resolve(baseDir, target))) {
        items.push({
          level: "warn",
          scope: "索引",
          message: `条目 ${entry.id} 的「${SOURCE_HEADER}」链接目标不存在：${target}（改为存在的相对路径，或补建该文件）`,
        })
      }
    }
  }
}

// 表形态速检块：形态判定只看标记 + history 存在 + 索引表首列，列集合与列数漂移捕获不到，故在此补齐
// 判据与 tasks check 共用 detectShapeDefects，两处口径一致
function checkTableShape(state: CarrierState, items: ConventionsStatusItem[]): void {
  for (const defect of detectShapeDefects(state)) {
    items.push({ level: "warn", scope: "形态", message: defect.message })
  }
}

// 表格形态块：检出被格式化器填充（列对齐空白）的表格行，指向 conventions format 归一；命中文件多时只列前几个
const TABLE_FORM_PREVIEW = 5
function checkTableForm(tasksDir: string, items: ConventionsStatusItem[]): void {
  if (!existsSync(tasksDir)) return
  const hits: string[] = []
  for (const file of listMarkdownFiles(tasksDir)) {
    const count = filledTableLines(readTextFile(file)).length
    if (count > 0) hits.push(`${relative(tasksDir, file).replace(/\\/g, "/")}（${count} 行）`)
  }
  if (hits.length === 0) return
  const more = hits.length > TABLE_FORM_PREVIEW ? ` 等 ${hits.length} 个文件` : ""
  items.push({
    level: "warn",
    scope: "形态",
    message: `表格存在列对齐填充（偏离紧凑形态）：执行 toolkit convention format 归一；命中 ${hits.slice(0, TABLE_FORM_PREVIEW).join("、")}${more}`,
  })
}

// 演进记录首列 ID 形态块：v3 载体数据行首列应为行内代码包裹的裸 ID `C-<n>`
// 只报不改：历史行只追加不改旧的元规则下，补齐须人工确认（升级侧另有同类「来源 / ID 补录报告」）
// v1 / v2 为合法存量，其 history.md 首列可由规则名承载、交由 upgrade 处理，故不在此告警
function checkHistoryIdColumn(state: CarrierState, items: ConventionsStatusItem[]): void {
  if (state.form !== "v3") return
  const table = findTable(readTextFile(state.historyFile).split(/\r?\n/), HISTORY_ANCHOR_HEADER)
  if (!table) return
  const cells = table.rows.map((row) => row[0] ?? "")
  const padded = cells.filter((cell) => isPaddedIdCell(cell)).length
  if (padded > 0) {
    items.push({
      level: "warn",
      scope: "形态",
      message: `${HISTORY_FILE} 有 ${padded} 行首列为补零 ID（应写作 ${canonicalId(cells.find((cell) => isPaddedIdCell(cell)) ?? "")}）：改 ${HISTORY_FILE} 该行首列，历史行只追加不自动改写`,
    })
  }
  const nonId = cells.filter((cell) => !isIdCell(cell) && !isPaddedIdCell(cell)).length
  if (nonId > 0) {
    items.push({
      level: "warn",
      scope: "形态",
      message: `${HISTORY_FILE} 有 ${nonId} 行首列不是稳定的规则 ID：把该行首列改为行内代码包裹的 C-<n>（与 ${INDEX_FILE} 同 ID；历史行只追加，不自动改写）`,
    })
  }
}

// 入口层块：壳版本不一致、壳被 gitignore 覆盖各合并为一条告警（多落点内联路径，不按壳重复）；无壳仅提示（本包源仓库除外，其本就不生成壳）
function checkEntryLayer(cwd: string, items: ConventionsStatusItem[]): EntryShellState[] {
  const shells = findEntryShells(cwd)
  // 一次批量判定全部落点的 gitignore 状态，避免逐壳各起一个 git 子进程
  const ignored = gitIgnoredSet(cwd, shells.map((s) => s.file))
  const mismatchedShells: EntryShell[] = []
  const staleShells: EntryShell[] = []
  const ignoredShells: EntryShell[] = []
  const states = shells.map((shell) => {
    const isIgnored = ignored.has(shell.file)
    // 版本不一致与正文漂移分开报：版本落后时正文必然也不同，双报只会刷屏
    if (!isCurrentEntryVersion(shell)) mismatchedShells.push(shell)
    else if (shell.textStale) staleShells.push(shell)
    if (isIgnored) ignoredShells.push(shell)
    return {
      file: shell.file,
      version: shell.version?.major ?? null,
      minor: shell.version?.minor ?? 0,
      textStale: shell.textStale,
      ignored: isIgnored,
    }
  })
  for (const alert of [mismatchedShellAlert(mismatchedShells), staleShellAlert(staleShells), ignoredShellAlert(ignoredShells)]) {
    if (alert) items.push({ level: "warn", scope: "入口层", message: alert.message })
  }
  // 入口壳缺口：候选目录已存在但缺壳（只判壳在不在、版本对不对，规格面整体归审计任务）
  if (shells.length > 0) {
    const covered = new Set(shells.map((shell) => shell.dir))
    const missingDirs = PROJECT_SKILL_DIRS.filter((rel) => existsSync(join(cwd, rel)) && !covered.has(`${rel}/${ENTRY_SHELL_NAME}`))
    if (missingDirs.length > 0) {
      items.push({
        level: "warn",
        scope: "入口层",
        message: `入口壳缺口 ${missingDirs.length} 处：${missingDirs.join("、")}（重跑 toolkit task init 可补齐）`,
      })
    }
  }
  if (shells.length === 0) {
    items.push({ level: "info", scope: "入口层", message: "未找到入口壳：执行 toolkit task init 可生成（项目级技能目录）" })
  }
  return states
}

// 体检扫描根：按任务目录推导所属项目根，供入口壳查找与代码内 C-<n> 标注统计使用
// 优先走项目根解析（git 工作树 / 项目标志）；任务区独立存放在无标志目录时，沿用「任务目录的父目录 → 任务目录自身」的旧口径
export function resolveCarrierRoot(tasksDir: string, fallback = process.cwd()): string {
  const abs = isAbsolute(tasksDir) ? tasksDir : resolve(fallback, tasksDir)
  const info = resolveProject(abs)
  if (info.source !== "cwd") return info.root
  for (const candidate of [dirname(abs), abs]) {
    if (existsSync(join(candidate, "package.json")) || existsSync(join(candidate, ".git"))) return candidate
  }
  return fallback
}

// 体检入口：未初始化时只回单条结论并提前返回，避免把未初始化误报成一堆异常项
export function conventionsStatus(tasksDir = ".tasks", cwd = process.cwd()): ConventionsStatusReport {
  const state = readCarrier(tasksDir)
  const base = {
    tasksDir,
    dir: state.dir,
    form: state.form,
    carrierVersion: state.markerVersion,
    entries: state.entries.length,
  }
  if (!state.hasIndex) {
    const message = state.hasLegacy
      ? `未找到 ${state.dir}/${INDEX_FILE}（仅存旧单文件 ${LEGACY_FILE}）：先按 conventions-spec 迁移为目录形态，再执行 toolkit convention status`
      : `未找到 ${join(tasksDir, CONVENTIONS_DIR)}/，先执行 toolkit task init`
    return {
      initialized: false,
      ...base,
      shells: [],
      items: [{ level: "info", scope: "形态", message }],
      warnings: 0,
      summary: message,
    }
  }

  const items: ConventionsStatusItem[] = []
  checkForm(state, items)
  checkIndex(state, items)
  checkSemanticRouting(state, items)
  checkSourceLinks(state, items)
  checkTableShape(state, items)
  checkTableForm(tasksDir, items)
  checkHistoryIdColumn(state, items)
  const shells = checkEntryLayer(cwd, items)
  const warnings = items.filter((i) => i.level === "warn").length
  return {
    initialized: true,
    ...base,
    shells,
    items,
    warnings,
    summary: summarize(state.form, state.entries.length, shells.length, warnings),
  }
}
