// 统一清理：按类别扫描 .toolkit 下的缓存、备份与历史整理过程档，默认只预览
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { getHomeDir } from "../config"
import { backupRoot, cacheRoot, isLegacyHistoryEntry } from "../runtime-artifacts"
import { findProjectRoot } from "../scope/paths"
import { safeRemoveArtifact } from "../safe-remove"
import { DEFAULT_TASKS_DIR, LEGACY_TASKS_DIR } from "../tasks/defaults"

export type CleanCategory = "cache" | "backup" | "history"
export type CleanTarget = "project" | "global" | "all"
export type CleanSelection =
  | { kind: "older-than"; days: number }
  | { kind: "keep"; keep: number }
  | { kind: "all" }

export interface CleanItem {
  category: CleanCategory
  path: string
  bytes: number
  mtimeMs: number
}

export interface ProtectedItem {
  path: string
  reason: string
}

export interface CleanScan {
  items: CleanItem[]
  protectedItems: ProtectedItem[]
  // 迁移备份由 upgrade --prune-backups 清理，此处只提示、不删除
  migrationBackups: string[]
}

export interface CleanResult extends CleanScan {
  categories: CleanCategory[]
  roots: string[]
  selection: CleanSelection | null
  removed: string[]
  kept: string[]
  dryRun: boolean
}

const CATEGORY_LABELS: Record<CleanCategory, string> = {
  cache: "缓存",
  backup: "备份",
  history: "历史整理",
}

export function categoryLabel(category: CleanCategory): string {
  return CATEGORY_LABELS[category]
}

// 清理根：项目面取项目根，全局面取用户主目录；两者相同时只保留一份
export function cleanRoots(cwd: string, target: CleanTarget): string[] {
  if (target === "global") return [getHomeDir()]
  const project = findProjectRoot(cwd)
  if (target === "project") return [project]
  return [...new Set([project, getHomeDir()])]
}

// 递归收集 active 任务引用的计划哈希：对应计划缓存与汇报缓存不得清理
// 同时扫描新默认目录与旧默认目录的 active（旧目录只读兼容期仍可能在用）
function activePlanHashes(projectRoot: string): Set<string> {
  const hashes = new Set<string>()
  const walk = (dir: string): void => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!entry.name.endsWith(".md")) continue
      try {
        for (const matched of readFileSync(full, "utf8").matchAll(/^> 计划：(\d{8}-[0-9a-f]{12})\s*$/gm)) {
          hashes.add(matched[1] as string)
        }
      } catch {
        // 不可读的任务档按未引用处理，不阻断清理预览
      }
    }
  }
  for (const tasksDir of [DEFAULT_TASKS_DIR, LEGACY_TASKS_DIR]) walk(join(projectRoot, tasksDir, "active"))
  return hashes
}

// 目录占用：读取失败按 0 计，不阻断扫描
function sizeOf(target: string): number {
  try {
    const stat = lstatSync(target)
    if (stat.isFile()) return stat.size
    if (stat.isDirectory()) return readdirSync(target).reduce((sum, name) => sum + sizeOf(join(target, name)), 0)
  } catch {
    // 读取失败按 0 处理
  }
  return 0
}

function mtimeOf(target: string): number {
  try {
    return statSync(target).mtimeMs
  } catch {
    return 0
  }
}

