// status 命令：整体状态的只读聚合入口与打印
import type { Command } from "commander"
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { collectStatus, type StatusIssue, type StatusReport, type StatusSection } from "../status"
import { foldHome, foldHomeInText } from "../config-status"
import { checkDoc, resolveDocOptions } from "../changelog/doc"
import { checkDocsTheme } from "../docs/theme"
import { inspectRuleSync } from "../rules/sync"
import { detectUpgradeItems } from "../upgrade/detect"
import type { UpgradeItem } from "../upgrade/types"
import {
  PROJECT_SOURCE_LABELS,
  WORKSPACE_BASIS_LABELS,
  inferWorkspaceProject,
  resolveProject,
  setProjectOverride,
  workspaceRepoLines,
  type WorkspaceChoice,
} from "../scope/project-root"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import { line } from "../term-style"
import { inspectWorkspaceShell, type WorkspaceShellInspection } from "../workspace/shell"
import { currentAgentProjectDir } from "../conventions/entry"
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

// 项目根行：所有命令落点与体检的基准，agent 依此判断自己在哪个项目内
// 工作区按唯一信号推断命中时，依据写推断口径，避免误标成「显式指定」
function projectLine(report: StatusReport, inference: WorkspaceChoice | null): string {
  const basis = inference ? `多仓工作区 · ${WORKSPACE_BASIS_LABELS[inference.basis]}` : PROJECT_SOURCE_LABELS[report.project.source]
  return `项目根：${foldHome(report.project.root)}（依据：${basis}）`
}

// 根路由壳状态行：容器现场才出现；只提示，不改变 status 退出码
function shellLine(shell: WorkspaceShellInspection): string {
  const label =
    shell.state === "up-to-date" ? "已同步" : shell.state === "drift" ? "已过期" : shell.state === "missing" ? "缺失" : "不适用"
  const detail = shell.issues.map((issue) => issue.message)
  return `根路由壳：${label}${detail.length > 0 ? `（${detail.join("；")}）` : ""}`
}

// 当前 agent 项目技能目录：缺失时给一行提示，不参与退出码
function agentDirLine(report: StatusReport): string | null {
  const dir = currentAgentProjectDir(report.project.root)
  if (!dir) return null
  const missing = !existsSync(join(report.project.root, dir))
  return `当前 agent 技能目录：${dir}（${missing ? "缺失，运行 toolkit task init 可补齐" : "存在"}）`
}

// 体检失败不让 status 崩溃：转成一条 error 级现场，仍按只读展示
function inspectShellSafe(root: string): WorkspaceShellInspection {
  try {
    return inspectWorkspaceShell(root)
  } catch (error) {
    return {
      root,
      state: "drift",
      issues: [{ code: "inspect-failed", level: "error", message: (error as Error).message }],
      agent: "generic",
      detectedBy: "未识别",
      schemaVersion: null,
      agentsFile: "",
      pointerFile: null,
      truncated: false,
      skipped: [],
    }
  }
}

