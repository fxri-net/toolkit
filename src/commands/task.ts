// tasks 命令：任务总览 / 归档 / 校验 / 归一化 / 统计 / 导入导出的注册入口与打印
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import type { Command } from "commander"
import { renderSummaryLines, renderTaskBoard } from "../task/list"
import { buildSummary, orderRows, queryTasks } from "../task/query"
import { exportTasks, toJSONData } from "../task/export"
import { importTasks } from "../task/import"
import { archiveTasks, renderArchiveTaskBlock, restoreArchivedTask } from "../task/archive"
import {
  archiveCandidateOptions,
  archiveFilePath,
  checkArchiveCandidates,
  checkArchiveHistory,
  checkPendingArchiveCandidates,
  checkStagedArchiveCandidates,
  checkWorkingTreeArchive,
  fixWorkingTreeArchiveOrder,
  materializeArchiveContent,
  mergeArchiveContent,
  readArchiveFile,
  type ArchiveHistoryCandidate,
} from "../task/archive-maintain"
import { computeStats, computeStatsFromRows, renderStats } from "../task/stats"
import { validateTasks, type CheckIssue } from "../task/validate"
import { checkStagedActiveTasks, stagedTaskDirOutsideRepo, taskDirOutsideRepo } from "../task/staged"
import { externalTaskDirNotice } from "../task/external-dir"
import { checkArchive, fixArchive } from "../task/normalize"
import { createTask, defaultOwner, findActiveTask, updateTask } from "../task/edit"
import { applyRowStatusUpdates, bumpPlanBoundary, isPlanShown, markPlanShown, mergePlanRows, newPlanHash, normalizePlanHash, parsePlanHash, parsePlanRows, parsePlanTable, planDisplayInfo, planHash, planIdFor, planNotePath, planPositionFor, readPlanTable, recordPlanGrant, refreshedPlanTable, refreshPlanStatuses, renderPlanTable, samePlanExceptStatus, samePlanPasted, sweepPlanTemps, writePlanTemp, type PlanRow } from "../task/plan"
import { assertPlanGrantDisplayed, assertPlanStart, collectReferencedPlanHashes, resumePlan, showPlan } from "../task/plan-gate"
import { formatReportText } from "../task/brief"
import { pairWaiverInputs } from "../task/waivers"
import { planPayload } from "../task/plan-json"
import { inferScopeDefault } from "../task/scope-default"
import { isInteractive, reportCancelled, runInteractive, exitOnPromptCancel, INTERACTIVE_EXIT } from "../prompts"
import { askConfirm, askInput, askSelect } from "../cli-ui"
import { todayCompact } from "../date"
import { EXIT } from "../exit-codes"
import type { TaskRow, TaskSummary, TaskView, TaskFilter, ImportTarget } from "../task/types"
import { ALL_STATUSES } from "../task/types"
import { findUntypedChangesetEntries, findUnbulletedChangesetEntries } from "../changelog/format"
import { findConsolidatedChangesets } from "../changelog/changeset-files"
import { resolveEnabled } from "../switch"
import { getConfigSection } from "../config"
import { displayRel, displayTaskReadDir, legacyActiveTaskFiles, resolveTaskPath, resolveTaskReadDirs } from "../task/paths"
import { assertNoPendingReports, archiveReportHint, commitTask, joinMessages, readPendingReports } from "../task/commit"
import { emitArchiveBriefs, markReportShown, presentPendingReport } from "../task/report"
import { acquireArchiveLock, releaseArchiveLock } from "../task/lock"
import { formatVerifySummaryLine, verifyTask } from "../task/verify-task"
import { verifyNoticeLines } from "../task/verify-notice"
import { reviewTasks } from "../task/review"
import { findProjects, resolveProject, workspaceSkipLines, workspaceSkipNotice } from "../scope/project-root"
import { ensureProjectSelected } from "./workspace-project"
import { resolveRedactEnabled } from "../privacy/redact"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import { getCheckWarnings, printJson, resolveLanguages, splitMulti } from "./shared"
import { line, style } from "../term-style"
import { ENV_CHECK_WARN } from "../env"
import { initWorkspace, taskDirConfigValue, assertWorkspaceInitDir, type InitAction, type InitReport } from "../task/init"
import { writeConfigKey } from "../config-edit"
import { applyWorkspaceInitPlan, planWorkspaceInit } from "../workspace/shell"
import { INIT_LINKS } from "../links"

// tasks 域公共选项：目录、脱敏、软告警与严格模式
interface TasksCommonOptions {
  dir?: string
  redact?: boolean
  warn?: boolean
  strict?: boolean
}

// 任务查询选项：总览、统计与导出共用
interface TasksQueryOptions extends TasksCommonOptions {
  view?: string
  owner?: string
  scope?: string
  status?: string
  date?: string
  since?: string
  until?: string
  format?: string
}

// 检测 .changeset 下是否有待发布变更集（排除 README/config）
function hasPendingChangeset(dir = ".changeset"): boolean {
  if (!existsSync(dir)) return false
  try {
    return readdirSync(dir).some((f) => f.endsWith(".md") && f !== "README.md")
  } catch {
    return false
  }
}

// 变更集写法检测（tasks check 早期检测）：扫 .changeset 下待发布变更集，缺类型前缀 / 未加列表标记的文件各转一条 warn 级问题
// 前缀识别遍历全部配置语言，自定义语言不误报；与 changelog 侧 warnUntypedEntries 互补，不在同一命令内重复触发
function changesetPrefixIssues(): CheckIssue[] {
  const langs = Object.values(resolveLanguages())
  // 聚合变更集是硬错误：文件身份被破坏，必须恢复原文件后逐文件润色
  const aggregated = findConsolidatedChangesets(".changeset").map((file) => ({
    level: "error" as const,
    file,
    message: "聚合变更集：润色必须在各自文件内完成，删除该文件并恢复原变更集",
  }))
  return [
    ...aggregated,
    ...findUntypedChangesetEntries(".changeset", langs).map((entry) => ({
      level: "warn" as const,
      file: entry.file,
      line: entry.line,
      message: `变更集条目缺类型前缀（本文件 ${entry.count} 条），建议按「类型：描述」撰写`,
    })),
    ...findUnbulletedChangesetEntries(".changeset").map((entry) => ({
      level: "warn" as const,
      file: entry.file,
      line: entry.line,
      message: `变更集含未加「- 」列表标记的正文行（本文件 ${entry.count} 行），changesets 会并入上一条目；说明性内容请并入条目，逐条写成「- 类型：描述」`,
    })),
  ]
}

// 打印校验结果（check / normalize --check 共用）；带行号的问题输出 file:line 便于编辑器跳转
// emptyMessage=false 时由调用方统一输出结论，避免 error / warn 分段各打一次「未发现问题」
function printIssues(issues: Array<{ file: string; line?: number; message: string }>, options: { emptyMessage?: boolean } = {}) {
  if (issues.length === 0) {
    if (options.emptyMessage !== false) console.log(line.ok("未发现问题"))
    return
  }
  for (const i of issues) {
    console.log(`  ${i.file}${i.line ? `:${i.line}` : ""}: ${i.message}`)
  }
}

// 状态过滤解析与应用：未传 → 跳过；部分非法 → stderr 告警并剔除；全部非法 → 报错退出（返回 false 由调用方 return）
// 合法清单与 ALL_STATUSES 同源，避免两处漂移；告警走 stderr，stdout 留给机器可读输出
function applyStatusFilter(filter: TaskFilter, v?: string): boolean {
  const raw = splitMulti(v)
  if (!raw) return true
  const legal = ALL_STATUSES as readonly string[]
  const values = raw.filter((s) => legal.includes(s))
  const invalid = raw.filter((s) => !legal.includes(s))
  if (values.length === 0) {
    console.error(`⚠️ --status 全部取值非法：${invalid.join("、")}（合法：${ALL_STATUSES.join("/")}）`)
    process.exitCode = 1
    return false
  }
  if (invalid.length > 0) {
    console.warn(`⚠️ 忽略非法状态值：${invalid.join("、")}（合法：${ALL_STATUSES.join("/")}）`)
  }
  filter.status = values
  return true
}

// 计划表标题：正常出表与恢复重印使用不同标识，恢复重印不得冒充正常流程
export function planHeading(id: string, revision: string, reprint = false): string {
  return `${reprint ? "计划（恢复重印）" : "计划"}：${id} · 修订 ${revision}`
}

// 恢复执行重印标题：与正常出表区分
export const PLAN_RESUME_HEADING = "计划表（恢复重印并续租）："

