// 工作区命令：默认只读查看项目清单与上下文；init 生成/刷新根路由壳
// 按项目隔离的入口：容器会话只做跨项目汇总，规范与写入按项目会话生效
import { existsSync, readdirSync, statSync } from "node:fs"
import { basename, extname, join, resolve } from "node:path"
import type { Command } from "commander"
import { foldHome } from "../config-status"
import { askConfirm } from "../cli-ui"
import { writeConfigKey } from "../config-edit"
import { PROJECT_SKILL_DIRS, currentAgentProjectDir, projectSkillDirStates, type ProjectSkillDirState } from "../skills/project-dirs"
import { EXIT } from "../exit-codes"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import {
  PROJECT_SOURCE_LABELS,
  findGitRoot,
  findProjects,
  inferWorkspaceProject,
  resolveProject,
  workspaceRepoLines,
  workspaceSkipLines,
  workspaceSkipNotice,
  type ProjectInfo,
  type WorkspaceRepo,
} from "../scope/project-root"
import { readTextFile } from "../read-text"
import { parseFrontmatter, stripFrontmatter, titleOf } from "../tasks/parse"
import { IN_FLIGHT_STATUSES } from "../tasks/types"
import { listTaskFiles } from "../tasks/scan"
import { line } from "../term-style"
import { resolveTasksReadDirs } from "../tasks/paths"
import { writeFileAtomic } from "../write-atomic"
import {
  WORKSPACE_AGENT_VALUES,
  WORKSPACE_SCHEMA_VERSION,
  applyWorkspaceInitPlan,
  inspectWorkspaceShell,
  planWorkspaceInit,
  tasksDirOf,
} from "../workspace/shell"
import { WORKSPACE_MARKER_FILE, isWorkspaceContainer, renderWorkspaceMarker } from "../workspace/marker"
import { printJson } from "./shared"

// 规则文件探测位：agent 侧按工作区根注入，这里只列清单、不读正文
const ROOT_RULE_FILES: ReadonlyArray<{ file: string; kind: string }> = [
  { file: "AGENTS.md", kind: "agents" },
  { file: "CLAUDE.md", kind: "agents" },
  { file: ".cursorrules", kind: "agents" },
]

// 单个项目的上下文：任务区、项目公约入口、规则文件与项目面技能目录
interface ProjectContext {
  root: string
  source: ProjectInfo["source"]
  gitRoot: string | null
  tasksDir: string
  initialized: boolean
  charter: { dir: string; index: string; exists: boolean }
  rules: Array<{ path: string; kind: string }>
  skillDirs: string[]
  agentSkillDir: string | null
  agentSkillDirMissing: boolean
  // 未识别当前 agent 时的目录现场：全部已登记 projectDir 与存在状态
  agentSkillCandidates: ProjectSkillDirState[]
}

// 收集项目上下文：只读文件存在性，不解析正文，避免把公约内容带进容器会话
function collectContext(root: string, source: ProjectInfo["source"], gitRoot: string | null): ProjectContext {
  const tasksDir = tasksDirOf(root)
  const charterDir = join(root, ".toolkit", "charter")
  const indexFile = join(charterDir, "index.md")
  const rules = ROOT_RULE_FILES.filter((item) => existsSync(join(root, item.file))).map((item) => ({
    path: item.file,
    kind: item.kind,
  }))
  const traeRules = join(root, ".trae", "rules")
  if (existsSync(traeRules)) {
    for (const name of readdirSync(traeRules).sort()) {
      if (name.endsWith(".md")) rules.push({ path: `.trae/rules/${name}`, kind: "rules" })
    }
  }
  const agentSkillDir = currentAgentProjectDir(root)
  return {
    root,
    source,
    gitRoot,
    tasksDir,
    initialized: existsSync(tasksDir) || existsSync(join(root, ".toolkit", "state.json")),
    charter: { dir: charterDir, index: indexFile, exists: existsSync(indexFile) },
    rules,
    skillDirs: PROJECT_SKILL_DIRS.filter((dir) => existsSync(join(root, dir))),
    agentSkillDir,
    agentSkillDirMissing: Boolean(agentSkillDir && !existsSync(join(root, agentSkillDir))),
    agentSkillCandidates: projectSkillDirStates(root),
  }
}

