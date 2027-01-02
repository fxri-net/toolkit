// 概念配套工具：只读检查与写动作的统一注册表。
// 工具随 dist 分发，技能只保留口径；概念 id 与 action 都作为参数，避免一级命令随概念膨胀。
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { extname, isAbsolute, join, relative, sep } from "node:path"
import { findGitRoot } from "../scope/paths"
import { resolveTaskDirInfo } from "../task/paths"
import { parseStatusZ } from "../task/unregistered"

export interface ConceptToolOptions {
  cwd?: string
  range?: string
  write?: boolean
}

export interface ConceptToolIssue {
  commit: string
  path: string
  message: string
}

// 历史整理工作区预检：分类未提交改动，给出定向 stash / 还原命令
export interface ConceptPreflightResult {
  status: "clean" | "active-only" | "blocked"
  taskDir: string
  taskDirInRepo: boolean
  activeTaskFiles: string[]
  otherChanges: string[]
  commands: string[]
  message: string
}

export interface ConceptToolResult {
  id: string
  action: string
  readOnly: boolean
  range: string
  commits: number
  files: number
  // 按扩展名统计的已检查 / 已跳过文件数：跳过项必须显式列出，不能静默放过
  checked: Record<string, number>
  skipped: Record<string, number>
  issues: ConceptToolIssue[]
  // 仅 preflight 动作返回：工作区分类与建议命令
  preflight?: ConceptPreflightResult
  // 非语法类动作的自带摘要行；存在时替代「已检查 / 已跳过 / 语法层」提示
  summary?: string[]
}

export interface ConceptToolAction {
  description: string
  readOnly: boolean
  run: (options: ConceptToolOptions) => ConceptToolResult
}

export interface ConceptTool {
  description: string
  actions: Record<string, ConceptToolAction>
}

interface TsDiagnostic {
  messageText: unknown
}

interface TsModule {
  ScriptTarget: { Latest: number }
  ScriptKind: { TS: number; TSX: number; JS: number }
  createSourceFile: (name: string, text: string, target: number, parents: boolean, kind: number) => { parseDiagnostics: TsDiagnostic[] }
  flattenDiagnosticMessageText: (text: unknown, newLine: string) => string
  parseConfigFileTextToJson: (name: string, text: string) => { error?: TsDiagnostic }
}

// 读取项目内 typescript：存在则做完整语法解析，缺失时降级为结构平衡检查
function loadTypeScript(cwd: string): TsModule | null {
  try {
    const require = createRequire(join(cwd, "package.json"))
    return require("typescript") as TsModule
  } catch {
    return null
  }
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] })
}

// 范围归一：默认 origin/main..HEAD；两端都必须是可解析的提交
function resolveRange(cwd: string, range?: string): { range: string; commits: string[] } {
  const value = (range ?? "").trim() || "origin/main..HEAD"
  const parts = value.split("..")
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error(`--range 须为 <基线>..<终点>（实际：${value}）`)
  for (const rev of parts) {
    try {
      git(cwd, "rev-parse", "--verify", `${rev}^{commit}`)
    } catch {
      throw new Error(`范围端点不可解析：${rev}；默认范围需要 origin/main，请改用 --range <基线>..HEAD`)
    }
  }
  const commits = git(cwd, "rev-list", "--reverse", value).split("\n").filter(Boolean)
  return { range: value, commits }
}

// JSONC 兜底：去掉行 / 块注释与尾逗号后再按 JSON 解析
function parseJsonc(text: string): unknown {
  let result = ""
  let i = 0
  let inLine = false
  let inBlock = false
  let quote = ""
  while (i < text.length) {
    const char = text[i] ?? ""
    const next = text[i + 1] ?? ""
    if (inLine) {
      if (char === "\n") { inLine = false; result += char }
      i += 1
      continue
    }
    if (inBlock) {
      if (char === "*" && next === "/") { inBlock = false; i += 2; continue }
      i += 1
      continue
    }
    if (quote) {
      result += char
      if (char === "\\") { result += next; i += 2; continue }
      if (char === quote) quote = ""
      i += 1
      continue
    }
    if (char === '"') { quote = char; result += char; i += 1; continue }
    if (char === "/" && next === "/") { inLine = true; i += 2; continue }
    if (char === "/" && next === "*") { inBlock = true; i += 2; continue }
    result += char
    i += 1
  }
  return JSON.parse(result.replace(/,\s*([}\]])/g, "$1"))
}

