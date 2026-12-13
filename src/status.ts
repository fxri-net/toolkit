// 整体状态聚合：只读调用各域既有检查函数，输出统一现场快照，不重写任何规则
// 与 verify 的分工：status 面向「我现在该修什么」，verify 面向「能否交付」
import { existsSync } from "node:fs"
import { join } from "node:path"
import { commandMigrationRows, takeDeprecationHits, type CommandMigrationRow, type DeprecationHit } from "./command-registry"
import { resolveTasksDir } from "./config"
import { resolveTasksPath } from "./tasks/paths"
import { configStatus } from "./config-status"
import { inspectRuleSync } from "./rules/sync"
import { resolveDocsCheckConfig, resolveDocsPath } from "./docs/config"
import { checkDocsDist } from "./docs/dist"
import { checkDocsNav } from "./docs/nav"
import { detectDocsSite } from "./docs/site"
import { skillsStatus } from "./skills/status"
import { conventionsStatus, resolveCarrierRoot } from "./conventions/status"
import { legacyShapeHints } from "./skills/matrix"
import { scanPrivacy } from "./privacy/scan"
import { resolveProject, type ProjectInfo } from "./scope/project-root"
import { listTaskFiles } from "./tasks/scan"
import { validateTasks } from "./tasks/validate"
import { countAutoResidue, detectUpgradeItems } from "./upgrade/detect"
import type { UpgradeItem, UpgradeSurface } from "./upgrade/types"

// 聚合问题：level 与各域 check 同口径；scope 标注所属区块，便于按域定位
export interface StatusIssue {
  level: "error" | "warn" | "info"
  scope: string
  message: string
}

// 区块摘要：counts 只统计本区块问题，ok 表示该区块无 error 级问题
export interface StatusSection {
  id: "tasks" | "skills" | "config" | "docs" | "carrier" | "version" | "upgrade"
  label: string
  ok: boolean
  summary: string
  // 补充行：文本模式缩进打印，JSON 原样输出
  details: string[]
  counts: { error: number; warn: number; info: number }
}

export interface StatusReport {
  // 一句话结论（整体健康 / 整体可用但有告警 / 存在需处理项）
  summary: string
  version: string
  cwd: string
  // 任务区目录配置值：未初始化时用于指引
  tasksDir: string
  // 项目根解析结果：命令落点与体检的统一基准，source 说明判定依据
  project: ProjectInfo
  initialized: boolean
  sections: StatusSection[]
  deprecated: CommandMigrationRow[]
  runtimeHits: DeprecationHit[]
  issues: StatusIssue[]
  errorCount: number
  warnCount: number
  infoCount: number
  ok: boolean
}

// 单域取数结果：issues 供顶层汇总，summary / details 供区块展示
interface DomainResult {
  summary: string
  issues: StatusIssue[]
  details?: string[]
}

// 问题分级计数
function countLevels(issues: StatusIssue[]): StatusSection["counts"] {
  return {
    error: issues.filter((issue) => issue.level === "error").length,
    warn: issues.filter((issue) => issue.level === "warn").length,
    info: issues.filter((issue) => issue.level === "info").length,
  }
}

// 区块构造：counts 与 ok 均由问题清单派生，避免两处口径
function buildSection(id: StatusSection["id"], label: string, result: DomainResult): StatusSection {
  const counts = countLevels(result.issues)
  return { id, label, ok: counts.error === 0, summary: result.summary, details: result.details ?? [], counts }
}

// 单域兜底：任一域抛错只降级为该域一条 error，不中断整体聚合
function guard(id: StatusSection["id"], label: string, run: () => DomainResult): { section: StatusSection; issues: StatusIssue[] } {
  try {
    const result = run()
    return { section: buildSection(id, label, result), issues: result.issues }
  } catch (e) {
    const message = `检查失败：${(e as Error).message}`
    const issues: StatusIssue[] = [{ level: "error", scope: label, message }]
    return { section: buildSection(id, label, { summary: message, issues }), issues }
  }
}

// 任务区：与 tasks check 共用同一校验实现，问题带上文件与行号便于跳转
function tasksDomain(cwd: string, absTasks: string): DomainResult {
  const result = validateTasks(absTasks, cwd)
  const total = listTaskFiles(join(absTasks, "active")).length
  const issues: StatusIssue[] = result.issues.map((issue) => ({
    level: issue.level,
    scope: "任务区",
    message: `${issue.file}${issue.line ? `:${issue.line}` : ""}：${issue.message}`,
  }))
  const problems = result.errorCount + result.warnCount
  const tail = problems === 0 ? "，未发现问题" : `（${result.errorCount} error / ${result.warnCount} warn）`
  return { summary: `${total} 个待办任务${tail}`, issues }
}

