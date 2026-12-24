// 项目公约（Charter）核心：路径祖先链解析、读取上下文、显式初始化、形态归一、体检与旧数据迁移
// 只读命令不写盘；所有写入只在显式 init / format / upgrade 且非 check/dry-run 时发生
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { homedir } from "node:os"
import { readTextFile } from "../read-text"
import {
  CHARTER_DIR,
  CHARTER_MARKER,
  CHARTER_MARKER_RE,
  CHARTER_MARKER_VERSION,
  HISTORY_SKELETON,
  INDEX_ANCHOR_HEADER,
  LEGACY_MARKER_RE,
  buildOutsideFenceMask,
  findTable,
  isTableRow,
  readCarrier,
  renderIndexSkeleton,
  splitRow,
} from "./format"
import { normalizeIndexCells } from "./cells"
import { sortVolumeSections } from "./compact"
import { findMissingSourceRefs, parseSourceRefs, resolveSourceRef } from "./source-refs"
import { PROJECT_SKILL_DIRS } from "../skill/project-dirs"
import { detectShapeDefects } from "./shape"
import { SEMANTIC_MAX_CHARS, collectIndexFindings, findSemanticOverLimit, resolveCarrierRoot } from "./status"
import { inspectCharterPointers, type CharterPointerInspectReport } from "./pointer"
import { resolveTaskDirInfo, resolveTaskPath } from "../task/paths"
import { isProjectRoot } from "../scope/project-root"
import { DEFAULT_TASK_DIR, LEGACY_TASK_DIR, LEGACY_TASK_REMOVE_RELEASE } from "../task/defaults"
import { safeRemoveArtifact } from "../safe-remove"

export { CHARTER_DIR, CHARTER_MARKER, CHARTER_MARKER_RE, CHARTER_MARKER_VERSION, LEGACY_MARKER_RE }
// 旧版公约载体与旧入口壳标记：运行期拼接旧标识，仅用于迁移识别与清理
const LEGACY_ID_PREFIX = ["toolkit", "conventions"].join("-")
export const LEGACY_CONVENTIONS_DIR = "conventions"
export const LEGACY_CONVENTIONS_FILE = "conventions.md"
export const LEGACY_SHELL_NAME = LEGACY_ID_PREFIX
export const AGENTS_POINTER_START = `<!-- ${LEGACY_ID_PREFIX}-pointer:start -->`
export const AGENTS_POINTER_END = `<!-- ${LEGACY_ID_PREFIX}-pointer:end -->`

export interface CharterEntry {
  id: string
  name: string
  semantics: string
  owner: string
  source: string
  cells: string[]
}

export interface CharterLayer {
  dir: string
  root: string
  legacy: boolean
  markerVersion: string | null
  entries: CharterEntry[]
}

export interface CharterTopicContent {
  layer: string
  file: string
  content: string
}

export interface CharterContextReport {
  target: string
  layers: CharterLayer[]
  topics: CharterTopicContent[]
}

function readMarkerVersion(text: string): string | null {
  const charter = CHARTER_MARKER_RE.exec(text)?.[1]
  if (charter) return charter
  return LEGACY_MARKER_RE.exec(text)?.[1] ?? null
}

function parseEntries(text: string): CharterEntry[] {
  const lines = text.split(/\r?\n/)
  const table = findTable(lines, INDEX_ANCHOR_HEADER)
  if (!table) return []
  const header = table.header
  const col = (name: string) => header.indexOf(name)
  const idCol = col("ID") >= 0 ? col("ID") : 0
  const nameCol = col("规则") >= 0 ? col("规则") : 1
  const semCol = col(INDEX_ANCHOR_HEADER)
  const ownerCol = col("归属")
  const sourceCol = col("单一事实源")
  return table.rows
    .filter((cells) => cells.some((cell) => cell !== ""))
    .map((cells) => ({
      id: cells[idCol] ?? "",
      name: cells[nameCol] ?? "",
      semantics: semCol >= 0 ? (cells[semCol] ?? "") : "",
      owner: ownerCol >= 0 ? (cells[ownerCol] ?? "") : "",
      source: sourceCol >= 0 ? (cells[sourceCol] ?? "") : "",
      cells,
    }))
}

