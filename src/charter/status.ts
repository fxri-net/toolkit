// 项目公约只读完整性判据：索引 ID / 归属 / 孤立分册 / 退休台账 / 单一事实源断链 / 语义路由长度
// 判据全部走 format.ts 的既有实现，不在本模块另写一份结构解析
import { basename, dirname, isAbsolute, join, resolve } from "node:path"
import { existsSync } from "node:fs"
import { readTextFile } from "../read-text"
import { resolveProject } from "../scope/project-root"
import {
  ENDPOINT_ANCHOR_HEADER,
  HISTORY_FILE,
  ID_HEADER,
  INDEX_ANCHOR_HEADER,
  INDEX_FILE,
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
  type CarrierState,
} from "./format"

// 体检项：level 只分「待处理（warn）」与「提示（info）」，info 不计入问题数
export interface ConventionsStatusItem {
  level: "warn" | "info"
  scope: "形态" | "索引"
  message: string
}

// 独占一行的分册小节标题：`## C-23. 名称`
const SUBHEAD_RE = /^##\s+([^\s.]+)\.\s/
// 保留归属：`common` 恒合法（不进端清单），`index` 为公约内保留字
const RESERVED_OWNERS = new Set(["common", "index"])
// 端限定语：语义含这些词时才视为「限定在某端」，用于 common 下沉提示的判据收窄，避开举例式提及的假阳性
const END_QUALIFIER_RE = /仅|只|专属|适用于/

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

  // 分册名集合（含分类标签分册），供归属合法性与孤立判定复用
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

  // 退休台账：存在时须能定位退休表；其 ID 不得与活跃条目重叠
  if (state.hasRetired) {
    const retiredTable = findTable(readTextFile(state.retiredFile).split(/\r?\n/), RETIRED_ANCHOR_HEADER)
    if (!retiredTable) {
      items.push({ level: "warn", scope: "索引", message: `${RETIRED_FILE} 未定位到退休表（表头须含「${RETIRED_ANCHOR_HEADER}」）：在 ${RETIRED_FILE} 补建表头含该列的表格` })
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

// 路由质量块：索引「当前语义」是读取侧的唯一判据，写成整段要求会让路由失焦、命中率下降
// 长度可机器检出，只提示不阻断；改写措辞（何时适用 + 一句话要求）仍需人工按公约规格的归一清单核对
export const SEMANTIC_MAX_CHARS = 120

// 超限条目：任务体检共用同一判定，阈值只在此处声明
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

// 项目根解析：按任务目录推导所属项目根；任务区独立存放在无标志目录时，沿用「任务目录的父目录 → 任务目录自身」的旧口径
export function resolveCarrierRoot(tasksDir: string, fallback = process.cwd()): string {
  const abs = isAbsolute(tasksDir) ? tasksDir : resolve(fallback, tasksDir)
  const info = resolveProject(abs)
  if (info.source !== "cwd") return info.root
  // 任务区可为 .tasks / .toolkit/task / 自定义路径：候选覆盖上级与更上级目录，便于无项目标志目录时仍能定位项目根
  for (const candidate of [dirname(abs), dirname(dirname(abs)), abs]) {
    if (existsSync(join(candidate, "package.json")) || existsSync(join(candidate, ".git"))) return candidate
  }
  return fallback
}