// 扫描项目 / 全局根下的可清理项；迁移备份与 active 引用的缓存单列为保护项
export function scanClean(root: string, categories: readonly CleanCategory[]): CleanScan {
  const items: CleanItem[] = []
  const protectedItems: ProtectedItem[] = []
  const migrationBackups: string[] = []
  const hashes = activePlanHashes(root)

  if (categories.includes("cache")) {
    const cacheDir = cacheRoot(root)
    if (existsSync(cacheDir)) {
      for (const entry of readdirSync(cacheDir, { withFileTypes: true })) {
        const full = join(cacheDir, entry.name)
        // 计划与汇报缓存按文件扫描，才能只保护被 active 任务引用的那几份
        if (entry.isDirectory() && (entry.name === "plan" || entry.name === "report")) {
          for (const file of readdirSync(full, { withFileTypes: true })) {
            const filePath = join(full, file.name)
            const planHash =
              entry.name === "plan" ? /^(\d{8}-[0-9a-f]{12})\.(md|shown|note)$/.exec(file.name)?.[1] : undefined
            const reportHit = entry.name === "report" && [...hashes].some((item) => file.name.includes(item))
            const covered = entry.name === "plan" ? Boolean(planHash && hashes.has(planHash)) : reportHit
            if (covered) {
              protectedItems.push({ path: filePath, reason: "被 active 任务的计划 / 汇报引用" })
              continue
            }
            items.push({ category: "cache", path: filePath, bytes: sizeOf(filePath), mtimeMs: mtimeOf(filePath) })
          }
          continue
        }
        items.push({ category: "cache", path: full, bytes: sizeOf(full), mtimeMs: mtimeOf(full) })
      }
    }
  }

  if (categories.includes("backup") || categories.includes("history")) {
    const backupDir = backupRoot(root)
    if (existsSync(backupDir)) {
      // 历史过程档：新布局 backup/history/*.md；旧版 backup/history-redo-*.md 兼容回收
      const historyDir = join(backupDir, "history")
      if (categories.includes("history") && existsSync(historyDir)) {
        for (const entry of readdirSync(historyDir, { withFileTypes: true })) {
          const full = join(historyDir, entry.name)
          items.push({ category: "history", path: full, bytes: sizeOf(full), mtimeMs: mtimeOf(full) })
        }
      }
      for (const entry of readdirSync(backupDir, { withFileTypes: true })) {
        const full = join(backupDir, entry.name)
        if (isLegacyHistoryEntry(entry.name)) {
          if (categories.includes("history")) items.push({ category: "history", path: full, bytes: sizeOf(full), mtimeMs: mtimeOf(full) })
          continue
        }
        if (!categories.includes("backup")) continue
        // 迁移备份：含 manifest.json 的目录交给 upgrade --prune-backups；migration 子目录内逐项识别
        if (entry.isDirectory() && (entry.name === "migration" || entry.name === "history")) {
          if (entry.name !== "migration") continue
          for (const sub of readdirSync(full, { withFileTypes: true })) {
            const subPath = join(full, sub.name)
            if (!sub.isDirectory()) continue
            if (existsSync(join(subPath, "manifest.json"))) migrationBackups.push(subPath)
          }
          continue
        }
        if (entry.isDirectory() && existsSync(join(full, "manifest.json"))) {
          migrationBackups.push(full)
          continue
        }
        // 旧版散落目录：保持可清理，不与迁移备份混淆
        if (entry.name !== "migration") items.push({ category: "backup", path: full, bytes: sizeOf(full), mtimeMs: mtimeOf(full) })
      }
    }
  }

  return { items, protectedItems, migrationBackups }
}

// 按选择策略挑出待清理项：同一类别内按修改时间倒序应用 keep
function pickItems(items: CleanItem[], selection: CleanSelection): { selected: CleanItem[]; kept: CleanItem[] } {
  const selected: CleanItem[] = []
  const kept: CleanItem[] = []
  const byCategory = new Map<CleanCategory, CleanItem[]>()
  for (const item of items) {
    const group = byCategory.get(item.category) ?? []
    group.push(item)
    byCategory.set(item.category, group)
  }
  for (const group of byCategory.values()) {
    const ordered = [...group].sort((a, b) => b.mtimeMs - a.mtimeMs)
    ordered.forEach((item, index) => {
      const hit =
        selection.kind === "all"
          ? true
          : selection.kind === "keep"
            ? index >= selection.keep
            : item.mtimeMs < Date.now() - selection.days * 86_400_000
      if (hit) selected.push(item)
      else kept.push(item)
    })
  }
  return { selected, kept }
}

// 执行清理：dryRun 只返回将删除的清单；根取项目 / 主目录，避免越界删除
export function cleanToolkit(cwd: string, options: {
  categories: readonly CleanCategory[]
  target: CleanTarget
  selection: CleanSelection | null
  dryRun: boolean
}): CleanResult {
  const roots = cleanRoots(cwd, options.target)
  const items: CleanItem[] = []
  const protectedItems: ProtectedItem[] = []
  const migrationBackups: string[] = []
  for (const root of roots) {
    const scan = scanClean(root, options.categories)
    items.push(...scan.items)
    protectedItems.push(...scan.protectedItems)
    migrationBackups.push(...scan.migrationBackups)
  }
  const picked = options.selection ? pickItems(items, options.selection) : { selected: [], kept: items }
  const removed: string[] = []
  if (options.selection) {
    for (const item of picked.selected) {
      if (!options.dryRun) safeRemoveArtifact(item.path, roots.find((root) => item.path.startsWith(root)) ?? roots[0]!, "清理")
      removed.push(item.path)
    }
  }
  return {
    categories: [...options.categories],
    roots,
    selection: options.selection,
    items,
    protectedItems,
    migrationBackups,
    removed,
    kept: picked.kept.map((item) => item.path),
    dryRun: options.dryRun,
  }
}

export function isCleanCategory(value: string): value is CleanCategory {
  return value === "cache" || value === "backup" || value === "history"
}

// 类别解析：逗号分隔，all 展开为三类；出现未知值返回 null
export function parseCategories(value: string | undefined): CleanCategory[] | null {
  if (value === undefined || value.trim() === "") return null
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean)
  if (parts.length === 1 && parts[0] === "all") return ["cache", "backup", "history"]
  const out: CleanCategory[] = []
  for (const part of parts) {
    if (!isCleanCategory(part)) return null
    if (!out.includes(part)) out.push(part)
  }
  return out.length > 0 ? out : null
}

// 清理项展示名：相对根路径，便于阅读
export function displayPath(root: string, target: string): string {
  return target.startsWith(root) ? `.${target.slice(root.length)}` : target
}
