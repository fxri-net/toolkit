// 迁移应用：按迁移项执行具体改写，全部写前先进入备份会话
import { existsSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { AGENTS_POINTER_START, LEGACY_SHELL_NAME, upgradeCharter } from "../charter/core"
import { readTextFile } from "../read-text"
import { PROJECT_SKILL_DIRS } from "../skills/project-dirs"
import { writeFileAtomic } from "../write-atomic"
import { BackupSession } from "./backup"
import { LEGACY_PREPARE_SCRIPTS } from "../tasks/init"
import { commandMigrationRows } from "../command-registry"
import { findProjectRoot } from "../scope/paths"
import { removeSkills } from "../skills/install/global"
import { removeProjectSkills } from "../skills/install/project"
import { migrateLegacyTaskFields } from "../tasks/legacy-fields"
import { fixArchiveCompletedPrecision } from "../tasks/archive-seconds"
import { planConfigContent, type ConfigPlanOptions } from "./config-plan"
import { applyDataItem } from "./data"
import { legacySkillNames } from "./detect"
import type { UpgradeApplyResult, UpgradeItem } from "./types"
import { configFileForLayer } from "../config-edit"
import { resetToolkitConfigCache } from "../config"
import { formatJsonText } from "../json-format"
import { DEFAULT_TASKS_DIR, LEGACY_TASKS_DIR } from "../tasks/defaults"
import { cleanupMigratedLegacyDir, mergeLegacyTasksDir, planPrettierIgnoreRewrite } from "../tasks/migrate"
import { resetTasksDirProbeCache } from "../tasks/paths"

// prepare 钩子目标写法：与 init 同源，避免两处各写一份
const PREPARE_SCRIPT = "toolkit skill install --scope project --refresh"

// 读 JSON 对象：与检测同口径，解析失败返回 null
function readObject(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readTextFile(file))
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// 改写单个配置文件：先算计划，仅在内容确有变化时调用 beforeWrite 备份并落盘
export function rewriteConfigFile(file: string, options: ConfigPlanOptions & { beforeWrite?: (file: string) => void } = {}): { changed: boolean; manual: string[] } {
  const planned = planConfigContent(file, options)
  if (planned.changed && planned.content !== undefined) {
    options.beforeWrite?.(file)
    writeFileAtomic(file, planned.content)
  }
  return { changed: planned.changed, manual: planned.manual }
}

// 重写项目/本地配置中指向旧默认的 task.dir；仅改该叶值，其余字段与文件格式保持原样
function rewriteLegacyTaskDirConfig(file: string, root: string, session: BackupSession): boolean {
  if (!existsSync(file)) return false
  const data = readObject(file)
  if (!data) return false
  const task = data.task
  if (!task || typeof task !== "object" || Array.isArray(task)) return false
  const dir = (task as Record<string, unknown>).dir
  if (typeof dir !== "string" || !dir.trim()) return false
  if (resolve(root, dir) !== resolve(root, LEGACY_TASKS_DIR)) return false
  session.capture([file])
  ;(task as Record<string, unknown>).dir = DEFAULT_TASKS_DIR
  writeFileAtomic(file, formatJsonText(data))
  return true
}

// 逐段改写脚本里的旧命令：只处理命令位置的 toolkit 调用，普通字符串不动
function rewriteScript(value: string): string {
  const tokens = commandMigrationRows().map((row) => ({ from: row.from, to: row.to }))
  return value
    .split(/(&&|\|\||;)/)
    .map((segment) => {
      const trimmed = segment.trim()
      if (!/^(pnpm\s+exec\s+|npx\s+)?toolkit\s+/.test(trimmed)) return segment
      let next = segment
      for (const token of tokens) {
        const pattern = new RegExp(`(\\btoolkit\\s+)${token.from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`)
        if (pattern.test(next)) {
          next = next.replace(pattern, `$1${token.to}`)
          break
        }
      }
      return next
    })
    .join("")
}

// 重写 package.json：prepare 旧写法与 scripts 旧命令；保留原缩进与其余字段
// 与配置文件同口径：先算内容，再由调用方决定写盘或仅预览
export function planPackageContent(file: string): { changed: boolean; content?: string; manual: string[] } {
  if (!existsSync(file)) return { changed: false, manual: [] }
  const raw = readTextFile(file)
  const pkg = readObject(file)
  if (!pkg) return { changed: false, manual: [`package.json 解析失败，未改写：${file}`] }
  const manual: string[] = []
  let changed = false
  const scripts = pkg.scripts && typeof pkg.scripts === "object" && !Array.isArray(pkg.scripts) ? (pkg.scripts as Record<string, unknown>) : null
  if (scripts) {
    for (const [name, value] of Object.entries(scripts)) {
      if (typeof value !== "string") continue
      if (name === "prepare" && LEGACY_PREPARE_SCRIPTS.includes(value.trim())) {
        scripts[name] = PREPARE_SCRIPT
        changed = true
        continue
      }
      const next = rewriteScript(value)
      if (next !== value) {
        scripts[name] = next
        changed = true
      }
    }
  }
  if (!changed) return { changed, manual }
  const indent = /"\s*:\s*[^\n]*\n([ \t]+)"/.exec(raw)?.[1] ?? "  "
  return { changed, content: `${JSON.stringify(pkg, null, indent)}\n`, manual }
}

// 改写 package.json：计算后落盘，仅在确有变化时备份
export function rewritePackage(file: string, options: { beforeWrite?: (file: string) => void } = {}): { changed: boolean; manual: string[] } {
  const planned = planPackageContent(file)
  if (planned.changed && planned.content !== undefined) {
    options.beforeWrite?.(file)
    writeFileAtomic(file, planned.content)
  }
  return { changed: planned.changed, manual: planned.manual }
}

// 项目公约目录下的 markdown 清单：备份与新建文件比对共用
function charterFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md"))
    .map((name) => join(dir, name))
}