function makeLayer(dir: string, legacy: boolean): CharterLayer {
  const indexFile = join(dir, "index.md")
  const text = existsSync(indexFile) ? readTextFile(indexFile) : ""
  return {
    dir,
    root: resolveCarrierRoot(dir, dirname(dirname(dir))),
    legacy,
    markerVersion: readMarkerVersion(text),
    entries: parseEntries(text),
  }
}

// 旧载体单文件（v1 conventions.md）只读层：以所在任务目录作为层目录读取原文，仅用于兼容期上下文展示
function makeSingleFileLayer(file: string): CharterLayer {
  const text = readTextFile(file)
  const dir = dirname(file)
  return {
    dir,
    root: resolveCarrierRoot(dir, dirname(dir)),
    legacy: true,
    markerVersion: readMarkerVersion(text),
    entries: parseEntries(text),
  }
}

// 兼容期旧载体候选：项目根旧默认 .tasks、新默认 .toolkit/task 与配置的 task.dir 下的 conventions 目录/单文件
function legacyCharterCarriers(cur: string): { dir: string | null; file: string | null } {
  const bases = new Set([join(cur, LEGACY_TASK_DIR), join(cur, DEFAULT_TASK_DIR)])
  // 只在带项目标志的目录读取 task.dir，避免无标志祖先触发项目根的递归扫描
  if (isProjectRoot(cur)) {
    try {
      bases.add(resolveTaskDirInfo(undefined, cur).dir)
    } catch {
      // 配置不可读时只用默认候选
    }
  }
  for (const base of bases) {
    const dir = join(base, LEGACY_CONVENTIONS_DIR)
    if (existsSync(join(dir, "index.md"))) return { dir, file: null }
  }
  for (const base of bases) {
    const file = join(base, LEGACY_CONVENTIONS_FILE)
    if (existsSync(file)) return { dir: null, file }
  }
  return { dir: null, file: null }
}

// 起点目录：目标是目录取自身，是文件取父目录；不存在时取父目录
function resolveStartDir(target: string): string {
  const abs = resolve(target)
  try {
    if (existsSync(abs)) {
      const real = realpathSync(abs)
      return statSync(real).isDirectory() ? real : dirname(real)
    }
  } catch {
    // 无法归一按父目录继续
  }
  const parent = dirname(abs)
  try {
    return existsSync(parent) ? realpathSync(parent) : parent
  } catch {
    return parent
  }
}

// 祖先链：外层到内层；到用户主目录（含）或文件系统根停止
export function resolveCharterLayers(target = process.cwd()): CharterLayer[] {
  const layers: CharterLayer[] = []
  let cur = resolveStartDir(target)
  const home = resolve(homedir())
  for (;;) {
    const newDir = join(cur, ".toolkit", "charter")
    if (existsSync(join(newDir, "index.md"))) {
      layers.push(makeLayer(newDir, false))
    } else {
      const legacy = legacyCharterCarriers(cur)
      if (legacy.dir) layers.push(makeLayer(legacy.dir, true))
      else if (legacy.file) layers.push(makeSingleFileLayer(legacy.file))
    }
    if (cur === home) break
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return layers.reverse()
}

function topicFilesForLayer(layer: CharterLayer, topic: string): string[] {
  const token = topic.replace(/\.md$/i, "")
  const files = new Set<string>()
  const direct = join(layer.dir, topic.endsWith(".md") ? topic : `${topic}.md`)
  if (existsSync(direct) && statSync(direct).isFile()) files.add(direct)
  for (const entry of layer.entries) {
    const hit = [entry.id, entry.name, entry.semantics, entry.source].some((field) => field.includes(token))
    if (!hit) continue
    for (const ref of parseSourceRefs(entry.source)) {
      const file = resolveSourceRef(ref, layer.dir, layer.root)
      if (file && statSync(file).isFile() && isInsideDir(file, layer.dir)) files.add(file)
    }
  }
  return [...files].sort()
}

function isInsideDir(file: string, dir: string): boolean {
  const rel = relative(resolve(dir), resolve(file))
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)
}