// 技能现场：与 skills status 共用同一份报告，只把待收敛与版本双写位不一致转为问题
function skillsDomain(): DomainResult {
  const report = skillsStatus()
  const issues: StatusIssue[] = []
  if (report.pending.length > 0) {
    const names = report.pending.map((item) => item.name).join("、")
    // 来源已无此名的旧名：install 无法补齐，必须按名字显式卸载
    const stale = [
      ...new Set(
        report.targets.flatMap((target) =>
          (target.items ?? [])
            .filter((item) => item.source === "" && item.state !== "link" && item.state !== "installed-unselected")
            .map((item) => item.name),
        ),
      ),
    ]
    const hints = [
      stale.length > 0 ? `旧名残留先用 toolkit skill uninstall --scope global --skills ${stale.join(",")} 清理` : "",
      report.pending.length - stale.length > 0 ? "其余运行 toolkit skill install" : "",
    ].filter((hint) => hint !== "")
    issues.push({
      level: "warn",
      scope: "技能现场",
      message: `待收敛 ${report.pending.length} 项：${names}（${hints.join("；")}）`,
    })
  }
  for (const mismatch of report.versionMismatches) {
    issues.push({
      level: "warn",
      scope: "技能现场",
      message: `技能「${mismatch.name}」版本双写位不一致（frontmatter ${mismatch.frontmatter} / 正文 ${mismatch.body}），运行 toolkit skill bump ${mismatch.name} patch 同步`,
    })
  }
  const summary = `已选择 ${report.selection.length} 个技能，${report.targets.length} 个安装目标`
  return { summary: report.pending.length > 0 ? `${summary}，${report.pending.length} 项待收敛` : summary, issues }
}

// 配置层：与 config status 共用同一份体检报告，warn / info 原样上抛且不打印配置值
function configDomain(cwd: string): DomainResult {
  const report = configStatus(cwd)
  const issues: StatusIssue[] = report.items.map((item) => ({ level: item.level, scope: "配置层", message: item.message }))
  return { summary: report.summary, issues }
}

// 文档站：与 docs nav check / dist check 共用同一实现；未接入文档站时整块跳过，产物未构建只标注不报错
function docsDomain(cwd: string): DomainResult {
  const config = resolveDocsCheckConfig()
  // 与 docs check 同一解析入口：相对路径按项目根，避免 status 与 docs 命令读到两个文档目录
  const docsDir = resolveDocsPath(undefined, cwd)
  const site = detectDocsSite(docsDir)
  if (!site.present) return { summary: `未检测到文档站，跳过：${docsDir}`, issues: [] }
  const nav = checkDocsNav(docsDir, { config: config.nav, pages: config.pages, rules: config.rules })
  const dist = checkDocsDist(docsDir, { config: config.dist, rules: config.rules })
  const issues: StatusIssue[] = [...nav.problems, ...dist.problems].map((problem) => ({
    level: problem.level,
    scope: "文档站",
    message: `[${problem.id}] ${problem.message}（${problem.file}）`,
  }))
  const navText = nav.ok ? "导航通过" : `导航失败（${nav.problems.filter((problem) => problem.level === "error").length} error）`
  const distText = dist.skipped ? "产物未构建（跳过）" : dist.ok ? "产物校验通过" : "产物校验失败"
  return { summary: `${navText}；${distText}`, issues }
}

// 迁移面中文名：与 upgrade 计划展示同口径，便于在总览里按面计数
const SURFACE_LABELS: Record<UpgradeSurface, string> = {
  config: "配置",
  "project-file": "工程文件",
  skill: "技能现场",
  convention: "规范载体",
  backup: "备份收编",
  data: "本机数据",
}

// 升级提示：只查项目与本地层（全局层与当前工程无关）；无残留时不占区块，也不产生 issue
function upgradeDomain(cwd: string): DomainResult | null {
  let items: UpgradeItem[]
  try {
    items = detectUpgradeItems(cwd, ["project", "local"])
  } catch (e) {
    return { summary: `迁移检测失败（跳过）：${(e as Error).message}`, issues: [] }
  }
  // 旧作用域字段与旧分发规则：只提示，不自动改写
  const shapeHints = legacyShapeHints(cwd)
  // 本机路径：档位开启且有命中时并入迁移区块，off 时整段省略
  const privacy = scanPrivacy(cwd, { tasksDir: resolveTasksPath(undefined, cwd) })
  const privacyHint =
    !privacy.skipped && privacy.hits.length > 0
      ? `本机路径 ${privacy.errors} 处阻断 / ${privacy.warnings} 处提示：可运行 toolkit privacy scan 查看，任务区加 --fix 归一`
      : null
  if (items.length === 0 && shapeHints.length === 0 && !privacyHint) return null
  const auto = countAutoResidue(items)
  const counts = new Map<UpgradeSurface, number>()
  for (const item of items) counts.set(item.surface, (counts.get(item.surface) ?? 0) + 1)
  const distribution = [...counts].map(([surface, count]) => `${SURFACE_LABELS[surface]} ${count}`).join("、")
  // 汇总按实际来源标注：升级项、旧作用域、本机路径三者不混用同一句
  const summary =
    items.length > 0
      ? `发现 ${items.length} 项旧形态待升级`
      : shapeHints.length > 0
        ? "存在旧作用域 / 分发配置（只提示，不影响使用）"
        : "存在本机路径提示（只提示，不影响使用）"
  return {
    summary,
    details: [
      ...(items.length > 0
        ? [`可自动 ${auto} 项 / 需人工 ${items.length - auto} 项`, `分布：${distribution}`, "运行 toolkit upgrade --check 查看完整清单（只提示，不自动修复）"]
        : []),
      ...shapeHints,
      ...(privacyHint ? [privacyHint] : []),
    ],
    issues: [],
  }
}

