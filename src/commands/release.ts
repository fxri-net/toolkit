// changelog 命令：多语言 CHANGELOG 的注册入口、changesets 透传与打印
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import type { Command } from "commander"
import { DEFAULT_LANG, resolveLang, type ChangelogLanguage } from "../changelog/languages"
import { countUntypedEntries, formatChangelogs, localDate } from "../changelog/format"
import type { CollectOptions } from "../changelog/collect"
import { auditChangesets, formatAuditReport, formatChangesetSummaries, readChangesetSummaries } from "../changelog/audit"
import {
  checkReleaseChangelog,
  checkReleaseHistory,
  checkVersionIntent,
  formatReleaseCheck,
  formatReleaseHistoryAudit,
  formatSynthesisDraft,
  resolveLintPolicy,
  resolveSurface,
  synthesizeDraft,
  type LintInput,
} from "../changelog/synthesize"
import { inspectConfigLayers } from "../config"
import { resolveProject } from "../scope/project-root"
import { applyNotesToLatestBlock, buildAutoNotes, checkNotesFile, latestBlockOf, readChangelogPreamble, resolveNotesFile, restoreChangelogPreamble } from "../changelog/notes"
import { readTextFile } from "../read-text"
import { checkDoc, formatDocCheckProblems, resolveDocOptions, syncDoc, syncDocAfterVersion } from "../changelog/doc"
import { childExitCode, EXIT } from "../exit-codes"
import { resolveRedactEnabled } from "../privacy/redact"
import { resolveEnabled } from "../switch"
import { listTaskFiles } from "../task/scan"
import { resolveTaskReadDirs } from "../task/paths"
import { getCheckWarnings, printJson, resolveLanguages } from "./shared"
import { ensureProjectSelected } from "./workspace-project"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import { line, style } from "../term-style"
import { ENV_CHECK_WARN } from "../env"

const require = createRequire(import.meta.url)
// 解析 @changesets/cli 的 bin 绝对路径（pnpm 下 bin 不提升到使用方，需显式定位）
// 该解析要遍历 node_modules 并取真实路径，实测约 90ms；只有透传子命令需要，故延迟到首次执行时并缓存
let changesetBin: string | null = null
function resolveChangesetBin(): string {
  if (changesetBin === null) changesetBin = require.resolve("@changesets/cli/bin.js")
  return changesetBin
}

// 调用 changesets（子进程执行，继承 stdio）：退出码原样透出，子进程被信号终止时按 128 + 信号编号
const runChangeset = (cmd: string[]) => {
  const res = spawnSync(process.execPath, [resolveChangesetBin(), ...cmd], { stdio: "inherit" })
  const code = childExitCode(res)
  if (code !== EXIT.OK) process.exit(code)
}

// 项目根：发布入口解析与清单读取以项目根为准，与工作区选仓同一真源
function releaseProjectRoot(): string {
  return resolveProject(process.cwd()).root
}

// 读取项目清单：发布入口解析用（scripts 与 packageManager 声明），缺失或解析失败按未声明处理
function readProjectManifest(root: string): { packageManager?: string; scripts?: Record<string, string> } {
  try {
    return JSON.parse(readTextFile(join(root, "package.json")).replace(/^\uFEFF/, "")) as {
      packageManager?: string
      scripts?: Record<string, string>
    }
  } catch {
    return {}
  }
}

// 项目声明的发布脚本：优先 release 聚合脚本，其次 publish 脚本；未声明返回 null
function resolvePublishScript(manifest: { scripts?: Record<string, string> }): string | null {
  const scripts = manifest.scripts ?? {}
  for (const name of ["release", "publish"]) {
    if (typeof scripts[name] === "string" && scripts[name].trim() !== "") return name
  }
  return null
}

// 包管理器名取自 packageManager 声明（pnpm@10.34.4 → pnpm）；缺省或未知告警后回落 npm
function resolvePackageManager(manifest: { packageManager?: string }): string {
  const declared = manifest.packageManager?.split("@")[0]
  if (declared === "pnpm" || declared === "yarn" || declared === "npm") return declared
  if (declared) console.warn(`⚠️ 未识别的 packageManager「${declared}」，已回落 npm`)
  return "npm"
}