// 文本上下文块：路径折叠 home 前缀，避免共享截图泄露本机目录结构
function printContext(context: ProjectContext): void {
  console.log(`项目根：${foldHome(context.root)}（依据：${PROJECT_SOURCE_LABELS[context.source]}）`)
  console.log(`任务区：${foldHome(context.tasksDir)}（${context.initialized ? "已初始化" : "未初始化"}）`)
  console.log(`项目公约：${foldHome(context.charter.index)}（${context.charter.exists ? "存在" : "缺失"}）`)
  console.log(`规则：${context.rules.length > 0 ? context.rules.map((item) => item.path).join("、") : "无"}`)
  console.log(`项目面技能：${context.skillDirs.length > 0 ? context.skillDirs.join("、") : "无"}`)
  if (context.agentSkillDir) {
    console.log(`当前 agent 技能目录：${context.agentSkillDir}（${context.agentSkillDirMissing ? "缺失，可按需创建" : "存在"}）`)
  } else {
    // 未识别时不猜 agent：只给已登记目录的总数与缺失数，并指明确认方式
    const total = context.agentSkillCandidates.length
    const missing = context.agentSkillCandidates.filter((item) => !item.exists).length
    console.log(`当前 agent 未识别：可设置 workspace.agent 或 FX_TOOLKIT_AGENT 指定（已登记项目技能目录 ${total} 个，其中 ${missing} 个未创建）`)
  }
}

// 不可读目录提示：清单类输出共用，只告警不阻断
function printWorkspaceSkips(skipped: ProjectInfo["workspaceSkipped"]): void {
  const notice = workspaceSkipNotice(skipped)
  if (!notice || !skipped) return
  console.log(`⚠️ ${notice}`)
  for (const item of workspaceSkipLines(skipped)) console.log(item)
}

// 概览只认执行态：待办尚未开工、已完成 / 已放弃 / 搁置无需跨仓协调，列出来反而淹没现场
const OVERVIEW_STATUSES = new Set<string>(IN_FLIGHT_STATUSES)

// 计划标识行：与 task plan 写入正文的格式一致，取不到值说明任务档没登记计划
const PLAN_MARKER_RE = /^> 计划：(\S+)/m

// 单条概览：项目名取仓库目录名，避免容器内多项目同名任务无法区分
interface TaskOverviewItem {
  project: string
  title: string
  status: string
  plan: string
}

// 读取单个项目的 active 任务：读失败的文件直接跳过，容器视图不因单个任务档损坏而中断
// 未迁移旧任务区只读兼容：按读视图目录列表合并，新目录优先；本函数只读、不写盘
function collectOverviewItems(projectRoot: string): TaskOverviewItem[] {
  const project = basename(projectRoot)
  const items: TaskOverviewItem[] = []
  const seen = new Set<string>()
  const dirs = resolveTasksReadDirs(undefined, projectRoot)
  for (const dir of dirs) {
    // 排序保证输出稳定：readdir 顺序随文件系统而变，跨仓对照时需要可复现的清单
    for (const file of listTaskFiles(join(dir, "active")).sort()) {
      const name = basename(file, extname(file))
      if (seen.has(name)) continue
      let content: string
      try {
        content = readTextFile(file)
      } catch {
        continue
      }
      const status = parseFrontmatter(content).status ?? ""
      if (!OVERVIEW_STATUSES.has(status)) continue
      seen.add(name)
      // 标题缺失时退回文件名（去掉扩展名），保证每条任务仍能定位到任务档
      const title = titleOf(stripFrontmatter(content)) || basename(file, extname(file))
      items.push({ project, title, status, plan: content.match(PLAN_MARKER_RE)?.[1] ?? "无" })
    }
  }
  return items
}

