// charter 命令：项目公约的读取路由、显式初始化、形态归一、体检与旧数据迁移
import type { Command } from "commander"
import {
  charterContext,
  charterStatus,
  formatCharter,
  initCharter,
  upgradeCharter,
  type CharterContextReport,
  type CharterFormatReport,
  type CharterStatusReport,
  type CharterUpgradeReport,
} from "../charter/core"
import {
  findCharterRoot,
  inspectCharterPointers,
  listCharterPointerTargets,
  syncCharterPointers,
  type CharterPointerInspectReport,
  type CharterPointerSyncReport,
} from "../charter/pointer"
import { EXIT } from "../exit-codes"
import { isInteractive, LIST_PAGE_SIZE, reportCancelled } from "../prompts"
import { askCheckbox, confirmWrite } from "../cli-ui"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import { printJson } from "./shared"
import { line } from "../term-style"
import { ensureProjectSelected } from "./workspace-project"

function printContext(report: CharterContextReport): void {
  console.log(`目标：${report.target}`)
  if (report.layers.length === 0) {
    console.log("未找到项目公约")
    return
  }
  console.log(`生效链（外层→内层，共 ${report.layers.length} 层）：`)
  for (const layer of report.layers) {
    const tag = layer.legacy ? "（旧载体，建议迁移；旧载体只读兼容将在 2.1 移除）" : ""
    console.log(`- ${relativePath(layer.dir)}${tag} 版本 ${layer.markerVersion ?? "无"}，条目 ${layer.entries.length}`)
  }
  for (const topic of report.topics) {
    console.log(`\n===== ${relativePath(topic.layer)} / ${topic.file} =====\n${topic.content}`)
  }
}

function printFormat(report: CharterFormatReport, check: boolean): void {
  console.log(`目标：${report.target}（扫描 ${report.files} 个文件）`)
  if (report.status === "already-compact") {
    console.log(line.ok("公约形态合规，无需归一"))
    return
  }
  console.log(`需归一行数：${report.changedLines}（${report.changedFiles} 个文件）`)
  for (const change of report.changes) console.log(`- ${change.file}：${change.lines} 行`)
  if (report.warnings.length > 0) {
    console.log("待人工处理（只报不改）：")
    for (const warning of report.warnings) console.log(`  ⚠️ ${warning}`)
  }
  if (!check) console.log(line.ok("已写入归一结果"))
}

function printStatus(report: CharterStatusReport): void {
  console.log(report.summary)
  console.log(`目标：${report.target}`)
  for (const layer of report.layers) {
    console.log(`- ${relativePath(layer.dir)}（版本 ${layer.markerVersion ?? "无"}，条目 ${layer.entries}${layer.legacy ? "，旧载体" : ""}）`)
  }
  printPointerStatus(report.pointer)
  for (const item of report.items) console.log(`${item.level === "warn" ? "⚠️" : "·"} [${item.scope}] ${item.message}`)
}

function actionLabel(action: CharterPointerSyncReport["items"][number]["action"]): string {
  if (action === "create") return "新建"
  if (action === "update") return "已更新"
  if (action === "unchanged") return "已是最新"
  if (action === "manual") return "手动读取"
  if (action === "conflict") return "冲突"
  return "失败"
}

function statusLabel(status: CharterPointerInspectReport["agents"][number]["status"]): string {
  if (status === "synced") return "已同步"
  if (status === "drift") return "漂移"
  if (status === "missing") return "缺失"
  if (status === "manual") return "手动读取"
  if (status === "conflict") return "冲突"
  return "失败"
}

function pointerLabel(item: { agent: string; agents: string[]; path: string }): string {
  const names = item.agents.length > 1 ? item.agents.join(" / ") : item.agent
  return item.path ? `${item.path}（${names}）` : `${names}（无文件入口）`
}