// 无 typescript 时的结构平衡检查：字符串与注释内不计数
function balanceProblem(text: string): string {
  const pairs: Record<string, string> = { "}": "{", "]": "[", ")": "(" }
  const stack: string[] = []
  let quote = ""
  let line = false
  let block = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] ?? ""
    const next = text[i + 1] ?? ""
    if (line) { if (char === "\n") line = false; continue }
    if (block) { if (char === "*" && next === "/") { block = false; i += 1 } continue }
    if (quote) {
      if (char === "\\") { i += 1; continue }
      if (char === quote) quote = ""
      continue
    }
    if (char === '"' || char === "'" || char === "`") { quote = char; continue }
    if (char === "/" && next === "/") { line = true; i += 1; continue }
    if (char === "/" && next === "*") { block = true; i += 1; continue }
    if (char === "{" || char === "[" || char === "(") stack.push(char)
    else if (pairs[char]) {
      if (stack.pop() !== pairs[char]) return `括号不匹配：多余的 ${char}`
    }
  }
  if (quote) return "字符串未闭合"
  if (block) return "块注释未闭合"
  if (stack.length) return `括号未闭合：缺少 ${stack.map((item) => ({ "{": "}", "[": "]", "(": ")" })[item]).join("") }`
  return ""
}

// 检查面：这些扩展名会做语法层解析，其余扩展名计入「已跳过」
const CHECKED_EXTS = new Set([".json", ".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs", ".vue", ".svelte"])

