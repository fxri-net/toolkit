// 隐私扫描：按项目档位检查本机绝对路径；任务区与变更集为 error，文档与技能为 warn
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { findLocalPaths, normalizeLocalPaths, resolveLocalPathLevel, type LocalPathLevel } from "./paths"
import { DEFAULT_TASKS_DIR } from "../tasks/defaults"

// 扫描范围：目录递归 + 单文件；任务区单独由 tasksDir 指定（可外置或改名），项目公约固定 `.toolkit/charter/`
const SCAN_DIRS = [".changeset", "docs", "skills", "templates/rules", ".toolkit/charter"]
const SCAN_FILES = ["README.md", "SPEC.md", "AGENTS.md"]
// 只扫文本文件，避免把二进制当路径源
const TEXT_EXT = new Set([".md", ".json", ".jsonl", ".txt", ".yml", ".yaml"])

// 单条命中：line 为 1 基行号
export interface PrivacyHit {
  file: string
  line: number
  kind: "windows" | "posix-home"
  level: "error" | "warn"
  text: string
}

export interface PrivacyScanReport {
  level: LocalPathLevel
  skipped: boolean
  scannedFiles: number
  hits: PrivacyHit[]
  errors: number
  warnings: number
}

// 严重级：任务归档 / 项目公约与变更集阻断，其余只提示
function levelOf(rel: string): "error" | "warn" {
  if (rel.startsWith(".toolkit/charter/")) return "error"
  const parts = rel.split("/")
  if (parts[0] === ".changeset") return "error"
  if (parts.includes("active")) return "warn"
  if (parts.includes("archive") || parts.includes("conventions")) return "error"
  return "warn"
}

// 递归收集文本文件（绝对路径）：跳过 node_modules / dist / .git
function collectFiles(abs: string, out: string[]): void {
  if (!existsSync(abs)) return
  const info = statSync(abs)
  if (info.isFile()) {
    if (TEXT_EXT.has(extOf(abs))) out.push(abs)
    return
  }
  if (!info.isDirectory()) return
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue
    const child = join(abs, entry.name)
    if (entry.isDirectory()) collectFiles(child, out)
    else if (TEXT_EXT.has(extOf(entry.name))) out.push(child)
  }
}

function extOf(file: string): string {
  const index = file.lastIndexOf(".")
  return index < 0 ? "" : file.slice(index).toLowerCase()
}

// 展示路径：仓库内用相对路径，项目外用绝对路径（统一 / 分隔）
function displayPath(root: string, abs: string): string {
  const rel = relative(root, abs)
  if (rel !== "" && !rel.startsWith("..") && !isAbsolute(rel)) return rel.split(sep).join("/")
  return abs.split(sep).join("/")
}

// 任务区根：相对值按仓库根解析，绝对值原样使用
function resolveTasksRoot(root: string, tasksDir?: string): string {
  const dir = tasksDir ?? DEFAULT_TASKS_DIR
  return isAbsolute(dir) ? dir : resolve(root, dir)
}

// 扫描指定根（缺省为仓库根）：档位 off 时跳过全部检查
export function scanPrivacy(
  root = process.cwd(),
  options: { roots?: string[]; tasksDir?: string; tasksDirs?: readonly string[] } = {},
): PrivacyScanReport {
  const level = resolveLocalPathLevel()
  if (level === "off") return { level, skipped: true, scannedFiles: 0, hits: [], errors: 0, warnings: 0 }
  const files: string[] = []
  const taskRoots = options.tasksDirs ? options.tasksDirs.map((dir) => resolveTasksRoot(root, dir)) : [resolveTasksRoot(root, options.tasksDir)]
  const roots = options.roots ?? [...taskRoots, ...SCAN_DIRS, ...SCAN_FILES]
  for (const rel of roots) collectFiles(isAbsolute(rel) ? rel : join(root, rel.split(sep).join("/")), files)
  const hits: PrivacyHit[] = []
  for (const abs of files) {
    const rel = displayPath(root, abs)
    let text = ""
    try {
      text = readFileSync(abs, "utf8")
    } catch {
      continue
    }
    const hitLevel = levelOf(rel)
    text.split(/\r?\n/).forEach((line, index) => {
      for (const hit of findLocalPaths(line)) {
        hits.push({ file: rel, line: index + 1, kind: hit.kind, level: hitLevel, text: hit.value })
      }
    })
  }
  return {
    level,
    skipped: false,
    scannedFiles: files.length,
    hits,
    errors: hits.filter((hit) => hit.level === "error").length,
    warnings: hits.filter((hit) => hit.level === "warn").length,
  }
}

export interface PrivacyFixResult {
  files: string[]
  normalized: number
}

// 自动归一：只改任务区（含归档）与项目公约，文档与技能只报告不擅改；dryRun 只统计不改写
// 任务区根按配置解析（可外置或改名），不再写死 .tasks；项目公约固定项目根 `.toolkit/charter/`
export function fixPrivacyPaths(root = process.cwd(), options: { dryRun?: boolean; tasksDir?: string } = {}): PrivacyFixResult {
  const files: string[] = []
  const tasksRoot = resolveTasksRoot(root, options.tasksDir)
  const targets = [...["active", "archive"].map((name) => join(tasksRoot, name)), join(root, ".toolkit", "charter")]
  const collected: string[] = []
  for (const abs of targets) collectFiles(abs, collected)
  let normalized = 0
  for (const abs of collected) {
    let text = ""
    try {
      text = readFileSync(abs, "utf8")
    } catch {
      continue
    }
    const result = normalizeLocalPaths(text)
    if (result.count === 0) continue
    if (!options.dryRun) writeFileSync(abs, result.text, "utf8")
    files.push(displayPath(root, abs))
    normalized += result.count
  }
  return { files, normalized }
}