// 任务概览：仅容器视图使用，给出跨项目的进行中 / 阻塞全景；全程只读，不落盘
function printTaskOverview(repos: WorkspaceRepo[]): void {
  const items = repos.flatMap((repo) => collectOverviewItems(repo.dir))
  if (items.length === 0) {
    console.log("任务概览：无进行中或阻塞任务")
    return
  }
  console.log("任务概览：")
  for (const item of items) console.log(`  ${item.project} · ${item.title}（${item.status}）· ${item.plan}`)
}

// 裸命令视图：容器列清单并说明只读口径，项目则打印项目根与来源
export function runWorkspaceView(): void {
  const info = resolveProject(process.cwd())
  if (info.source === "workspace") {
    console.log("当前目录是多仓工作区（容器）：")
    for (const repoLine of workspaceRepoLines(info.workspace ?? [], false)) console.log(repoLine)
    if (info.workspaceTruncated) console.log(line.hint("项目数量达到发现上限，清单已截断；可进入更小的目录再查看"))
    printWorkspaceSkips(info.workspaceSkipped)
    printTaskOverview(info.workspace ?? [])
    console.log(line.hint("容器会话只读汇总：规范与写入按项目会话生效；用 toolkit workspace open <项目> 取项目根"))
    return
  }
  console.log(`项目根：${foldHome(info.root)}（依据：${PROJECT_SOURCE_LABELS[info.source]}）`)
  console.log(line.hint("规范、任务区与技能按该项目生效"))
}

// 切换指引：open 只输出项目根与下一步，不代用户切换会话
function emitOpen(info: { root: string; source: ProjectInfo["source"]; gitRoot: string | null }, format?: string): void {
  const guidance = "跨项目时先按目标路径加载项目公约（toolkit charter context --path <目标> --format json，读取各祖先目录的 .toolkit/charter/ 并叠加，最内层优先）；切换目标时重读新项目生效链，上一项目的项目级条文失效，不持久记录；真隔离需新会话或容器；公约、任务区与技能按目标项目生效"
  if (format === "json") {
    printJson(
      jsonEnvelope({
        command: "workspace open",
        data: { project: { root: info.root, source: info.source, gitRoot: info.gitRoot }, guidance },
      }),
    )
    return
  }
  console.log(`项目根：${foldHome(info.root)}（依据：${PROJECT_SOURCE_LABELS[info.source]}）`)
  console.log(line.hint(guidance))
}

// open：显式目录必须是项目；容器优先按唯一信号给出唯一项目，多候选时列清单并失败
export function runWorkspaceOpen(target: string | undefined, options: { format?: string }): void {
  if (!assertJsonFormat(options.format)) return
  const start = target ? resolve(target) : process.cwd()
  if (!existsSync(start) || !statSync(start).isDirectory()) {
    console.error(`⚠️ 目录不存在或不是目录：${target}`)
    process.exitCode = 1
    return
  }
  const info = resolveProject(start)
  if (info.source !== "workspace") {
    emitOpen(info, options.format)
    return
  }
  const choice = inferWorkspaceProject(info)
  if (choice) {
    emitOpen({ root: choice.root, source: "workspace", gitRoot: findGitRoot(choice.root) }, options.format)
    return
  }
  console.error("⚠️ 该目录是多仓工作区（容器），无法唯一确定项目：")
  for (const repoLine of workspaceRepoLines(info.workspace ?? [], true)) console.error(repoLine)
  console.error(line.hint("加具体项目路径重试，如 toolkit workspace open <项目>"))
  process.exitCode = target ? 1 : 0
}

// context：容器内逐项目输出上下文；单项目输出自身；JSON 走统一信封
export function runWorkspaceContext(options: { format?: string }): void {
  if (!assertJsonFormat(options.format)) return
  const info = resolveProject(process.cwd())
  const contexts =
    info.source === "workspace"
      ? (info.workspace ?? []).map((repo) => collectContext(repo.dir, "workspace", findGitRoot(repo.dir)))
      : [collectContext(info.root, info.source, info.gitRoot)]
  if (options.format === "json") {
    printJson(
      jsonEnvelope({
        command: "workspace context",
        data: { root: info.root, source: info.source, projects: contexts, skipped: info.workspaceSkipped ?? [] },
      }),
    )
    return
  }
  if (info.source === "workspace") printWorkspaceSkips(info.workspaceSkipped)
  if (contexts.length === 1) {
    printContext(contexts[0]!)
    return
  }
  console.log(`项目数：${contexts.length}`)
  for (const context of contexts) {
    console.log("")
    printContext(context)
  }
}