// 用 Node 语法检查一段代码：脚本块按 ESM 处理，普通 .js 保持原扩展名语义
function checkNodeSyntax(code: string, ext: string): string {
  const dir = mkdtempSync(join(tmpdir(), "fxri-concept-check-"))
  const file = join(dir, `check${ext}`)
  try {
    writeFileSync(file, code, "utf8")
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" })
    return ""
  } catch (error) {
    const stderr = String((error as { stderr?: Buffer }).stderr ?? "")
    return stderr.split("\n").find((line) => line.trim())?.trim() ?? "JS 语法检查失败"
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// 从 Vue / Svelte 单文件组件中提取 script 块；未闭合的 script 单独报错
function scriptBlocks(text: string): { code: string; lang: string }[] | string {
  const blocks: { code: string; lang: string }[] = []
  const pattern = /<script\b([^>]*)>([\s\S]*?)(<\/script>|$)/gi
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    if (!match[3]) return "script 块未闭合"
    const lang = /lang\s*=\s*["']([^"']+)["']/i.exec(match[1] ?? "")?.[1]?.toLowerCase() ?? "js"
    blocks.push({ code: match[2] ?? "", lang })
  }
  return blocks
}

// 单文件检查：JSON / JSONC / TS / JS / Vue / Svelte；缓存按 blob + 扩展名去重
function checkFile(cwd: string, path: string, text: string, ts: TsModule | null): string {
  const ext = extname(path).toLowerCase()
  if (ext === ".json") {
    // 全部 .json 先严格解析，失败再按 JSONC 兜底；tsconfig 等带注释配置同样适用
    try {
      JSON.parse(text)
      return ""
    } catch (strictError) {
      if (ts && /tsconfig[^/]*\.json$/i.test(path)) {
        const parsed = ts.parseConfigFileTextToJson(path, text)
        return parsed.error ? ts.flattenDiagnosticMessageText(parsed.error.messageText, " ") : ""
      }
      try {
        parseJsonc(text)
        return ""
      } catch {
        return (strictError as Error).message
      }
    }
  }
  if (ext === ".ts" || ext === ".tsx" || ext === ".mts" || ext === ".cts") {
    if (ts) {
      const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ext === ".tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      return source.parseDiagnostics.length
        ? `TS 语法错误：${ts.flattenDiagnosticMessageText(source.parseDiagnostics[0]!.messageText, " ")}`
        : ""
    }
    return balanceProblem(text)
  }
  // .mjs 固定为 ESM，用已加载的 TypeScript 解析即可完成语法层校验，避免每个文件一次 Node 子进程
  if (ext === ".mjs" && ts) {
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
    return source.parseDiagnostics.length
      ? `JS 语法错误：${ts.flattenDiagnosticMessageText(source.parseDiagnostics[0]!.messageText, " ")}`
      : ""
  }
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return checkNodeSyntax(text, ext)
  if (ext === ".vue" || ext === ".svelte") {
    const blocks = scriptBlocks(text)
    if (typeof blocks === "string") return blocks
    for (const block of blocks) {
      if (block.lang === "ts" || block.lang === "tsx") {
        if (ts) {
          const source = ts.createSourceFile(path, block.code, ts.ScriptTarget.Latest, true, block.lang === "tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
          if (source.parseDiagnostics.length) {
            return `TS 语法错误：${ts.flattenDiagnosticMessageText(source.parseDiagnostics[0]!.messageText, " ")}`
          }
        } else {
          const problem = balanceProblem(block.code)
          if (problem) return problem
        }
        continue
      }
      if (block.lang === "js" || block.lang === "javascript") {
        const problem = checkNodeSyntax(block.code, ".mjs")
        if (problem) return problem
        continue
      }
      return `不支持的 script lang：${block.lang}（请用项目自己的 lint / 类型检查）`
    }
    return ""
  }
  return ""
}

// 按扩展名累加计数：无扩展名统一记为「(无扩展名)」
function countByExt(counts: Record<string, number>, path: string): void {
  const ext = extname(path).toLowerCase() || "(无扩展名)"
  counts[ext] = (counts[ext] ?? 0) + 1
}

// 单提交整树条目：用于首个提交与合并提交（合并提交相对单父 diff 覆盖不到另一父独有的内容）
function treeEntries(cwd: string, commit: string): Array<{ path: string; blob: string }> {
  return git(cwd, "ls-tree", "-r", "-z", commit)
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const [meta = "", path = ""] = entry.split("\t")
      return { path, blob: meta.split(/\s+/)[2] ?? "" }
    })
    .filter((item) => item.blob !== "")
}

// 非合并提交相对父提交的新增 / 修改文件：只取新 blob，删除项忽略
function changedEntries(cwd: string, commit: string): Array<{ path: string; blob: string }> {
  const raw = git(cwd, "diff-tree", "-r", "-z", "--no-commit-id", "--raw", "--no-renames", commit)
  const parts = raw.split("\0").filter(Boolean)
  const entries: Array<{ path: string; blob: string }> = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const fields = (parts[i] ?? "").replace(/^:/, "").split(" ")
    const newBlob = fields[3] ?? ""
    const path = parts[i + 1] ?? ""
    if (path && newBlob && !/^0+$/.test(newBlob)) entries.push({ path, blob: newBlob })
  }
  return entries
}