// 读取上下文：生效链 + 索引条目；指定 topic 时返回各层命中分册原文全文
export function charterContext(target = process.cwd(), topic?: string): CharterContextReport {
  const layers = resolveCharterLayers(target)
  const topics: CharterTopicContent[] = []
  if (topic && topic.trim()) {
    const needle = topic.trim()
    for (const layer of layers) {
      for (const file of topicFilesForLayer(layer, needle)) {
        topics.push({
          layer: layer.dir,
          file: relative(layer.dir, file).split(sep).join("/"),
          content: readTextFile(file),
        })
      }
    }
  }
  return { target: resolve(target), layers, topics }
}

export interface CharterInitReport {
  dir: string
  indexFile: string
  created: boolean
}

// 显式初始化：只允许指定明确目标目录；不默认作用于任意 cwd / 会话根
export function initCharter(targetDir: string): CharterInitReport {
  const abs = resolve(targetDir)
  const dir = join(abs, ".toolkit", "charter")
  const indexFile = join(dir, "index.md")
  const historyFile = join(dir, "history.md")
  if (!existsSync(abs)) throw new Error(`目标目录不存在：${abs}`)
  if (!statSync(abs).isDirectory()) throw new Error(`目标不是目录：${abs}`)
  // 先判后写：任一当前形态文件已存在即拒绝，避免半写覆盖
  const existing = [indexFile, historyFile].find((file) => existsSync(file))
  if (existing) throw new Error(`项目公约已存在：${existing}`)
  mkdirSync(dir, { recursive: true })
  writeFileSync(indexFile, renderIndexSkeleton(), "utf8")
  writeFileSync(historyFile, HISTORY_SKELETON, "utf8")
  return { dir, indexFile, created: true }
}

export interface CharterFormatChange {
  file: string
  lines: number
  // 分册条文重排时移动的标题原 1 基行号（仅分册顺序变动时出现）
  reordered?: number[]
}

export interface CharterFormatReport {
  status: "already-compact" | "needs-format" | "formatted"
  target: string
  files: number
  changedFiles: number
  changedLines: number
  changes: CharterFormatChange[]
  warnings: string[]
}

