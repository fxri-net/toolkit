// status 命令：整体状态的只读聚合入口与打印
import type { Command } from "commander"
import { collectStatus, type StatusReport, type StatusSection } from "../status"
import { foldHome, foldHomeInText } from "../config-status"
import { workspaceRepoLines } from "../scope/project-root"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import { line } from "../term-style"
import { printJson } from "./shared"

export interface StatusOptions {
  format?: string
  check?: boolean
}

// 区块行首标记：error 红、warn 黄、健康绿，由统一输出出口按符号着色
function sectionMark(section: StatusSection): string {
  if (section.counts.error > 0) return "✖"
  if (section.counts.warn > 0) return "⚠️"
  return "✔"
}

// 问题行首标记：与 config status 同口径（warn 记 ⚠️、info 记 ·）
function issueMark(level: StatusReport["issues"][number]["level"]): string {
  if (level === "error") return "✖"
  if (level === "warn") return "⚠️"
  return "·"
}

// 结论：区分 error 与软告警，并说明 --check 的退出语义
function conclusion(report: StatusReport): string {
  if (report.errorCount > 0) return `结论：存在 ${report.errorCount} 项错误（--check 时退出 1）`
  if (report.warnCount > 0) return `结论：整体可用，${report.warnCount} 项警告待清理（不影响退出码）`
  return "结论：整体健康，未发现问题"
}

// 解析依据的中文名：与 project-root 的 source 取值一一对应
const SOURCE_LABELS: Record<StatusReport["project"]["source"], string> = {
  override: "显式指定",
  git: "git 工作树",
  config: "项目配置",
  marker: "项目标志目录",
  workspace: "多仓工作区",
  cwd: "当前目录",
}

// 项目根行：所有命令落点与体检的基准，agent 依此判断自己在哪个项目内
function projectLine(report: StatusReport): string {
  return `项目根：${foldHome(report.project.root)}（依据：${SOURCE_LABELS[report.project.source]}）`
}

// 文本报告：一句话结论 + 逐区块摘要 + 待处理项；路径折叠 home 前缀避免泄露本机目录结构
function printStatusText(report: StatusReport): void {
  // 多仓工作区：不在工作区根聚合，列出候选仓库与选择方式（只读提示，退出码不受影响）
  if (report.project.source === "workspace") {
    console.log(`toolkit status ${report.version}`)
    console.log(`起点：${foldHome(report.cwd)}`)
    console.log(projectLine(report))
    console.log("")
    console.log("当前目录是多仓工作区（自身无仓库），未选中项目：")
    for (const repoLine of workspaceRepoLines(report.project.workspace ?? [])) console.log(repoLine)
    console.log(line.hint("进入其中一个仓库执行，或加 --project <路径> 指定项目根"))
    return
  }
  if (!report.initialized) {
    console.log(`当前目录未初始化：未找到任务区 ${report.tasksDir}`)
    console.log(projectLine(report))
    console.log(line.hint("下一步：运行 toolkit task init 创建任务区、规范载体与技能入口层"))
    return
  }
  console.log(`toolkit status ${report.version}`)
  console.log(`起点：${foldHome(report.cwd)}`)
  console.log(projectLine(report))
  console.log("")
  report.sections.forEach((section) => {
    console.log(`${sectionMark(section)} ${section.label}：${section.summary}`)
    for (const detail of section.details) console.log(`  ${detail}`)
  })
  if (report.issues.length > 0) {
    console.log("")
    console.log("待处理项：")
    for (const issue of report.issues) {
      console.log(`  ${issueMark(issue.level)} [${issue.scope}] ${foldHomeInText(issue.message)}`)
    }
  }
  console.log("")
  console.log(conclusion(report))
}

// 执行一次状态聚合：JSON 走统一信封，--check 仅按 error 级问题置退出码
export function runStatus(options: StatusOptions, version: string): void {
  if (!assertJsonFormat(options.format)) return
  const report = collectStatus(version)
  if (options.format === "json") {
    printJson(
      jsonEnvelope({
        command: "status",
        code: report.ok ? 200 : 422,
        data: {
          version: report.version,
          initialized: report.initialized,
          cwd: report.cwd,
          tasksDir: report.tasksDir,
          project: report.project,
          sections: report.sections,
          deprecated: report.deprecated,
          runtimeHits: report.runtimeHits,
        },
        issues: report.issues,
        // 报告结论与退出码分离：不带 --check 时即使有 error 也不阻断
        exitCode: options.check && !report.ok ? 1 : 0,
      }),
    )
  } else {
    printStatusText(report)
  }
  if (options.check && !report.ok) process.exitCode = 1
}

// 注册 status 命令：装配点只负责按序调用
export function registerStatusCommands(program: Command, version: string): void {
  program
    .command("status")
    .description("整体状态：聚合任务区 / 技能现场 / 配置层 / 文档站 / 版本与弃用项（只读）")
    .option("--check", "存在错误级问题时退出 1")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: StatusOptions) => {
      runStatus(options, version)
    })
}