// 注册 tasks 命令：装配点只负责按序调用
export function registerTasksCommands(program: Command): void {
  // tasks 域：任务总览 / 归档 / 校验 / 归一化 / 统计 / 导入导出

  // --row 重复传参累加：需求ID|工作项|原始指令|类型|授权|状态
  const collectRow = (value: string, previous: string[]): string[] => [...previous, value]
  // 通用重复传参累加：豁免、合并记录等成对选项共用
  const collectValue = (value: string, previous: string[]): string[] => [...previous, value]

  // 任务子命令公共选项：目录、脱敏、软告警与严格模式；strictHint 供个别命令覆写严格模式含义
  function addTasksCommonOptions(command: Command, strictHint = "任务目录不存在时报错退出（默认容错为空结果）"): Command {
    return command
      .option("--dir <path>", "任务目录（优先级：CLI 参数 > 配置 task.dir > 默认 .toolkit/task）")
      .option("--redact", "开启隐私脱敏")
      .option("--no-redact", "关闭隐私脱敏")
      .option("--warn", "开启软告警")
      .option("--no-warn", "关闭软告警")
      .option("--strict", strictHint)
  }

  // 任务过滤选项：总览、统计与导出共用
  function addTasksFilterOptions(command: Command): Command {
    return command
      .option("--view <view>", "任务视图：active / archived / all（总览与导出默认 active，stats 默认 all）")
      .option("--owner <name>", "按负责人过滤（逗号分隔多值）")
      .option("--scope <scope>", "按范围过滤（逗号分隔多值）")
      .option("--status <status>", "按状态过滤（逗号分隔多值）")
      .option("--date <date>", "按单日过滤（YYYY-MM-DD，与 --since/--until 互斥）")
      .option("--since <date>", "起始日期（含当天）")
      .option("--until <date>", "结束日期（含当天）")
  }

  // 解析任务上下文：dir 为写入与默认解析位置，readDirs 为只读合并视图目录列表（新目录优先）
  function resolveTasksContext(options: TasksCommonOptions): { redact: boolean; warn: boolean; dir: string; readDirs: string[] } | null {
    const dir = resolveTaskPath(options.dir)
    const readDirs = resolveTaskReadDirs(options.dir)
    if (options.strict && readDirs.every((item) => !existsSync(item))) {
      console.error(`⚠️ 任务目录不存在：${dir}`)
      process.exitCode = 1
      return null
    }
    return {
      redact: resolveRedactEnabled(options.redact),
      warn: resolveEnabled(options.warn, ENV_CHECK_WARN, getCheckWarnings(), true),
      dir,
      readDirs,
    }
  }

  // 解析视图：非法取值置退出码并返回 null
  function resolveTaskView(value: string | undefined, fallback: TaskView): TaskView | null {
    const view = value ?? fallback
    if (!["active", "archived", "all"].includes(view)) {
      console.error(`⚠️ 非法视图「${view}」，仅支持 active / archived / all`)
      process.exitCode = 1
      return null
    }
    return view as TaskView
  }

  // 构造查询过滤：日期互斥与状态逐个校验，非法时返回 null
  function buildTaskFilter(options: TasksQueryOptions): TaskFilter | null {
    if (options.date && (options.since || options.until)) {
      console.error("⚠️ --date 不能与 --since / --until 同时使用")
      process.exitCode = 1
      return null
    }
    const filter: TaskFilter = {}
    filter.owner = splitMulti(options.owner)
    filter.scope = splitMulti(options.scope)
    if (!applyStatusFilter(filter, options.status)) return null
    if (options.date) filter.date = options.date
    if (options.since) filter.since = options.since
    if (options.until) filter.until = options.until
    return filter
  }

  // 总览：视图 + 过滤 + 终端表格 / JSON；command 由调用点给出，区分裸 task 与 task list
  async function runTasksOverview(options: TasksQueryOptions, command: string): Promise<void> {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    if (!assertJsonFormat(options.format)) return
    const view = resolveTaskView(options.view, "active")
    if (!view) return
    const filter = buildTaskFilter(options)
    if (!filter) return
    try {
      const { rows, summary } = queryTasks(ctx.readDirs, view, filter)
      if (options.format === "json") {
        printJson(jsonEnvelope({ command, data: toJSONData(rows, summary, ctx.redact) }))
        return
      }
      renderTaskBoard(rows, summary, view, filter, ctx.redact)
      // 默认视图提示：带过滤但落在待完成视图无结果时，提示归档需要显式 --view（避免误以为过滤不生效）
      const hasFilter = Boolean(options.owner || options.scope || options.status || options.date || options.since || options.until)
      if (!options.view && hasFilter && rows.length === 0) {
        console.log(line.hint("（提示：过滤默认作用于待完成视图，查看归档请加 --view archived 或 --view all）"))
      }
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 当前会话是否位于多仓工作区根：命令据此自动选择批量 / 聚合，不再要求显式参数
  function isWorkspaceContext(): boolean {
    return resolveProject(process.cwd()).source === "workspace"
  }

  // 视图中文名：总览与统计的工作区标题共用
  function viewLabel(view: TaskView): string {
    return view === "active" ? "待完成" : view === "archived" ? "已归档" : "待完成 + 已归档"
  }

  // 工作区总览：逐项目读取各自 task.dir 后分段展示，末尾给合并汇总；JSON 增加项目维度
  function runWorkspaceOverview(options: TasksQueryOptions, command: string): void {
    const repos = workspaceReposOrExit()
    if (repos === null) return
    if (!assertJsonFormat(options.format)) return
    const view = resolveTaskView(options.view, "active")
    if (!view) return
    const filter = buildTaskFilter(options)
    if (!filter) return
    const redact = resolveRedactEnabled(options.redact)
    const boards: Array<{ project: string; dir: string; rows: TaskRow[]; summary: TaskSummary }> = repos.map((repo) => {
      const dirs = resolveTaskReadDirs(undefined, repo)
      const dir = displayTaskReadDir(dirs)
      const { rows, summary } = queryTasks(dirs, view, filter)
      return { project: basename(repo), dir: displayRel(process.cwd(), dir), rows, summary }
    })
    const allRows = orderRows(boards.flatMap((board) => board.rows))
    const summary = buildSummary(allRows)
    if (options.format === "json") {
      const items = boards.flatMap((board) => toJSONData(board.rows, board.summary, redact).items.map((item) => ({ project: board.project, ...item })))
      printJson(
        jsonEnvelope({
          command,
          data: { summary, projects: boards.map((board) => ({ project: board.project, taskDir: board.dir, summary: board.summary })), items },
        }),
      )
      return
    }
    console.log(`任务总览（工作区聚合，${viewLabel(view)}）：\n`)
    for (const board of boards) {
      console.log(`▶ ${board.project}（${board.dir}）`)
      renderTaskBoard(board.rows, board.summary, view, filter, redact, { heading: false, summary: false })
      console.log("")
    }
    console.log(`汇总（${boards.length} 个项目）：`)
    for (const text of renderSummaryLines(summary)) console.log(text)
  }

  // 工作区统计：逐项目查询后合并行数据再算合计，避免平均值按仓加权失真
  function runWorkspaceStats(options: TasksQueryOptions): void {
    const repos = workspaceReposOrExit()
    if (repos === null) return
    if (!assertJsonFormat(options.format)) return
    const view = resolveTaskView(options.view, "all")
    if (!view) return
    const filter = buildTaskFilter(options)
    if (!filter) return
    const boards = repos.map((repo) => {
      const dirs = resolveTaskReadDirs(undefined, repo)
      const dir = displayTaskReadDir(dirs)
      const { rows } = queryTasks(dirs, view, filter)
      return { project: basename(repo), dir: displayRel(process.cwd(), dir), rows }
    })
    const projects = boards.map((board) => ({ project: board.project, taskDir: board.dir, stats: computeStatsFromRows(board.rows, view) }))
    const combined = computeStatsFromRows(boards.flatMap((board) => board.rows), view)
    if (options.format === "json") {
      printJson(jsonEnvelope({ command: "task stats", data: { stats: combined, projects } }))
      return
    }
    console.log("任务统计（工作区聚合；口径：完成日 − 创建日，仅含已完成）")
    console.log(`统计口径：${view === "all" ? "含归档" : view === "active" ? "仅未完成" : "仅已归档"}`)
    for (const project of projects) {
      console.log(`▶ ${project.project}（${project.taskDir}）`)
      for (const text of renderStats(project.stats, { heading: false })) console.log(text)
    }
    console.log(`▶ 合计（${projects.length} 个项目）`)
    for (const text of renderStats(combined, { heading: false })) console.log(text)
  }

  // 整理候选的处置选项：默认推荐合并，拆分与暂不处理由用户改选
  function renderArchiveCandidateOptions(candidate: ArchiveHistoryCandidate): void {
    for (const [index, option] of archiveCandidateOptions(candidate).entries()) {
      console.log(`    ${index + 1}. ${option.label}${option.recommended ? "（推荐）" : ""}`)
      if (option.command) console.log(`       ${option.command}`)
      console.log(`       ${option.effect}`)
    }
  }

  // 归档前检查未提交归档块：TTY 下让用户选择处置方式，非 TTY 只打印并继续
  async function precheckPendingArchive(ctx: { dir: string }): Promise<boolean> {
    const archiveDir = join(ctx.dir, "archive").replace(/\\/g, "/")
    const pending = checkPendingArchiveCandidates(process.cwd(), archiveDir)
    if (pending.length === 0) return true
    console.warn(`⚠️ 归档前发现 ${pending.length} 处未提交的归档块：`)
    for (const candidate of pending) {
      console.warn(`  ${candidate.file}：${candidate.blocks.join("、")}`)
      renderArchiveCandidateOptions(candidate)
    }
    if (!isInteractive()) {
      console.log(line.hint("非交互环境：本次继续归档，未提交块请在提交前处理"))
      return true
    }
    const choice = await askSelect<"merge" | "skip">({
      message: "如何处置未提交的归档块？",
      choices: [
        { name: "合并同类需求的归档块", value: "merge" },
        { name: "暂不处理，继续归档（默认）", value: "skip" },
      ],
      default: "skip",
    })
    if (choice === null) {
      reportCancelled()
      return false
    }
    if (choice !== "skip") {
      console.log(line.hint("请先执行上面的命令处理未提交块，再重新归档"))
      return false
    }
    return true
  }

  // 归档：只归档终结态任务，--dry-run 只预览
  async function runTasksArchive(options: TasksCommonOptions & { dryRun?: boolean; task?: string }): Promise<void> {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    const legacyActive = legacyActiveTaskFiles(process.cwd(), options.dir)
    if (legacyActive.length > 0) {
      console.error(`⚠️ 旧任务区 .tasks/ 仍有 ${legacyActive.length} 个任务（只读兼容）：请先运行 toolkit upgrade 合并迁移后再归档`)
      process.exitCode = 1
      return
    }
    const dryRun = Boolean(options.dryRun)
    if (!dryRun && !(await precheckPendingArchive(ctx))) return
    try {
      const result = archiveTasks(ctx.dir, ctx.redact, { dryRun, warn: ctx.warn, task: options.task })
      // 用户原话与意图判定未补齐：已完成的档被拒绝归档，按失败退出，避免固化落档时点状态
      if (!dryRun && result.blocked && result.blocked.length > 0) {
        console.error(`⚠️ ${result.blocked.length} 个任务因用户原话 / 意图判定未补齐未归档：${result.blocked.join("、")}`)
        process.exitCode = 1
      }
      // 软告警：归档了任务但无待发布变更集（仅真实归档时提示，预演不提示）
      // 只在项目确实使用变更集（存在 .changeset 目录）时提示，不用变更集的项目不打扰
      if (ctx.warn && !dryRun && result.archived > 0 && existsSync(".changeset") && !hasPendingChangeset()) {
        console.warn(`⚠️ ${style.warn("本次归档了任务，但 .changeset 无待发布变更集，")}${style.hint("如需发版请先创建变更集")}`)
      }
      // 归档成功即产出简报：逐任务打印正文，确认提示走 stderr；正文贴出后 --shown 清除记录
      if (!dryRun && result.archived > 0) {
        try {
          const briefs = emitArchiveBriefs(process.cwd(), ctx.dir, result.archivedTasks ?? [])
          for (const brief of briefs) {
            console.log(formatReportText(brief.text))
            console.error(archiveReportHint(brief.task))
          }
        } catch (e) {
          console.error(`⚠️ 归档已完成，但简报写入失败：${(e as Error).message}`)
          process.exitCode = 1
        }
      }
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 校验：任务区 error / warn 双报，存在 error 时退出码 1；--staged 额外校验暂存区
  function runTasksCheck(options: TasksCommonOptions & { staged?: boolean; planOnly?: boolean }): void {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    try {
      const all = validateTasks(ctx.readDirs).issues
      // 计划快速检查：只保留计划相关检查项，供门禁前置步骤只读调用
      const issues = options.planOnly
        ? all.filter((issue) => issue.check?.startsWith("plan-"))
        : ctx.warn
          ? [...all, ...changesetPrefixIssues()]
          : all
      // 任务区在仓库外时，暂存检查与多块候选只认仓库内路径：提示边界并跳过，避免误报或假绿
      const staged = Boolean(options.staged) && !options.planOnly
      const outsideRepo = staged ? taskDirOutsideRepo({ cwd: process.cwd(), taskDir: ctx.dir }) : null
      if (staged) {
        if (outsideRepo) {
          const notice = stagedTaskDirOutsideRepo({ cwd: process.cwd(), taskDir: ctx.dir })
          if (notice) issues.push({ level: "warn", file: ctx.dir, message: notice })
        } else {
          issues.push(
            ...checkStagedActiveTasks({ cwd: process.cwd(), taskDir: ctx.dir }).map((item) => ({
              level: "error" as const,
              file: item.file,
              message: item.message,
            })),
          )
        }
      }
      const errorCount = issues.filter((i) => i.level === "error").length
      console.log("任务校验：")
      console.log(`${errorCount === 0 ? "✔" : "✖"} 错误 ${errorCount} 项`)
      printIssues(issues.filter((i) => i.level === "error"), { emptyMessage: false })
      if (ctx.warn) {
        console.log(`⚠️ 警告 ${issues.length - errorCount} 项`)
        printIssues(issues.filter((i) => i.level === "warn"), { emptyMessage: false })
      } else {
        console.log(line.hint("（软告警已关闭，警告不展示）"))
      }
      if (staged && !outsideRepo) {
        const archiveDir = join(ctx.dir, "archive").replace(/\\/g, "/")
        const candidates = checkStagedArchiveCandidates(process.cwd(), archiveDir)
        if (candidates.length > 0) {
          console.log(`整理候选：${candidates.length} 项（暂存区单提交新增多个归档块）`)
          for (const candidate of candidates) {
            console.log(`  ${candidate.file}：${candidate.blocks.join("、")}`)
            renderArchiveCandidateOptions(candidate)
          }
        }
      }
      if (issues.length === 0) console.log(line.ok("未发现问题"))
      if (errorCount > 0) process.exitCode = 1
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 统计：复用查询过滤参数，输出周期 / 滞留 / 吞吐三类指标
  function runTasksStats(options: TasksQueryOptions): void {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    if (!assertJsonFormat(options.format)) return
    const view = resolveTaskView(options.view, "all")
    if (!view) return
    const filter = buildTaskFilter(options)
    if (!filter) return
    try {
      const stats = computeStats(ctx.readDirs, filter, view)
      if (options.format === "json") printJson(jsonEnvelope({ command: "task stats", data: stats }))
      else for (const line of renderStats(stats)) console.log(line)
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 归一化：默认只读检查，--fix 修复，--check 显式声明只读
  function runTasksNormalize(options: TasksCommonOptions & { fix?: boolean; check?: boolean }): void {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    try {
      if (options.fix && options.check) {
        console.error("⚠️ --fix 与 --check 不能同时使用")
        process.exitCode = 1
        return
      }
      if (options.fix) {
        const result = fixArchive(ctx.dir)
        const bom = result.bomFixed ? `，去除 BOM ${result.bomFixed} 个文件` : ""
        const fields = result.fieldsMigrated ? `，迁移旧字段名 ${result.fieldsMigrated} 行（${result.fieldsFiles ?? 0} 个文件）` : ""
        console.log(line.ok(`已修复 ${result.fixed} 处${bom}${fields}`))
        if (result.issues.length > 0) {
          console.log(line.hint("以下问题需手改："))
          printIssues(result.issues)
        }
        return
      }
      const issues = checkArchive(ctx.dir)
      console.log(`归档归一化检查：发现 ${issues.length} 处问题`)
      // 逐条标注能否自动修复，避免用户反复试 --fix
      printIssues(issues.map((i) => ({ ...i, message: `${i.message}（${i.fixable ? "--fix 可修" : "需手改"}）` })))
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 导出向导：无参数且处于交互终端时，逐步补齐输出位置、格式与视图（ESC 取消）
  async function runExportWizard(): Promise<{ target?: string; format?: string; view?: TaskView } | null> {
    const destination = await askSelect<"stdout" | "file">({
      message: "导出到哪里？",
      choices: [
        { name: "打印到终端（标准输出）", value: "stdout" },
        { name: "保存为文件", value: "file" },
      ],
      default: "stdout",
    })
    if (destination === null) return null
    // 终端不能承载二进制：stdout 只提供文本格式
    const formats: Array<{ name: string; value: "csv" | "json" | "xlsx" }> =
      destination === "stdout"
        ? [
            { name: "JSON", value: "json" },
            { name: "CSV", value: "csv" },
          ]
        : [
            { name: "JSON", value: "json" },
            { name: "CSV", value: "csv" },
            { name: "XLSX", value: "xlsx" },
          ]
    const format = await askSelect<"csv" | "json" | "xlsx">({ message: "导出格式？", choices: formats, default: "json" })
    if (format === null) return null
    let target: string | undefined
    if (destination === "file") {
      const path = await askInput({ message: "文件路径", default: `tasks-${todayCompact()}.${format}` })
      if (path === null || !path.trim()) return null
      target = path.trim()
    }
    const view = await askSelect<TaskView>({
      message: "导出哪些任务？",
      choices: [
        { name: "待完成", value: "active" },
        { name: "已归档", value: "archived" },
        { name: "全部", value: "all" },
      ],
      default: "active",
    })
    if (view === null) return null
    return { target, format, view }
  }

  // 导出：路径可选（省略或 - 输出到标准输出），格式按 --format 或扩展名决定
  async function runTasksExport(targetArg: string | undefined, options: TasksQueryOptions): Promise<void> {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    let target = targetArg
    let format = options.format
    let viewValue = options.view
    // 裸命令进入向导：终端交互时补齐选项，脚本场景直接走标准输出（缺省 json）
    if (!target && !format && isInteractive()) {
      try {
        const choice = await runExportWizard()
        if (!choice) {
          reportCancelled()
          return
        }
        target = choice.target
        format = choice.format
        viewValue = choice.view
      } catch (e) {
        if (exitOnPromptCancel(e)) return
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
        return
      }
    }
    const view = resolveTaskView(viewValue, "active")
    if (!view) return
    const filter = buildTaskFilter(options)
    if (!filter) return
    try {
      const { rows, summary } = queryTasks(ctx.readDirs, view, filter)
      const result = await exportTasks(target, rows, summary, ctx.redact, { format })
      if (result.file) {
        console.log(line.ok(`已导出 ${result.count} 个任务 → ${style.accent(result.file)}`))
      } else {
        // 数据已在 stdout，状态提示走 stderr，避免污染管道
        console.error(line.hint(`已输出 ${result.count} 个任务的 ${result.format.toUpperCase()} 到标准输出`))
      }
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 导入向导：无参数且处于交互终端时，补齐文件、目标与冲突策略
  async function runImportWizard(): Promise<{ file: string; target: ImportTarget; onConflict: "rename" | "skip" } | null> {
    const file = await askInput({ message: "导入文件路径（csv / xlsx / json）" })
    if (file === null || !file.trim()) return null
    const target = await askSelect<ImportTarget>({
      message: "导入到哪个目标？",
      choices: [
        { name: "待完成任务（active）", value: "active" },
        { name: "归档块（archive）", value: "archive" },
      ],
      default: "active",
    })
    if (target === null) return null
    let onConflict: "rename" | "skip" = "rename"
    if (target === "active") {
      const conflict = await askSelect<"rename" | "skip">({
        message: "同名任务文件如何处置？",
        choices: [
          { name: "保留两份（文件名追加序号）", value: "rename" },
          { name: "跳过同名文件", value: "skip" },
        ],
        default: "rename",
      })
      if (conflict === null) return null
      onConflict = conflict
    }
    return { file: file.trim(), target, onConflict }
  }

  // 导入：文件可选（- 从标准输入），格式按 --format 或扩展名决定
  async function runTasksImport(
    fileArg: string | undefined,
    options: TasksCommonOptions & {
      target?: string
      dryRun?: boolean
      owner?: string
      scope?: string
      format?: string
      onConflict?: string
      yes?: boolean
    },
  ): Promise<void> {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    const section = getConfigSection("task")
    const custom = section?.importColumns && typeof section.importColumns === "object" ? (section.importColumns as Record<string, string>) : undefined
    let file = fileArg
    let target = options.target ?? "active"
    let onConflict = options.onConflict ?? "rename"
    if (!file) {
      if (!isInteractive()) {
        console.error("⚠️ 非交互环境需指定导入文件，或用 - 从标准输入读取并加 --format")
        process.exitCode = INTERACTIVE_EXIT
        return
      }
      try {
        const choice = await runImportWizard()
        if (!choice) {
          reportCancelled()
          return
        }
        file = choice.file
        target = choice.target
        onConflict = choice.onConflict
        // 向导补齐后写盘前确认：--yes 可直接跳过；预演用「预演导入」文案
        if (!options.yes) {
          const action = options.dryRun ? "预演导入" : "导入"
          const ok = await askConfirm({ message: `将${action} ${file} 到 ${target}，继续？`, default: true })
          if (ok !== true) {
            reportCancelled()
            return
          }
        }
      } catch (e) {
        if (exitOnPromptCancel(e)) return
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
        return
      }
    }
    if (!["active", "archive"].includes(target)) {
      console.error(`⚠️ 非法导入目标「${target}」，仅支持 active / archive`)
      process.exitCode = 1
      return
    }
    if (!["rename", "skip"].includes(onConflict)) {
      console.error(`⚠️ 非法冲突策略「${onConflict}」，仅支持 rename / skip`)
      process.exitCode = 1
      return
    }
    try {
      await importTasks(file, ctx.dir, {
        owner: options.owner,
        scope: options.scope,
        target: target as ImportTarget,
        dryRun: Boolean(options.dryRun),
        importColumns: custom,
        format: options.format as "csv" | "xlsx" | "json" | undefined,
        onConflict: onConflict as "rename" | "skip",
      })
    } catch (e) {
      console.error(`⚠️ 导入失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  const tasksCmd = program.command("task").description("任务管理")

  // 待交付门禁：有未交付的进度汇报时，阻断会推进任务的写命令；只读与恢复重印放行
  tasksCmd.hook("preSubcommand", (thisCommand, actionCommand) => {
    const name = actionCommand.name()
    const options = (actionCommand.opts?.() ?? {}) as { show?: boolean; fix?: boolean }
    const dir = (thisCommand.opts?.() ?? {}) as { dir?: string }
    // 只读的 archive check 放行；归档写入仍阻断
    const chain = (thisCommand.args ?? []) as string[]
    const allowArchiveCheck = name === "archive" && chain[1] === "check"
    const blocked =
      !allowArchiveCheck &&
      (["add", "update", "archive", "verify", "commit", "import"].includes(name) ||
        (name === "plan" && !options.show) ||
        (name === "normalize" && Boolean(options.fix)))
    if (!blocked) return
    try {
      // 待交付按命令实际任务目录判定：独立 --dir 不受仓库根的报告影响
      assertNoPendingReports(process.cwd(), dir.dir)
    } catch (error) {
      console.error(`⚠️ ${(error as Error).message}`)
      process.exit(1)
    }
  })

  // init 动作标签：逐项如实报告实际动作，替代只讲「会做什么」的固定话术
  const INIT_ACTION_LABEL: Record<InitAction, string> = {
    created: "新建",
    updated: "更新",
    kept: "保持",
    appended: "追加",
    skipped: "跳过",
  }

  // 打印 init 报告：动作前一行写清作用层，逐项列出实际动作与原因，动作后汇总并给下一步
  function printInitReport(report: InitReport, dryRun: boolean): void {
    const tag = dryRun ? "[预演] " : ""
    console.log(`${tag}写入项目层：${report.taskDir}`)
    for (const p of report.products) {
      console.log(`  ${tag}${INIT_ACTION_LABEL[p.action]} ${p.target}${p.detail ? `（${p.detail}）` : ""}`)
      if (p.hint) console.log(line.hint(`    提示：${p.hint}`))
    }
    // 发布型包误打包提醒独立于产物列表：判据与 prepare 钩子是否写入无关（风险不是一种产物动作）
    if (report.publishRiskHint) console.log(line.hint(`提示：${report.publishRiskHint}`))
    const changed = report.products.filter((p) => p.action === "created" || p.action === "updated" || p.action === "appended").length
    console.log("")
    console.log(`${tag}汇总：改动 ${changed} 项 / 保持或跳过 ${report.products.length - changed} 项`)
    if (dryRun) {
      console.log(line.hint("[预演] 未写入任何文件；确认无误后去掉 --dry-run 执行"))
      return
    }
    console.log(line.hint("下一步："))
    // 规范触达第一层是全局技能（不依赖项目内任何文件）；未安装时补一行安装指引，已装不重复打扰
    if (!report.skillsInstalled) {
      console.log(line.hint("  全局技能：未安装，执行 toolkit skill install 启用（规范触达第一层，不依赖项目内文件；toolkit skill status 可查现场）"))
    }
    console.log(line.hint("  本机一览：toolkit status（分域查看用 toolkit task / toolkit skill status）"))
    console.log(line.hint(`  快速开始（在线，可选）：${INIT_LINKS.gettingStarted}`))
    console.log(line.hint(`  完整攻略（在线，可选）：${INIT_LINKS.guide}`))
  }

  // 工作区批量：起点取工作区根或当前仓库根，递归发现下方全部独立项目；找不到才报错
  function workspaceReposOrExit(): string[] | null {
    const info = resolveProject(process.cwd())
    const start = info.source === "workspace" ? info.root : info.gitRoot
    const found = start ? findProjects(start) : null
    const projects = found?.projects ?? []
    // 不可读目录会让批量范围缺失但不阻断：先告警再继续
    const notice = workspaceSkipNotice(found?.skipped)
    if (notice && found) {
      console.error(`⚠️ ${notice}`)
      for (const item of workspaceSkipLines(found.skipped)) console.error(item)
    }
    if (!start || projects.length === 0) {
      console.error("⚠️ 当前目录不是多仓工作区：未发现可批量处理的独立项目")
      process.exitCode = 1
      return null
    }
    if (info.workspaceTruncated) console.error(line.hint("项目数量达到发现上限，清单已截断；可进入更小的目录再执行"))
    return projects.map((project) => project.dir)
  }

  // 把显式 --dir 持久化为项目层 task.dir：相对路径以项目根为基准保存，跨盘时保留绝对路径
  // 值相同不重写；dryRun 只打印将写入的值
  function persistInitDir(projectRoot: string, raw: string, dryRun: boolean): string {
    const value = taskDirConfigValue(projectRoot, raw)
    if (dryRun) {
      console.log(line.hint(`[预演] 将写入项目配置 task.dir = ${value}`))
      return value
    }
    writeConfigKey("project", "task.dir", value, projectRoot)
    console.log(line.ok(`已写入项目配置 task.dir = ${value}`))
    return value
  }

  // 批量 init：逐仓库初始化，单个失败不中断并汇总（产物各自落在子仓库内）
  function runWorkspaceInit(options: { dir?: string; hooks?: boolean; dryRun?: boolean }): void {
    try {
      assertWorkspaceInitDir(options.dir)
    } catch (e) {
      console.error(`⚠️ ${(e as Error).message}`)
      process.exitCode = 1
      return
    }
    const repos = workspaceReposOrExit()
    if (repos === null) return
    let failed = 0
    for (const repo of repos) {
      console.log(line.hint(`▶ ${repo}`))
      try {
        // 逐仓读取该仓自己的 task.dir；显式 --dir 仍按各仓项目根解析
        const report = initWorkspace(resolveTaskPath(options.dir, repo), repo, {
          hooks: options.hooks,
          dryRun: options.dryRun,
        })
        printInitReport(report, Boolean(options.dryRun))
      } catch (e) {
        failed += 1
        console.error(`⚠️ 初始化失败：${(e as Error).message}`)
      }
    }
    // 根壳联动：容器根完成项目初始化后，按检测到的 agent 生成/刷新根路由壳
    const info = resolveProject(process.cwd())
    if (info.source === "workspace") {
      try {
        const plan = planWorkspaceInit(info.root)
        const changed =
          plan.agentsAction !== "unchanged" ||
          Boolean(plan.pointerFile && plan.pointerAction !== "none" && plan.pointerAction !== "unchanged")
        if (changed) {
          if (options.dryRun) {
            console.log(line.hint(`[预演] 根路由壳：AGENTS.md ${plan.agentsAction}${plan.pointerFile ? `；${plan.pointerFile} ${plan.pointerAction}` : ""}`))
          } else {
            applyWorkspaceInitPlan(plan)
            console.log(line.ok(`已刷新根路由壳：AGENTS.md ${plan.agentsAction}${plan.pointerFile ? `；${plan.pointerFile} ${plan.pointerAction}` : ""}`))
          }
        }
      } catch (error) {
        failed += 1
        console.error(`⚠️ 根路由壳刷新失败：${(error as Error).message}`)
      }
    }
    console.log(`汇总：${repos.length} 个仓库，失败 ${failed} 个`)
    if (failed > 0) process.exitCode = 1
  }

  // 批量 check：只读，逐仓库校验并汇总；任一仓库有 error 即退出 1
  function runWorkspaceCheck(): void {
    const repos = workspaceReposOrExit()
    if (repos === null) return
    let errors = 0
    let warns = 0
    for (const repo of repos) {
      const result = validateTasks(resolveTaskReadDirs(undefined, repo), repo)
      errors += result.errorCount
      warns += result.warnCount
      const mark = result.errorCount > 0 ? "✖" : result.warnCount > 0 ? "⚠️" : "✔"
      console.log(`${mark} ${repo}：错误 ${result.errorCount} 项 / 警告 ${result.warnCount} 项`)
      // 逐条打印全部问题：截断会让用户重跑才能看到剩余项，与「一次列全」相悖
      for (const issue of result.issues) console.log(`  [${issue.level}] ${issue.file}：${issue.message}`)
    }
    console.log(`汇总：${repos.length} 个仓库，错误 ${errors} 项 / 警告 ${warns} 项`)
    if (errors > 0) process.exitCode = 1
  }

  // init：初始化项目任务区（生成任务区骨架与忽略 / prepare 钩子，幂等可重复执行；不自动创建项目公约）
  tasksCmd
    .command("init")
    .description("初始化项目任务区（生成任务区骨架，补齐 .gitignore 片段与 prepare 刷新钩子；项目公约由 toolkit charter init 显式创建）")
    .option("--dir <path>", "任务目录（优先级：CLI 参数 > 配置 task.dir > 默认 .toolkit/task）")
    .option("--no-save", "不把显式 --dir 写入项目层配置（默认写入，便于后续命令沿用）")
    .option("--no-hooks", "不写入 package.json 的 prepare 刷新钩子（默认写入，仅当本地依赖含 @fxri/toolkit）")
    .option("--dry-run", "只输出动作清单，不写盘")
    .action(async (options: { dir?: string; save?: boolean; hooks?: boolean; dryRun?: boolean }) => {
      if (isWorkspaceContext() && options.dir === undefined) {
        runWorkspaceInit(options)
        return
      }
      if (options.dir === undefined && !(await ensureProjectSelected())) return
      try {
        // 与其余 task 子命令同口径：初始化时也尊重配置中已声明的外置任务目录
        // 任务区相对路径以项目根为基准；落地位置（.gitignore 等）同样以项目根为准
        const projectRoot = resolveProject(process.cwd()).root
        const taskDir = resolveTaskPath(options.dir)
        const report = initWorkspace(taskDir, projectRoot, {
          hooks: options.hooks,
          dryRun: options.dryRun,
        })
        printInitReport(report, Boolean(options.dryRun))
        // 显式 --dir 默认持久化，后续命令无需重复传参；--no-save 时只初始化
        if (options.dir && options.save !== false) {
          try {
            persistInitDir(projectRoot, options.dir, Boolean(options.dryRun))
          } catch (e) {
            console.error(`⚠️ 任务区已初始化，但写入项目配置失败：${(e as Error).message}`)
            process.exitCode = 1
          }
        }
        const notice = externalTaskDirNotice(taskDir, process.cwd())
        if (notice) console.log(line.hint(notice))
      } catch (e) {
        console.error(`⚠️ 初始化失败：${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  addTasksCommonOptions(tasksCmd)
  addTasksFilterOptions(tasksCmd)
  tasksCmd
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: TasksQueryOptions) => {
      // 工作区根自动聚合；显式 --dir 视为单目标，跳过选仓
      if (isWorkspaceContext() && options.dir === undefined) {
        runWorkspaceOverview(options, "task")
        return
      }
      if (options.dir === undefined && !(await ensureProjectSelected({ readOnly: true }))) return
      await runTasksOverview(options, "task")
    })

  // list 为隐式子命令：`toolkit task list` 等价于裸 `tasks` 看板，补命令名与直觉不一致的入口
  const tasksListCmd = tasksCmd.command("list", { hidden: true })
  addTasksCommonOptions(tasksListCmd)
  addTasksFilterOptions(tasksListCmd)
  tasksListCmd
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: TasksQueryOptions) => {
      if (isWorkspaceContext() && options.dir === undefined) {
        runWorkspaceOverview(options, "task list")
        return
      }
      if (options.dir === undefined && !(await ensureProjectSelected({ readOnly: true }))) return
      await runTasksOverview(options, "task list")
    })

  // 新建任务：TTY 无参进入交互，非 TTY 须显式标题与 --yes
  tasksCmd
    .command("add")
    .description("新建任务档（TTY 无参会交互补齐；非 TTY 须 --title 与 --yes）")
    .option("--dir <path>", "任务目录（优先级：CLI 参数 > 配置 task.dir > 默认 .toolkit/task）")
    .option("--title <text>", "任务标题")
    .option("--owner <name>", "负责人（默认 git user.name / 系统用户名）")
    .option("--scope <scope>", "影响范围（单值，如 cli / docs / skills）")
    .option("--depends-on <keys...>", "依赖的任务键（可多个）")
    .option("--plan <text>", "计划位置行文案")
    .option("--plan-hash <hash>", "计划表标识（YYYYMMDD-<hash>；toolkit task plan 输出）")
    .option("--waive <id>", "门禁豁免检查项（可重复，与 --waive-proof 一一对应）", collectValue, [])
    .option("--waive-proof <sentence>", "对应豁免的用户授权原句（可重复）", collectValue, [])
    .option("--dry-run", "只预览文件路径，不写盘")
    .option("--yes", "非交互确认写入")
    .action(async (options: { dir?: string; title?: string; owner?: string; scope?: string; dependsOn?: string[]; plan?: string; planHash?: string; waive?: string[]; waiveProof?: string[]; dryRun?: boolean; yes?: boolean }) => {
      // 写命令前置守卫：多仓工作区按唯一信号推断，推断不出再交互 / 报错
      if (!(await ensureProjectSelected())) return
      const dir = resolveTaskPath(options.dir)
      let title = options.title?.trim()
      let owner = options.owner?.trim()
      let scope = options.scope?.trim()
      let cancelled = false
      if (isInteractive() && !title) {
        await runInteractive(async () => {
          const titleAnswer = await askInput({ message: "任务标题（ESC 取消）" })
          if (titleAnswer === null) {
            cancelled = true
            return
          }
          title = titleAnswer.trim()
          const ownerAnswer = await askInput({ message: "负责人（ESC 取消）", default: owner ?? defaultOwner() })
          if (ownerAnswer === null) {
            cancelled = true
            return
          }
          owner = ownerAnswer.trim()
          const scopeAnswer = await askInput({ message: "影响范围（单值，ESC 取消）", default: scope ?? inferScopeDefault(dir) })
          if (scopeAnswer === null) {
            cancelled = true
            return
          }
          scope = scopeAnswer.trim()
        })
      }
      if (cancelled) {
        reportCancelled()
        return
      }
      if (!title) {
        console.error("⚠️ 非交互环境须用 --title 指定任务标题")
        process.exitCode = EXIT.INTERACTIVE
        return
      }
      // 非交互环境才要求 --yes：TTY 下已在提示中完成全部字段，直接写入
      if (!options.dryRun && !options.yes && !isInteractive()) {
        console.error("⚠️ 非交互环境写入任务档须显式加 --yes")
        process.exitCode = EXIT.INTERACTIVE
        return
      }
      // 每个任务都必须先出计划表：与转进行中共用同一门禁，非预演时校验计划哈希与缓存
      let planId: string | undefined
      let planExternal = false
      if (!options.dryRun) {
        try {
          const started = assertPlanStart({ cwd: process.cwd(), taskDir: dir, planId: options.planHash, title })
          planId = started.planId
          planExternal = started.external
          if (started.external) console.warn("⚠️ 跨目录建档未找到计划缓存：仅校验哈希非空；建议先在目标任务项目内运行 task plan")
          // 顺带清理无人引用的计划缓存
          sweepPlanTemps(process.cwd(), collectReferencedPlanHashes(dir))
        } catch (e) {
          console.error(`⚠️ ${(e as Error).message}`)
          process.exitCode = 1
          return
        }
      }
      try {
        // 计划哈希存在时必须按标题定位计划行；显式 --plan 只覆盖位置文案，不豁免标题一致性
        const matchedPosition = planId ? planPositionFor(process.cwd(), planId, title) ?? undefined : undefined
        const planText = options.plan ?? matchedPosition
        if (planId && !planExternal && !matchedPosition) {
          console.error("⚠️ 计划表中未唯一定位到任务标题：请让 --title 与计划行工作项名一致（忽略空白差异）")
          process.exitCode = 1
          return
        }
        if (planId && planExternal && !planText) {
          console.warn("⚠️ 计划表中未唯一定位到任务标题，计划位置写为待排期；请核对标题或显式传 --plan")
        }
        const result = createTask({
          dir,
          title,
          owner,
          scope: scope ?? "cli",
          dependsOn: options.dependsOn,
          plan: planText,
          planId,
          waivers: pairWaiverInputs(options.waive, options.waiveProof),
          dryRun: options.dryRun,
        })
        if (result.warning) console.warn(`⚠️ ${result.warning}`)
        if (options.dryRun) console.log(line.hint(`[预演] 将创建任务档：${result.file}`))
        else {
          console.log(line.ok(`已创建任务档：${result.file}`))
          console.log(line.hint("下一步：补齐背景 / 实施方案 / 影响范围 / 验证方式，再运行 toolkit task check"))
          console.log(line.hint("计划表已在上一步生成，授权列为「待授权」：贴表并 --shown 确认展示后结束本轮，等用户对开工闸门的肯定答复；授权到达后运行 toolkit task plan --revise <计划标识> --grant <需求ID> --user-message \"<用户原话>\" 记录授权并重出已授权表，贴出并 --shown 确认后再转进行中；若用户本轮消息已给出开工授权，直接 toolkit task plan --grant <需求ID> --row \"<计划行>\" --user-message \"<原话>\" 一次输出已授权表，不要先出待授权表。"))
        }
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  // 计划表：固定列渲染到 .toolkit/cache/plan，保留 24 小时供校验；--show 重印并续租
  tasksCmd
    .command("plan")
    .description("渲染计划表并输出哈希与标识；--shown 须带 --pasted 正文校验，--show / resume 只重印不标记已确认并作废旧确认；JSON 含 notePath（便笺）与展示状态")
    .option("--row <row>", "计划行（可重复）：需求ID|工作项|原始指令|类型|授权|状态（授权列只填「待授权」，已授权须走 --grant）", collectRow, [])
    .option("--format <format>", "输出格式（json，输出到 stdout；供机器读取）")
    .option("--grant <id>", "记录用户开工授权（可重复，需求 ID）：与 --revise、--user-message 同用；该行改为已授权并重出计划表，旧展示确认随之失效（待授权版须已 --shown 确认展示，否则拒绝）", collectValue, [])
    .option("--user-message <text>", "开工授权原话：与 --grant 同用，逐字记录用户对开工闸门的肯定答复")
    .option("--shown <hash>", "标记计划表已确认：须同时提供 --pasted <表格原文>，与缓存表逐字一致（只证文本一致、不证已贴入回复）")
    .option("--pasted <text>", "确认时必填：与打印表格逐字一致的完整计划表原文")
    .option("--show <hash>", "计划表标识（YYYYMMDD-<hash>）：重印已缓存计划并续租（恢复执行时用；不自动标记已确认，且作废旧展示确认）")
    .option("--revise <hash>", "修订已有计划：沿用计划标识重写表格；省略 --row 时只刷新状态列；非状态列变化时作废展示标记，仅状态变化保留确认")
    .option("--row-status <pair>", "非任务行状态（可重复）：R<n>=状态；仅过程 / 分析行，配合 --revise", collectValue, [])
    .option("--merge-into <hash>", "合并计划：把 --from 的计划行并入目标计划（标题须唯一）")
    .option("--from <hash>", "被合并的来源计划（可重复，与 --merge-into 配合）", collectValue, [])
    .option("--expect-revision <hash>", "乐观锁：当前修订哈希与传入不一致时拒绝写入")
    .action(async (options: { row?: string[]; rowStatus?: string[]; grant?: string[]; userMessage?: string; show?: string; shown?: string; pasted?: string; revise?: string; mergeInto?: string; from?: string[]; expectRevision?: string; format?: string }) => {
      if (!(await ensureProjectSelected({ readOnly: true }))) return
      if (!assertJsonFormat(options.format)) return
      try {
        if (!options.shown && options.pasted !== undefined) throw new Error("--pasted 只能与 --shown 一起使用")
        const cwd = process.cwd()
        const dir = resolveTaskPath(undefined)
        if (options.shown) {
          const hash = normalizePlanHash(options.shown)
          if (!hash) throw new Error(`计划标识格式非法：${options.shown}；应为 YYYYMMDD-<hash>`)
          const table = refreshedPlanTable(cwd, hash, dir)
          if (!table) throw new Error(`计划表缓存不存在：${options.shown}；先出表并贴入回复正文再标记`)
          if (options.pasted === undefined || options.pasted.trim() === "") {
            throw new Error(`计划表 --shown 须同时提供 --pasted <表格原文>：先贴出完整表格，再原样传入`)
          }
          if (!samePlanPasted(table, options.pasted)) {
            throw new Error(`--pasted 与计划表不一致：先原样贴出完整表格再运行 --shown --pasted，未标记已确认`)
          }
          markPlanShown(cwd, hash)
          if (options.format === "json") {
            printJson(jsonEnvelope({ command: "task plan", data: { shown: true, hash, id: planIdFor(cwd, hash) } }))
            return
          }
          console.log(line.ok(`已标记已确认：${planIdFor(cwd, hash)}`))
          return
        }
        if (options.show) {
          const hash = normalizePlanHash(options.show)
          const table = showPlan(cwd, options.show, dir)
          if (!table) throw new Error(`计划表缓存不存在：${options.show}；用 --row 重新出表`)
          // 重印即宣告新的展示边界：旧确认失效，贴出后必须重新确认
          bumpPlanBoundary(cwd, hash)
          if (options.format === "json") {
            printJson(
              jsonEnvelope({
                command: "task plan",
                data: planPayload(table, hash, planIdFor(cwd, hash), planNotePath(cwd, hash), planDisplayInfo(cwd, hash)),
              }),
            )
            return
          }
          console.log(planHeading(planIdFor(cwd, hash), planHash(table), true))
          console.log(table)
          console.log(line.hint(`工具输出用户不可见，必须贴入回复正文；重印已作废旧确认，贴入后运行 toolkit task plan --shown ${planIdFor(cwd, hash)} --pasted "<表格原文>" 解除阻断。`))
          return
        }
        // 合并：把来源计划的行追加到目标计划，标题冲突直接拒绝
        if (options.mergeInto) {
          const targetHash = normalizePlanHash(options.mergeInto)
          const targetTable = targetHash ? readPlanTable(cwd, targetHash) : null
          if (!targetTable) throw new Error(`目标计划不存在或已过期：${options.mergeInto}`)
          if (options.expectRevision && planHash(targetTable) !== normalizePlanHash(options.expectRevision)) {
            throw new Error(`目标计划修订不匹配：当前 ${planHash(targetTable)}，期望 ${options.expectRevision}`)
          }
          if (!(options.from ?? []).length) throw new Error("合并须提供至少一个 --from 来源计划")
          const sourceRows: PlanRow[][] = []
          for (const from of options.from ?? []) {
            const fromHash = normalizePlanHash(from)
            const source = fromHash ? readPlanTable(cwd, fromHash) : null
            if (!source) throw new Error(`来源计划不存在或已过期：${from}`)
            const parsed = parsePlanTable(source)
            if (parsed.error) throw new Error(`${from}：${parsed.error}`)
            sourceRows.push(parsed.rows)
          }
          const merged = mergePlanRows(parsePlanTable(targetTable).rows, sourceRows)
          if (merged.conflicts.length > 0) throw new Error(`合并冲突：任务标题重复「${merged.conflicts.join("、")}」；先改名再合并`)
          const table = renderPlanTable(merged.rows)
          writePlanTemp(cwd, targetHash, table)
          bumpPlanBoundary(cwd, targetHash)
          if (options.format === "json") {
            printJson(
              jsonEnvelope({
                command: "task plan",
                data: planPayload(table, targetHash, planIdFor(cwd, targetHash), planNotePath(cwd, targetHash), planDisplayInfo(cwd, targetHash)),
              }),
            )
            return
          }
          console.log(planHeading(planIdFor(cwd, targetHash), planHash(table)))
          console.log(table)
          console.log(line.hint(`来源计划保留：${(options.from ?? []).join("、") || "未指定"}；请把其任务改挂 ${planIdFor(cwd, targetHash)} 后重新展示。`))
          return
        }
        // 记录用户开工授权：授权列由 --grant 改「已授权」并落盘用户原话，出表方无法预填。
        // 授权列变化即新版本：递增边界序号使旧确认失效，已授权版须贴出并重新确认。
        if ((options.grant ?? []).length > 0) {
          const message = options.userMessage?.trim() ?? ""
          if (!message) throw new Error('--grant 须同时提供 --user-message "<用户原话>"：逐字记录用户对开工闸门的肯定答复')
          const ids = (options.grant ?? []).map((item) => item.trim()).filter(Boolean)
          if (ids.length === 0) throw new Error("--grant 须提供需求 ID，如 --grant R1")
          const hasRows = (options.row ?? []).length > 0
          if (!options.revise && !hasRows) throw new Error("--grant 须配合 --revise <计划标识> 或 --row 使用")
          const hash = options.revise ? normalizePlanHash(options.revise) : newPlanHash(cwd)
          let current = readPlanTable(cwd, hash)
          // 已有待授权表（非本次 --row 首次生成）：授权前须校验该版已确认展示
          const existed = Boolean(current)
          if (!current) {
            if (!hasRows) throw new Error(`计划不存在或已过期：${options.revise}；用 --row 重新出表`)
            // 首次出表即已获授权：内部先生成待授权表、再记录授权，对外只输出已授权表一次
            writePlanTemp(cwd, hash, renderPlanTable(parsePlanRows(options.row ?? [])))
            current = readPlanTable(cwd, hash)
          }
          if (!current) throw new Error("计划表写入失败：请重试")
          const parsed = parsePlanTable(current)
          if (parsed.error) throw new Error(parsed.error)
          const unknown = ids.filter((id) => !parsed.rows.some((row) => row.requirement === id))
          if (unknown.length > 0) throw new Error(`计划表中找不到需求 ID：${unknown.join("、")}`)
          // 待授权版未确认展示即拒绝：先贴表并 --shown 停轮；已获授权则改用 --grant --row 一次出表
          if (options.revise && existed) assertPlanGrantDisplayed({ cwd, hash })
          const table = renderPlanTable(parsed.rows.map((row) => (ids.includes(row.requirement) ? { ...row, authorization: "已授权" } : row)))
          writePlanTemp(cwd, hash, table)
          for (const id of ids) recordPlanGrant(cwd, hash, id, message)
          bumpPlanBoundary(cwd, hash)
          const planId = planIdFor(cwd, hash)
          if (options.format === "json") {
            printJson(
              jsonEnvelope({
                command: "task plan",
                data: { ...planPayload(table, hash, planId, planNotePath(cwd, hash), planDisplayInfo(cwd, hash)), granted: ids },
              }),
            )
            return
          }
          console.log(planHeading(planId, planHash(table)))
          console.log(table)
          console.log(line.hint(`已记录开工授权原话（${ids.join("、")}）：授权列变化已作废旧确认，本表为已授权版，贴入回复正文后运行 toolkit task plan --shown ${planId} --pasted "<表格原文>" 重新确认。`))
          return
        }
        // 非任务行单行状态推进：只允许过程 / 分析行，保留展示确认且不重印表格
        if ((options.rowStatus ?? []).length > 0) {
          if (!options.revise) throw new Error("--row-status 只能与 --revise 一起使用")
          if ((options.row ?? []).length > 0) throw new Error("--row-status 不能与 --row 同时使用")
          const hash = normalizePlanHash(options.revise)
          const current = hash ? readPlanTable(cwd, hash) : null
          if (!current) throw new Error(`计划不存在或已过期：${options.revise}；用 --row 重新出表`)
          if (options.expectRevision && planHash(current) !== normalizePlanHash(options.expectRevision)) {
            throw new Error(`计划修订不匹配：当前 ${planHash(current)}，期望 ${options.expectRevision}`)
          }
          const updates = (options.rowStatus ?? []).map((raw) => {
            const at = raw.indexOf("=")
            if (at <= 0) throw new Error(`--row-status 格式非法：${raw}；应为 R<n>=状态`)
            return { requirement: raw.slice(0, at).trim(), status: raw.slice(at + 1).trim() }
          })
          const planId = planIdFor(cwd, hash)
          const result = applyRowStatusUpdates(current, updates)
          if (result.changed.length > 0) writePlanTemp(cwd, hash, result.table)
          if (options.format === "json") {
            printJson(
              jsonEnvelope({
                command: "task plan",
                data: planPayload(result.table, hash, planId, planNotePath(cwd, hash), planDisplayInfo(cwd, hash)),
              }),
            )
            return
          }
          const summary =
            result.changed.length > 0
              ? result.changed.map((item) => `${item.requirement} ${item.type} ${item.from} → ${item.to}`).join("、")
              : "状态已是最新"
          console.log(line.hint(`仅状态列变化：${planId} 的展示确认已保留，无需重贴；${summary}`))
          return
        }
        // 仅修订且不给 --row：按任务档当前状态刷新状态列，保留展示确认且不重印表格
        if (options.revise && (options.row ?? []).length === 0) {
          const hash = normalizePlanHash(options.revise)
          const current = hash ? readPlanTable(cwd, hash) : null
          if (!current) throw new Error(`计划不存在或已过期：${options.revise}；用 --row 重新出表`)
          if (options.expectRevision && planHash(current) !== normalizePlanHash(options.expectRevision)) {
            throw new Error(`计划修订不匹配：当前 ${planHash(current)}，期望 ${options.expectRevision}`)
          }
          const planId = planIdFor(cwd, hash)
          const table = refreshPlanStatuses(current, dir, planId)
          const changed = !samePlanPasted(current, table)
          if (changed) writePlanTemp(cwd, hash, table)
          if (options.format === "json") {
            printJson(
              jsonEnvelope({
                command: "task plan",
                data: planPayload(table, hash, planId, planNotePath(cwd, hash), planDisplayInfo(cwd, hash)),
              }),
            )
            return
          }
          console.log(
            line.hint(
              `仅状态列变化：${planId} 的展示确认已保留，无需重贴；${changed ? "状态列已按任务档刷新" : "状态已是最新"}`,
            ),
          )
          return
        }
        const rows = parsePlanRows(options.row ?? [])
        if (rows.length === 0) {
          console.error("⚠️ 至少提供一行 --row")
          process.exitCode = 1
          return
        }
        const table = renderPlanTable(rows)
        let hash: string
        // 仅状态列变化时保留展示确认：状态真源在任务档，状态推进不构成新的展示义务
        let statusOnly = false
        if (options.revise) {
          hash = normalizePlanHash(options.revise)
          const current = hash ? readPlanTable(cwd, hash) : null
          if (!current) throw new Error(`计划不存在或已过期：${options.revise}；用 --row 新建计划`)
          if (options.expectRevision && planHash(current) !== normalizePlanHash(options.expectRevision)) {
            throw new Error(`计划修订不匹配：当前 ${planHash(current)}，期望 ${options.expectRevision}`)
          }
          statusOnly = samePlanExceptStatus(current, table)
          // 实质修订宣告新的展示边界；仅状态列推进不构成新的展示义务
          if (!statusOnly) bumpPlanBoundary(cwd, hash)
        } else {
          hash = newPlanHash(cwd)
        }
        // 同一计划已贴过正文时只提示，不再重复打印；机器读取不受抑制
        if (!options.revise && options.format !== "json" && isPlanShown(cwd, hash)) {
          console.log(line.hint(`已确认：${planIdFor(cwd, hash)}（如需重印用 toolkit task plan --show <hash>）`))
          return
        }
        sweepPlanTemps(cwd, collectReferencedPlanHashes(dir))
        writePlanTemp(cwd, hash, table)
        if (options.format === "json") {
          printJson(
            jsonEnvelope({
              command: "task plan",
              data: planPayload(table, hash, planIdFor(cwd, hash), planNotePath(cwd, hash), planDisplayInfo(cwd, hash)),
            }),
          )
          return
        }
        if (statusOnly) {
          console.log(line.hint(`仅状态列变化：${planIdFor(cwd, hash)} 的展示确认已保留，无需重贴；状态以任务档为准`))
          return
        }
        console.log(planHeading(planIdFor(cwd, hash), planHash(table)))
        console.log(table)
        console.log(line.hint("工具输出用户不可见，必须贴入回复正文。若本轮用户消息已给出开工授权：不要贴这张待授权表，直接运行 toolkit task plan --grant <需求ID> --row \"<计划行>\" --user-message \"<原话>\" 一次输出已授权表，只贴那一张（已误调 --row 时丢弃本输出）；尚未授权：贴表并 --shown 确认展示后结束本轮，等用户对开工闸门的肯定答复，授权到达后运行 toolkit task plan --revise <计划标识> --grant <需求ID> --user-message \"<用户原话>\" 记录授权并重出已授权表，贴出并 --shown 确认后再转进行中。"))
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  // 恢复执行：按任务已登记的计划标识重印并续租，避免中断后忘记重印计划表
  addTasksCommonOptions(tasksCmd.command("resume <key>").description("恢复执行：重印任务登记的计划表并续租，作废旧展示确认"))
    .option("--format <format>", "输出格式（json，输出到 stdout；供机器读取）")
    .action((key: string, options: TasksCommonOptions & { format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      const dir = resolveTaskPath(options.dir)
      try {
        const file = findActiveTask(dir, key)
        const content = readFileSync(file, "utf8")
        const result = resumePlan({ cwd: process.cwd(), taskDir: dir, content })
        if (!result.ok) {
          console.error(`⚠️ ${result.detail}`)
          process.exitCode = 1
          return
        }
        const resumedHash = parsePlanHash(content)
        // 恢复重印即宣告新的展示边界：继续执行前须重新贴出并确认
        bumpPlanBoundary(process.cwd(), resumedHash)
        if (options.format === "json") {
          printJson(
            jsonEnvelope({
              command: "task resume",
              data: planPayload(
                result.table ?? "",
                resumedHash,
                planIdFor(process.cwd(), resumedHash),
                planNotePath(process.cwd(), resumedHash),
                planDisplayInfo(process.cwd(), resumedHash),
              ),
            }),
          )
          return
        }
        console.log(PLAN_RESUME_HEADING)
        console.log(result.table)
        console.log(
          line.hint(
            `工具输出用户不可见，必须贴入回复正文；重印已作废旧确认，贴入后运行 toolkit task plan --shown ${planIdFor(process.cwd(), resumedHash)} --pasted "<表格原文>" 解除开工阻断。`,
          ),
        )
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  // 更新任务：只改 frontmatter 字段，正文原样保留
  tasksCmd
    .command("update <key>")
    .description("更新任务字段与状态（非交互写入须 --yes）；转进行中须带 --plan-hash 与意图判定「执行」的用户原话")
    .option("--dir <path>", "任务目录（优先级：CLI 参数 > 配置 task.dir > 默认 .toolkit/task）")
    .option("--status <status>", `状态：${ALL_STATUSES.join(" / ")}`)
    .option("--owner <name>", "负责人")
    .option("--scope <scope>", "影响范围（单值）")
    .option("--depends-on <keys...>", "依赖的任务键（可多个；传空清除）")
    .option("--completed <time>", "完成时间 YYYY-MM-DD HH:mm:ss（终态必填；只有时分会被拒绝）")
    .option("--plan-hash <hash>", "计划表标识（YYYYMMDD-<hash>；转进行中必填，须与任务档「> 计划」一致且缓存未过期）")
    .option("--user-message <text>", "用户原话：逐字记录用户消息，不改写；转进行中 / 阻塞 / 已完成时必填")
    .option("--intent <intent>", "意图判定：执行 / 讨论 / 无需执行；由 AI 判定，与 --user-message 成对必填")
    .option("--intent-note <text>", "判定说明：混合需求时写清执行项与讨论项的分拆（可选）")
    .option("--waive <id>", "门禁豁免检查项（可重复，与 --waive-proof 一一对应）", collectValue, [])
    .option("--waive-proof <sentence>", "对应豁免的用户授权原句（可重复）", collectValue, [])
    .option("--dry-run", "只预览将改动的字段，不写盘")
    .option("--yes", "非交互确认写入")
    .action(async (key: string, options: { dir?: string; status?: string; owner?: string; scope?: string; dependsOn?: string[]; completed?: string; planHash?: string; userMessage?: string; intent?: string; intentNote?: string; waive?: string[]; waiveProof?: string[]; dryRun?: boolean; yes?: boolean }) => {
      if (!(await ensureProjectSelected())) return
      const dir = resolveTaskPath(options.dir)
      // 非交互环境才要求 --yes：TTY 下直接按显式参数写入
      if (!options.dryRun && !options.yes && !isInteractive()) {
        console.error("⚠️ 非交互环境写入任务档须显式加 --yes")
        process.exitCode = EXIT.INTERACTIVE
        return
      }
      try {
        const result = updateTask({
          dir,
          key,
          status: options.status,
          owner: options.owner,
          scope: options.scope,
          dependsOn: options.dependsOn,
          completed: options.completed,
          planId: options.planHash,
          userMessage: options.userMessage,
          intent: options.intent,
          intentNote: options.intentNote,
          waivers: options.waive?.length || options.waiveProof?.length ? pairWaiverInputs(options.waive, options.waiveProof) : undefined,
          dryRun: options.dryRun,
        })
        if (options.dryRun) console.log(line.hint(`[预演] 将更新：${result.file}${result.changes.length > 0 ? `（${result.changes.join("、")}）` : "（无变化）"}`))
        else console.log(line.ok(`已更新任务：${result.file}${result.changes.length > 0 ? `（${result.changes.join("、")}）` : "（无变化）"}`))
        if (!options.dryRun && options.status === "进行中") console.log(line.hint("计划表已确认展示；状态推进不重贴计划表。"))
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  // 归档合并记录：把被吸收任务的条目渲染成 `## 过程摘要` 追加到终态块，重复执行幂等
  function runArchiveMerge(
    options: TasksCommonOptions & {
      date: string
      target: string
      absorbed: string[]
      conclusion: string[]
      dropAbsorbed?: boolean
      dryRun?: boolean
    },
  ): void {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    try {
      const file = archiveFilePath(ctx.dir, options.date)
      if (!existsSync(file)) throw new Error(`归档文件不存在：${file}`)
      // 与归档、归一化共用排他锁：预演只读不加锁，落盘写入前获取，防止并发写者互相覆盖
      const lockFd = options.dryRun ? null : acquireArchiveLock(ctx.dir)
      if (!options.dryRun && lockFd === null) throw new Error("检测到归档锁 .archive.lock，可能有并发写操作正在进行，本次已跳过")
      try {
        const result = mergeArchiveContent(
          readArchiveFile(file),
          { target: options.target, absorbed: options.absorbed, conclusions: options.conclusion },
          Boolean(options.dropAbsorbed),
        )
        const summary = result.added.length > 0 ? `新增 ${result.added.length} 条合并记录` : "合并记录已是最新，无需追加"
        const dropNote = result.dropped.length > 0 ? `，删除被吸收块 ${result.dropped.length} 个` : ""
        if (options.dryRun) {
          console.log(line.hint(`（预演）${summary}${dropNote}`))
          return
        }
        writeFileSync(file, result.text, "utf8")
        console.log(line.ok(`已更新「${options.target}」所在归档：${summary}${dropNote}`))
      } finally {
        if (lockFd !== null) releaseArchiveLock(ctx.dir, lockFd)
      }
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 按块物化：输出只含指定块的归档文本，块序与格式由渲染器决定
  function runArchiveMaterialize(
    options: TasksCommonOptions & { date: string; include: string[]; until?: string; out?: string },
  ): void {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    try {
      const file = archiveFilePath(ctx.dir, options.date)
      if (!existsSync(file)) throw new Error(`归档文件不存在：${file}`)
      const include = options.include ?? []
      if (include.length === 0 && !options.until) throw new Error("需指定 --include（点名任务）或 --until（按完成时间截止）")
      const result = materializeArchiveContent(readArchiveFile(file), { include, until: options.until })
      if (result.missing.length > 0) throw new Error(`归档中找不到任务：${result.missing.join("、")}`)
      if (options.out) {
        writeFileSync(options.out, result.text, "utf8")
        console.log(line.ok(`已写出 ${options.out}`))
        return
      }
      process.stdout.write(result.text)
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  // 归档落位校验：默认只查本地工作区（相对 HEAD 未提交的归档变化），--range 为可选历史审计；
  // --fix 只重排存在未提交改动的归档文件；同时输出整理候选（单提交多块、工作区未提交块），候选不阻断
  function runArchiveHistoryCheck(options: TasksCommonOptions & { range?: string; pending?: boolean; fix?: boolean; format?: string }): void {
    const ctx = resolveTasksContext(options)
    if (!ctx) return
    if (!assertJsonFormat(options.format)) return
    // 任务区在仓库外：归档文件不进仓库，提交范围与工作区扫描都覆盖不到，显式跳过而非报错
    const outsideRepo = taskDirOutsideRepo({ cwd: process.cwd(), taskDir: ctx.dir })
    if (outsideRepo) {
      console.log(`归档落位检查：跳过（任务区在仓库外：${outsideRepo.taskDir}；git 提交范围校验只覆盖仓库内文件）`)
      return
    }
    try {
      // git 只认仓库相对路径的斜杠形态，Windows 下先归一，避免 pathspec 不匹配
      const archiveDir = join(ctx.dir, "archive").replace(/\\/g, "/")
      const scope = options.range ? `历史审计 ${options.range}` : "本地工作区"
      // --fix 只在本地口径生效：历史审计属只读检查
      if (options.fix && !options.range) {
        const fixed = fixWorkingTreeArchiveOrder(process.cwd(), archiveDir)
        if (fixed.length > 0) console.log(line.ok(`已按完成时间降序重排 ${fixed.length} 个归档文件：${fixed.join("、")}`))
        else console.log(line.hint("（修复）未发现需要重排的未提交归档块"))
      }
      const issues = options.range
        ? checkArchiveHistory(process.cwd(), options.range, archiveDir)
        : checkWorkingTreeArchive(process.cwd(), archiveDir)
      const candidates = [
        ...(options.range ? checkArchiveCandidates(process.cwd(), options.range, archiveDir) : []),
        ...(options.pending || !options.range ? checkPendingArchiveCandidates(process.cwd(), archiveDir) : []),
      ]
      if (options.format === "json") {
        printJson(
          jsonEnvelope({
            command: "task archive check",
            data: { scope: options.range ?? "working", range: options.range ?? null, pending: Boolean(options.pending) || !options.range, issues, candidates },
          }),
        )
      } else {
        console.log(`归档落位检查（${scope}）：发现 ${issues.length} 处问题`)
        for (const issue of issues) console.log(`  ${issue.commit} ${issue.file}：${issue.message}`)
        if (candidates.length > 0) {
          console.log(`整理候选：${candidates.length} 项（不阻断，由整理流程判断是否需要处理）`)
          for (const candidate of candidates) {
            const where = candidate.commit ? `${candidate.commit} ${candidate.file}` : `未提交 ${candidate.file}`
            const reason = candidate.kind === "multi-block" ? "单提交新增多个块" : "工作区未提交块"
            console.log(`  ${where}：${reason}（${candidate.blocks.join("、")}）`)
          }
        }
        if (issues.length === 0 && candidates.length === 0) console.log(line.ok("未发现问题"))
      }
      if (issues.length > 0) process.exitCode = 1
    } catch (e) {
      console.error(`⚠️ 操作失败：${(e as Error).message}`)
      process.exitCode = 1
    }
  }

  const archiveCmd = addTasksCommonOptions(tasksCmd.command("archive").description("归档已完成任务；子命令 merge / materialize / check / render / restore 用于归档整理"))
    .option("--dry-run", "预演（只预览，不落盘）")
    .option("--task <key>", "只归档指定任务（任务键）")
    .action(async (options: TasksCommonOptions & { dryRun?: boolean; task?: string }) => {
      if (!(await ensureProjectSelected())) return
      await runTasksArchive(options)
    })

  addTasksCommonOptions(archiveCmd.command("restore <key>").description("把尚未提交的归档块还原为 active 任务档，便于修正登记后重验重归档"))
    .option("--dry-run", "预演（只预览，不落盘）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((key: string, options: TasksCommonOptions & { dryRun?: boolean; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      const dir = resolveTaskPath(options.dir)
      try {
        const result = restoreArchivedTask(dir, key, process.cwd(), { dryRun: Boolean(options.dryRun) })
        if (options.format === "json") {
          printJson(jsonEnvelope({ command: "task archive restore", data: result }))
          return
        }
        const lead = result.dryRun ? "[预演] 将还原任务档：" : "已还原任务档："
        console.log(line.ok(`${lead}${result.file}`))
        if (!result.dryRun) console.log(line.hint(`下一步：修正登记后重跑 toolkit task verify ${key}，再 toolkit task archive --task ${key}`))
      } catch (e) {
        console.error(`⚠️ 操作失败：${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  addTasksCommonOptions(archiveCmd.command("merge").description("渲染合并记录：把被吸收任务写成 `## 过程摘要` 追加到终态块"))
    .requiredOption("--date <date>", "归档日期（YYYYMMDD）")
    .requiredOption("--target <title>", "终态任务标题（完整任务键）")
    .option("--absorbed <title>", "被吸收任务标题，可重复传入", collectValue, [])
    .option("--conclusion <text>", "与 --absorbed 一一对应的单句结论", collectValue, [])
    .option("--drop-absorbed", "同时删除被吸收块")
    .option("--dry-run", "预演（只预览，不落盘）")
    .action((options: TasksCommonOptions & Record<string, never>) => {
      runArchiveMerge(options as never)
    })

  addTasksCommonOptions(archiveCmd.command("materialize").description("按块物化归档：输出只含指定块或截至某时刻的归档文本，块序由渲染器决定"))
    .requiredOption("--date <date>", "归档日期（YYYYMMDD）")
    .option("--include <title>", "要保留的任务标题，可重复传入", collectValue, [])
    .option("--until <time>", "按完成时间截止（YYYY-MM-DD HH:mm:ss）；与 --include 同时给出时以 --include 为准")
    .option("--out <file>", "写出到文件；省略则打印到标准输出")
    .action((options: TasksCommonOptions & Record<string, never>) => {
      runArchiveMaterialize(options as never)
    })

  addTasksCommonOptions(archiveCmd.command("render <file>").description("只读离线渲染任务档的归档块文本（不校验验收戳、不写任务区与归档）"))
    .action((file: string, options: TasksCommonOptions & Record<string, never>) => {
      const ctx = resolveTasksContext(options)
      if (!ctx) return
      try {
        process.stdout.write(`${renderArchiveTaskBlock(file, ctx.redact)}\n`)
      } catch (e) {
        console.error(`⚠️ 操作失败：${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  addTasksCommonOptions(archiveCmd.command("check").description("归档落位校验：默认检查本地未提交的归档变化，--range 为历史审计；输出整理候选"))
    .option("--range <range>", "可选：按提交范围做历史审计（如 base..HEAD），不重放时只查本地工作区")
    .option("--pending", "同时扫描工作区未提交的归档块")
    .option("--fix", "按完成时间降序重排存在未提交改动的归档文件（仅本地口径）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: TasksCommonOptions & Record<string, never>) => {
      runArchiveHistoryCheck(options as never)
    })

  addTasksCommonOptions(
    tasksCmd.command("verify <key>").description("改动面验收：任务登记文件的 lint、映射测试、技能 / 文档校验、未登记业务改动与任务档体检"),
    "未登记业务改动时阻断（默认仅提示）",
  )
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (key: string, options: TasksCommonOptions & { strict?: boolean; format?: string }) => {
      if (!(await ensureProjectSelected({ readOnly: true }))) return
      // 文本模式实时转发验收步骤日志到 stderr；JSON 模式只捕获，stdout 仅输出 JSON
      const streaming = options.format !== "json"
      const streamedSteps = new Set<string>()
      const result = await verifyTask({
        taskDir: resolveTaskPath(options.dir),
        key,
        strict: options.strict,
        stream: streaming,
        onStep: streaming
          ? (event) => {
              if (event.type === "start") {
                streamedSteps.add(event.name)
                process.stderr.write(`\n▶ ${event.name} 开始（实时输出）\n`)
              } else {
                process.stderr.write(`${event.ok ? "✔" : "✖"} ${event.name}（${(event.seconds ?? 0).toFixed(1)}s）\n`)
              }
            }
          : undefined,
      })
      if (options.format === "json") {
        console.log(JSON.stringify({ schemaVersion: "1.0", command: "task verify", code: result.ok ? 200 : 500, message: result.ok ? "通过" : "失败", data: result }, null, 2))
      } else {
        for (const step of result.steps) console.log(formatVerifySummaryLine(step, streamedSteps.has(step.name)))
        for (const warning of result.warnings) console.warn(`⚠️ ${warning}`)
        for (const notice of verifyNoticeLines({ cwd: process.cwd(), unmatched: result.plan.unmatched, steps: result.steps })) {
          console.log(notice)
        }
      }
      if (!result.ok) process.exitCode = 1
    })

  addTasksCommonOptions(tasksCmd.command("commit <key>").description("按任务登记文件提交：临时索引，工作区其余改动不参与"))
    .requiredOption(
      "-m, --message <text>",
      "提交信息（类型：描述，可重复，首条作标题）",
      (value: string, previous: string[]) => [...previous, value],
      [] as string[],
    )
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (key: string, options: TasksCommonOptions & { message: string[]; format?: string }) => {
      if (!(await ensureProjectSelected())) return
      const dir = resolveTaskPath(options.dir)
      try {
        const result = commitTask({ taskDir: dir, key, message: joinMessages(options.message) })
        if (options.format === "json") {
          console.log(JSON.stringify({ schemaVersion: "1.0", command: "task commit", code: 200, message: "已提交", data: result }, null, 2))
        } else {
          console.log(line.ok(`已提交 ${result.commit}：${result.paths.length} 个文件（工作区未参与 ${result.excluded} 项）`))
        }
        if (result.excluded > 0) console.warn(`⚠️ 工作区另有 ${result.excluded} 项改动未参与本次提交`)
        for (const warning of result.warnings) console.warn(`⚠️ ${warning}`)
        // 任务区在仓库外：归档不进项目仓库，只提示边界，不阻断代码提交
        if (result.external) console.warn("⚠️ 任务区在仓库外：归档不随本次提交，留在任务库")
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  addTasksCommonOptions(tasksCmd.command("report [task]").description("汇报：打印待交付汇报；贴入回复正文后 --shown 标记确认并删除记录"))
    .option("--shown [task]", "标记已确认并删除待交付记录（须先打印；只校验传入正文与打印逐字一致；只有一个时可省略任务键）")
    .option("--pasted <text>", "确认时必填：与打印正文逐字一致的完整正文")
    .option("--format <format>", "输出格式（json，输出到 stdout；返回 data.items）")
    .action((task: string | undefined, options: TasksCommonOptions & { shown?: string | boolean; pasted?: string; format?: string }) => {
      const cwd = process.cwd()
      // --pasted 只服务 --shown 的完整性校验，单独使用视为误用
      if (options.shown === undefined && options.pasted !== undefined) {
        console.error("⚠️ --pasted 只能与 --shown 一起使用")
        process.exitCode = 1
        return
      }
      // 标记已确认：传入正文与打印逐字一致后删除待交付记录；未打印过拒绝
      if (options.shown !== undefined) {
        const shownKey = typeof options.shown === "string" ? options.shown : task
        try {
          const shown = markReportShown(cwd, shownKey, options.pasted)
          if (options.format === "json") {
            printJson(jsonEnvelope({ command: "task report", data: { shown } }))
          } else if (shown.length === 0) {
            console.log("无待交付汇报")
          } else {
            console.log(`已标记已确认并清除待交付：${shown.join("、")}`)
          }
        } catch (e) {
          console.error(`⚠️ ${(e as Error).message}`)
          process.exitCode = 1
        }
        return
      }
      // 机器读取：只列出 items，不消耗待交付记录
      if (options.format === "json") {
        const items = readPendingReports(cwd).map(({ task: key, reportText, createdAt, printedAt }) => ({
          task: key,
          reportText,
          createdAt,
          printedAt,
        }))
        printJson(jsonEnvelope({ command: "task report", data: { items } }))
        return
      }
      try {
        const presented = presentPendingReport(cwd, task)
        if (!presented) {
          console.log("无待交付汇报")
          return
        }
        // 同一记录已打印过：不再重复输出正文，只提示等待确认
        if (presented.alreadyPrinted) {
          console.error(`【提示】正文已打印，待确认：${presented.task}；先贴入回复，再运行 toolkit task report ${presented.task} --shown --pasted "<正文>"`)
          return
        }
        console.log(formatReportText(presented.reportText))
        console.error(line.hint(`【提示】正文已打印；先贴入回复一次，再运行 toolkit task report ${presented.task} --shown --pasted "<正文>"`))
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  addTasksCommonOptions(tasksCmd.command("check").description("校验任务区：规则与变更集写法，存在错误时退出码 1"))
    .option("--staged", "同时校验暂存区：active 任务档默认不入库（先归档再提交）")
    .option("--plan-only", "只校验计划表结构与落档一致性（供门禁前置步骤只读调用）")
    .action(async (options: TasksCommonOptions & { staged?: boolean; planOnly?: boolean }) => {
      if (isWorkspaceContext() && options.dir === undefined) {
        runWorkspaceCheck()
        return
      }
      // 只读命令同样按唯一信号推断；推断不出只报候选，不改退出码；显式 --dir 按单目标处理
      if (options.dir === undefined && !(await ensureProjectSelected({ readOnly: true }))) return
      runTasksCheck(options)
    })

  addTasksCommonOptions(tasksCmd.command("review").description("任务取证：只读输出重复候选 / 校验证据 / 计划一致性 / 触达面命中，供复核与建档使用"))
    .option("--keyword <word>", "触达面命中关键词（可重复；只扫 active 正文，不写盘）", collectValue, [])
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: TasksCommonOptions & { keyword?: string[]; format?: string }) => {
      if (isWorkspaceContext() && options.dir === undefined) {
        console.error("⚠️ 任务取证不支持容器级汇总；请进入具体项目会话或用 --dir 指定任务目录")
        process.exitCode = 1
        return
      }
      if (options.dir === undefined && !(await ensureProjectSelected({ readOnly: true }))) return
      if (!assertJsonFormat(options.format)) return
      const ctx = resolveTasksContext(options)
      if (!ctx) return
      try {
        const evidence = reviewTasks(ctx.readDirs, process.cwd(), options.keyword ?? [])
        printJson(jsonEnvelope({ command: "task review", data: evidence }))
      } catch (e) {
        console.error(`⚠️ 取证失败：${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  addTasksCommonOptions(tasksCmd.command("normalize").description("任务区归一化：默认只读检查，--fix 修复（含去 BOM）"))
    .option("--fix", "修复归档块问题与文件 BOM")
    .option("--check", "只读检查（默认行为，与 --fix 互斥）")
    .action(async (options: TasksCommonOptions & { fix?: boolean; check?: boolean }) => {
      if (!(await ensureProjectSelected({ readOnly: !options.fix }))) return
      runTasksNormalize(options)
    })

  addTasksFilterOptions(addTasksCommonOptions(tasksCmd.command("stats").description("任务统计：周期 / 滞留 / 吞吐")))
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: TasksQueryOptions) => {
      if (isWorkspaceContext() && options.dir === undefined) {
        runWorkspaceStats(options)
        return
      }
      if (options.dir === undefined && !(await ensureProjectSelected({ readOnly: true }))) return
      runTasksStats(options)
    })

  addTasksFilterOptions(addTasksCommonOptions(tasksCmd.command("export").description("导出任务（文件或标准输出；csv / xlsx / json）")))
    .argument("[path]", "导出文件路径；省略或 - 输出到标准输出（缺省 json）")
    .option("--format <format>", "导出格式：csv / xlsx / json（缺省按扩展名；标准输出缺省 json）")
    .action(async (path: string | undefined, options: TasksQueryOptions) => {
      if (!(await ensureProjectSelected({ readOnly: true }))) return
      await runTasksExport(path, options)
    })

  addTasksCommonOptions(tasksCmd.command("import").description("从文件或标准输入导入任务（csv / xlsx / json）"))
    .argument("[file]", "导入文件路径；- 从标准输入读取")
    .option("--format <format>", "来源格式：csv / xlsx / json（缺省按扩展名；标准输入必填）")
    .option("--target <target>", "导入目标：active / archive（默认 active）")
    .option("--owner <name>", "导入时统一赋值负责人")
    .option("--scope <scope>", "导入时统一赋值范围")
    .option("--on-conflict <mode>", "同名任务文件冲突策略：rename / skip（默认 rename）")
    .option("--yes", "向导补齐后跳过写入前确认")
    .option("--dry-run", "预演（只预览，不落盘）")
    .action(
      async (
        file: string | undefined,
        options: TasksCommonOptions & {
          target?: string
          dryRun?: boolean
          owner?: string
          scope?: string
          format?: string
          onConflict?: string
          yes?: boolean
        },
      ) => {
        if (!(await ensureProjectSelected())) return
        await runTasksImport(file, options)
      },
    )
}