// 形态归一：索引、分册、演进记录与退休台账的表格行压成紧凑形态；分册条文按 ID 升序重排；--check 只读报出需修改项
export function formatCharter(
  target = process.cwd(),
  options: { dryRun?: boolean; check?: boolean } = {},
): CharterFormatReport {
  const layers = resolveCharterLayers(target)
  const changes: CharterFormatChange[] = []
  const warnings: string[] = []
  let files = 0
  let changedLines = 0
  const pending: Array<{ file: string; text: string }> = []
  for (const layer of layers) {
    for (const file of [join(layer.dir, "index.md"), join(layer.dir, "history.md"), join(layer.dir, "retired.md"), ...listTopicFiles(layer)]) {
      if (!existsSync(file) || !file.endsWith(".md")) continue
      files += 1
      const original = readTextFile(file)
      const eol = original.includes("\r\n") ? "\r\n" : "\n"
      const lines = original.split(/\r?\n/)
      const mask = buildOutsideFenceMask(lines)
      const compacted = lines.map((line, idx) => {
        if (!mask[idx] || !isTableRow(line)) return line
        return `| ${splitRow(line).join(" | ")} |`
      })
      let text = compacted.join(eol)
      const rel = relative(process.cwd(), file).split(sep).join("/")
      if (file === join(layer.dir, "index.md")) {
        // 索引表单元格归一：与表格紧凑共用同一轮写入；语义列缺全角冒号只告警不改写
        const normalized = normalizeIndexCells(text, layer.dir, layer.root, rel)
        text = normalized.content
        warnings.push(...normalized.warnings)
      }
      let movedTitles: number[] = []
      if (!["index.md", "history.md", "retired.md"].includes(relative(layer.dir, file))) {
        // 分册条文按 ID 数值升序重排：只搬整节，保留前言与代码块
        const sorted = sortVolumeSections(text)
        if (sorted.moved.length > 0) {
          text = sorted.content
          movedTitles = sorted.moved
        }
      }
      if (text !== original) {
        const before = original.split(/\r?\n/)
        const after = text.split(/\r?\n/)
        let count = 0
        for (let i = 0; i < Math.max(before.length, after.length); i += 1) {
          if ((before[i] ?? "") !== (after[i] ?? "")) count += 1
        }
        changes.push({ file: rel, lines: count, ...(movedTitles.length > 0 ? { reordered: movedTitles } : {}) })
        changedLines += count
        pending.push({ file, text })
      }
    }
    for (const entry of layer.entries) {
      for (const ref of findMissingSourceRefs(entry.source, layer.dir, layer.root)) {
        warnings.push(`${entry.id} 单一事实源不存在：${ref.target}`)
      }
    }
  }
  const status = changes.length === 0 ? "already-compact" : options.check || options.dryRun ? "needs-format" : "formatted"
  if (status === "formatted") {
    for (const item of pending) writeFileSync(item.file, item.text, "utf8")
  }
  return {
    status,
    target: resolve(target),
    files,
    changedFiles: changes.length,
    changedLines,
    changes,
    warnings,
  }
}

function listTopicFiles(layer: CharterLayer): string[] {
  if (!existsSync(layer.dir)) return []
  return readdirSync(layer.dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => join(layer.dir, entry.name))
    .filter((file) => !["index.md", "history.md", "retired.md"].includes(relative(layer.dir, file)))
}

export interface CharterStatusItem {
  level: "warn" | "info"
  scope: string
  message: string
}

export interface CharterStatusReport {
  initialized: boolean
  target: string
  layers: Array<{
    dir: string
    legacy: boolean
    markerVersion: string | null
    entries: number
    topics: string[]
  }>
  items: CharterStatusItem[]
  warnings: number
  summary: string
  pointer: CharterPointerInspectReport
}