// 历史完整性检查：首个提交与合并提交读整树，其余读相对父提交的变更；
// 计数按文件路径去重，解析按文件内容（blob + 扩展名）去重，同一内容只报一次
function runHistoryCheck(options: ConceptToolOptions): ConceptToolResult {
  const cwd = options.cwd ?? process.cwd()
  const ts = loadTypeScript(cwd)
  const { range, commits } = resolveRange(cwd, options.range)
  const issues: ConceptToolIssue[] = []
  const checked: Record<string, number> = {}
  const skipped: Record<string, number> = {}
  const seenPaths = new Set<string>()
  const occurrences: Array<{ commit: string; path: string; blob: string; ext: string }> = []
  const seenContents = new Set<string>()
  const uniqueBlobs = new Set<string>()

  // 父提交数：判断哪些提交是合并提交（合并提交退回整树列举，避免漏掉另一父独有的文件）
  const parentCounts = new Map<string, number>()
  if (commits.length > 0) {
    for (const line of git(cwd, "rev-list", "--parents", "--reverse", range).split("\n").filter(Boolean)) {
      const [hash = "", ...parents] = line.split(" ")
      if (hash) parentCounts.set(hash, parents.length)
    }
  }

  for (let index = 0; index < commits.length; index += 1) {
    const commit = commits[index] ?? ""
    const full = index === 0 || (parentCounts.get(commit) ?? 0) > 1
    const entries = full ? treeEntries(cwd, commit) : changedEntries(cwd, commit)
    for (const { path, blob } of entries) {
      const ext = extname(path).toLowerCase()
      if (!CHECKED_EXTS.has(ext)) {
        if (seenPaths.has(path)) continue
        seenPaths.add(path)
        countByExt(skipped, path)
        continue
      }
      if (!seenPaths.has(path)) {
        seenPaths.add(path)
        countByExt(checked, path)
      }
      const contentKey = `${blob}:${ext}`
      if (seenContents.has(contentKey)) continue
      seenContents.add(contentKey)
      uniqueBlobs.add(blob)
      occurrences.push({ commit, path, blob, ext })
    }
  }

  // 一次性批量读取去重 blob，避免每个文件一次 git 子进程；无法批量解析时回退逐个读取
  const contents = new Map<string, string>()
  if (uniqueBlobs.size > 0) {
    const result = spawnSync("git", ["cat-file", "--batch"], {
      cwd,
      input: `${[...uniqueBlobs].join("\n")}\n`,
      maxBuffer: 512 * 1024 * 1024,
    })
    if (result.status === 0 && result.stdout) {
      const output = Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout)
      let cursor = 0
      while (cursor < output.length) {
        const lineEnd = output.indexOf(10, cursor)
        if (lineEnd < 0) break
        const header = output.toString("utf8", cursor, lineEnd)
        const parts = header.split(" ")
        const oid = parts[0]
        const size = Number(parts[2])
        if (!oid || !Number.isFinite(size)) {
          cursor = lineEnd + 1
          continue
        }
        const start = lineEnd + 1
        const end = start + size
        contents.set(oid, output.toString("utf8", start, end))
        cursor = end + 1
      }
    }
  }

  for (const occurrence of occurrences) {
    const text = contents.get(occurrence.blob) ?? git(cwd, "cat-file", "-p", occurrence.blob)
    const message = checkFile(cwd, occurrence.path, text, ts)
    if (message) issues.push({ commit: occurrence.commit.slice(0, 8), path: occurrence.path, message })
  }
  return { id: "history-compaction", action: "check", readOnly: true, range, commits: commits.length, files: seenPaths.size, checked, skipped, issues }
}

