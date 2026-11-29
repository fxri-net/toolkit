// docs 命令：文档站主题、导航与产物校验的注册入口与打印
import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import type { Command } from "commander"
import { checkDocsTheme, checkDocsWiring, writeDocsTheme, type ThemeWiringResult } from "../docs/theme"
import { checkDocsDist, DIST_RULES_VERSION } from "../docs/dist"
import { checkDocsNav, NAV_RULES_VERSION, siteNavFile } from "../docs/nav"
import { checkDocsTitles, TITLES_RULES_VERSION } from "../docs/titles"
import { formatSiteNavText, isCompactSiteNavText } from "../docs/nav-format"
import { migrateSiteNav } from "../docs/migrate"
import { overriddenRules, resolveDocsCheckConfig } from "../docs/config"
import type { DocsProblem } from "../docs/types"
import { assertJsonFormat, jsonEnvelope, type JsonIssue } from "../json-output"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { confirmWrite } from "../cli-ui"
import { printJson } from "./shared"
import { line, style } from "../term-style"

// 文档校验问题映射为统一信封的 issues：scope 取规则 id，原始 problems（含 file）保留在 data 内
function toDocsIssues(problems: DocsProblem[]): JsonIssue[] {
  return problems.map((problem) => ({ level: problem.level, scope: problem.id, message: problem.message }))
}