function ancestors(start: string): string[] {
  const out: string[] = []
  let cur = resolve(start)
  const home = resolve(homedir())
  for (;;) {
    out.push(cur)
    if (cur === home) break
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return out
}

// 当前形态层的索引 / 形态 / 语义体检：与 task check 共用同一组判据，不另写规则
function layerStateItems(layer: CharterLayer): CharterStatusItem[] {
  // 非 legacy 层即当前 .toolkit/charter 载体；以结构标记判定，避免别名 / 大小写路径比较导致静默跳过
  if (layer.legacy) return []
  const state = readCarrier(layer.root)
  const items: CharterStatusItem[] = []
  if (state.form === "abnormal") {
    items.push({
      level: "warn",
      scope: "形态",
      message:
        state.markerVersion === CHARTER_MARKER_VERSION
          ? `项目公约形态异常：标为 v${CHARTER_MARKER_VERSION} 但缺 history.md 或索引表首列非 ID，请补齐或人工确认`
          : `项目公约形态异常（形态标记 ${state.markerVersion ?? "无"}、history.md 存在性与索引表首列不一致），请人工确认`,
    })
  } else if (state.form === "legacy") {
    items.push({
      level: "warn",
      scope: "形态",
      message: `项目公约缺少形态标记：首行补 v${CHARTER_MARKER_VERSION} 标记（<!-- toolkit-charter: v${CHARTER_MARKER_VERSION} -->），或人工确认后重新升级`,
    })
  }
  const findings = collectIndexFindings(state)
  items.push(...findings.integrity, ...findings.advisory)
  for (const item of findSemanticOverLimit(state)) {
    items.push({
      level: "warn",
      scope: "索引",
      message: `条目 ${item.id} 的「当前语义」${item.length} 字符（上限 ${SEMANTIC_MAX_CHARS}）：改写为「何时适用 + 一句话要求」，细节移入归属分册（改写措辞须人工核对）；属语义变更时在 history.md 追加一行`,
    })
  }
  for (const defect of detectShapeDefects(state)) {
    const file = relative(process.cwd(), defect.file).split(sep).join("/")
    items.push({
      level: "warn",
      scope: "形态",
      message: defect.line === undefined ? `${file}：${defect.message}` : `${file}:${defect.line}：${defect.message}`,
    })
  }
  return items
}

// 只读体检：公约层、索引与形态、旧载体残留、旧入口壳与 AGENTS 指针块、gitignore 覆盖
export function charterStatus(target = process.cwd()): CharterStatusReport {
  const layers = resolveCharterLayers(target)
  const items: CharterStatusItem[] = []
  const dirs = new Set<string>()
  for (const layer of layers) {
    if (layer.legacy) {
      items.push({
        level: "warn",
        scope: "迁移",
        message: `发现旧版公约载体 ${layer.dir}：运行 toolkit charter upgrade 迁移到 .toolkit/charter/（旧载体只读兼容将在 ${LEGACY_TASK_REMOVE_RELEASE} 移除）`,
      })
    }
    items.push(...layerStateItems(layer))
    dirs.add(layer.root)
  }
  for (const dir of ancestors(resolveStartDir(target))) {
    const charterDir = join(dir, CHARTER_DIR)
    if (existsSync(charterDir) && !existsSync(join(charterDir, "index.md"))) {
      items.push({
        level: "warn",
        scope: "形态",
        message: `${relative(process.cwd(), charterDir).split(sep).join("/") || CHARTER_DIR} 缺 index.md（唯一入口与唯一权威），请补齐`,
      })
    }
    for (const rel of PROJECT_SKILL_DIRS) {
      const shell = join(dir, rel, LEGACY_SHELL_NAME, "SKILL.md")
      if (existsSync(shell)) {
        items.push({ level: "warn", scope: "旧入口壳", message: `残留旧入口壳 ${relative(process.cwd(), shell).split(sep).join("/")}：可运行 toolkit charter upgrade 清理` })
      }
    }
    const agents = join(dir, "AGENTS.md")
    if (existsSync(agents) && readTextFile(agents).includes(AGENTS_POINTER_START)) {
      items.push({ level: "warn", scope: "旧入口壳", message: `AGENTS.md 残留旧入口指针块：${relative(process.cwd(), agents).split(sep).join("/")}` })
    }
    const gitignore = join(dir, ".gitignore")
    if (existsSync(gitignore) && dirs.has(dir)) {
      const lines = readTextFile(gitignore).split(/\r?\n/).map((line) => line.trim())
      if (lines.some((line) => [".toolkit", ".toolkit/", ".toolkit/charter", ".toolkit/charter/"].includes(line))) {
        items.push({ level: "warn", scope: "忽略规则", message: `${relative(process.cwd(), gitignore).split(sep).join("/") || ".gitignore"} 覆盖了公约目录 .toolkit/charter/，团队将看不到公约` })
      }
    }
  }
  const pointer = inspectCharterPointers(target)
  for (const item of pointer.drift) {
    items.push({
      level: "warn",
      scope: "项目公约",
      message: `项目公约指针漂移：${item.path || item.agent}（${item.message ?? item.status}）；运行 toolkit charter sync --agent ${item.agent} 修复`,
    })
  }
  const warnings = items.filter((item) => item.level === "warn").length
  const views = layers.map((layer) => ({
    dir: layer.dir,
    legacy: layer.legacy,
    markerVersion: layer.markerVersion,
    entries: layer.entries.length,
    topics: listTopicFiles(layer).map((file) => relative(layer.dir, file).split(sep).join("/")),
  }))
  const summary =
    layers.length === 0
      ? warnings === 0
        ? "未找到项目公约"
        : `项目公约 ${warnings} 项待处理`
      : `项目公约 ${layers.length} 层，共 ${views.reduce((sum, view) => sum + view.entries, 0)} 条，${warnings === 0 ? "无待处理项" : `${warnings} 项待处理`}`
  return { initialized: layers.length > 0, target: resolve(target), layers: views, items, warnings, summary, pointer }
}

export interface CharterUpgradeReport {
  status: "none" | "migrated" | "would-migrate"
  taskDir: string
  legacyDir: string | null
  legacyFile: string | null
  targetDir: string
  actions: string[]
  cleaned: string[]
}

function stripAgentsPointer(text: string): string {
  const start = text.indexOf(AGENTS_POINTER_START)
  const end = text.indexOf(AGENTS_POINTER_END)
  if (start < 0 || end < 0 || end < start) return text
  const before = text.slice(0, start).replace(/\n+$/, "")
  const after = text.slice(end + AGENTS_POINTER_END.length).replace(/^\n+/, "")
  return [before, after].filter(Boolean).join("\n\n") + (before || after ? "\n" : "")
}

// 迁移旧载体：支持 v1 单文件、v2/v3 目录与自定义 task.dir；只改路径与标记，保留条目原文
// 兼容期默认查找旧任务区（.tasks）与新默认任务区下的旧载体，避免任务区默认切换后无参迁移找不到旧载体
export function upgradeCharter(options: { dir?: string; dryRun?: boolean; check?: boolean; cwd?: string } = {}): CharterUpgradeReport {
  const cwd = options.cwd ?? process.cwd()
  const info = resolveTaskDirInfo(options.dir, cwd)
  const primaryTaskDir = resolveTaskPath(options.dir, cwd)
  const candidates = [primaryTaskDir]
  if (options.dir === undefined && !info.configured) {
    const legacyTasks = join(info.projectRoot, LEGACY_TASK_DIR)
    if (resolve(legacyTasks) !== resolve(primaryTaskDir)) candidates.push(legacyTasks)
  }
  let taskDir = primaryTaskDir
  let legacyDirPath = join(taskDir, LEGACY_CONVENTIONS_DIR)
  let legacyFilePath = join(taskDir, LEGACY_CONVENTIONS_FILE)
  let hasLegacyDir = existsSync(join(legacyDirPath, "index.md"))
  let hasLegacyFile = !hasLegacyDir && existsSync(legacyFilePath)
  for (const candidate of candidates) {
    const dirPath = join(candidate, LEGACY_CONVENTIONS_DIR)
    const filePath = join(candidate, LEGACY_CONVENTIONS_FILE)
    const dirHit = existsSync(join(dirPath, "index.md"))
    const fileHit = !dirHit && existsSync(filePath)
    if (!dirHit && !fileHit) continue
    taskDir = candidate
    legacyDirPath = dirPath
    legacyFilePath = filePath
    hasLegacyDir = dirHit
    hasLegacyFile = fileHit
    break
  }
  const root = resolveCarrierRoot(taskDir, cwd)
  const targetDir = join(root, CHARTER_DIR)
  const report: CharterUpgradeReport = {
    status: "none",
    taskDir,
    legacyDir: hasLegacyDir ? legacyDirPath : null,
    legacyFile: hasLegacyFile ? legacyFilePath : null,
    targetDir,
    actions: [],
    cleaned: [],
  }
  if (!hasLegacyDir && !hasLegacyFile) return report
  if (existsSync(join(targetDir, "index.md"))) {
    throw new Error(`目标已存在项目公约 ${join(targetDir, "index.md")}，拒绝自动合并；请人工确认`)
  }
  const readOnly = Boolean(options.check || options.dryRun)
  const actions: string[] = []
  const transformed = new Map<string, string>()
  if (hasLegacyDir) {
    for (const entry of readdirSync(legacyDirPath, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue
      const content = readTextFile(join(legacyDirPath, entry.name))
      if (entry.name === "index.md") {
        const replaced = LEGACY_MARKER_RE.test(content)
          ? content.replace(LEGACY_MARKER_RE, CHARTER_MARKER)
          : `${CHARTER_MARKER}\n\n${content.replace(/^\uFEFF/, "")}`
        transformed.set("index.md", replaced)
        actions.push(`迁移 index.md（标记 ${CHARTER_MARKER_VERSION}）`)
      } else {
        transformed.set(entry.name, content)
        actions.push(`迁移 ${entry.name}`)
      }
    }
  } else if (hasLegacyFile) {
    const content = readTextFile(legacyFilePath)
    const replaced = LEGACY_MARKER_RE.test(content)
      ? content.replace(LEGACY_MARKER_RE, CHARTER_MARKER)
      : `${CHARTER_MARKER}\n\n${content.replace(/^\uFEFF/, "")}`
    transformed.set("index.md", replaced)
    actions.push("把 v1 单文件迁移为 index.md")
  }
  const cleanTargets: string[] = []
  for (const rel of PROJECT_SKILL_DIRS) {
    const shellDir = join(root, rel, LEGACY_SHELL_NAME)
    if (existsSync(shellDir)) cleanTargets.push(shellDir)
  }
  const agentsFile = join(root, "AGENTS.md")
  if (existsSync(agentsFile) && readTextFile(agentsFile).includes(AGENTS_POINTER_START)) cleanTargets.push(agentsFile)
  if (hasLegacyDir) cleanTargets.push(legacyDirPath)
  if (hasLegacyFile) cleanTargets.push(legacyFilePath)
  report.actions = actions
  report.cleaned = cleanTargets.map((item) => relative(root, item).split(sep).join("/"))
  if (readOnly) {
    report.status = "would-migrate"
    return report
  }
  mkdirSync(targetDir, { recursive: true })
  for (const [name, content] of transformed) writeFileSync(join(targetDir, name), content, "utf8")
  if (hasLegacyDir) safeRemoveArtifact(legacyDirPath, taskDir, "删除旧公约目录")
  if (hasLegacyFile) safeRemoveArtifact(legacyFilePath, taskDir, "删除旧公约文件")
  for (const rel of PROJECT_SKILL_DIRS) {
    const shellDir = join(root, rel, LEGACY_SHELL_NAME)
    if (existsSync(shellDir)) safeRemoveArtifact(shellDir, root, "清理旧入口壳")
  }
  if (existsSync(agentsFile)) {
    const text = readTextFile(agentsFile)
    if (text.includes(AGENTS_POINTER_START)) writeFileSync(agentsFile, stripAgentsPointer(text), "utf8")
  }
  report.status = "migrated"
  return report
}

// 供测试与调用方判断路径是否在目录内
export function isCharterDirIgnored(root: string): boolean {
  const file = join(root, ".gitignore")
  if (!existsSync(file)) return false
  const lines = readTextFile(file).split(/\r?\n/).map((line) => line.trim())
  return lines.some((line) => [".toolkit", ".toolkit/", ".toolkit/charter", ".toolkit/charter/"].includes(line))
}

// 保留导出：避免 unused 警告，供调用方判断目录存在
export function charterIndexExists(dir: string): boolean {
  try {
    return lstatSync(join(dir, "index.md")).isFile()
  } catch {
    return false
  }
}