// 动作中文名：文本输出与写后提示共用
function actionLabel(action: "create" | "update" | "unchanged" | "none"): string {
  if (action === "create") return "创建"
  if (action === "update") return "更新"
  if (action === "unchanged") return "无需更新"
  return "无"
}

// agent 显示名：与 help 的可选值对应
function agentLabel(agent: string): string {
  if (agent === "trae") return "Trae / Trae CN"
  if (agent === "claude") return "Claude Code"
  if (agent === "codex") return "Codex"
  if (agent === "copilot") return "GitHub Copilot"
  if (agent === "gemini") return "Gemini CLI"
  return "未识别（仅 AGENTS.md）"
}

// 执行写入：文本模式 TTY 确认；JSON 模式必须 --yes，避免脚本交互卡住
async function writeWorkspaceShell(
  plan: ReturnType<typeof planWorkspaceInit>,
  options: { yes?: boolean; format?: string },
): Promise<boolean> {
  if (options.format === "json" && !options.yes) {
    console.error("⚠️ --format json 写入须显式加 --yes（或先用 --dry-run 预览）")
    process.exitCode = EXIT.INTERACTIVE
    return false
  }
  if (options.format !== "json" && !options.yes) {
    if (!process.stdin.isTTY) {
      console.error("⚠️ 非交互环境写入须显式加 --yes（或先用 --dry-run 预览）")
      process.exitCode = EXIT.INTERACTIVE
      return false
    }
    const ok = await askConfirm({ message: "写入根路由壳？", default: true })
    if (!ok) {
      console.error(line.hint("已取消，未写入"))
      return false
    }
  }
  if (plan.agentsAction !== "unchanged" || (plan.pointerFile && plan.pointerAction !== "none" && plan.pointerAction !== "unchanged")) {
    applyWorkspaceInitPlan(plan)
  }
  // 显式 / 环境变量确认的 agent 记住到全局配置；home 猜测不落盘，避免记错
  if (plan.agent !== "generic" && (plan.detectedBy === "显式指定" || plan.detectedBy === "环境变量")) {
    try {
      writeConfigKey("global", "workspace.agent", plan.agent, plan.root)
      console.error(line.hint(`已记住 workspace.agent：${plan.agent}`))
    } catch (error) {
      console.error(`⚠️ 未能记住 workspace.agent：${(error as Error).message}`)
    }
  }
  return true
}

// 根路由壳状态文案：status 与 --check 共用
function shellStateLabel(state: "up-to-date" | "drift" | "missing" | "not-applicable"): string {
  if (state === "up-to-date") return "已同步"
  if (state === "drift") return "已过期"
  if (state === "missing") return "缺失"
  return "不适用"
}

// --check：只读检测，不写文件；内容漂移 / 缺失退出 1，仅环境差异不失败
export function runWorkspaceCheck(options: { agent?: string; format?: string }): void {
  if (!assertJsonFormat(options.format)) return
  const info = resolveProject(process.cwd())
  if (info.source !== "workspace") {
    if (options.format === "json") {
      printJson(
        jsonEnvelope({
          command: "workspace init",
          data: {
            check: true,
            state: "not-applicable",
            issues: [],
            agent: "generic",
            detectedBy: "当前目录不是多仓工作区容器",
            schemaVersion: null,
            agentsFile: null,
            pointerFile: null,
            truncated: false,
          },
        }),
      )
      return
    }
    console.log("根路由壳：不适用（当前目录不是多仓工作区容器）")
    return
  }
  let inspection: ReturnType<typeof inspectWorkspaceShell>
  try {
    inspection = inspectWorkspaceShell(info.root, { agent: options.agent })
  } catch (error) {
    console.error(`⚠️ ${(error as Error).message}`)
    process.exitCode = 1
    return
  }
  const failed = inspection.state === "drift" || inspection.state === "missing"
  if (options.format === "json") {
    printJson(jsonEnvelope({ command: "workspace init", data: { check: true, ...inspection }, exitCode: failed ? 1 : 0 }))
  } else {
    console.log(`根路由壳：${shellStateLabel(inspection.state)}`)
    console.log(`agent：${agentLabel(inspection.agent)}（${inspection.detectedBy}）`)
    for (const issue of inspection.issues) {
      console.log(`  ${issue.level === "error" ? "✖" : "⚠️"} ${issue.message}`)
    }
    if (inspection.pointerFile) console.log(`指针：${inspection.pointerFile}`)
    if (failed) console.log(line.hint("运行 toolkit workspace init 刷新根路由壳"))
  }
  if (failed) process.exitCode = 1
}

