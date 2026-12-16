// 任务区默认地址迁移：旧 .tasks 合并进新 .toolkit/task；只做可机械判定的合并，冲突保留双方交人工
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, statSync, unlinkSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { writeFileAtomic } from "../write-atomic"
import { readTextFile } from "../read-text"
import { parseArchiveBlocks, renderArchiveFile, renderBlock, type ArchiveBlockInfo } from "./archive-block"
import { DEFAULT_TASKS_DIR, LEGACY_TASKS_DIR } from "./defaults"
import { removeEmptyDirs } from "./archive"

export interface TaskDirMergeResult {
  // 本次在目标新目录新建的文件
  created: string[]
  // 已安全并入或内容一致、可从旧目录清理的文件
  absorbed: string[]
  // 无法自动合并的冲突（相对旧目录路径或说明）
  conflicts: string[]
  // 目标已存在并就地合并更新的归档文件
  merged: string[]
}

// 相对旧目录的展示路径（统一 /）
function relFromLegacy(legacyRoot: string, file: string): string {
  return relative(legacyRoot, file).split(sep).join("/")
}

// 收集某目录下全部 markdown 文件（不跟随链接）
function collectMarkdown(dir: string): string[] {
  if (!existsSync(dir)) return []
  const files: string[] = []
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (entry.isFile() && entry.name.endsWith(".md")) files.push(full)
    }
  }
  walk(dir)
  return files.sort()
}

// 比较两份文件内容是否一致（字节级，保留原编码形态）
function sameBytes(a: string, b: string): boolean {
  try {
    return readFileSync(a).equals(readFileSync(b))
  } catch {
    return false
  }
}

// 合并单个归档文件：按任务唯一键（块标题）合并；同名块内容不同转人工，不覆盖
function mergeArchiveFile(
  oldFile: string,
  targetFile: string,
  legacyRoot: string,
  beforeWrite?: (file: string) => void,
): { status: "created" | "merged" | "identical" | "conflict"; conflict?: string } {
  if (!existsSync(targetFile)) {
    mkdirSync(dirname(targetFile), { recursive: true })
    copyFileSync(oldFile, targetFile)
    return { status: "created" }
  }
  if (sameBytes(oldFile, targetFile)) return { status: "identical" }
  const oldText = readTextFile(oldFile)
  const targetText = readTextFile(targetFile)
  const oldParsed = parseArchiveBlocks(oldText)
  const targetParsed = parseArchiveBlocks(targetText)
  const targetByTitle = new Map<string, string>()
  for (const block of targetParsed.blocks) targetByTitle.set(block.title, renderBlock(block).trim())
  const conflicts: string[] = []
  const additions: ArchiveBlockInfo[] = []
  for (const block of oldParsed.blocks) {
    const existing = targetByTitle.get(block.title)
    if (existing === undefined) {
      additions.push(block)
      continue
    }
    if (existing !== renderBlock(block).trim()) conflicts.push(block.title)
  }
  if (conflicts.length > 0) {
    return {
      status: "conflict",
      conflict: `${relFromLegacy(legacyRoot, oldFile)}：同名任务块内容不同（${conflicts.join("、")}）`,
    }
  }
  if (additions.length === 0) return { status: "identical" }
  const header = targetParsed.header || oldParsed.header
  const mergedText = renderArchiveFile(header, [...targetParsed.blocks, ...additions], targetText.includes("\r\n") ? "\r\n" : "\n")
  beforeWrite?.(targetFile)
  writeFileAtomic(targetFile, mergedText)
  return { status: "merged" }
}

