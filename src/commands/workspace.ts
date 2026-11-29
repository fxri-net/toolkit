// 工作区只读命令：按会话单位查看项目清单与项目上下文，不写任何文件
// 结构性隔离的入口：容器会话只做跨项目汇总，规范与写入按项目会话生效
import { existsSync, readdirSync, statSync } from "node:fs"
import { isAbsolute, join, resolve } from "node:path"
import type { Command } from "commander"
import { loadToolkitConfig } from "../config"
import { foldHome } from "../config-status"
import { PROJECT_SKILL_DIRS } from "../conventions/entry"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import {
  PROJECT_SOURCE_LABELS,
  findGitRoot,
  inferWorkspaceProject,
  resolveProject,
  workspaceRepoLines,
  type ProjectInfo,
} from "../scope/project-root"
import { line } from "../term-style"
import { printJson } from "./shared"

// 规则文件探测位：agent 侧按工作区根注入，这里只列清单、不读正文
const ROOT_RULE_FILES: ReadonlyArray<{ file: string; kind: string }> = [
  { file: "AGENTS.md", kind: "agents" },
  { file: "CLAUDE.md", kind: "agents" },
  { file: ".cursorrules", kind: "agents" },
]

// 单个项目的上下文：任务区、规范载体入口、规则文件与项目面技能目录
interface ProjectContext {
  root: string
  source: ProjectInfo["source"]
  gitRoot: string | null
  tasksDir: string
  initialized: boolean
  conventions: { dir: string; index: string; exists: boolean }
  rules: Array<{ path: string; kind: string }>
  skillDirs: string[]
}

// 按项目根读取配置：task.dir 相对路径以该项目根为基准，绝对路径原样使用
function tasksDirOf(root: string): string {
  const section = loadToolkitConfig(root)?.task
  const configured = section && typeof section === "object" ? (section as Record<string, unknown>).dir : undefined
  const dir = typeof configured === "string" ? configured : ".tasks"
  return isAbsolute(dir) ? dir : join(root, dir)
}

// 收集项目上下文：只读文件存在性，不解析正文，避免把规范内容带进容器会话
function collectContext(root: string, source: ProjectInfo["source"], gitRoot: string | null): ProjectContext {
  const tasksDir = tasksDirOf(root)
  const conventionsDir = join(tasksDir, "conventions")
  const indexFile = join(conventionsDir, "index.md")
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
  return {
    root,
    source,
    gitRoot,
    tasksDir,
    initialized: existsSync(tasksDir) || existsSync(join(root, ".toolkit", "state.json")),
    conventions: { dir: conventionsDir, index: indexFile, exists: existsSync(indexFile) },
    rules,
    skillDirs: PROJECT_SKILL_DIRS.filter((dir) => existsSync(join(root, dir))),
  }
}

// 文本上下文块：路径折叠 home 前缀，避免共享截图泄露本机目录结构
function printContext(context: ProjectContext): void {
  console.log(`项目根：${foldHome(context.root)}（依据：${PROJECT_SOURCE_LABELS[context.source]}）`)
  console.log(`任务区：${foldHome(context.tasksDir)}（${context.initialized ? "已初始化" : "未初始化"}）`)
  console.log(`规范载体：${foldHome(context.conventions.index)}（${context.conventions.exists ? "存在" : "缺失"}）`)
  console.log(`规则：${context.rules.length > 0 ? context.rules.map((item) => item.path).join("、") : "无"}`)
  console.log(`项目面技能：${context.skillDirs.length > 0 ? context.skillDirs.join("、") : "无"}`)
}

// 裸命令视图：容器列清单并说明只读口径，项目则打印项目根与来源
export function runWorkspaceView(): void {
  const info = resolveProject(process.cwd())
  if (info.source === "workspace") {
    console.log("当前目录是多仓工作区（容器）：")
    for (const repoLine of workspaceRepoLines(info.workspace ?? [], false)) console.log(repoLine)
    if (info.workspaceTruncated) console.log(line.hint("项目数量达到发现上限，清单已截断；可进入更小的目录再查看"))
    console.log(line.hint("容器会话只读汇总：规范与写入按项目会话生效；用 toolkit workspace open <项目> 取项目根"))
    return
  }
  console.log(`项目根：${foldHome(info.root)}（依据：${PROJECT_SOURCE_LABELS[info.source]}）`)
  console.log(line.hint("规范、任务区与技能按该项目生效"))
}

// 切换指引：open 只输出项目根与下一步，不代用户切换会话
function emitOpen(info: { root: string; source: ProjectInfo["source"]; gitRoot: string | null }, format?: string): void {
  const guidance = "以该目录作为会话根重新打开会话；规范、任务区与技能按该项目生效"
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
        data: { root: info.root, source: info.source, projects: contexts },
      }),
    )
    return
  }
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

// 注册工作区域：裸命令给视图，open / context 均为只读
export function registerWorkspaceCommands(program: Command): void {
  const workspace = program.command("workspace").description("工作区：按会话单位查看项目清单与项目上下文（只读）")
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
    .description("查看项目上下文：任务区、规范载体、规则与项目面技能（只读）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { format?: string }) => {
      runWorkspaceContext(options)
    })
}