// --adopt：把“根目录带 .git 但仍要管理下级项目”的目录显式声明为容器
// 只创建容器标记；根路由壳仍由 workspace init 生成
export async function runWorkspaceAdopt(options: { dryRun?: boolean; yes?: boolean; format?: string }): Promise<void> {
  if (!assertJsonFormat(options.format)) return
  const info = resolveProject(process.cwd())
  if (info.source === "workspace") {
    console.error("⚠️ 当前目录已是工作区容器，无需 --adopt")
    process.exitCode = 1
    return
  }
  if (info.source !== "git") {
    console.error("⚠️ --adopt 需要根目录是 git 仓库且下方有独立项目")
    process.exitCode = 1
    return
  }
  const root = info.root
  if (isWorkspaceContainer(root)) {
    console.error("⚠️ 当前目录已有工作区容器标记")
    process.exitCode = 1
    return
  }
  const found = findProjects(root, { allowProjectRoot: true })
  if (found.projects.length === 0) {
    console.error("⚠️ 根目录下方没有可识别的项目，未创建容器标记")
    process.exitCode = 1
    return
  }
  const projects = found.projects.map((item) => item.dir)
  const emit = (written: boolean): void => {
    if (options.format === "json") {
      printJson(
        jsonEnvelope({
          command: "workspace init",
          data: {
            adopt: true,
            root,
            marker: WORKSPACE_MARKER_FILE,
            projects,
            skipped: found.skipped,
            dryRun: Boolean(options.dryRun),
            written,
          },
        }),
      )
      return
    }
    console.log(`根目录：${foldHome(root)}（git 工作树）`)
    console.log(`${written ? "已创建" : "将创建"}容器标记：${WORKSPACE_MARKER_FILE}`)
    console.log(`下级项目：${projects.length} 个`)
    for (const project of projects) console.log(`  - ${foldHome(project)}`)
    printWorkspaceSkips(found.skipped)
    if (written) console.log(line.hint("下一步运行 toolkit workspace init 生成根路由壳"))
  }
  if (options.dryRun) {
    emit(false)
    return
  }
  if (!options.yes) {
    if (!process.stdin.isTTY) {
      console.error("⚠️ 非交互环境写入须显式加 --yes（或先用 --dry-run 预览）")
      process.exitCode = EXIT.INTERACTIVE
      return
    }
    const ok = await askConfirm({ message: `把 ${foldHome(root)} 声明为工作区容器？`, default: true })
    if (!ok) {
      console.error(line.hint("已取消，未创建容器标记"))
      return
    }
  }
  writeFileAtomic(join(root, WORKSPACE_MARKER_FILE), renderWorkspaceMarker())
  emit(true)
}