// 旧版任务区公约载体与旧入口壳文件清单：迁移前纳入备份
function legacyCharterFiles(tasksDir: string, root: string): string[] {
  const files: string[] = []
  const legacyDir = join(tasksDir, "conventions")
  if (existsSync(legacyDir)) files.push(...charterFiles(legacyDir))
  const legacySingle = join(tasksDir, "conventions.md")
  if (existsSync(legacySingle)) files.push(legacySingle)
  for (const rel of PROJECT_SKILL_DIRS) {
    const shellFile = join(root, rel, LEGACY_SHELL_NAME, "SKILL.md")
    if (existsSync(shellFile)) files.push(shellFile)
  }
  const agentsFile = join(root, "AGENTS.md")
  if (existsSync(agentsFile) && readTextFile(agentsFile).includes(AGENTS_POINTER_START)) files.push(agentsFile)
  return files
}

// 应用单个迁移项：返回需人工说明；配置与 package 仅在确有变化时进入备份会话
function applyItem(
  item: UpgradeItem,
  cwd: string,
  tasksDir: string,
  session: BackupSession,
  globalSession: BackupSession,
  options: { pruneLegacy?: boolean },
): { manual: string[] } {
  if (item.surface === "config") {
    const captured = new Set<string>()
    const beforeWrite = (file: string): void => {
      if (captured.has(file)) return
      captured.add(file)
      session.capture([file])
    }
    const results = item.files.map((file) => rewriteConfigFile(file, { pruneLegacy: options.pruneLegacy, layer: item.layers[0], beforeWrite }))
    return { manual: results.flatMap((result) => result.manual) }
  }
  if (item.id === "project:task-dir-legacy") {
    const root = findProjectRoot(cwd)
    const manual: string[] = []
    if (existsSync(join(root, LEGACY_TASKS_DIR))) {
      const merged = mergeLegacyTasksDir(root, { beforeWrite: (file) => session.capture([file]) })
      if (merged.absorbed.length > 0) session.absorb(merged.absorbed)
      if (merged.created.length > 0) session.trackCreated(merged.created)
      cleanupMigratedLegacyDir(root)
      if (merged.conflicts.length > 0) {
        manual.push(`以下任务区冲突未覆盖，已保留旧文件，请人工合并后重跑：${merged.conflicts.join("；")}`)
      }
    }
    for (const layer of ["project", "local"] as const) {
      const file = configFileForLayer(layer, root)
      if (existsSync(file)) rewriteLegacyTaskDirConfig(file, root, session)
    }
    const prettier = planPrettierIgnoreRewrite(root)
    if (prettier) {
      session.capture([prettier.file])
      writeFileAtomic(prettier.file, prettier.content)
    }
    resetTasksDirProbeCache()
    resetToolkitConfigCache()
    return { manual }
  }
  if (item.id === "project:task-field-legacy") {
    // 旧字段名迁移：先探测已由检测层完成，这里只在命中项上写盘并纳入备份
    session.capture(item.files)
    migrateLegacyTaskFields(tasksDir)
    return { manual: [] }
  }
  if (item.id === "project:package") {
    const captured = new Set<string>()
    const beforeWrite = (file: string): void => {
      if (captured.has(file)) return
      captured.add(file)
      session.capture([file])
    }
    return { manual: item.files.flatMap((file) => rewritePackage(file, { beforeWrite }).manual) }
  }
  if (item.surface === "charter") {
    const root = findProjectRoot(cwd)
    const before = charterFiles(join(root, ".toolkit", "charter"))
    session.capture(legacyCharterFiles(tasksDir, root))
    const report = upgradeCharter({ dir: tasksDir, cwd })
    const after = charterFiles(report.targetDir)
    session.trackCreated(after.filter((file) => !before.includes(file)))
    return { manual: [] }
  }
  if (item.surface === "skill") {
    session.capture(item.files)
    if (item.id === "skill:global") {
      const names = legacySkillNames("global", null)
      const report = removeSkills({ skills: names })
      const foreign = report.targets.flatMap((target) => target.skippedForeign)
      return { manual: foreign.length > 0 ? [`无法确认归属的旧名目录未删除：${foreign.join("、")}`] : [] }
    }
    const names = legacySkillNames("project", findProjectRoot(cwd))
    const report = removeProjectSkills({ cwd: findProjectRoot(cwd), skills: names })
    const foreign = report.dirs.flatMap((dir) => dir.skippedForeign)
    return { manual: foreign.length > 0 ? [`无法确认归属的旧名目录未删除：${foreign.join("、")}`] : [] }
  }
  if (item.surface === "backup") {
    // 全局 .bak 收到全局备份根，避免污染当前项目的备份目录
    const target = item.id === "backup:global" ? globalSession : session
    target.absorb(item.files)
    return { manual: [] }
  }
  if (item.id === "project:archive-completed-precision") {
    // 归档补秒：先纳入备份，再按真实秒（可查时）或 :00 归一，仅在显式升级时执行一次
    session.capture(item.files)
    fixArchiveCompletedPrecision(tasksDir, cwd)
    return { manual: [] }
  }
  if (item.surface === "data") {
    // 项目面数据进项目备份根，全局面数据进全局备份根；恢复时共用同一份清单
    const target = item.layers.includes("project") && !item.layers.includes("global") ? session : globalSession
    return applyDataItem(item, target)
  }
  return { manual: item.manualHint ? [item.manualHint] : [] }
}