// 历史整理工作区预检：分类 active 任务档与其他未提交改动，给出定向 stash / 还原命令
function runHistoryPreflight(options: ConceptToolOptions): ConceptToolResult {
  const cwd = options.cwd ?? process.cwd()
  const base: ConceptToolResult = {
    id: "history-compaction",
    action: "preflight",
    readOnly: true,
    range: "",
    commits: 0,
    files: 0,
    checked: {},
    skipped: {},
    issues: [],
  }
  const taskDirInfo = resolveTaskDirInfo(undefined, cwd)
  const taskDirAbs = taskDirInfo.dir
  const gitRoot = findGitRoot(cwd)
  // 输出相对路径：仓库内相对 git 根，仓库外相对项目根，避免 JSON 暴露本机绝对路径
  const taskDir = (gitRoot ? relative(gitRoot, taskDirAbs) : relative(taskDirInfo.projectRoot, taskDirAbs)).split(sep).join("/") || "."
  if (!gitRoot) {
    return {
      ...base,
      preflight: {
        status: "clean",
        taskDir,
        taskDirInRepo: false,
        activeTaskFiles: [],
        otherChanges: [],
        commands: [],
        message: "非 git 仓库：无需处理工作区",
      },
    }
  }
  const taskDirRel = relative(gitRoot, taskDirAbs).split(sep).join("/")
  const taskDirInRepo = taskDirRel !== "" && !taskDirRel.startsWith("..") && !isAbsolute(taskDirRel)
  const activePrefix = taskDirInRepo ? `${taskDirRel}/active/` : ""
  const status = spawnSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], { cwd: gitRoot, encoding: "utf8" })
  if (status.status !== 0) {
    const detail = (status.stderr ?? "").trim() || "git status 失败"
    return {
      ...base,
      issues: [{ commit: "working-tree", path: ".", message: `无法读取 git 状态：${detail}` }],
      preflight: {
        status: "blocked",
        taskDir,
        taskDirInRepo,
        activeTaskFiles: [],
        otherChanges: [],
        commands: [],
        message: `无法读取 git 状态：${detail}`,
      },
    }
  }
  const changed = parseStatusZ(status.stdout ?? "")
  const activeTaskFiles = activePrefix ? changed.filter((path) => path.startsWith(activePrefix)) : []
  const otherChanges = changed.filter((path) => !activePrefix || !path.startsWith(activePrefix))
  if (otherChanges.length > 0) {
    return {
      ...base,
      issues: otherChanges.map((path) => ({
        commit: "working-tree",
        path,
        message: "未提交改动需先提交或单独处理，不能与 active 任务档一起 stash",
      })),
      preflight: {
        status: "blocked",
        taskDir,
        taskDirInRepo,
        activeTaskFiles,
        otherChanges,
        commands: [],
        message: `工作区有 ${otherChanges.length} 项非 active 任务档的未提交改动，需先提交或单独处理`,
      },
    }
  }
  if (activeTaskFiles.length > 0) {
    const activeDir = activePrefix.replace(/\/$/, "")
    return {
      ...base,
      preflight: {
        status: "active-only",
        taskDir,
        taskDirInRepo,
        activeTaskFiles,
        otherChanges: [],
        commands: [`git stash push -u -m "toolkit-active-tasks" -- "${activeDir}"`, "git stash pop"],
        message: `仅 active 任务档未入库（${activeTaskFiles.length} 项）：在仓库根先定向 stash，整理后 pop 还原`,
      },
    }
  }
  return {
    ...base,
    preflight: {
      status: "clean",
      taskDir,
      taskDirInRepo,
      activeTaskFiles: [],
      otherChanges: [],
      commands: [],
      message: "工作区干净，可整理历史",
    },
  }
}

// 归档块登记：块标题 → 登记的路径项（- 文件： / - 文档触达： 两行）
interface ArchiveBlock {
  title: string
  file: string
  declared: string[]
}

