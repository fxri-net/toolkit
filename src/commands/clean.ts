// 统一清理命令：默认只预览，按类别清理缓存、备份与历史整理过程档
import type { Command } from "commander"
import { askConfirm } from "../cli-ui"
import { jsonEnvelope, assertJsonFormat } from "../json-output"
import { exitOnPromptCancel, isInteractive, loadPrompts } from "../prompts"
import { isHomeDirectory } from "../scope/paths"
import { line, style } from "../term-style"
import { cleanToolkit, categoryLabel, displayPath, parseCategories, type CleanCategory, type CleanResult, type CleanSelection, type CleanTarget } from "../clean/clean"
import { printJson } from "./shared"

interface CleanOptions {
  scope?: string
  target?: string
  olderThan?: string
  keep?: string
  all?: boolean
  dryRun?: boolean
  yes?: boolean
  format?: string
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function parseTarget(value: string | undefined): CleanTarget | null {
  if (value === undefined) return null
  if (value === "project" || value === "global" || value === "all") return value
  console.error(`⚠️ --target 只接受项目（project）/ 全局面（global）/ 全部（all）（实际：${value}）`)
  process.exitCode = 1
  return null
}

function parseCount(value: string | undefined, label: string): number | undefined | false {
  if (value === undefined) return undefined
  if (!/^\d+$/.test(value.trim())) {
    console.error(`⚠️ ${label} 只接受非负整数（实际：${value}）`)
    process.exitCode = 1
    return false
  }
  return Number(value)
}

// 清理方式三选一：未指定返回 null（只预览，不删除）
function parseSelection(options: CleanOptions): CleanSelection | null | false {
  const olderThan = parseCount(options.olderThan, "--older-than")
  const keep = parseCount(options.keep, "--keep")
  if (olderThan === false || keep === false) return false
  const selected = [olderThan !== undefined, keep !== undefined, Boolean(options.all)].filter(Boolean).length
  if (selected > 1) {
    console.error("⚠️ 请且只指定一种清理方式：--older-than <days> / --keep <n> / --all")
    process.exitCode = 1
    return false
  }
  if (olderThan !== undefined) return { kind: "older-than", days: olderThan }
  if (keep !== undefined) return { kind: "keep", keep }
  if (options.all) return { kind: "all" }
  return null
}

function printPreview(result: CleanResult, executed: boolean, confirmed: boolean): void {
  const tag = result.dryRun || !executed ? "[预演] " : ""
  console.log(`${tag}清理类别：${result.categories.map((item) => categoryLabel(item)).join(" / ")}`)
  for (const root of result.roots) console.log(line.hint(`根：${root}`))
  if (result.items.length === 0) {
    console.log(line.hint("没有可清理的条目"))
  } else if (!result.selection) {
    console.log(line.hint(`可清理 ${result.items.length} 项，未指定清理方式（--older-than / --keep / --all），本次不删除`))
  } else {
    console.log(`将清理 ${result.removed.length} 项，保留 ${result.kept.length} 项：`)
    for (const item of result.items) {
      const willRemove = result.removed.includes(item.path)
      if (!willRemove) continue
      const root = result.roots.find((candidate) => item.path.startsWith(candidate)) ?? ""
      console.log(`  ${style.accent(categoryLabel(item.category))}  ${displayPath(root, item.path)}  ${formatBytes(item.bytes)}`)
    }
  }
  if (result.protectedItems.length > 0) {
    console.log(line.hint(`受保护 ${result.protectedItems.length} 项：${result.protectedItems.map((item) => displayPath(result.roots[0] ?? "", item.path)).join("、")}`))
  }
  if (result.migrationBackups.length > 0) {
    console.log(line.hint(`迁移备份 ${result.migrationBackups.length} 项未纳入，请用 toolkit upgrade --prune-backups 清理`))
  }
  if (executed && !result.dryRun) {
    const bytes = result.items.filter((item) => result.removed.includes(item.path)).reduce((sum, item) => sum + item.bytes, 0)
    console.log(`已清理 ${result.removed.length} 项，释放 ${formatBytes(bytes)}`)
  } else if (result.selection && !confirmed) {
    console.log(line.hint("未确认，未执行清理；确认后加 --yes（非交互）或在终端按提示确认"))
  }
}

async function askCategories(): Promise<CleanCategory[] | null> {
  const { checkbox } = await loadPrompts()
  const chosen = await checkbox({
    message: "选择要清理的类别（空格选中，回车确认）",
    choices: [
      { name: "缓存（.toolkit/cache，可安全删除）", value: "cache" as CleanCategory, checked: true },
      { name: "备份（.toolkit/backup 下非迁移备份的残留）", value: "backup" as CleanCategory },
      { name: "历史整理（history-redo 过程目录与记录）", value: "history" as CleanCategory },
    ],
  })
  return chosen.length > 0 ? chosen : null
}

async function askSelection(): Promise<CleanSelection | null> {
  const { select, number } = await loadPrompts()
  const kind = await select({
    message: "选择清理方式",
    choices: [
      { name: "只清理早于指定天数的条目", value: "older-than" as const },
      { name: "每类保留最近 n 项，其余清理", value: "keep" as const },
      { name: "清理所选类别全部条目", value: "all" as const },
      { name: "只看预览，不清理", value: "preview" as const },
    ],
  })
  if (kind === "preview") return null
  if (kind === "all") return { kind: "all" }
  if (kind === "older-than") {
    const days = await number({ message: "清理早于多少天（默认 30）", default: 30, min: 0 })
    return { kind: "older-than", days: days ?? 30 }
  }
  const keep = await number({ message: "每类保留最近几项（默认 5）", default: 5, min: 0 })
  return { kind: "keep", keep: keep ?? 5 }
}

export function registerCleanCommands(program: Command): void {
  program.command("clean").description("统一清理：预览并按类别清理缓存、备份与历史整理过程档（默认只预览）")
    .option("--scope <list>", "类别：cache / backup / history，多个用逗号分隔，all 表示全部")
    .option("--target <target>", "位置：项目（project）/ 全局面（global）/ 全部（all）；缺省按当前目录判定")
    .option("--older-than <days>", "清理早于指定天数的条目")
    .option("--keep <n>", "每类保留最近 n 项")
    .option("--all", "清理所选类别全部条目")
    .option("--dry-run", "只预览，不删除")
    .option("--yes", "非交互环境确认执行")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: CleanOptions) => {
      if (!assertJsonFormat(options.format)) return
      try {
        const interactive = isInteractive()
        let categories = parseCategories(options.scope)
        const target = options.target === undefined ? (isHomeDirectory(process.cwd()) ? "global" : "project") : parseTarget(options.target)
        if (target === null) return
        const selection = parseSelection(options)
        if (selection === false) return

        if (!categories) {
          if (!interactive) {
            console.error("⚠️ 非交互环境需显式指定 --scope（cache / backup / history / all）")
            process.exitCode = 1
            return
          }
          categories = await askCategories()
          if (!categories) {
            console.log(line.hint("未选择类别，未做任何改动"))
            return
          }
        }

        // 交互环境未给方式时补问；非交互只预览，由显式参数决定是否执行
        let effective: CleanSelection | null = selection
        if (interactive && effective === null && !options.dryRun) effective = await askSelection()

        const cwd = process.cwd()
        const preview = cleanToolkit(cwd, { categories, target, selection: effective, dryRun: true })
        let executed = false
        if (effective && !options.dryRun) {
          if (options.yes) {
            executed = true
          } else if (interactive) {
            printPreview(preview, false, false)
            executed = (await askConfirm({ message: "确认执行以上清理？", default: false })) === true
          }
        }
        const result = executed
          ? cleanToolkit(cwd, { categories, target, selection: effective, dryRun: false })
          : preview
        if (options.format === "json") {
          printJson(jsonEnvelope({ command: "clean", data: result }))
          return
        }
        printPreview(result, executed, executed)
        if (!executed && effective && !options.dryRun) {
          console.log(line.hint("非交互环境执行清理需显式加 --yes；本次仅预览"))
        }
      } catch (error) {
        if (exitOnPromptCancel(error)) return
        console.error(`⚠️ 清理失败：${(error as Error).message}`)
        process.exitCode = 1
      }
    })
}