// 应用整份计划：默认逐项继续执行并汇总失败，fail-fast 时首个失败后中止其余项；
// 手动项跳过并在结果中保留
export function applyUpgrade(
  items: UpgradeItem[],
  options: {
    cwd: string
    tasksDir: string
    scope?: "project" | "global"
    pruneLegacy?: boolean
    failFast?: boolean
    // 单测注入点：默认走真实 applyItem；仅供测试模拟失败项
    apply?: (item: UpgradeItem) => { manual: string[] }
  },
): UpgradeApplyResult {
  const session = new BackupSession(options.cwd, options.scope ?? "project")
  // 全局面迁移项复用同一会话，避免同一备份根被两个会话重复写清单
  const globalSession = options.scope === "global" ? session : new BackupSession(options.cwd, "global")
  const result: UpgradeApplyResult = { applied: [], failed: [], backups: [] }
  const runItem =
    options.apply ?? ((item: UpgradeItem) => applyItem(item, options.cwd, options.tasksDir, session, globalSession, { pruneLegacy: options.pruneLegacy }))
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!
    if (item.status === "manual") continue
    try {
      const outcome = runItem(item)
      item.status = outcome.manual.length > 0 ? "manual" : "applied"
      if (outcome.manual.length > 0) item.manualHint = outcome.manual.join("；")
      else result.applied.push(item.id)
    } catch (error) {
      item.status = "failed"
      item.manualHint = error instanceof Error ? error.message : String(error)
      result.failed.push(item.id)
      if (options.failFast) {
        // 中止后未执行的自动项标 blocked，交由调用方在结果中列出
        for (const rest of items.slice(index + 1)) {
          if (rest.status !== "manual") rest.status = "blocked"
        }
        break
      }
    }
  }
  const dir = session.finalize()
  if (dir) result.backups.push(dir)
  if (globalSession !== session) {
    const globalDir = globalSession.finalize()
    if (globalDir) result.backups.push(globalDir)
  }
  return result
}