// 参数转义：拼进 shell 命令串时保持为单个参数，避免空格与元字符被二次解析；平台差异只在本函数内
export function shellQuoteArg(arg: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") {
    if (!/[\s"&|<>^()]/.test(arg)) return arg
    return `"${arg.replace(/"/g, '\\"')}"`
  }
  if (!/[^\w@%+=:,./-]/.test(arg)) return arg
  return `'${arg.replace(/'/g, `'\\''`)}'`
}

// 拼接发布命令串：命令本身可含空格与管道（项目声明入口），转发参数逐个转义后追加
function buildPublishCommand(command: string, args: string[]): string {
  return args.length > 0 ? `${command} ${args.map((arg) => shellQuoteArg(arg)).join(" ")}` : command
}

// 经 shell 执行发布命令：Windows 走 cmd，避免 Node 直接 spawn 裸 pnpm 时 corepack shim 相对路径解析失败
function runShellPublish(command: string, args: string[]): void {
  const res = spawnSync(buildPublishCommand(command, args), { stdio: "inherit", shell: true })
  const code = childExitCode(res)
  if (code !== EXIT.OK) process.exit(code)
}

// 发布前置校验：入口缺失与缺变更集共用同一出口，文案只写一处
function releasePreflightProblem(kind: "publish-entry" | "changeset"): string {
  if (kind === "changeset") {
    return "未找到 .changeset 目录：release bump 依赖 changesets 与待发布变更集，请先运行 toolkit release changeset add"
  }
  return "未找到发布入口：在项目配置声明 release.publish（命令字符串），或在 package.json 声明 release / publish 脚本"
}

// 已发布标签格式：默认 v{version}；缺占位符或非字符串告警并回落默认
const DEFAULT_TAG_FORMAT = "v{version}"
export function resolveTagFormat(raw?: unknown): string {
  if (raw === undefined) return DEFAULT_TAG_FORMAT
  if (typeof raw !== "string" || raw.trim() === "" || !raw.includes("{version}")) {
    console.warn(`⚠️ release.tagFormat 须为含 {version} 的字符串，已回落 ${DEFAULT_TAG_FORMAT}`)
    return DEFAULT_TAG_FORMAT
  }
  return raw.trim()
}

// 已发布判定：按配置的标签格式拼出标签名再查 git；标签名原样比对，不做前缀猜测
function isVersionReleased(version: string): boolean {
  const { release } = resolveReleaseConfig(releaseProjectRoot())
  const tag = resolveTagFormat(release.tagFormat).replace("{version}", version)
  return spawnSync("git", ["tag", "--list", tag], { encoding: "utf8" }).stdout.trim() !== ""
}

// 发版相关配置段：按项目根现算三层配置（不读 cwd 缓存），与清单、.changeset 同一基准
export function resolveReleaseConfig(root: string): { release: Record<string, unknown>; changelog: Record<string, unknown> } {
  const merged = inspectConfigLayers(root).merged ?? {}
  const section = (name: string): Record<string, unknown> => {
    const value = merged[name]
    return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  }
  return { release: section("release"), changelog: section("changelog") }
}

// 发布说明检查策略：规则级别与发布面来源取自项目配置；发布面以项目根为基准
function resolveLintInput(): LintInput {
  const root = releaseProjectRoot()
  const { changelog } = resolveReleaseConfig(root)
  return {
    policy: resolveLintPolicy(changelog.lint),
    surface: resolveSurface(changelog.surface, root),
  }
}

// 检测 active 是否有未归档任务：任务区可外置或改名，按配置解析；未迁移旧目录同样计入
function hasActiveTasks(dirs = resolveTaskReadDirs()): boolean {
  return dirs.some((dir) => listTaskFiles(join(dir, "active")).length > 0)
}

// changelog 软告警：提示缺类型前缀的变更集条目（须在归类前取数，归类后前缀缺失信息即丢失）
// 传全部配置语言，前缀识别与 tasks check 侧 changesetPrefixIssues 同一并集口径
function warnUntypedEntries(langs: ChangelogLanguage[], collect: CollectOptions) {
  const count = countUntypedEntries(".", langs, collect)
  if (count > 0) {
    console.warn(`⚠️ ${count} 条变更集条目缺类型前缀，建议按「类型：描述」撰写`)
  }
}

// 把逗号分隔的目录列表解析为数组：空值与空白项丢弃，保持用户书写顺序
function splitDirs(value?: string): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
}

// 注册 changelog 命令：装配点只负责按序调用
export function registerChangelogCommands(program: Command): void {
  // changelog 域：doc / version / format / audit 自处理，其余子命令透传给 changesets

  // 语言与开关选项：自处理子命令共用
  interface ChangelogOptions {
    lang?: string
    redact?: boolean
    warn?: boolean
  }

  // 自处理子命令公共选项
  function addChangelogCommonOptions(command: Command): Command {
    return command
      .option("--lang <lang>", "语言（内置 zh/en，可配置扩展）", DEFAULT_LANG)
      .option("--redact", "开启隐私脱敏")
      .option("--no-redact", "关闭隐私脱敏")
      .option("--warn", "开启软告警")
      .option("--no-warn", "关闭软告警")
  }

  // 解析语言与开关：未知语言回落默认并告警
  function resolveChangelogContext(options: ChangelogOptions): {
    merged: ReturnType<typeof resolveLanguages>
    lang: ChangelogLanguage
    docLang: string
    redact: boolean
    warn: boolean
  } {
    const merged = resolveLanguages()
    const { lang, unknown } = resolveLang(merged, options.lang ?? DEFAULT_LANG, DEFAULT_LANG)
    if (unknown) console.warn(`⚠️ 未知语言「${unknown}」，已回落 ${DEFAULT_LANG}`)
    return {
      merged,
      lang,
      docLang: unknown ? DEFAULT_LANG : (options.lang ?? DEFAULT_LANG),
      redact: resolveRedactEnabled(options.redact),
      warn: resolveEnabled(options.warn, ENV_CHECK_WARN, getCheckWarnings(), true),
    }
  }

  // 版本：消费变更集 → 归类格式化 → 同步文档镜像
  function runChangelogBump(options: ChangelogOptions & { history?: boolean; syncDoc?: boolean; allowAuto?: boolean; exclude?: string; include?: string }): void {
    const ctx = resolveChangelogContext(options)
    const collect: CollectOptions = { exclude: splitDirs(options.exclude), include: splitDirs(options.include) }
    // 发布前置校验：bump 依赖 changesets 与待发布变更集，缺目录时先给可执行指引
    if (!existsSync(".changeset")) {
      console.error(`⚠️ ${releasePreflightProblem("changeset")}`)
      process.exitCode = 1
      return
    }
    // 软告警：发版前存在未归档任务
    if (ctx.warn && hasActiveTasks()) {
      console.warn("⚠️ 存在未归档的 active 任务，建议先归档再发版")
    }
    // 版本意图门：在消费变更集之前校验，避免版本已经升上去才发现缺意图
    const intentProblems = checkVersionIntent(process.cwd(), ".changeset")
    if (intentProblems.length > 0) {
      console.error(`⚠️ 版本意图校验未通过：${intentProblems.length} 项`)
      for (const problem of intentProblems) console.error(`  ${problem.kind}：${problem.detail}`)
      process.exitCode = 1
      return
    }
    // 发布说明门：默认必须有载体；显式 --allow-auto 才允许按变更集生成最小块
    const notesFile = resolveNotesFile(process.cwd())
    const notesCheck = checkNotesFile(notesFile, resolveLintInput())
    if (notesCheck && notesCheck.problems.length > 0) {
      console.error(`⚠️ 发布说明校验未通过：${notesCheck.problems.length} 项`)
      for (const problem of notesCheck.problems) console.error(`  ${problem.kind}：${problem.detail}`)
      process.exitCode = 1
      return
    }
    if (!notesCheck && !options.allowAuto) {
      console.error(`⚠️ 未找到发布说明 ${notesFile}；请先写发布说明，或显式传 --allow-auto`)
      process.exitCode = 1
      return
    }
    const notesContent = notesCheck ? readTextFile(notesFile) : null
    // changesets 写入可能丢弃标题前言，先记下原文，写入后补回
    const preamble = readChangelogPreamble("CHANGELOG.md")
    runChangeset(["version"])
    restoreChangelogPreamble("CHANGELOG.md", preamble)
    // 用发布说明覆盖 changesets 自动写出的英文源组块；无载体时生成最小风格 B 块
    applyNotesToLatestBlock("CHANGELOG.md", notesContent ?? buildAutoNotes(latestBlockOf("CHANGELOG.md")))
    if (notesCheck === null) {
      console.warn("⚠️ 未提供发布说明，版本块由变更集临时生成，未经综合")
    }
    // 软告警须前置于归类（须待 changesets 写入新块后再取数，否则无英文源标题块可扫）；
    // 归类后无前缀条目即并入兜底组，前缀缺失无从统计
    if (ctx.warn) warnUntypedEntries(Object.values(ctx.merged), collect)
    // 历史块归一必须前置于镜像：changesets 写入会把「父条目 + 缩进子项」重排成松散列表，
    // 不归一会把这个中间态写进归档页，下次归一后又回退，形成每次发版都出现的空行抖动
    formatChangelogs(".", localDate(), ctx.lang, ctx.redact, true, collect)
    // 发版后自动同步文档站镜像：根文件 / 目标目录缺失时只告警，内容同步失败非零退出
    if (options.syncDoc !== false) {
      try {
        syncDocAfterVersion(ctx.docLang)
      } catch (e) {
        console.error(`⚠️ CHANGELOG 镜像同步失败：${(e as Error).message}`)
        process.exitCode = 1
      }
    }
  }

  // 格式化：按语言与类型归类重排，不消费变更集
  function runChangelogRewrite(options: ChangelogOptions & { history?: boolean; exclude?: string; include?: string }): void {
    const ctx = resolveChangelogContext(options)
    const collect: CollectOptions = { exclude: splitDirs(options.exclude), include: splitDirs(options.include) }
    if (ctx.warn) warnUntypedEntries(Object.values(ctx.merged), collect)
    formatChangelogs(".", localDate(), ctx.lang, ctx.redact, Boolean(options.history), collect)
  }

  // 文档镜像：默认从根 CHANGELOG.md 生成；--check 逐页比对，--dry-run 只列清单不写盘
  function runChangelogMirror(
    options: ChangelogOptions & {
      check?: boolean
      dryRun?: boolean
      from?: string
      to?: string
      title?: string
      outline?: string
      frontmatter?: boolean
    },
  ): void {
    const ctx = resolveChangelogContext(options)
    try {
      const docOptions = resolveDocOptions({
        from: options.from,
        to: options.to,
        title: options.title,
        outline: options.outline,
        // --no-frontmatter 未传时 commander 给 true，视为未传，交由配置决定
        frontmatter: options.frontmatter === false ? false : undefined,
        lang: ctx.docLang,
      })
      if (options.check) {
        const result = checkDoc(docOptions)
        if (!result.ok) {
          const counts = { missing: 0, extra: 0, diff: 0 }
          for (const problem of result.problems) counts[problem.kind] += 1
          // 逐条列出全部问题：只报首个差异页会让用户重跑才知道其余页面
          console.error(`⚠️ CHANGELOG 镜像不一致：${result.problems.length} 项问题`)
          for (const detail of formatDocCheckProblems(result.problems)) console.error(detail)
          console.error(`  缺页 ${counts.missing} 个、多页 ${counts.extra} 个、内容差异 ${counts.diff} 个`)
          process.exitCode = 1
          return
        }
        console.log(line.ok(`CHANGELOG 镜像一致：${style.accent(docOptions.target)}`))
        return
      }
      const result = syncDoc(docOptions, { dryRun: options.dryRun })
      if (!result.changed) {
        console.log(line.hint(`CHANGELOG 镜像无变化：${docOptions.target}`))
        return
      }
      // 摘要列出本次生成与清理的全部页面，dry-run 用将来时措辞区分
      console.log(`${options.dryRun ? "CHANGELOG 镜像（dry-run）" : line.ok("CHANGELOG 镜像已同步")}：${style.accent(docOptions.target)}`)
      for (const file of result.written) console.log(`  ${options.dryRun ? "将写入" : "写入"}：${file}`)
      for (const file of result.removed) console.log(`  ${options.dryRun ? "将清理" : "清理"}：${file}`)
      for (const file of result.kept) console.warn(`⚠️ 归档目录存在无生成标记的页面，已保留待人工处理：${file}`)
    } catch (e) {
      console.error(`⚠️ ${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 审计：只列出同对象净变更候选，不改写
  function runChangelogAudit(): void {
    console.log(formatAuditReport(auditChangesets(".changeset")))
  }

  // 综合：从变更集生成主题草案，只提示不改写（--draft 为默认且唯一形态）
  function runChangelogSynthesize(): void {
    console.log(formatSynthesisDraft(synthesizeDraft(".changeset"), resolveLintInput()))
  }

  // 门禁：检查最新版本块的结构、版本意图与过程性内容；--all 改为全历史只读审计，--notes 只校验发布说明载体，失败设退出码
  function runChangelogCheck(options: { all?: boolean; notes?: boolean } = {}): void {
    if (options.all && options.notes) {
      console.error("⚠️ --all 与 --notes 不能同时使用")
      process.exitCode = 1
      return
    }
    const lint = resolveLintInput()
    if (options.notes) {
      const notesFile = resolveNotesFile(process.cwd())
      const notesCheck = checkNotesFile(notesFile, lint)
      if (!notesCheck) {
        console.error(`⚠️ 未找到发布说明 ${notesFile}`)
        process.exitCode = 1
        return
      }
      const result = { ok: notesCheck.problems.length === 0, problems: notesCheck.problems, hints: notesCheck.hints, highlightCount: notesCheck.themeCount }
      console.log(formatReleaseCheck(result, "发布说明载体"))
      if (!result.ok) process.exitCode = 1
      return
    }
    if (options.all) {
      const audit = checkReleaseHistory("CHANGELOG.md", { policy: lint.policy, surface: lint.surface })
      console.log(formatReleaseHistoryAudit(audit))
      if (!audit.ok) process.exitCode = 1
      return
    }
    // 首个版本标题即最新块（块本身不含标题行，故从全文取）
    const version = /^## (\d+\.\d+\.\d+)/m.exec(readTextFile("CHANGELOG.md").replace(/\r\n/g, "\n"))?.[1]
    // 已发布块（按 release.tagFormat 拼出的标签存在）跳过过程性内容与载体比对：新门禁只面向待发布块
    const released = version ? isVersionReleased(version) : false
    const result = checkReleaseChangelog("CHANGELOG.md", { processContent: !released, style: !released, policy: lint.policy, surface: lint.surface })
    const notesCheck = released ? null : checkNotesFile(resolveNotesFile(process.cwd()), lint)
    if (notesCheck) {
      result.problems.push(...notesCheck.problems)
      result.hints.push(...notesCheck.hints)
      if (notesCheck.themeCount !== result.highlightCount) {
        result.problems.push({ kind: "说明与日志不一致", detail: `载体 ${notesCheck.themeCount} 个主题，日志 ${result.highlightCount} 个主题` })
      }
      result.ok = result.problems.length === 0
    }
    console.log(formatReleaseCheck(result))
    if (!result.ok) process.exitCode = 1
  }

  // 概览：只读待发布变更集（默认命令），文本与 JSON 同源；command 由调用点给出，区分 status 与 changeset list
  function runChangelogStatus(options: { format?: string }, command: string): void {
    if (!assertJsonFormat(options.format)) return
    const rows = readChangesetSummaries(".changeset")
    if (options.format === "json") {
      printJson(jsonEnvelope({ command, data: { total: rows.length, changesets: rows } }))
      return
    }
    console.log(formatChangesetSummaries(rows))
  }

  const changelogCmd = program.command("release").description("多语言更新日志与发版（默认 status；封装 changesets）")
  changelogCmd.enablePositionalOptions(true)

  // 裸命令与 status 等价：只读概览，不消费变更集
  changelogCmd
    .command("status")
    .description("待发布变更集概览（只读，不消费）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: { format?: string }) => {
      if (!(await ensureProjectSelected({ readOnly: true }))) return
      runChangelogStatus(options, "release status")
    })
  changelogCmd.action(async () => {
    if (!(await ensureProjectSelected({ readOnly: true }))) return
    runChangelogStatus({}, "release")
  })

  addChangelogCommonOptions(changelogCmd.command("bump").description("消费变更集并生成新版本块，归一一遍历史块后同步文档镜像"))
    .option("--history", "兼容旧写法：bump 现已默认归一历史块，无需再传")
    .option("--allow-auto", "无发布说明时生成最小风格 B 块并告警")
    .option("--no-sync-doc", "不自动同步文档站镜像")
    .option("--exclude <dirs>", "额外跳过的目录，逗号分隔（默认已跳过依赖、产物与 gitignore 目录）")
    .option("--include <dirs>", "强制处理的目录，逗号分隔（覆盖默认跳过名单）")
    .action(async (options: ChangelogOptions & { history?: boolean; syncDoc?: boolean; allowAuto?: boolean; exclude?: string; include?: string }) => {
      if (!(await ensureProjectSelected())) return
      runChangelogBump(options)
    })

  addChangelogCommonOptions(changelogCmd.command("changelog").description("默认只剥离类型前缀并格式化；--history 追溯历史块；语义分组为草案中间产物"))
    .option("--history", "追溯改写历史版本块（默认保留）")
    .option("--exclude <dirs>", "额外跳过的目录，逗号分隔（默认已跳过依赖、产物与 gitignore 目录）")
    .option("--include <dirs>", "强制处理的目录，逗号分隔（覆盖默认跳过名单）")
    .action(async (options: ChangelogOptions & { history?: boolean; exclude?: string; include?: string }) => {
      if (!(await ensureProjectSelected())) return
      runChangelogRewrite(options)
    })

  addChangelogCommonOptions(changelogCmd.command("mirror").description("生成或校验文档站 CHANGELOG 镜像页"))
    .option("--check", "逐页比对镜像页与根 CHANGELOG，不写文件")
    .option("--dry-run", "只列出将写入与清理的文件，不写盘")
    .option("--from <path>", "根 CHANGELOG 路径")
    .option("--to <path>", "镜像页路径")
    .option("--title <text>", "镜像页标题")
    .option("--outline <value>", "frontmatter outline")
    .option("--no-frontmatter", "不写 frontmatter")
    .action(async (options: ChangelogOptions & { check?: boolean; dryRun?: boolean; from?: string; to?: string; title?: string; outline?: string; frontmatter?: boolean }) => {
      if (!(await ensureProjectSelected({ readOnly: Boolean(options.check || options.dryRun) }))) return
      runChangelogMirror(options)
    })

  // 发布：显式命令即授权；优先执行项目声明的发布脚本，未声明时透传 changesets
  changelogCmd
    .command("publish")
    .description("发布已升版产物（优先执行项目声明的 release / publish 脚本，未声明时透传给 changesets publish）")
    .allowUnknownOption(true)
    .allowExcessArguments(true)
    .argument("[args...]", "透传给发布入口的参数")
    .action(async (args: string[]) => {
      if (!(await ensureProjectSelected())) return
      const root = releaseProjectRoot()
      const forwarded = args ?? []
      // 项目配置声明的发布命令优先：语言中立，非 Node 项目同样适用
      const configured = resolveReleaseConfig(root).release.publish
      if (configured !== undefined && typeof configured !== "string") {
        console.warn("⚠️ release.publish 须为字符串命令，已忽略")
      }
      if (typeof configured === "string" && configured.trim() !== "") {
        runShellPublish(configured.trim(), forwarded)
        return
      }
      // Node 便利路径：package.json 声明的 release / publish 脚本
      const manifest = readProjectManifest(root)
      const script = resolvePublishScript(manifest)
      if (script !== null) {
        const pm = resolvePackageManager(manifest)
        const command = forwarded.length > 0 ? `${pm} run ${script} --` : `${pm} run ${script}`
        runShellPublish(command, forwarded)
        return
      }
      // 无入口：有 .changeset 才回退 changesets，否则给可执行指引
      if (existsSync(join(root, ".changeset"))) {
        runChangeset(["publish", ...forwarded])
        return
      }
      console.error(`⚠️ ${releasePreflightProblem("publish-entry")}`)
      process.exitCode = 1
    })

  addChangelogCommonOptions(changelogCmd.command("audit").description("审计待发布变更集，列出需要合并的候选（只提示不改写）"))
    .action(async () => {
      if (!(await ensureProjectSelected({ readOnly: true }))) return
      runChangelogAudit()
    })

  changelogCmd
    .command("synthesize")
    .description("按能力主题聚类待发布变更集，输出主题与噪声草案（只读，不改写）")
    .option("--draft", "兼容写法：本命令默认即草案模式")
    .action(async () => {
      if (!(await ensureProjectSelected({ readOnly: true }))) return
      runChangelogSynthesize()
    })

  changelogCmd
    .command("check")
    .description("检查最新版本块的结构、版本意图与过程性内容（只读）")
    .option("--all", "审计全部历史版本块（含已发布块），不看版本意图与发布说明载体")
    .option("--notes", "只校验发布说明载体（不读 CHANGELOG；与 --all 互斥）")
    .action(async (options: { all?: boolean; notes?: boolean }) => {
      if (!(await ensureProjectSelected({ readOnly: true }))) return
      runChangelogCheck(options)
    })

  // 变更集组：add / status 透传给 changesets，list 为只读简表
  const changesetCmd = changelogCmd.command("changeset").description("变更集：add / list / status（底层 changesets）")

  changesetCmd
    .command("list")
    .description("列出待发布变更集（只读简表）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: { format?: string }) => {
      if (!(await ensureProjectSelected({ readOnly: true }))) return
      runChangelogStatus(options, "release changeset list")
    })

  const CHANGESET_PASSTHROUGH: Array<[string, string, boolean, boolean]> = [
    ["add", "新增变更集（透传给 changesets）", false, false],
    ["status", "查看待发布变更集状态（透传给 changesets）", false, true],
    ["pre", "进入或退出预发布模式（透传给 changesets）", true, false],
    ["tag", "为已发布版本打标签（透传给 changesets）", true, false],
    ["init", "初始化 .changeset 配置（透传给 changesets）", true, false],
  ]
  for (const [name, description, hidden, readOnly] of CHANGESET_PASSTHROUGH) {
    changesetCmd
      .command(name, hidden ? { hidden: true } : undefined)
      .description(description)
      .allowUnknownOption(true)
      .allowExcessArguments(true)
      .argument("[args...]", "透传给 changesets 的参数")
      .action(async (args: string[]) => {
        if (!(await ensureProjectSelected({ readOnly }))) return
        // 自定义标签格式与 changesets 打标签规则可能不一致：透传前提示一次，不阻断
        if (name === "tag") {
          const configured = resolveReleaseConfig(releaseProjectRoot()).release.tagFormat
          if (configured !== undefined && resolveTagFormat(configured) !== DEFAULT_TAG_FORMAT) {
            console.warn("⚠️ 已自定义 release.tagFormat，changesets 打标签仍按其自身规则；两者不一致时 release check 会判未发布")
          }
        }
        runChangeset([name, ...(args ?? [])])
      })
  }
}