function printSync(report: CharterPointerSyncReport, dryRun: boolean): void {
  const count = report.items.filter((item) => item.action === "create" || item.action === "update").length
  console.log(dryRun ? `[预演] 将写入项目公约兜底指针（${count} 个入口）` : line.ok(`已写入项目公约兜底指针（${count} 个入口）`))
  for (const item of report.items) {
    const suffix = item.message ? `：${item.message}` : `：${actionLabel(item.action)}`
    console.log(`  - ${pointerLabel(item)}${suffix}`)
  }
  if (report.failed > 0) console.error(`⚠️ ${report.failed} 个入口未写入`)
}

function printInspect(report: CharterPointerInspectReport): void {
  if (!report.charterRoot) {
    console.log("未找到项目公约")
    return
  }
  if (!report.enabled && report.agents.length === 0) {
    console.log("未启用项目公约兜底指针（可选）；无待同步项")
    return
  }
  if (report.agents.length > 0 && report.agents.every((item) => item.status === "manual")) {
    console.log("该 agent 无文件入口，需手动读取 `.toolkit/charter/index.md`")
    return
  }
  if (report.drift.length === 0) {
    console.log(line.ok(`项目公约兜底指针已同步（${report.agents.length} 个入口）`))
    for (const item of report.agents) console.log(`  - ${pointerLabel(item)}：${statusLabel(item.status)}`)
    return
  }
  console.log(`✖ 项目公约兜底指针待同步（${report.drift.length} 项）`)
  for (const item of report.drift) console.log(`  - ${pointerLabel(item)}：${item.message ?? statusLabel(item.status)}`)
}

function printPointerStatus(report: CharterPointerInspectReport): void {
  if (!report.enabled) {
    console.log("指针：未启用（可选）")
    return
  }
  const names = report.agents.map((item) => item.path || item.agent).join("、")
  if (report.drift.length === 0) {
    console.log(`指针：已启用（兜底）${report.agents.length} 个（${names}）；无漂移`)
    return
  }
  console.log(
    `指针：已启用（兜底）${report.agents.length} 个（${names}）；漂移 ${report.drift.length} 项（${report.drift.map((item) => item.path || item.agent).join("、")}）`,
  )
}

function collectAgent(value: string, previous: string[]): string[] {
  return [...previous, value]
}

function printUpgrade(report: CharterUpgradeReport, readOnly: boolean): void {
  if (report.status === "none") {
    console.log("未发现旧版公约载体，无需迁移")
    return
  }
  console.log(`${readOnly ? "[预演] " : ""}迁移：${report.legacyDir ?? report.legacyFile} → ${report.targetDir}`)
  for (const action of report.actions) console.log(`- ${action}`)
  for (const item of report.cleaned) console.log(`- 清理 ${item}`)
  if (readOnly) console.log("[预演] 未写入任何文件")
  else console.log(line.ok("迁移完成"))
}

function relativePath(file: string): string {
  const rel = file.startsWith(process.cwd()) ? file.slice(process.cwd().length).replace(/^[\\/]+/, "") : file
  return (rel || ".").replace(/\\/g, "/")
}