// 合并旧任务区到新默认目录：active 按相对路径、archive 按任务唯一键；返回需备份/清理清单，不在此处删除旧文件
export function mergeLegacyTasksDir(
  projectRoot: string,
  hooks: { beforeWrite?: (file: string) => void } = {},
): TaskDirMergeResult {
  const legacyRoot = join(projectRoot, LEGACY_TASKS_DIR)
  const targetRoot = join(projectRoot, DEFAULT_TASKS_DIR)
  const result: TaskDirMergeResult = { created: [], absorbed: [], conflicts: [], merged: [] }
  if (!existsSync(legacyRoot)) return result

  for (const oldFile of collectMarkdown(join(legacyRoot, "active"))) {
    const rel = relative(legacyRoot, oldFile)
    const targetFile = join(targetRoot, rel)
    if (!existsSync(targetFile)) {
      mkdirSync(dirname(targetFile), { recursive: true })
      copyFileSync(oldFile, targetFile)
      result.created.push(targetFile)
      result.absorbed.push(oldFile)
      continue
    }
    if (sameBytes(oldFile, targetFile)) {
      result.absorbed.push(oldFile)
      continue
    }
    result.conflicts.push(`${relFromLegacy(legacyRoot, oldFile)}：同名任务文件内容不同`)
  }

  for (const oldFile of collectMarkdown(join(legacyRoot, "archive"))) {
    const rel = relative(legacyRoot, oldFile)
    const targetFile = join(targetRoot, rel)
    const outcome = mergeArchiveFile(oldFile, targetFile, legacyRoot, hooks.beforeWrite)
    if (outcome.status === "created") {
      result.created.push(targetFile)
      result.absorbed.push(oldFile)
    } else if (outcome.status === "merged") {
      result.merged.push(targetFile)
      result.absorbed.push(oldFile)
    } else if (outcome.status === "identical") {
      result.absorbed.push(oldFile)
    } else {
      result.conflicts.push(outcome.conflict ?? `${relFromLegacy(legacyRoot, oldFile)}：归档合并冲突`)
    }
  }
  return result
}

// 旧任务区仍有冲突或未知文件时保留；可清理时移除空目录树
export function cleanupMigratedLegacyDir(projectRoot: string): boolean {
  const legacyRoot = join(projectRoot, LEGACY_TASKS_DIR)
  if (!existsSync(legacyRoot)) return true
  const hasAnyFile = (dir: string): boolean => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (hasAnyFile(full)) return true
      } else if (entry.name !== ".archive.lock") return true
    }
    return false
  }
  try {
    if (hasAnyFile(legacyRoot)) return false
    if (statSync(legacyRoot).isDirectory()) rmdirTreeIfEmpty(legacyRoot)
    return true
  } catch {
    return false
  }
}

function rmdirTreeIfEmpty(dir: string): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      rmdirTreeIfEmpty(full)
      continue
    }
    if (entry.name === ".archive.lock") unlinkSync(full)
  }
  if (readdirSync(dir).length === 0) rmdirSync(dir)
}

// .prettierignore 旧任务区排除行改写：仅替换归本工具写入的旧默认行，返回新内容；无变化返回 null
export function planPrettierIgnoreRewrite(projectRoot: string): { file: string; content: string } | null {
  const file = join(projectRoot, ".prettierignore")
  if (!existsSync(file)) return null
  const raw = readTextFile(file)
  const eol = raw.includes("\r\n") ? "\r\n" : "\n"
  const lines = raw.replace(/\r\n/g, "\n").split("\n")
  let changed = false
  const next = lines.map((line) => {
    const trimmed = line.trim().replace(/^\/+/, "").replace(/\/+$/, "")
    if (trimmed !== LEGACY_TASKS_DIR) return line
    changed = true
    return line.replace(LEGACY_TASKS_DIR, DEFAULT_TASKS_DIR)
  })
  if (!changed) return null
  return { file, content: next.join(eol) }
}

// 清理旧目录空树（供迁移后调用；与 removeEmptyDirs 共用递归口径）
export function cleanupLegacyTaskDirTree(projectRoot: string): void {
  const legacyRoot = join(projectRoot, LEGACY_TASKS_DIR)
  if (!existsSync(legacyRoot)) return
  removeEmptyDirs(legacyRoot, projectRoot)
}