// 注册 docs 命令：装配点只负责按序调用
export function registerDocsCommands(program: Command): void {
  // docs 域：文档站工具，提供主题、导航与构建产物的校验与写入
  // 全量校验：主题 + 导航 + 产物；未检测到文档站时跳过并成功退出
  function runDocsCheckAll(options: { dir?: string; format?: string }): void {
    if (!assertJsonFormat(options.format)) return
    const config = resolveDocsCheckConfig()
    const docsDir = resolve(options.dir ?? config.nav.dir)
    if (!existsSync(docsDir)) {
      if (options.format === "json") printJson(jsonEnvelope({ command: "docs check", data: { skipped: true, reason: `未找到文档目录 ${docsDir}` } }))
      else console.log(line.hint(`未检测到文档站，跳过：${docsDir}`))
      return
    }
    let theme: { ok: boolean; problems: string[] }
    try {
      theme = checkDocsTheme(join(docsDir, ".vitepress", "theme"))
    } catch (e) {
      theme = { ok: false, problems: [(e as Error).message] }
    }
    // 接线缺失只提示不阻断：主题文件一致但站点未注册插件时，首帧仍会切换
    const wiring = checkDocsWiring(docsDir)
    const nav = checkDocsNav(docsDir, { config: config.nav, rules: config.rules })
    const dist = checkDocsDist(docsDir, { config: config.dist, rules: config.rules })
    const titles = checkDocsTitles(docsDir, { config: config.titles, rules: config.rules })
    const ok = theme.ok && nav.ok && dist.ok && titles.ok
    if (options.format === "json") {
      const issues: JsonIssue[] = [
        ...theme.problems.map((message) => ({ level: "error" as const, scope: "theme", message })),
        ...wiring.problems.map((message) => ({ level: "warn" as const, scope: "theme-wiring", message })),
        ...toDocsIssues(nav.problems),
        ...toDocsIssues(dist.problems),
        ...toDocsIssues(titles.problems),
      ]
      printJson(
        jsonEnvelope({
          command: "docs check",
          data: {
            theme,
            wiring: { checked: wiring.checked, problems: wiring.problems },
            nav: { ok: nav.ok, ruleVersion: NAV_RULES_VERSION, problems: nav.problems },
            dist: { ok: dist.ok, skipped: dist.skipped, ruleVersion: DIST_RULES_VERSION, problems: dist.problems },
            titles: { ok: titles.ok, ruleVersion: TITLES_RULES_VERSION, pageCount: titles.pageCount, tableCount: titles.tableCount, problems: titles.problems },
          },
          issues,
          exitCode: ok ? 0 : 1,
        }),
      )
    } else {
      console.log(theme.ok ? line.ok("主题校验通过") : `⚠️ 主题校验失败（${theme.problems.length} 项）`)
      for (const problem of theme.problems) console.error(`  ✖ ${problem}`)
      printWiring(wiring)
      if (nav.ok) console.log(line.ok(`导航校验通过：顶栏 ${nav.navCount} 项、侧栏 ${nav.sidebarCount} 组`))
      else console.error(`⚠️ 导航校验失败（${nav.problems.filter((problem) => problem.level === "error").length} 项）`)
      printDocsProblems(nav.problems)
      if (dist.skipped) console.log(line.hint(`跳过产物校验：未找到 ${config.dist.dir}（需先执行文档站构建）`))
      else if (dist.ok) console.log(line.ok("产物校验通过"))
      else console.error(`⚠️ 产物校验失败（${dist.problems.filter((problem) => problem.level === "error").length} 项）`)
      if (!dist.skipped) printDocsProblems(dist.problems)
      if (titles.ok) console.log(line.ok(`标题与索引校验通过：${titles.pageCount} 页、${titles.tableCount} 个目录表`))
      else console.error(`⚠️ 标题与索引校验失败（${titles.problems.filter((problem) => problem.level === "error").length} 项）`)
      printDocsProblems(titles.problems)
      printRuleOverrides(config.rules)
    }
    if (!ok) process.exitCode = 1
  }

  const docsCmd = program.command("docs").description("文档站工具：默认全量校验（theme / nav / dist / titles），另可按项校验与写入")

  // 默认主题目录：VitePress 约定的 docs/.vitepress/theme
  const THEME_DIR = "docs/.vitepress/theme"

  const themeCmd = docsCmd.command("theme").description("统一文档站主题：校验或写入（公共规则随包分发，品牌段由各站自留）")
  themeCmd.action(() => {
    themeCmd.help()
  })

  themeCmd
    .command("check")
    .description("校验主题与模板是否一致（默认动作）")
    .option("--dir <path>", `主题目录（默认 ${THEME_DIR}）`)
    .action((options: { dir?: string }) => {
      const themeDir = resolve(options.dir ?? THEME_DIR)
      // 主题目录固定为 <文档目录>/.vitepress/theme，两级 dirname 回到文档目录
      const wiring = checkDocsWiring(dirname(dirname(themeDir)))
      try {
        const result = checkDocsTheme(themeDir)
        if (result.ok) {
          console.log(line.ok(`主题一致：${style.accent(themeDir)}`))
        } else {
          console.error(`⚠️ 主题与模板不一致（${result.problems.length} 项）`)
          for (const problem of result.problems) console.error(`  - ${problem}`)
          process.exitCode = 1
        }
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
      printWiring(wiring)
    })

  themeCmd
    .command("write")
    .description("写入或刷新模板（入口、宽窄切换组件与公共段），保留既有品牌段")
    .option("--dir <path>", `主题目录（默认 ${THEME_DIR}）`)
    .option("--force", "缺少品牌标记也覆盖")
    .action((options: { dir?: string; force?: boolean }) => {
      const themeDir = resolve(options.dir ?? THEME_DIR)
      try {
        const result = writeDocsTheme(themeDir, { force: options.force })
        for (const file of result.written) console.log(line.ok(`写入：${style.accent(file)}`))
        for (const file of result.kept) console.log(line.hint(`保留品牌段：${file}`))
        for (const file of result.backups) console.log(line.hint(`已备份原文件：${file}`))
        // 只写主题文件不改站点配置：结束时提醒接线，缺失项直接给可复制片段
        console.log(line.hint("接线提醒：站点配置需注册 fxriMarkdownTables 与 widthInitHeadEntry，未接线时表格与宽度仍会首屏切换"))
        printWiring(checkDocsWiring(dirname(dirname(themeDir))))
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  // 默认文档目录：VitePress 约定的 docs
  const DOCS_DIR = "docs"

  // 文档站校验问题输出：warn 用 ⚠️、error 用 ✖，附规则 id 便于对照文档
  function printDocsProblems(problems: DocsProblem[]): void {
    for (const problem of problems) {
      const mark = problem.level === "warn" ? "⚠️" : "✖"
      console.error(`  ${mark} [${problem.id}] ${problem.message}（${problem.file}）`)
    }
  }

  // 接线提示：每条首行是说明，其余行是可复制的配置片段；只提示不改变退出码
  function printWiring(wiring: ThemeWiringResult): void {
    for (const problem of wiring.problems) {
      const [title, ...snippet] = problem.split("\n")
      console.log(`⚠️ ${title ?? ""}`)
      for (const text of snippet) console.log(text)
    }
  }

  // 规则覆盖提示：配置偏离默认时明示，避免把站点配置误读成规范变更
  function printRuleOverrides(rules: Record<string, "off" | "error" | "warn">): void {
    const ids = overriddenRules(rules)
    if (ids.length === 0) return
    console.log(line.hint(`规则覆盖（来自 .toolkitrc）：${ids.map((id) => `${id}=${rules[id]}`).join("、")}`))
  }

  const navCmd = docsCmd.command("nav").description("文档站导航：校验、初始化与紧凑排版规范化")
  navCmd.action(() => {
    navCmd.help()
  })

  navCmd
    .command("init")
    .description("从站点配置抽取 nav / sidebar 生成 docs/site-nav.json（一次性迁移助手）")
    .option("--dir <path>", `文档目录（默认 ${DOCS_DIR}）`)
    .option("--config <path>", "站点配置文件（默认 <文档目录>/.vitepress/config.mts）")
    .option("--force", "已存在 site-nav.json 时覆盖")
    .action((options: { dir?: string; config?: string; force?: boolean }) => {
      const docsDir = resolve(options.dir ?? DOCS_DIR)
      try {
        const result = migrateSiteNav(docsDir, {
          configFile: options.config ? resolve(options.config) : undefined,
          force: options.force,
        })
        console.log(line.ok(`已生成 ${style.accent(result.file)}：顶栏 ${result.navCount} 项、侧栏 ${result.sidebarCount} 组`))
        console.log(line.hint("下一步：站点配置改为 from '../site-nav.json' 引用展开，再运行 toolkit docs nav check"))
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  navCmd
    .command("format")
    .description("规范化 docs/site-nav.json 排版：叶子对象一行，分组与数组多行")
    .option("--dir <path>", `文档目录（默认 ${DOCS_DIR}）`)
    .option("--dry-run", "只预览，不写入任何文件")
    .option("--yes", "跳过确认")
    .action(async (options: { dir?: string; dryRun?: boolean; yes?: boolean }) => {
      // 项目自有格式化配置优先：显式 project 或探测到 Prettier 时让位，不强行改写
      const config = resolveDocsCheckConfig()
      if (config.nav.itemFormat === "project") {
        console.log(
          line.hint("检测到项目自有格式化配置，跳过导航排版规范化；如需强制紧凑，运行 toolkit config set docs.nav.itemFormat compact --layer project"),
        )
        return
      }
      const file = siteNavFile(resolve(options.dir ?? config.nav.dir))
      if (!existsSync(file)) {
        console.error(`⚠️ 未找到 ${file}`)
        process.exitCode = 1
        return
      }
      let data: unknown
      let raw = ""
      try {
        raw = readTextFile(file)
        data = JSON.parse(raw) as unknown
      } catch (e) {
        console.error(`⚠️ site-nav.json 解析失败：${(e as Error).message}`)
        process.exitCode = 1
        return
      }
      // 已是目标格式时不写盘，保持幂等
      if (isCompactSiteNavText(raw, data)) {
        console.log(line.ok(`已是紧凑格式，未修改：${style.accent(file)}`))
        return
      }
      // 非交互环境须显式 --yes：避免脚本里静默卡在确认
      if (!process.stdout.isTTY && !options.yes && !options.dryRun) {
        console.error("⚠️ 非交互环境请加 --yes 后重试（预览用 --dry-run）")
        process.exitCode = 1
        return
      }
      const confirmed = await confirmWrite({
        title: "即将规范化导航排版：",
        lines: [`文件：${file}`, "规则：叶子对象一行，含 items 的分组与数组多行"],
        yes: options.yes,
        dryRun: options.dryRun,
      })
      if (!confirmed) {
        // --dry-run 已在 confirmWrite 内打印预演提示，不再重复输出取消文案
        if (!options.dryRun) console.log(line.hint("已取消，未修改任何文件"))
        return
      }
      writeFileAtomic(file, formatSiteNavText(data))
      console.log(line.ok(`已规范化：${style.accent(file)}`))
    })

  navCmd
    .command("check")
    .description("校验 docs/site-nav.json 的结构与导航规则（数据单一真源，不解析站点配置）")
    .option("--dir <path>", `文档目录（默认 ${DOCS_DIR}）`)
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { dir?: string; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      // 目录优先级：CLI --dir > 配置 docs.nav.dir > 默认 docs
      const config = resolveDocsCheckConfig()
      const result = checkDocsNav(resolve(options.dir ?? config.nav.dir), { config: config.nav, rules: config.rules })
      if (options.format === "json") {
        printJson(
          jsonEnvelope({
            command: "docs nav check",
            data: { ruleVersion: NAV_RULES_VERSION, problems: result.problems },
            issues: toDocsIssues(result.problems),
            exitCode: result.ok ? 0 : 1,
          }),
        )
      } else if (result.ok) {
        // 多语言站标明语言包数量，避免把首个语言包的顶栏数当成全站
        const scope = result.localeCount > 1 ? `${result.localeCount} 个语言包、` : ""
        console.log(line.ok(`导航校验通过：${scope}顶栏 ${result.navCount} 项、侧栏 ${result.sidebarCount} 组`))
      } else {
        console.error(`⚠️ 导航校验失败（${result.problems.filter((problem) => problem.level === "error").length} 项）`)
      }
      if (options.format !== "json") {
        printDocsProblems(result.problems)
        printRuleOverrides(config.rules)
      }
      if (!result.ok) process.exitCode = 1
    })

  const distCmd = docsCmd.command("dist").description("文档站产物：校验 404 不进站点地图与站内搜索索引（需先构建）")
  distCmd.action(() => {
    distCmd.help()
  })

  distCmd
    .command("check")
    .description("校验构建产物：404 页不进 sitemap 与站内搜索索引（产物缺失时跳过）")
    .option("--dir <path>", `文档目录（默认 ${DOCS_DIR}）`)
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { dir?: string; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      // 目录优先级：CLI --dir > 配置 docs.nav.dir 所在文档目录 > 默认 docs
      const config = resolveDocsCheckConfig()
      const result = checkDocsDist(resolve(options.dir ?? config.nav.dir), { config: config.dist, rules: config.rules })
      if (options.format === "json") {
        printJson(
          jsonEnvelope({
            command: "docs dist check",
            data: { ruleVersion: DIST_RULES_VERSION, skipped: result.skipped, problems: result.problems },
            issues: toDocsIssues(result.problems),
            exitCode: result.ok ? 0 : 1,
          }),
        )
      } else if (result.skipped) {
        console.log(line.hint(`跳过文档站产物校验：未找到 ${config.dist.dir}（需先执行文档站构建）`))
      } else if (result.ok) {
        // 未跑搜索索引断言时如实说明，不宣称未校验的项通过
        console.log(line.ok(result.searchChecked ? "文档站产物校验通过：sitemap 不含 404、搜索索引不含 404 页" : "文档站产物校验通过：sitemap 不含 404（未校验搜索索引）"))
      } else {
        console.error(`⚠️ 文档站产物校验失败（${result.problems.filter((problem) => problem.level === "error").length} 项）`)
      }
      if (options.format !== "json") {
        printDocsProblems(result.problems)
        printRuleOverrides(config.rules)
      }
      if (!result.ok) process.exitCode = 1
    })

  const titlesCmd = docsCmd.command("titles").description("文档站标题与索引：页面 title/H1 一致、目录表链接文案等于目标页标题")
  titlesCmd.action(() => {
    titlesCmd.help()
  })

  titlesCmd
    .command("check")
    .description("校验页面标题与目录表文案（默认动作）")
    .option("--dir <path>", `文档目录（默认 ${DOCS_DIR}）`)
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { dir?: string; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      const config = resolveDocsCheckConfig()
      const docsDir = resolve(options.dir ?? config.nav.dir)
      if (!existsSync(docsDir)) {
        if (options.format === "json") printJson(jsonEnvelope({ command: "docs titles check", data: { skipped: true, reason: `未找到文档目录 ${docsDir}` } }))
        else console.log(line.hint(`未检测到文档站，跳过：${docsDir}`))
        return
      }
      const result = checkDocsTitles(docsDir, { config: config.titles, rules: config.rules })
      if (options.format === "json") {
        printJson(
          jsonEnvelope({
            command: "docs titles check",
            data: { ruleVersion: TITLES_RULES_VERSION, pageCount: result.pageCount, tableCount: result.tableCount, problems: result.problems },
            issues: toDocsIssues(result.problems),
            exitCode: result.ok ? 0 : 1,
          }),
        )
      } else if (result.ok) {
        console.log(line.ok(`标题与索引校验通过：${result.pageCount} 页、${result.tableCount} 个目录表`))
      } else {
        console.error(`⚠️ 标题与索引校验失败（${result.problems.filter((problem) => problem.level === "error").length} 项）`)
      }
      if (options.format !== "json") {
        printDocsProblems(result.problems)
        printRuleOverrides(config.rules)
      }
      if (!result.ok) process.exitCode = 1
    })

  // 裸 `toolkit docs` 与 `docs check`：默认全量校验
  docsCmd
    .command("check")
    .description("文档站全量校验：主题 + 导航 + 产物 + 标题与索引（默认动作）")
    .option("--dir <path>", `文档目录（默认 ${DOCS_DIR}）`)
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { dir?: string; format?: string }) => {
      runDocsCheckAll(options)
    })
  docsCmd
    .option("--dir <path>", `文档目录（默认 ${DOCS_DIR}）`)
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { dir?: string; format?: string }) => {
      runDocsCheckAll(options)
    })
}