export function registerCharterCommands(program: Command): void {
  const charter = program
    .command("charter")
    .description("项目公约：按目标路径读取生效链、显式初始化、形态归一、体检与旧数据迁移")

  charter
    .command("context")
    .description("按目标路径解析生效链与索引条目；--topic 返回各层命中分册原文（只读）")
    .option("--path <path>", "目标路径（默认当前目录）")
    .option("--topic <topic>", "主题名称、分册文件名或条目 ID/规则名")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: { path?: string; topic?: string; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      if (!options.path && !(await ensureProjectSelected({ readOnly: true }))) return
      const report = charterContext(options.path ?? process.cwd(), options.topic)
      if (options.format === "json") printJson(jsonEnvelope({ command: "charter context", data: report }))
      else printContext(report)
    })

  charter
    .command("init")
    .description("显式初始化项目公约骨架；必须用 --dir 指定目标目录，不默认作用于当前目录")
    .option("--dir <path>", "目标项目目录（必填）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { dir?: string; format?: string }) => {
      try {
        if (!assertJsonFormat(options.format)) return
        if (!options.dir) throw new Error("须用 --dir 指定目标目录，不默认作用于当前目录或会话根")
        const report = initCharter(options.dir)
        if (options.format === "json") printJson(jsonEnvelope({ command: "charter init", data: report }))
        else console.log(line.ok(`已初始化项目公约：${report.indexFile}`))
      } catch (error) {
        console.error(`⚠️ 初始化失败：${(error as Error).message}`)
        process.exitCode = 1
      }
    })

  charter
    .command("format")
    .description("归一公约表格形态；--check 只读校验（需归一时退出码 1）")
    .option("--path <path>", "目标路径（默认当前目录）")
    .option("--check", "只读校验，不写盘")
    .option("--dry-run", "预演，只报告不写盘")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: { path?: string; check?: boolean; dryRun?: boolean; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      if (!options.path && !(await ensureProjectSelected({ readOnly: true }))) return
      const report = formatCharter(options.path ?? process.cwd(), { check: Boolean(options.check), dryRun: Boolean(options.dryRun) })
      if (options.format === "json") printJson(jsonEnvelope({ command: "charter format", data: report }))
      else printFormat(report, Boolean(options.check))
      if (options.check && report.status !== "already-compact") process.exitCode = 1
    })

  charter
    .command("status")
    .description("只读体检：公约层、旧载体残留、旧入口壳与忽略规则；--path 输出生效链")
    .option("--path <path>", "目标路径（默认当前目录）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: { path?: string; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      if (!options.path && !(await ensureProjectSelected({ readOnly: true }))) return
      const report = charterStatus(options.path ?? process.cwd())
      if (options.format === "json") {
        printJson(
          jsonEnvelope({ command: "charter status", data: report, issues: report.items.map((item) => ({ level: item.level, scope: item.scope, message: item.message })) }),
        )
      } else printStatus(report)
    })

  charter
    .command("sync")
    .description("为指定 agent 写入项目公约只读兜底指针（可选；不自动创建）")
    .option("--path <path>", "目标路径（默认当前目录）")
    .option("--agent <name>", "指定 agent（可重复）", collectAgent, [])
    .option("--agents <names>", "指定 agent（逗号分隔）")
    .option("--check", "只读检测已启用指针的漂移")
    .option("--dry-run", "预演，不写盘")
    .option("--yes", "跳过确认（非交互写入必填）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(
      async (options: {
        path?: string
        agent?: string[]
        agents?: string
        check?: boolean
        dryRun?: boolean
        yes?: boolean
        format?: string
      }) => {
        try {
          if (!assertJsonFormat(options.format)) return
          const readOnly = Boolean(options.check || options.dryRun)
          if (!options.path && !(await ensureProjectSelected({ readOnly }))) return
          const target = options.path ?? process.cwd()
          const explicit = [
            ...(options.agent ?? []),
            ...(options.agents ? options.agents.split(/[,，]/).map((value) => value.trim()).filter(Boolean) : []),
          ]
          const agents = [...new Set(explicit)]
          if (options.check) {
            const report = inspectCharterPointers(target, { agents: agents.length > 0 ? agents : undefined })
            if (options.format === "json") {
              printJson(
                jsonEnvelope({
                  command: "charter sync",
                  data: report,
                  issues: report.drift.map((item) => ({
                    level: "warn",
                    scope: "项目公约",
                    message: `项目公约指针漂移：${item.path || item.agent}（${item.message ?? item.status}）`,
                  })),
                }),
              )
            } else printInspect(report)
            if (report.drift.length > 0) process.exitCode = EXIT.FAIL
            return
          }
          let selected = agents
          if (selected.length === 0) {
            if (!isInteractive()) {
              const charterRoot = findCharterRoot(target)
              const available = charterRoot ? listCharterPointerTargets(charterRoot).map((item) => item.agent).join("、") : "（未找到项目公约）"
              console.error("⚠️ 非交互环境需要显式指定 agent：--agent <name> 或 --agents <names>")
              console.error(`可用 agent：${available}`)
              process.exitCode = EXIT.INTERACTIVE
              return
            }
            const charterRoot = findCharterRoot(target)
            if (!charterRoot) {
              syncCharterPointers(target, { agents: ["__none__"], dryRun: true })
              return
            }
            const choices = listCharterPointerTargets(charterRoot).map((item) => ({
              name: `${item.label}（${item.type === "manual" ? "无文件入口" : item.path}）`,
              value: item.agent,
              checked: false,
              disabled: item.type === "manual" ? "无文件入口" : false,
            }))
            const picked = await askCheckbox({
              message: "选择要写入项目公约兜底指针的 agent（默认不选，ESC 取消）",
              choices,
              pageSize: LIST_PAGE_SIZE,
              escape: "cancel",
            })
            if (picked === null) {
              reportCancelled()
              return
            }
            if (picked.length === 0) {
              reportCancelled("未选择任何 agent，已取消")
              return
            }
            selected = picked
          }
          const preview = syncCharterPointers(target, { agents: selected, dryRun: true })
          if (options.dryRun) {
            if (options.format === "json") printJson(jsonEnvelope({ command: "charter sync", data: preview }))
            else printSync(preview, true)
            return
          }
          if (options.format === "json" && !options.yes) {
            console.error("⚠️ JSON 输出写入需要 --yes")
            process.exitCode = EXIT.INTERACTIVE
            return
          }
          if (!options.yes) {
            if (!isInteractive()) {
              console.error("⚠️ 非交互环境写入需要 --yes")
              process.exitCode = EXIT.INTERACTIVE
              return
            }
            const ok = await confirmWrite({
              title: "将写入项目公约兜底指针：",
              lines: preview.items.map((item) => `${pointerLabel(item)}：${actionLabel(item.action)}`),
              default: true,
            })
            if (!ok) {
              reportCancelled()
              return
            }
          }
          const report = syncCharterPointers(target, { agents: selected })
          if (options.format === "json") {
            printJson(
              jsonEnvelope({
                command: "charter sync",
                data: report,
                issues: report.items
                  .filter((item) => item.action === "conflict" || item.action === "error")
                  .map((item) => ({
                    level: "warn",
                    scope: "项目公约",
                    message: `项目公约指针未写入：${item.path || item.agent}（${item.message ?? item.action}）`,
                  })),
              }),
            )
          } else printSync(report, false)
          if (report.failed > 0) process.exitCode = EXIT.FAIL
        } catch (error) {
          console.error(`⚠️ 写入项目公约兜底指针失败：${(error as Error).message}`)
          process.exitCode = EXIT.FAIL
        }
      },
    )

  charter
    .command("upgrade")
    .description("把旧版任务区公约载体迁移到项目根 .toolkit/charter 并清理旧入口壳；--check 只读")
    .option("--dir <path>", "任务目录（默认按项目配置）")
    .option("--check", "只读检查，不写盘")
    .option("--dry-run", "预演，只报告不写盘")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: { dir?: string; check?: boolean; dryRun?: boolean; format?: string }) => {
      try {
        if (!assertJsonFormat(options.format)) return
        if (!(await ensureProjectSelected())) return
        const report = upgradeCharter({ dir: options.dir, check: options.check, dryRun: options.dryRun })
        if (options.format === "json") {
          printJson(jsonEnvelope({ command: "charter upgrade", data: report }))
        } else printUpgrade(report, Boolean(options.check || options.dryRun))
      } catch (error) {
        console.error(`⚠️ 迁移失败：${(error as Error).message}`)
        process.exitCode = 1
      }
    })

  charter.action(() => charter.help())
}
