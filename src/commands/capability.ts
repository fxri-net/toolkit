// capability 命令：复读包内能力（规则 / 技能 / 概念 / 命令组），供新会话与上下文压缩后快速校准
import type { Command } from "commander"
import { buildCapabilityReport, printCapabilityReport } from "../capability"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import { printJson } from "./shared"

// 注册能力复读命令：默认输出分组摘要，--brief 精简为名称，--format json 供脚本
export function registerCapabilityCommands(program: Command): void {
  program
    .command("capability")
    .description("能力复读：分组列出规则模块、技能、概念与命令组（实时读取包内真源）")
    .option("--brief", "只列名称与版本，不展开摘要")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { brief?: boolean; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      const report = buildCapabilityReport()
      if (options.format === "json") {
        printJson(jsonEnvelope({ command: "capability", data: report }))
        return
      }
      printCapabilityReport(report, { brief: options.brief === true })
    })
}