// init：生成/刷新根路由壳；dry-run 只预览，实际写入受 --yes / TTY 确认约束
export async function runWorkspaceInit(options: {
  agent?: string
  adopt?: boolean
  check?: boolean
  dryRun?: boolean
  yes?: boolean
  format?: string
}): Promise<void> {
  if (!assertJsonFormat(options.format)) return
  if (options.check) {
    runWorkspaceCheck(options)
    return
  }
  if (options.adopt) {
    await runWorkspaceAdopt(options)
    return
  }
  const info = resolveProject(process.cwd())
  if (info.source !== "workspace") {
    console.error("⚠️ 当前目录不是多仓工作区容器；请进入容器根再运行（根目录本身是项目时不生成根路由壳）")
    process.exitCode = 1
    return
  }
  let plan: ReturnType<typeof planWorkspaceInit>
  try {
    plan = planWorkspaceInit(info.root, { agent: options.agent })
  } catch (error) {
    console.error(`⚠️ ${(error as Error).message}`)
    process.exitCode = 1
    return
  }
  const noChange = plan.agentsAction === "unchanged" && (plan.pointerAction === "none" || plan.pointerAction === "unchanged")
  const needsWrite = !options.dryRun && !noChange
  let written = false
  if (needsWrite) written = await writeWorkspaceShell(plan, options)
  if (needsWrite && !written) return
  if (options.format === "json") {
    printJson(
      jsonEnvelope({
        command: "workspace init",
        data: {
          root: plan.root,
          agent: plan.agent,
          detectedBy: plan.detectedBy,
          schemaVersion: WORKSPACE_SCHEMA_VERSION,
          projects: plan.projects.map((item) => ({ name: item.name, entry: item.entry })),
          truncated: plan.truncated,
          skipped: plan.skipped,
          dryRun: Boolean(options.dryRun),
          written,
          files: [
            { path: "AGENTS.md", action: plan.agentsAction },
            ...(plan.pointerFile ? [{ path: plan.pointerFile, action: plan.pointerAction }] : []),
          ],
          agentsContent: plan.agentsContent,
          pointerContent: plan.pointerContent,
        },
      }),
    )
    return
  }
  console.log(`根目录：${foldHome(plan.root)}（工作区）`)
  console.log(`agent：${agentLabel(plan.agent)}（${plan.detectedBy}）`)
  console.log(`项目：${plan.projects.length} 个${plan.truncated ? "（清单已截断）" : ""}`)
  printWorkspaceSkips(plan.skipped)
  console.log(`AGENTS.md：${actionLabel(plan.agentsAction)}`)
  console.log(`指针：${plan.pointerFile ? `${plan.pointerFile}（${actionLabel(plan.pointerAction)}）` : "无（AGENTS.md 直接承载）"}`)
  if (options.dryRun) {
    console.log("")
    console.log(plan.agentsContent)
    if (noChange) console.log(line.hint("以上为当前内容，无需更新"))
    return
  }
  if (noChange) {
    console.log(line.hint("根路由壳已是最新，无需写入"))
    return
  }
  if (written) {
    console.log(
      line.ok(
        `已写入根路由壳：AGENTS.md ${actionLabel(plan.agentsAction)}${plan.pointerFile ? `；${plan.pointerFile} ${actionLabel(plan.pointerAction)}` : ""}`,
      ),
    )
  }
}

// 注册工作区域：裸命令给视图，open / context 只读，init 生成根路由壳
export function registerWorkspaceCommands(program: Command): void {
  const workspace = program.command("workspace").description("工作区：默认只读查看项目清单与上下文；init 生成/刷新根路由壳")
  workspace.action(() => runWorkspaceView())
  workspace
    .command("open [project]")
    .description("输出项目根与会话切换指引（只读）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((project: string | undefined, options: { format?: string }) => {
      runWorkspaceOpen(project, options)
    })
  workspace
    .command("context")
    .description("查看项目上下文：任务区、项目公约、规则与项目面技能（只读）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { format?: string }) => {
      runWorkspaceContext(options)
    })
  workspace
    .command("init")
    .description("生成/刷新根路由壳（--check 只读检测是否过期）")
    .option("--agent <name>", `指定 agent：${WORKSPACE_AGENT_VALUES.join(" / ")}`)
    .option("--adopt", "把带 .git 的根目录声明为工作区容器（创建 .toolkit-workspace.json）")
    .option("--check", "只读检测根路由壳是否过期；过期退出 1")
    .option("--dry-run", "只预览，不写盘")
    .option("--yes", "跳过写前确认（非交互环境必填）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action(async (options: { agent?: string; adopt?: boolean; check?: boolean; dryRun?: boolean; yes?: boolean; format?: string }) => {
      await runWorkspaceInit(options)
    })
}
