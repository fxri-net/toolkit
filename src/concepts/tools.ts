// 概念配套工具：只读检查与写动作的统一注册表。
// 工具随 dist 分发，技能只保留口径；概念 id 与 action 都作为参数，避免一级命令随概念膨胀。
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { extname, join } from "node:path"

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

export interface ConceptToolResult {
  id: string
  action: string
  readOnly: boolean
  range: string
  commits: number
  files: number
  issues: ConceptToolIssue[]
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
  ScriptKind: { TS: number; TSX: number }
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
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 })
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

// 单文件检查：JSON / JSONC / TS / JS；缓存按 blob 去重
function checkFile(cwd: string, path: string, text: string, ts: TsModule | null): string {
  const ext = extname(path).toLowerCase()
  if (ext === ".json" && !/tsconfig[^/]*\.json$/i.test(path)) {
    try { JSON.parse(text) } catch (error) { return (error as Error).message }
    return ""
  }
  if (ext === ".json") {
    if (ts) {
      const parsed = ts.parseConfigFileTextToJson(path, text)
      return parsed.error ? ts.flattenDiagnosticMessageText(parsed.error.messageText, " ") : ""
    }
    try { parseJsonc(text) } catch (error) { return (error as Error).message }
    return ""
  }
  if (ext === ".ts" || ext === ".tsx") {
    if (ts) {
      const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ext === ".tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      return source.parseDiagnostics.length
        ? `TS 语法错误：${ts.flattenDiagnosticMessageText(source.parseDiagnostics[0]!.messageText, " ")}`
        : ""
    }
    return balanceProblem(text)
  }
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") {
    const dir = mkdtempSync(join(tmpdir(), "fxri-concept-check-"))
    const file = join(dir, `check${ext}`)
    try {
      writeFileSync(file, text, "utf8")
      execFileSync(process.execPath, ["--check", file], { stdio: "pipe" })
      return ""
    } catch (error) {
      const stderr = String((error as { stderr?: Buffer }).stderr ?? "")
      return stderr.split("\n").find((line) => line.trim())?.trim() ?? "JS 语法检查失败"
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  return ""
}

// 历史完整性检查：逐提交解析全部源码 / 配置文件
function runHistoryCheck(options: ConceptToolOptions): ConceptToolResult {
  const cwd = options.cwd ?? process.cwd()
  const ts = loadTypeScript(cwd)
  const { range, commits } = resolveRange(cwd, options.range)
  const cache = new Map<string, string>()
  const issues: ConceptToolIssue[] = []
  let files = 0
  for (const commit of commits) {
    const entries = git(cwd, "ls-tree", "-r", "-z", commit).split("\0").filter(Boolean)
    for (const entry of entries) {
      const [meta = "", path = ""] = entry.split("\t")
      const blob = meta.split(/\s+/)[2]
      if (!blob || !/\.(json|tsx?|(m|c)?js)$/i.test(path)) continue
      files += 1
      let message = cache.get(blob)
      if (message === undefined) {
        message = checkFile(cwd, path, git(cwd, "cat-file", "-p", blob), ts)
        cache.set(blob, message)
      }
      if (message) issues.push({ commit: commit.slice(0, 8), path, message })
    }
  }
  return { id: "history-compaction", action: "check", readOnly: true, range, commits: commits.length, files, issues }
}

export const CONCEPT_TOOLS: Record<string, ConceptTool> = {
  "history-compaction": {
    description: "提交历史整理：检查每个提交的文件是否仍可解析",
    actions: {
      check: {
        description: "逐提交解析 JSON/JSONC/TS/JS，发现中间提交的结构破坏",
        readOnly: true,
        run: runHistoryCheck,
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