// 路径归一：旧任务区路径映射到当前目录，去引号与首尾斜杠
function normArchivePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/^"|"$/g, "")
    .replace(/^\.\//, "")
    .replace(/^\.tasks\/conventions\//, ".toolkit/charter/")
    .replace(/^\.tasks\/archive\//, ".toolkit/task/archive/")
    .replace(/^\.tasks\/active\//, ".toolkit/task/active/")
    .replace(/^\.tasks\//, ".toolkit/task/")
}

// 登记核对不看的路径：任务区自身与变更集目录各有专门登记；更新日志与镜像属发布惰性面（由发版提交产出），
// 归档误登时直接改写该块登记行（终态写实），不写修订记录
function isRegistryNoise(path: string, taskDirRel: string): boolean {
  if (taskDirRel && (path === taskDirRel || path.startsWith(`${taskDirRel}/`))) return true
  if (path.startsWith(".tasks/")) return true
  return path.startsWith(".changeset/") || path === "CHANGELOG.md" || path.startsWith("docs/changelog")
}

// 读取任务区归档目录下全部块：按「## YYYYMMDD-」切块，块内只取登记行
function archiveBlocksOf(cwd: string): { taskDir: string; blocks: Map<string, ArchiveBlock> } {
  const info = resolveTaskDirInfo(undefined, cwd)
  const archiveDir = join(info.dir, "archive")
  const blocks = new Map<string, ArchiveBlock>()
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walk(full)
      else if (entry.endsWith(".md")) readBlockFile(full, info.dir, blocks)
    }
  }
  if (existsDir(archiveDir)) walk(archiveDir)
  return { taskDir: info.dir, blocks }
}

function existsDir(dir: string): boolean {
  try {
    return statSync(dir).isDirectory()
  } catch {
    return false
  }
}

function readBlockFile(file: string, taskDir: string, blocks: Map<string, ArchiveBlock>): void {
  const text = readFileSync(file, "utf8").replace(/\r?\n/g, "\n")
  for (const part of text.split(/\n(?=## \d{8}-)/)) {
    if (!part.startsWith("## ")) continue
    const [head = "", ...rest] = part.slice(3).split("\n")
    const title = head.trim()
    if (!/^\d{8}-/.test(title)) continue
    const declared: string[] = []
    for (const line of rest.filter((item) => item.startsWith("- 文件：") || item.startsWith("- 文档触达："))) {
      const body = line.replace(/^-\s*[^：]+：/, "").trim()
      const ticks = [...body.matchAll(/`([^`]+)`/g)].map((match) => match[1]!.trim())
      const tokens = ticks.length > 0 ? ticks : body.split(/[、,，\s]+/).filter(Boolean)
      declared.push(...tokens.map(normArchivePath))
    }
    blocks.set(title, { title, file: relative(taskDir, file).split(sep).join("/"), declared })
  }
}

// 范围内提交的正文与改动文件：一次 git log 批量取，避免每提交两次 git show
function commitRecords(cwd: string, range: string): Array<{ commit: string; parents: string[]; body: string; changed: string[] }> {
  const out = git(cwd, "log", "--reverse", "--format=%x1e%H%x1f%P%x1f%B%x1f", "--name-only", range)
  const records: Array<{ commit: string; parents: string[]; body: string; changed: string[] }> = []
  for (const chunk of out.split("\x1e")) {
    if (!chunk.trim()) continue
    const [hash = "", parentLine = "", body = "", rest = ""] = chunk.split("\x1f")
    const commit = hash.trim()
    if (!commit) continue
    records.push({
      commit,
      parents: parentLine.trim() ? parentLine.trim().split(/\s+/) : [],
      body,
      changed: rest
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    })
  }
  return records
}

// 归档登记核对：逐提交把「Task 尾注指向的归档块登记」与该提交实际改动比对
// 面向本次整理范围（终态提交集）；对历史全量跑会报出旧口径差异，不作历史治理判定
function runHistoryArchiveFiles(options: ConceptToolOptions): ConceptToolResult {
  const cwd = options.cwd ?? process.cwd()
  const { range, commits } = resolveRange(cwd, options.range)
  const records = commitRecords(cwd, range)
  const gitRoot = findGitRoot(cwd)
  const { taskDir, blocks } = archiveBlocksOf(cwd)
  const taskDirRel = gitRoot ? relative(gitRoot, taskDir).split(sep).join("/") : ""
  const issues: ConceptToolIssue[] = []
  let compared = 0
  let noTrailer = 0
  let noBlock = 0
  let invalid = 0
  const seenChanged = new Set<string>()
  for (const record of records) {
    const { commit, body, parents } = record
    let keys = [...body.matchAll(/^Task: (.+)$/gm)].map((match) => match[1]!.trim())
    // 无 Task 尾注时按「本提交新增的归档块标题」反查：早期提交没有尾注，不反查就会整块漏检
    if (keys.length === 0 && taskDirRel) {
      const added = git(cwd, "show", "--format=", "--unified=0", commit, "--", `${taskDirRel}/archive`)
      keys = [...added.matchAll(/^\+\s*## (\d{8}-.+)$/gm)].map((match) => match[1]!.trim())
    }
    if (keys.length === 0) {
      noTrailer += 1
      continue
    }
    // 合并提交在 --name-only 下不出文件列表，退回逐提交取改动（个别场景）
    const rawChanged =
      parents.length > 1
        ? git(cwd, "show", "--name-only", "--format=", commit).split("\n")
        : record.changed
    const changed = rawChanged.map((line) => normArchivePath(line.trim())).filter((path) => path && !isRegistryNoise(path, taskDirRel))
    const changedSet = new Set(changed)
    for (const path of changed) seenChanged.add(path)
    for (const key of keys) {
      const block = blocks.get(key)
      if (!block) {
        noBlock += 1
        continue
      }
      compared += 1
      const declared: string[] = []
      for (const token of block.declared) {
        // 任务区、变更集与更新日志镜像不参与核对：登记它们不算偏差，也不要求登记
        if (isRegistryNoise(token, taskDirRel)) continue
        // 登记项须是路径（带目录分隔或扩展名）；说明文字混入按登记不规范报出
        if (!/[./]/.test(token)) {
          invalid += 1
          issues.push({ commit: commit.slice(0, 8), path: token, message: `归档「${key}」的登记项不是路径` })
          continue
        }
        declared.push(token)
      }
      const coveredByChanged = (item: string): boolean => (item.endsWith("/") ? changed.some((file) => file.startsWith(item)) : changedSet.has(item))
      const coveredByDeclared = (file: string): boolean => declared.some((item) => (item.endsWith("/") ? file.startsWith(item) : item === file))
      for (const item of declared) {
        if (!coveredByChanged(item)) issues.push({ commit: commit.slice(0, 8), path: item, message: `归档「${key}」登记了但该提交未改动` })
      }
      for (const file of changed) {
        if (!coveredByDeclared(file)) issues.push({ commit: commit.slice(0, 8), path: file, message: `提交改动了但归档「${key}」未登记` })
      }
    }
  }
  return {
    id: "history-compaction",
    action: "files",
    readOnly: true,
    range,
    commits: commits.length,
    files: seenChanged.size,
    checked: {},
    skipped: {},
    issues,
    summary: [
      `核对归档块 ${compared} 个；跳过：无 Task 尾注的提交 ${noTrailer} 个、尾注无对应归档块 ${noBlock} 个；登记项不是路径 ${invalid} 处`,
      "只核对本次整理范围；历史全量差异属旧口径，不在此判定",
    ],
  }
}

export const CONCEPT_TOOLS: Record<string, ConceptTool> = {
  "history-compaction": {
    description: "提交历史整理：检查每个提交的文件是否仍可解析、预检工作区阻塞，并核对归档登记与终态提交一致",
    actions: {
      check: {
        description: "逐提交解析 JSON/JSONC/TS/JS/Vue/Svelte 语法，并列出已跳过的扩展名",
        readOnly: true,
        run: runHistoryCheck,
      },
      preflight: {
        description: "预检工作区：分类 active 任务档与其他未提交改动，给出定向 stash / 还原命令",
        readOnly: true,
        run: runHistoryPreflight,
      },
      files: {
        description: "定稿前核对归档块的「文件 / 文档触达」登记与该提交实际改动是否一致",
        readOnly: true,
        run: runHistoryArchiveFiles,
      },
    },
  },
}

export function listConceptActions(id: string): { description: string; actions: { name: string; description: string; readOnly: boolean }[] } | null {
  const tool = CONCEPT_TOOLS[id]
  if (!tool) return null
  return {
    description: tool.description,
    actions: Object.entries(tool.actions).map(([name, action]) => ({ name, description: action.description, readOnly: action.readOnly })),
  }
}

export function runConceptTool(id: string, action: string, options: ConceptToolOptions): ConceptToolResult {
  const tool = CONCEPT_TOOLS[id]
  if (!tool) throw new Error(`未知概念工具：${id}；可用概念：${Object.keys(CONCEPT_TOOLS).join("、")}`)
  const target = tool.actions[action]
  if (!target) throw new Error(`概念 ${id} 没有动作 ${action}；可用动作：${Object.keys(tool.actions).join("、")}`)
  if (!target.readOnly && !options.write) {
    throw new Error(`动作 ${action} 会写入，默认只预览；确认执行请加 --write`)
  }
  return target.run(options)
}