// 版本与弃用：包版本 + 注册表静态迁移项 + 本机旧命令命中记录（读取即清空，避免重复计数）
function versionDomain(version: string, deprecated: CommandMigrationRow[], hits: DeprecationHit[]): DomainResult {
  const hitNote = hits.length > 0 ? `；本机命中旧命令 ${hits.length} 次` : ""
  return {
    summary: `toolkit ${version}；${deprecated.length} 项命令已登记迁移目标${hitNote}`,
    details: deprecated.map((row) => `迁移：toolkit ${row.from} → ${row.to}（${row.note}）`),
    issues: [],
  }
}

// 规范载体：只取入口层现场与告警（壳在不在、版本对不对）；正文形态归 conventions status 的完整体检
function carrierDomain(cwd: string, tasksAbs: string): DomainResult {
  let report
  try {
    // 入口壳与本地配置按调用方所属项目根判定；载体读取根是任务目录，不能把项目根当任务目录传入
    const info = resolveProject(cwd)
    const base = info.source === "workspace" ? resolveCarrierRoot(tasksAbs, cwd) : info.root
    report = conventionsStatus(tasksAbs, base)
  } catch (e) {
    return { summary: `规范载体体检失败（跳过）：${(e as Error).message}`, issues: [] }
  }
  if (!report.initialized) return { summary: "规范载体未初始化", issues: [] }
  const entry = report.items.filter((item) => item.scope === "入口层")
  // 只把待处理项并入问题清单：info 级现场（如未找到入口壳）仍在区块摘要呈现，不制造噪音
  const issues: StatusIssue[] = entry
    .filter((item) => item.level !== "info")
    .map((item) => ({ level: item.level, scope: "规范载体", message: item.message }))
  const warn = entry.filter((item) => item.level === "warn").length
  return {
    summary: `入口层 ${entry.length} 项现场${warn > 0 ? `（${warn} 项待清理）` : ""}`,
    issues,
  }
}

// 一句话结论：error 优先，其次软告警
function summarize(errorCount: number, warnCount: number): string {
  if (errorCount > 0) return `存在 ${errorCount} 项需处理`
  if (warnCount > 0) return `整体可用，${warnCount} 项待清理`
  return "整体健康"
}

// 聚合入口：按 cwd 现算各域现场，不在模块级缓存
export function collectStatus(version: string, cwd: string = process.cwd()): StatusReport {
  const tasksDir = resolveTasksDir()
  const project = resolveProject(cwd)
  const deprecated = commandMigrationRows()
  const runtimeHits = takeDeprecationHits()
  const base = { summary: "", version, cwd, tasksDir, project, deprecated, runtimeHits }
  // 任务区相对路径以项目根为基准（与各 task 子命令同源）
  const absTasks = resolveTasksPath(undefined, cwd)

  // 未初始化现场：只给引导，不逐域报错
  if (!existsSync(absTasks)) {
    return { ...base, initialized: false, sections: [], issues: [], errorCount: 0, warnCount: 0, infoCount: 0, ok: true }
  }

  const results = [
    guard("tasks", "任务区", () => tasksDomain(cwd, absTasks)),
    guard("skills", "技能现场", () => skillsDomain()),
    guard("config", "配置层", () => configDomain(cwd)),
    guard("docs", "文档站", () => docsDomain(cwd)),
    guard("carrier", "规范载体", () => carrierDomain(cwd, absTasks)),
  ]
  // 升级提示为可选区块：检测不到旧形态时整节省略，不制造日常噪音
  const upgrade = upgradeDomain(cwd)
  if (upgrade) results.push(guard("upgrade", "升级", () => upgrade))
  results.push(guard("version", "版本与弃用", () => versionDomain(version, deprecated, runtimeHits)))
  // 项目内提交规则快照：只提示漂移，不自动改写（规则改动属低频事件，由用户显式同步）
  const ruleSync = inspectRuleSync(cwd)
  const ruleSyncIssues: StatusIssue[] =
    ruleSync.exists && !ruleSync.upToDate
      ? [
          {
            level: "info",
            scope: "规则快照",
            message: `${ruleSync.target} 与当前版本不一致（当前 ${ruleSync.currentVersion ?? "无生成标记"}），运行 toolkit rule sync 更新`,
          },
        ]
      : []
  const sections = results.map((result) => result.section)
  const issues = [...results.flatMap((result) => result.issues), ...ruleSyncIssues]
  const errorCount = issues.filter((issue) => issue.level === "error").length
  const warnCount = issues.filter((issue) => issue.level === "warn").length
  const infoCount = issues.filter((issue) => issue.level === "info").length

  return {
    ...base,
    summary: summarize(errorCount, warnCount),
    initialized: true,
    sections,
    issues,
    errorCount,
    warnCount,
    infoCount,
    ok: errorCount === 0,
  }
}
