import { existsSync, statSync } from "node:fs"
import { resolve } from "node:path"
import { installConsoleStyle, line, setStyleEnabled, style } from "./term-style"
import { versionNotice } from "./version-notice"

// 命令路径前若干段：用于回收站登记来源命令，遇到首个选项即停止
function commandWordsOf(args: readonly string[]): string[] {
  const words: string[] = []
  for (const arg of args) {
    if (arg.startsWith("-")) break
    words.push(arg)
    if (words.length === 3) break
  }
  return words
}

// 常规 CLI：命令注册、解析与统一收口；由入口按需加载，避免 guard 快速路径承担完整命令集的启动成本
export async function runCli(version: string): Promise<void> {
  // 重度模块按需动态加载：命令模块与交互组件只为常规命令付出加载成本
  const [
    { Command, CommanderError },
    { INIT_LINKS },
    { registerUsageCommands, setToolkitVersion },
    { autoLinkSkills },
    { emitVersionHint, runUpdateCheckWorker, UPDATE_CHECK_WORKER_ARG },
    { collectSkillVersionUpdates },
    { setupHelp, registerHelpCommand },
    { formatCommanderError },
    { DESCRIPTION },
    { registerStatusCommands },
    { registerWorkspaceCommands },
    { registerSetupCommands },
    { registerUpgradeCommands },
    { registerSkillsCommands },
    { registerTasksCommands },
    { registerChangelogCommands },
    { registerConventionsCommands },
    { registerConfigCommands },
    { registerDocsCommands },
    { registerPrivacyCommands },
    { registerRulesCommands },
    { registerScopeCommands },
    { registerTrashCommands },
    { registerCleanCommands },
    { registerConceptCommands },
    { registerCapabilityCommands },
    { setTrashContext },
    { removedCommandHint, rewriteDeprecatedArgv, recordDeprecationHits, resolveCommandPath, SELF_HEAL_COMMANDS },
    { projectOverrideError, setProjectOverride },
  ] = await Promise.all([
    import("commander"),
    import("./links"),
    import("./usage"),
    import("./skills"),
    import("./update-check"),
    import("./skills/version-status"),
    import("./help"),
    import("./errors"),
    import("./about"),
    import("./commands/status"),
    import("./commands/workspace"),
    import("./commands/setup"),
    import("./commands/upgrade"),
    import("./commands/skill"),
    import("./commands/task"),
    import("./commands/release"),
    import("./commands/convention"),
    import("./commands/config"),
    import("./commands/docs"),
    import("./commands/privacy"),
    import("./commands/rule"),
    import("./commands/scope"),
    import("./commands/trash"),
    import("./commands/clean"),
    import("./commands/concept"),
    import("./commands/capability"),
    import("./trash/store"),
    import("./command-registry"),
    import("./scope/project-root"),
  ])

  // 使用情况事件记录当前 toolkit 版本：库形态不依赖包路径，由入口统一注入
  setToolkitVersion(version)

  // 内部升级检查 worker：仅联网刷新缓存后退出，不执行命令、不做技能自愈（参数由版本提示器派生时注入）
  if (process.argv[2] === UPDATE_CHECK_WORKER_ARG) {
    await runUpdateCheckWorker()
    return
  }

  // 颜色开关允许出现在任意位置：先摘除再交给 commander（否则子命令会按未知选项报错），
  // 同时须先于任何提示落定——解析期才生效会让首条提示忽略 --no-color
  const argv = process.argv.filter((arg) => arg !== "--no-color")
  if (argv.length !== process.argv.length) setStyleEnabled(false)
  // 全局 --cwd：解析前提取并切换工作目录，所有命令共用同一入口；非法路径不回落
  const dirOptions = takeDirOptions(argv)
  if (dirOptions.cwd !== undefined) {
    const target = resolve(dirOptions.cwd)
    if (!existsSync(target) || !statSync(target).isDirectory()) {
      console.error(`⚠️ --cwd 指向的路径不存在或非目录：${dirOptions.cwd}`)
      process.exitCode = 1
      return
    }
    process.chdir(target)
  }
  // 全局 --project：显式指定项目根，优先于一切推断（工作区多仓时用来选中仓库）
  if (dirOptions.project !== undefined) {
    const target = resolve(dirOptions.project)
    const problem = projectOverrideError(dirOptions.project)
    if (problem) {
      console.error(`⚠️ --project ${problem}`)
      process.exitCode = 1
      return
    }
    setProjectOverride(target)
  } else if ((process.env.FX_TOOLKIT_PROJECT ?? "") !== "") {
    // 环境变量与 --project 同口径：写错即报错，不静默生效也不回落推断
    const problem = projectOverrideError(process.env.FX_TOOLKIT_PROJECT!)
    if (problem) {
      console.error(`⚠️ FX_TOOLKIT_PROJECT ${problem}`)
      process.exitCode = 1
      return
    }
  }
  const cliArgv = dirOptions.argv
  // 统一输出出口：命令层不用逐条判断，带语义符号的提示自动着色
  installConsoleStyle()

  // 旧路径重写：命中后按新路径执行并在 stderr 提示，命中记录供 status 汇总
  const rewrite = rewriteDeprecatedArgv(cliArgv.slice(2))
  const cliArgs = rewrite.argv
  if (rewrite.hit) {
    console.error(`⚠️ ${rewrite.note}`)
    recordDeprecationHits([rewrite.hit])
  }

  // 已移除命令：直接给替代写法，避免只回「未知命令」让人无从迁移
  const removedHint = removedCommandHint(cliArgs)
  if (removedHint) {
    console.error(`⚠️ ${removedHint}`)
    process.exitCode = 1
    return
  }

  // 用户可见删除默认进项目内回收站；--no-trash 显式永久删除。上下文只对 skill / upgrade 生效，trash 自身不递归
  const trashDisabled = cliArgs.includes("--no-trash")
  const commandWords = commandWordsOf(cliArgs)
  const trashContext = (commandWords[0] === "skill" || commandWords[0] === "upgrade") && !trashDisabled
    ? { command: commandWords.join(" "), scope: "all" as const, cwd: process.cwd() }
    : null
  setTrashContext(trashContext)

  const program = new Command()

  // commander 解析失败时会自行把英文错误写到 stderr 后才抛异常，此处先缓存：
  // 命中中文映射时丢弃原文案改由 main 统一输出，未命中（帮助/版本/未收录 code）则原样放行
  let commanderErrBuffer = ""

  program
    .name("toolkit")
    .description(DESCRIPTION)
    .version(version, "-v, --version", "显示版本号")
    .option("--no-color", "关闭终端颜色输出")
    .option("--cwd <path>", "在指定目录执行命令（等价先切换工作目录）")
    .option("--project <path>", "指定项目根（工作区多仓时选中仓库；等价 FX_TOOLKIT_PROJECT）")
    .enablePositionalOptions(true)
    // 交回解析错误的控制权（否则 commander 自行 process.exit，异常捕不到）
    // ⚠️ 须在声明任何子命令之前调用：_exitCallback 只在 .command() 建子命令时按引用复制，之后再设不回溯
    .exitOverride()
    .configureOutput({ writeErr: (str) => { commanderErrBuffer += str } })

  // help footer：指向文档站，降低新用户查找成本
  program.addHelpText(
    "after",
    [
      "",
      "常用入口：",
      "  作用域 toolkit scope（按目录决定技能是否生效，默认全域）",
      "",
      "本机帮助：",
      "  整体状态 toolkit status",
      "  分域帮助 toolkit <域> --help（如 toolkit task --help）",
      "",
      "文档站（在线，可选）：",
      `  快速开始 ${INIT_LINKS.gettingStarted}`,
      `  完整攻略 ${INIT_LINKS.guide}`,
      `  全部文档 ${INIT_LINKS.site}`,
    ].join("\n"),
  )

  // 整体状态聚合：放在各域之前注册，便于日常自查入口排在命令清单首位
  registerStatusCommands(program, version)
  // 工作区只读视图：按会话查看项目清单与上下文，不落任何产物
  registerWorkspaceCommands(program)

  // setup 与 skills 域：命令注册与打印移入 ./commands 下的独立模块
  registerSetupCommands(program)
  registerUpgradeCommands(program)
  registerSkillsCommands(program)
  registerConventionsCommands(program)
  registerConfigCommands(program)
  registerDocsCommands(program)
  // 隐私体检：本机路径扫描与归一（按 privacy.localPaths 档位）
  registerPrivacyCommands(program)

  // tasks 与 changelog 域：命令注册与打印移入 ./commands 下的独立模块
  registerTasksCommands(program)
  registerChangelogCommands(program)

  registerRulesCommands(program)
  registerScopeCommands(program)
  // 回收站：查看 / 恢复 / 按策略清理用户可见删除
  registerTrashCommands(program)
  // 统一清理：缓存 / 备份 / 历史整理过程档（默认只预览）
  registerCleanCommands(program)
  // 概念目录：给 AI 读取的概念清单与采纳步骤
  registerConceptCommands(program)
  // 能力复读：新会话与上下文压缩后校准规则 / 技能 / 概念 / 命令组
  registerCapabilityCommands(program)

  // 使用情况域：技能使用统计（默认关闭，本地存储）
  registerUsageCommands(program)

  // 帮助口径统一：命令声明完毕后递归换中文帮助文案并对齐父级清单
  setupHelp(program)
  registerHelpCommand(program)

  // 链接自愈先于命令执行：只有白名单命令触发（install / uninstall / 升级 / 接入）；
  // 只读 / 诊断命令与无子命令路径默认不修链，避免 status 类命令先修后报
  const helpRequested = cliArgs.includes("-h") || cliArgs.includes("--help") || cliArgs[0] === "help"
  if (!helpRequested) {
    // 非替换模式下被跳过的非本包条目数：只计数不处理，命令结束后统一提示
    let foreignSkipped = 0
    const repaired = SELF_HEAL_COMMANDS.has(resolveCommandPath(cliArgs))
      ? autoLinkSkills({ onForeignEntry: () => (foreignSkipped += 1) })
      : 0
    // 提示走 stderr：stdout 为机器可读输出（--format json）的专用通道，不得混入诊断信息
    if (repaired > 0) {
      console.error(`${line.ok(`已自动修复 ${repaired} 个技能链接`)}（${style.hint("如不需要可配置 .toolkitrc.json 的 skill.autoLink: false 关闭")}）`)
    }
    if (foreignSkipped > 0) {
      console.error(style.hint(`检测到 ${foreignSkipped} 个非本包技能条目，未替换（如确需替换可执行 skill install --force）`))
    }
    // 升级后一次性提醒：只比对本机记录的包版本，不联网；同一版本只提示一次
    const notice = versionNotice({ version, tty: process.stderr.isTTY === true })
    if (notice) console.error(notice)
  }
  try {
    await program.parseAsync([cliArgv[0]!, cliArgv[1]!, ...cliArgs])
  } catch (err) {
    // 目录配置错误（如 ~ 前缀）：按用户可读提示收口，不打印内部堆栈
    if (err instanceof Error && (err.name === "TasksDirError" || err.name === "DocsDirError")) {
      console.error(`⚠️ ${err.message}`)
      process.exitCode = 1
      return
    }
    // exitOverride 后 commander 把「解析失败」与「已输出帮助/版本」统一改为抛异常，均经此收口
    if (!(err instanceof CommanderError)) throw err
    const zh = formatCommanderError(err)
    // 命中映射：丢弃 commander 英文原文，改输出中文提示；未命中（帮助/版本等）：原样放行
    if (zh) console.error(zh)
    else process.stderr.write(commanderErrBuffer)
    process.exitCode = err.exitCode
  } finally {
    // 所有路径统一收口：成功命令按通道输出一行提示；帮助 / 版本 / JSON / 透传在函数内跳过。
    // 技能取证按需触发：不可提示的命令不读技能文件
    const skillAlerts = () => {
      const updates = collectSkillVersionUpdates()
      return [
        ...updates.builtin.map((item) => ({ channel: "builtin" as const, name: item.name, current: item.installed, latest: item.latest })),
        ...updates.external.map((item) => ({ channel: "external" as const, source: item.source, name: item.name, current: item.installed, latest: item.latest })),
      ]
    }
    emitVersionHint(version, {
      argv: cliArgs,
      exitCode: typeof process.exitCode === "number" ? process.exitCode : 0,
      skillAlerts,
    })
  }
}

// 提取全局目录选项：支持 `--cwd` / `--project` 的空格与等号两种写法，其余参数原样保留
function takeDirOptions(argv: string[]): { argv: string[]; cwd?: string; project?: string } {
  const rest: string[] = []
  let cwd: string | undefined
  let project: string | undefined
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!
    if (token === "--cwd" || token === "--project") {
      const value = argv[index + 1]
      if (token === "--cwd") cwd = value
      else project = value
      index += 1
      continue
    }
    if (token.startsWith("--cwd=")) {
      cwd = token.slice("--cwd=".length)
      continue
    }
    if (token.startsWith("--project=")) {
      project = token.slice("--project=".length)
      continue
    }
    rest.push(token)
  }
  return { argv: rest, cwd, project }
}