// 文本报告：一句话结论 + 逐区块摘要 + 待处理项；路径折叠 home 前缀避免泄露本机目录结构
function printStatusText(report: StatusReport, inference: WorkspaceChoice | null, shell: WorkspaceShellInspection | null): void {
  // 多仓工作区未推断出唯一项目：不在工作区根聚合，列出候选（附改动数与初始化状态）与选择方式
  if (report.project.source === "workspace") {
    console.log(`toolkit status ${report.version}`)
    console.log(`起点：${foldHome(report.cwd)}`)
    console.log(projectLine(report, null))
    if (shell) console.log(shellLine(shell))
    const workspaceAgent = agentDirLine(report)
    if (workspaceAgent) console.log(workspaceAgent)
    console.log("")
    console.log("当前目录是多仓工作区（自身无仓库），无法唯一确定项目：")
    for (const repoLine of workspaceRepoLines(report.project.workspace ?? [], true)) console.log(repoLine)
    if (report.project.workspaceTruncated) console.log(line.hint("项目数量达到发现上限，清单已截断；可进入更小的目录再查看"))
    console.log(line.hint("进入其中一个仓库执行，或加 --project <路径> 指定项目根"))
    // 结构性隔离：容器会话按只读汇总使用，规范与写入按项目会话生效
    console.log(line.hint("容器会话按只读汇总使用：规范与写入按项目会话生效，改代码请进入项目单独开会话"))
    return
  }
  if (!report.initialized) {
    console.log(`当前目录未初始化：未找到任务区 ${report.tasksDir}`)
    console.log(projectLine(report, inference))
    if (shell) console.log(shellLine(shell))
    const uninitAgent = agentDirLine(report)
    if (uninitAgent) console.log(uninitAgent)
    if (inference) console.log(line.hint("按推断选中的项目，可在命令后加 --project 覆盖"))
    console.log(line.hint("下一步：运行 toolkit task init 创建任务区、规范载体与技能入口层"))
    return
  }
  console.log(`toolkit status ${report.version}`)
  console.log(`起点：${foldHome(report.cwd)}`)
  console.log(projectLine(report, inference))
  if (shell) console.log(shellLine(shell))
  const agentLine = agentDirLine(report)
  if (agentLine) console.log(agentLine)
  if (inference) console.log(line.hint("按推断选中的项目，可在命令后加 --project 覆盖"))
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

// 规格面取证状态：ok 已达标 / auto 可自动补 / manual 需人工 / skip 不适用
export type SurfaceState = "ok" | "auto" | "manual" | "skip"

// 单个规格面的取证结论：note 写首个缺口与对应修复入口
export interface SurfaceAuditRow {
  id: string
  label: string
  state: SurfaceState
  note?: string
}

const SURFACE_STATE_LABEL: Record<SurfaceState, string> = { ok: "已达标", auto: "可自动补", manual: "需人工", skip: "不适用" }

// 区块状态映射：error 需人工、warn 走各域既有修复入口、无问题已达标
function statusSectionState(report: StatusReport, id: StatusSection["id"]): SurfaceState {
  const section = report.sections.find((item) => item.id === id)
  if (!section) return "skip"
  if (section.counts.error > 0) return "manual"
  if (section.counts.warn > 0) return "auto"
  return "ok"
}

// 迁移项归类：命中项的 status 决定结论，无命中即已达标
function upgradeState(items: UpgradeItem[], match: (item: UpgradeItem) => boolean): SurfaceState {
  const matched = items.filter(match)
  if (matched.length === 0) return "ok"
  return matched.some((item) => item.status === "manual") ? "manual" : "auto"
}

// 问题清单归类：error 需人工、warn 可自动补，无命中即已达标
function issueState(issues: StatusIssue[], match: (issue: StatusIssue) => boolean): SurfaceState {
  const matched = issues.filter(match)
  if (matched.length === 0) return "ok"
  return matched.some((issue) => issue.level === "error") ? "manual" : "auto"
}

// 忽略片段：可重跑 task init 补写的判可自动；已入库需 git rm --cached 的判需人工
function ignoreState(issues: StatusIssue[]): SurfaceState {
  const matched = issues.filter((issue) => /忽略|gitignore|git rm --cached/.test(issue.message))
  if (matched.length === 0) return "ok"
  if (matched.some((issue) => issue.level === "error" || issue.message.includes("git rm --cached"))) return "manual"
  return "auto"
}

// 载体类问题关键词：任务区清单里混入的载体 / 忽略告警归到各自规格面，避免同一问题被两处重复计
const CARRIER_ISSUE = /入口壳|忽略|gitignore|git rm --cached|本地配置|嵌套仓库|分裂产物/

// 文档站主题：主题目录存在才取证；模板缺失、版本落后与公共段漂移都可由 docs theme write 刷新
function docsThemeState(cwd: string): { state: SurfaceState; note?: string } {
  const themeDir = join(cwd, "docs", ".vitepress", "theme")
  if (!existsSync(join(themeDir, "custom.css"))) return { state: "skip" }
  try {
    const result = checkDocsTheme(themeDir)
    return result.ok ? { state: "ok" } : { state: "auto", note: result.problems[0] }
  } catch (error) {
    return { state: "manual", note: `主题取证失败：${(error as Error).message}` }
  }
}

// CHANGELOG 镜像：根文件与镜像页同时存在才适用，差异由 release mirror 重新生成
function changelogSurface(cwd: string): SurfaceAuditRow {
  const options = resolveDocOptions()
  const source = resolve(cwd, options.source)
  const target = resolve(cwd, options.target)
  if (!existsSync(source) || !existsSync(target)) {
    return { id: "changelog", label: "CHANGELOG 镜像", state: "skip", note: "未同时存在根 CHANGELOG 与镜像页" }
  }
  try {
    const result = checkDoc({ ...options, source, target })
    return result.ok ? { id: "changelog", label: "CHANGELOG 镜像", state: "ok" } : {
      id: "changelog",
      label: "CHANGELOG 镜像",
      state: "auto",
      note: `镜像不一致（${result.problems[0]?.file ?? "未知页"}），运行 toolkit release mirror`,
    }
  } catch (error) {
    return { id: "changelog", label: "CHANGELOG 镜像", state: "manual", note: `取证失败：${(error as Error).message}` }
  }
}

// 规则快照锚点：未落地快照时不适用，版本落后由 rule sync 更新
function ruleSyncSurface(cwd: string): SurfaceAuditRow {
  const state = inspectRuleSync(cwd)
  if (!state.exists) return { id: "rule-sync", label: "规则快照锚点", state: "skip", note: "未检测到规则快照" }
  return state.upToDate
    ? { id: "rule-sync", label: "规则快照锚点", state: "ok" }
    : { id: "rule-sync", label: "规则快照锚点", state: "auto", note: `${state.target} 版本落后，运行 toolkit rule sync` }
}

// 运行时产物目录：旧目录存在即提示，由 upgrade 收编或 clean 清理
function runtimeSurface(cwd: string): SurfaceAuditRow {
  const hits = [".toolkit-verify", join(".toolkit", "state.json")].filter((name) => existsSync(join(cwd, name)))
  if (hits.length === 0) return { id: "runtime", label: "运行时产物目录", state: "ok" }
  return {
    id: "runtime",
    label: "运行时产物目录",
    state: "auto",
    note: `存在旧运行时产物 ${hits.join("、")}，运行 toolkit upgrade 或 clean`,
  }
}

// 变更集：未使用变更集的项目不适用；目录存在即视为机制已登记，待发条目由发版链路审计
function changesetSurface(cwd: string): SurfaceAuditRow {
  return existsSync(join(cwd, ".changeset"))
    ? { id: "changeset", label: "变更集", state: "ok" }
    : { id: "changeset", label: "变更集", state: "skip", note: "未使用变更集" }
}

// 规格面取证：按声明的规格面清单逐面给结论，只读、不计入退出码
export function collectSurfaceAudit(report: StatusReport, cwd: string = report.cwd): SurfaceAuditRow[] {
  let items: UpgradeItem[] = []
  try {
    items = detectUpgradeItems(cwd, ["project", "local"], { skipEvents: true })
  } catch {
    items = []
  }
  const theme = docsThemeState(cwd)
  const docsSection = report.sections.find((item) => item.id === "docs")
  // 导航 / 产物问题需人工定位；主题问题可自动刷新，二者同面无缺口时才判已达标
  const docsState: SurfaceState =
    docsSection && (docsSection.counts.error > 0 || docsSection.counts.warn > 0) ? "manual" : theme.state
  return [
    { id: "tasks", label: "任务区与载体", state: issueState(report.issues, (issue) => issue.scope === "任务区" && !CARRIER_ISSUE.test(issue.message)) },
    { id: "entry", label: "入口壳", state: issueState(report.issues, (issue) => /入口壳/.test(issue.message)) },
    { id: "ignore", label: "忽略片段", state: ignoreState(report.issues) },
    { id: "config", label: "配置文件段名与字段", state: upgradeState(items, (item) => item.surface === "config") },
    { id: "scripts", label: "工程脚本命令名", state: upgradeState(items, (item) => item.surface === "project-file" && item.action.includes("旧命令")) },
    { id: "skills", label: "项目面技能", state: statusSectionState(report, "skills") },
    { id: "docs", label: "文档站主题与导航", state: docsState, note: theme.note },
    changelogSurface(cwd),
    ruleSyncSurface(cwd),
    { id: "prepare", label: "prepare 钩子", state: upgradeState(items, (item) => item.action.includes("prepare")) },
    runtimeSurface(cwd),
    changesetSurface(cwd),
  ]
}

// 取证行首标记：需人工红、可自动黄、不适用灰点、已达标绿勾
function surfaceMark(state: SurfaceState): string {
  if (state === "manual") return "✖"
  if (state === "auto") return "⚠️"
  if (state === "skip") return "·"
  return "✔"
}

// 规格面取证文本：附在 --check 输出末尾，不计入退出码
function printSurfaceAudit(rows: SurfaceAuditRow[]): void {
  console.log("")
  console.log("规格面取证（--check 只读，不计入退出码）：")
  for (const row of rows) {
    console.log(`  ${surfaceMark(row.state)} ${row.label}：${SURFACE_STATE_LABEL[row.state]}${row.note ? `（${row.note}）` : ""}`)
  }
}

// 执行一次状态聚合：JSON 走统一信封，--check 仅按 error 级问题置退出码
export function runStatus(options: StatusOptions, version: string): void {
  if (!assertJsonFormat(options.format)) return
  // 多仓工作区：唯一信号命中时按该仓库出整体状态；推断不出保持候选清单（只读，不改退出码）
  const origin = resolveProject(process.cwd())
  const shell = origin.source === "workspace" ? inspectShellSafe(origin.root) : null
  const inference = origin.source === "workspace" ? inferWorkspaceProject(origin) : null
  if (inference) setProjectOverride(inference.root)
  const report = collectStatus(version)
  const agentSkillDir = currentAgentProjectDir(report.project.root)
  const agentSkillDirMissing = Boolean(agentSkillDir && !existsSync(join(report.project.root, agentSkillDir)))
  // 规格面取证只在 --check 且已初始化时输出：未初始化没有可取证的项目资产
  const audit = options.check && report.initialized ? collectSurfaceAudit(report) : null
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
          agentSkillDir,
          agentSkillDirMissing,
          workspaceShell: shell,
          sections: report.sections,
          deprecated: report.deprecated,
          runtimeHits: report.runtimeHits,
          ...(audit ? { surfaceAudit: audit } : {}),
        },
        issues: report.issues,
        // 报告结论与退出码分离：不带 --check 时即使有 error 也不阻断
        exitCode: options.check && !report.ok ? 1 : 0,
      }),
    )
  } else {
    printStatusText(report, inference, shell)
    if (audit) printSurfaceAudit(audit)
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
