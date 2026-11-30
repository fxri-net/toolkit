// CLI 帮助口径统一：帮助文案中文化 + 父级清单条目与子命令自身 Usage 行同源
// 独立成模块供 cli.ts 调用与单测直接覆盖（cli.ts 顶层即执行主流程，无法被测试导入）

import type { Command } from "commander"
import { DOMAIN_ORDER } from "./command-registry"

// 帮助选项与隐式 help 子命令的描述文案（与 -v, --version 的「显示版本号」同口径）
const HELP_DESCRIPTION = "显示帮助"

// 名字比较用码点序而非 locale：跨平台稳定，且与注册表排序口径一致
function compareName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

// 帮助顺序：顶层按 DOMAIN_ORDER（未声明者排后），域内按名称升序（C-70）
// 只排当前层，递归由 setupHelp 负责，避免重复遍历
function sortLevel(cmd: Command, depth: number): void {
  // commander 把 commands 声明为只读；帮助渲染前就地排序是唯一写入点，故显式放宽类型
  const tree = cmd as unknown as { commands: Command[] }
  tree.commands.sort((a, b) => {
    if (depth === 0) {
      const rankA = DOMAIN_ORDER.indexOf(a.name())
      const rankB = DOMAIN_ORDER.indexOf(b.name())
      const normalizedA = rankA < 0 ? DOMAIN_ORDER.length : rankA
      const normalizedB = rankB < 0 ? DOMAIN_ORDER.length : rankB
      if (normalizedA !== normalizedB) return normalizedA - normalizedB
    }
    return compareName(a.name(), b.name())
  })
}

// 递归统一命令树的 help 呈现：逐命令换中文帮助文案，并把父级清单条目改为「名字 + 该命令自身 Usage 行」
// ⚠️ 必须递归：commander 每个命令各自 createHelp()，且 _helpConfiguration 只在 .command() 建子命令时按引用复制，命令声明完毕后再设置不会回溯
export function setupHelp(cmd: Command): void {
  setupHelpAt(cmd, 0)
}

function setupHelpAt(cmd: Command, depth: number): void {
  sortLevel(cmd, depth)
  cmd.helpOption("-h, --help", HELP_DESCRIPTION)
  cmd.configureHelp({
    // 默认实现只拼「名字 + 非 help 选项 + 声明的位置参数」，不认真子命令，
    // 有子命令却无自有选项的域（如 skills）在父级清单里会只剩光杆名字；此处复用其自身 Usage 行消除两套渲染规则
    subcommandTerm: (sub) => `${sub.name()} ${sub.usage()}`.replace(/\s+/g, " ").trim(),
  })
  for (const sub of cmd.commands) setupHelpAt(sub, depth + 1)
}

// 命令路径：从根到当前命令逐级拼接，供错误提示指出在哪个域下查帮助
function commandPath(cmd: Command): string {
  const names: string[] = []
  let cur: Command | null = cmd
  while (cur) {
    names.unshift(cur.name())
    cur = cur.parent
  }
  return names.join(" ")
}

// 自定义 help 子命令：内建 helpCommand 关闭了 -h / --help，`toolkit help --help` 会把 --help 当作命令名报错退出
// 本实现保留帮助选项（`help --help` 输出该命令自身帮助），无参输出父级帮助，指名输出目标命令帮助
export function registerHelpCommand(parent: Command): Command {
  const helpCmd = parent.command("help [command]").description(HELP_DESCRIPTION).usage("[command]")
  // 自身帮助文案同样中文化：它在 setupHelp 之后创建，不会继承父级的帮助配置
  setupHelp(helpCmd)
  helpCmd.action((name?: string) => {
    if (!name) {
      parent.outputHelp()
      return
    }
    const target = parent.commands.find((cmd) => cmd.name() === name || cmd.aliases().includes(name))
    if (!target) {
      console.error(`⚠️ 未知命令「${name}」，运行 ${commandPath(parent)} --help 查看可用命令`)
      process.exitCode = 1
      return
    }
    target.outputHelp()
  })
  return helpCmd
}
