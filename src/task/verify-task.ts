// 任务级改动面验收：一次覆盖改动面全部检查（lint、映射测试、文档、技能、规范一致性与任务档体检），
// 全部通过后写验收戳；task commit 据此拒绝「验收后又改文件」的提交。
import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { runChild, type OutputSink } from "../child-process"
import { findActiveTask } from "./edit"
import { findTaskContent, parseRegisteredPaths } from "./commit"
import { checkPlanConsistency, checkPlanDisplayed, checkPlanLease } from "./plan-gate"
import { stampVerified, clearVerifyStamp } from "./verify-stamp"
import { findUnregistered } from "./unregistered"
import { inspectTaskCompleteness } from "./completeness"
import { waivedGateIds } from "./waivers"
import { startStateIssue } from "./start-state"
import { parseFrontmatter } from "./parse"

export interface AffectedPlan {
  sources: string[]
  tests: string[]
  docs: boolean
  skills: boolean
  templates: boolean
  unmatched: string[]
}

export interface CheckStep {
  name: string
  ok: boolean
  detail: string
  // 门禁检查项标识（见 src/gate/registry.ts）；缺省表示不参与授权豁免
  id?: string
}

// 文本验收汇总行：流式模式失败步骤的完整日志已实时输出，不再重复整段打印；JSON 仍保留完整 detail
export function formatVerifySummaryLine(step: CheckStep, streamed: boolean): string {
  if (!step.ok && streamed) return `✖ ${step.name}：失败详情见上方实时输出`
  return `${step.ok ? "✔" : "✖"} ${step.name}：${step.detail}`
}

export interface RunnerResult {
  status: number | null
  stdout: string
  stderr: string
}

export interface RunnerMeta {
  label?: string
}

export interface Runner {
  (command: string, args: string[], cwd: string, meta?: RunnerMeta): RunnerResult | Promise<RunnerResult>
}

export interface StepProgressEvent {
  type: "start" | "end"
  name: string
  ok?: boolean
  detail?: string
  seconds?: number
}

export interface VerifyStreamOptions {
  stdoutSink?: OutputSink
  stderrSink?: OutputSink
  heartbeatMs?: number
}

export interface RunAffectedOptions {
  // 未登记业务改动是否阻断；默认仅提示（工作区多任务共用时无法可靠判断归属）
  strict?: boolean
  unregistered?: string[]
  // 已登记的用户授权豁免：透传给仓库静态自检，命中项只提醒
  waive?: string[]
  // 文本模式步骤进度回调；JSON 模式不传
  onStep?: (event: StepProgressEvent) => void
}

// 显式测试别名：源码文件名与实际覆盖测试不同名时登记，先于同名候选
const TEST_ALIASES: Record<string, string[]> = {
  "src/config-edit.ts": ["src/__tests__/config-entry.test.ts"],
  "src/charter/shape.ts": ["src/__tests__/conventions-status.test.ts"],
  "src/charter/status.ts": ["src/__tests__/conventions-status.test.ts"],
  "src/charter/compact.ts": ["src/__tests__/conventions-format.test.ts"],
  "src/charter/cells.ts": ["src/__tests__/charter.test.ts", "src/__tests__/conventions-status.test.ts"],
  "src/charter/format.ts": ["src/__tests__/conventions-format.test.ts", "src/__tests__/conventions-status.test.ts"],
  "src/commands/privacy.ts": ["src/__tests__/command-registry.test.ts", "src/__tests__/privacy-scan.test.ts"],
  "src/scope/guard.ts": ["src/__tests__/skills-gate.test.ts", "src/__tests__/skills-project-delivery.test.ts"],
  "src/task/external-dir.ts": ["src/__tests__/tasks-shared-root.test.ts"],
  "src/task/defaults.ts": ["src/__tests__/task-paths.test.ts"],
  "src/task/migrate.ts": ["src/__tests__/upgrade.test.ts"],
  "src/task/scope-default.ts": ["src/__tests__/task-edit.test.ts"],
  "src/upgrade/apply.ts": ["src/__tests__/upgrade.test.ts", "src/__tests__/upgrade-archive-precision.test.ts"],
  "src/upgrade/types.ts": ["src/__tests__/upgrade.test.ts"],
  "src/skill/project-dirs.ts": ["src/__tests__/skills.test.ts", "src/__tests__/options-matrix.test.ts", "src/__tests__/task-init.test.ts"],
  "src/docs/theme.ts": ["src/__tests__/docs-theme.test.ts"],
  "src/docs/config.ts": ["src/__tests__/docs-config.test.ts"],
  "src/docs/nav-format.ts": ["src/__tests__/docs-nav.test.ts", "src/__tests__/docs-config.test.ts"],
  "src/docs/dist.ts": ["src/__tests__/docs-dist.test.ts"],
  "src/docs/ignore.ts": ["src/__tests__/docs-ignore.test.ts"],
  "src/docs/migrate.ts": ["src/__tests__/docs-migrate.test.ts"],
  "src/docs/nav.ts": ["src/__tests__/docs-nav.test.ts"],
  "src/docs/titles.ts": ["src/__tests__/docs-titles.test.ts"],
  "src/privacy/scan.ts": ["src/__tests__/privacy-scan.test.ts"],
  "src/scope/config-file.ts": ["src/__tests__/scope-edit.test.ts"],
  "src/scope/decide.ts": ["src/__tests__/scope-decide.test.ts"],
  "src/scope/glob.ts": ["src/__tests__/scope-glob.test.ts"],
  "src/scope/linkage.ts": ["src/__tests__/scope-linkage.test.ts"],
  "src/scope/print.ts": ["src/__tests__/scope-print.test.ts"],
  "src/gate/registry.ts": ["src/__tests__/gate-waivers.test.ts"],
  "src/task/archive-maintain.ts": ["src/__tests__/task-archive-tools.test.ts"],
  "src/commands/skill.ts": ["src/__tests__/options-matrix.test.ts"],
  "src/skill/install/common.ts": ["src/__tests__/skills.test.ts"],
  "src/skill/install/autolink.ts": ["src/__tests__/skills.test.ts"],
  "src/ignore/fragments.ts": ["src/__tests__/task-init.test.ts"],
  "src/skill/install/global.ts": ["src/__tests__/skills.test.ts"],
  "src/skill/install.ts": ["src/__tests__/skills.test.ts"],
  "src/skill/install/project.ts": ["src/__tests__/skills.test.ts"],
  "src/skill/lint.ts": ["src/__tests__/skills-lint.test.ts"],
  "src/skill/source/discover.ts": ["src/__tests__/skills-discover-cache.test.ts", "src/__tests__/skills-targets.test.ts"],
  "src/skill/bump.ts": ["src/__tests__/skills-bump.test.ts"],
  "src/skill/source/remote.ts": ["src/__tests__/skills-remote.test.ts"],
  "src/skill/source/targets.ts": ["src/__tests__/skills-targets.test.ts", "src/__tests__/skills.test.ts"],
  "src/skill/types.ts": ["src/__tests__/skills.test.ts", "src/__tests__/skills-targets.test.ts"],
  "src/skill/state.ts": ["src/__tests__/skills.test.ts", "src/__tests__/version-status.test.ts"],
  "src/skill/delivery.ts": ["src/__tests__/skills-delivery.test.ts"],
  "src/skill/gate.ts": ["src/__tests__/skills-gate.test.ts"],
  "src/skill/list.ts": ["src/__tests__/skills-list.test.ts"],
  "src/skill/matrix.ts": ["src/__tests__/skills-matrix.test.ts"],
  "src/skill/summary.ts": ["src/__tests__/skills-summary.test.ts"],
  "src/task/waivers.ts": ["src/__tests__/gate-waivers.test.ts"],
  "src/task/validate.ts": ["src/__tests__/validate-line.test.ts"],
  "src/task/types.ts": ["src/__tests__/status-classification.test.ts"],
  "src/task/pasted.ts": ["src/__tests__/task-report.test.ts"],
  "src/task/list.ts": ["src/__tests__/list-export.test.ts"],
  "src/task/registered-paths.ts": ["src/__tests__/task-commit.test.ts"],
  "src/task/archived-paths.ts": ["src/__tests__/start-state.test.ts"],
  "src/task/cache-key.ts": ["src/__tests__/verify-stamp.test.ts"],
  "src/changelog/audit.ts": ["src/__tests__/changelog-audit.test.ts"],
  "src/changelog/doc.ts": ["src/__tests__/changelog-doc.test.ts"],
  "src/changelog/format.ts": ["src/__tests__/changelog.test.ts"],
  "src/changelog/themes.ts": ["src/__tests__/changelog-audit.test.ts"],
  "src/changelog/synthesize.ts": ["src/__tests__/changelog-audit.test.ts", "src/__tests__/changelog.test.ts"],
  "src/changelog/notes.ts": ["src/__tests__/changelog.test.ts"],
  "src/commands/release.ts": ["src/__tests__/changelog.test.ts"],
  "src/task/archive.ts": ["src/__tests__/archive-task.test.ts"],
  "src/task/validate-file.ts": ["src/__tests__/validate-line.test.ts"],
  "src/commands/task.ts": ["src/__tests__/cli-golden.test.ts"],
  "src/cli-main.ts": ["src/__tests__/command-registry.test.ts"],
  "src/task/import.ts": ["src/__tests__/template-residue.test.ts"],
  "src/task/archive-block.ts": ["src/__tests__/normalize.test.ts"],
  "src/config-keys.ts": ["src/__tests__/config.test.ts", "src/__tests__/options-matrix.test.ts"],
  "src/upgrade/detect.ts": ["src/__tests__/upgrade.test.ts"],
  "src/upgrade/config-plan.ts": ["src/__tests__/upgrade.test.ts"],
  "src/upgrade/data.ts": ["src/__tests__/upgrade.test.ts"],
  "src/concept/tools.ts": ["src/__tests__/concept-tools.test.ts"],
  "src/runtime-artifacts.ts": ["src/__tests__/artifact-naming.test.ts"],
  "src/upgrade/backup.ts": ["src/__tests__/upgrade.test.ts"],
  "src/setup/selection.ts": ["src/__tests__/setup-wizard.test.ts"],
  "src/setup/index.ts": ["src/__tests__/setup-wizard.test.ts"],
  "src/rule/index.ts": ["src/__tests__/rules.test.ts"],
  "src/rule/targets.ts": ["src/__tests__/rules.test.ts", "src/__tests__/rules-apply.test.ts"],
  "src/rule/source.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/state.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/lock.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/link.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/import-line.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/render.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/migrate.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/apply.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/remove.ts": ["src/__tests__/rules-apply.test.ts"],
  "src/rule/select.ts": ["src/__tests__/rules-select.test.ts"],
  "src/rule/sync.ts": ["src/__tests__/rules-sync.test.ts"],
  "src/commands/rule.ts": ["src/__tests__/rules-apply.test.ts", "src/__tests__/cli-golden.test.ts"],
  "src/setup/steps.ts": ["src/__tests__/setup-wizard.test.ts", "src/__tests__/rules-apply.test.ts"],
  "src/workspace/shell.ts": ["src/__tests__/workspace-shell.test.ts"],
  "src/commands/workspace.ts": ["src/__tests__/workspace-select-cli.test.ts", "src/__tests__/options-matrix.test.ts", "src/__tests__/cli-golden.test.ts"],
  "src/commands/docs.ts": ["src/__tests__/cli-golden.test.ts"],
  "src/index.ts": ["src/__tests__/api-exports.test.ts"],
  // 文本判据模块无同名测试文件，用例集中在 bom-fix（BOM 与文本同一性判据）
  "src/read-text.ts": ["src/__tests__/bom-fix.test.ts"],
  // 同名候选 task-paths 是任务区路径用例，与技能目录比对无关，补上真正的覆盖
  "src/skill/source/paths.ts": ["src/__tests__/skills.test.ts"],
  // 以下模块的真实用例按主题命名、与源文件名不同，显式登记；否则收窄 task- 前缀推导后会落成「未映射」
  "src/privacy/paths.ts": ["src/__tests__/privacy-paths.test.ts"],
  "src/scope/edit.ts": ["src/__tests__/scope-edit.test.ts"],
  "src/scope/paths.ts": ["src/__tests__/scope-resolve.test.ts"],
  "src/scope/plan.ts": ["src/__tests__/scope-plan.test.ts"],
  "src/skill/plan.ts": ["src/__tests__/skills.test.ts", "src/__tests__/skills-project-delivery.test.ts"],
  "src/version/baseline.ts": ["src/__tests__/skills-bump.test.ts"],
  "src/skill/index.ts": ["src/__tests__/skills-list.test.ts"],
  "src/skill/route.ts": ["src/__tests__/skills-list.test.ts"],
  "src/usage/sessions/index.ts": ["src/__tests__/usage-sessions.test.ts"],
  "src/usage/sessions/jsonl.ts": ["src/__tests__/usage-sessions.test.ts"],
  "src/usage/sessions/types.ts": ["src/__tests__/usage-sessions.test.ts"],
  "src/usage/sessions/leak.ts": ["src/__tests__/usage-sessions.test.ts"],
  "src/usage/adapters/standard.ts": ["src/__tests__/usage-hooks.test.ts"],
  "src/usage/transcript.ts": ["src/__tests__/usage-agents.test.ts"],
  "src/usage/record.ts": ["src/__tests__/usage-record.test.ts"],
  "src/usage/upload.ts": ["src/__tests__/usage-upload.test.ts"],
  "src/usage/interactive.ts": ["src/__tests__/usage-interactive.test.ts"],
  "src/usage/adapters/dsh.ts": ["src/__tests__/usage-dsh.test.ts"],
  // 项目公约核心与命令由 charter 专用用例覆盖
  "src/charter/core.ts": ["src/__tests__/charter.test.ts"],
  "src/commands/charter.ts": ["src/__tests__/charter.test.ts"],
  // 归档简报的批量输出与待交付写入由 archive-brief 覆盖，task-report 只覆盖单条展示
  "src/task/report.ts": ["src/__tests__/archive-brief.test.ts", "src/__tests__/task-report.test.ts"],
  // 项目根解析与导入上下文按主题命名，不补别名会落成「未映射到测试」
  "src/scope/project-root.ts": ["src/__tests__/multi-project-discovery.test.ts", "src/__tests__/workspace-unreadable.test.ts"],
  "src/usage/cli/context.ts": ["src/__tests__/usage-import.test.ts"],
}

// 脚本别名：scripts/ 下的校验脚本改动时一并带出对应测试，避免只能手工补跑
const SCRIPT_TEST_ALIASES: Record<string, string> = {
  "scripts/check-coverage.mjs": "src/__tests__/coverage-gate.test.ts",
  "scripts/verify.mjs": "src/__tests__/verify-logic.test.ts",
  "scripts/child-process.mjs": "src/__tests__/child-process.test.ts",
  "scripts/smoke-versions.mjs": "src/__tests__/smoke-versions.test.ts",
  "scripts/version-surfaces.mjs": "src/__tests__/version-deltas.test.ts",
  "scripts/check-version-deltas.mjs": "src/__tests__/version-deltas.test.ts",
  "scripts/check-version-markers.mjs": "src/__tests__/version-markers.test.ts",
  "scripts/generate-skill-dirs.mjs": "src/__tests__/generators-self-test.test.ts",
  "scripts/check-text-form.mjs": "src/__tests__/generators-self-test.test.ts",
}

// 测试映射候选：显式别名优先，其次同名测试；任务域的模块额外推导 task- 前缀命名（含 `x-task.ts → task-x.test.ts`）
// `task-` 前缀只对 src/task/ 生效：其他目录的同名模块（如 skills/source/paths.ts）不得吸附任务区用例
function testCandidates(source: string): string[] {
  const key = source.replace(/\\/g, "/")
  const name = basename(key).replace(/\.(ts|tsx)$/, "")
  const candidates = [`src/__tests__/${name}.test.ts`]
  if (key.startsWith("src/task/")) {
    candidates.push(`src/__tests__/task-${name}.test.ts`)
    if (name.endsWith("-task")) candidates.push(`src/__tests__/task-${name.slice(0, -"-task".length)}.test.ts`)
  }
  return [...(TEST_ALIASES[key] ?? []), ...candidates]
}

// 改动面映射：源码按测试命名候选推导测试；技能 / 文档 / 模板触达各自置位；
// 推导不到测试的源码列入 unmatched 供提示
export function planAffected(paths: string[], cwd: string): AffectedPlan {
  const sources = paths.filter((p) => /^src\/.+\.(ts|tsx)$/.test(p) && !/\.test\./.test(p))
  const tests = new Set<string>()
  const unmatched: string[] = []
  for (const source of sources) {
    const matched = testCandidates(source).filter((candidate) => existsSync(`${cwd}/${candidate}`))
    if (matched.length === 0) {
      unmatched.push(source)
      continue
    }
    for (const test of matched) tests.add(test)
  }
  // 任务档显式登记的测试文件直接纳入，避免只改测试或脚本时被漏跑
  for (const path of paths) {
    const posix = path.replace(/\\/g, "/")
    if (/^src\/__tests__\/.+\.test\.ts$/.test(posix) && existsSync(`${cwd}/${posix}`)) tests.add(posix)
  }
  // scripts/ 校验脚本不属于 src 源码，单独按别名带出测试
  for (const [script, test] of Object.entries(SCRIPT_TEST_ALIASES)) {
    if (paths.includes(script) && existsSync(`${cwd}/${test}`)) tests.add(test)
  }
  // 规则页与规则模板的变化会在 CLI 快照里体现，任务级验收时一并跑，避免漂移拖到全量才暴露
  if (paths.some((p) => p.startsWith("templates/rules/") || p.startsWith("docs/rules/"))) {
    const snapshotTest = "src/__tests__/cli-golden.test.ts"
    if (existsSync(`${cwd}/${snapshotTest}`)) tests.add(snapshotTest)
  }
  // 项目内规则入口快照：.trae/rules 的手改或失同步由规则同步测试兜住
  if (paths.some((p) => p.startsWith(".trae/rules/"))) {
    const ruleSyncTest = "src/__tests__/rules-sync.test.ts"
    if (existsSync(`${cwd}/${ruleSyncTest}`)) tests.add(ruleSyncTest)
  }
  // 命令入口改动会牵动选项矩阵与错误路径，任务级补齐，避免只在全量里暴露
  if (paths.some((p) => p.startsWith("src/commands/") || p === "src/cli-main.ts")) {
    const matrixTest = "src/__tests__/options-matrix.test.ts"
    if (existsSync(`${cwd}/${matrixTest}`)) tests.add(matrixTest)
  }
  const docs = paths.some((p) => p.startsWith("docs/") || p === "README.md")
  const skills = paths.some((p) => p.startsWith("skills/") || p.startsWith("src/skill/"))
  const templates = paths.some((p) => p.startsWith("templates/"))
  return { sources, tests: [...tests], docs, skills, templates, unmatched }
}

// 默认执行器工厂：stream 为真时实时转发并带心跳，否则只捕获，供 JSON 模式与测试使用
export function createDefaultRunner(options: VerifyStreamOptions = {}, stream = false): Runner {
  return async (command, args, cwd, meta) => {
    const bare = !/[/\\]/.test(command)
    const name = command.replace(/\.(cmd|bat)$/i, "")
    const local = process.platform === "win32" ? join(cwd, "node_modules", ".bin", `${name}.cmd`) : join(cwd, "node_modules", ".bin", name)
    const finalCommand = bare && existsSync(local) ? local : command
    const needsShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(finalCommand)
    const result = await runChild({
      command: finalCommand,
      args,
      cwd,
      shell: needsShell,
      mode: stream ? "live" : "capture",
      stdoutSink: options.stdoutSink,
      stderrSink: options.stderrSink,
      heartbeat: stream ? { intervalMs: options.heartbeatMs ?? 60_000, label: meta?.label ?? "验收步骤" } : undefined,
    })
    return { status: result.code, stdout: result.stdout, stderr: result.stderr }
  }
}

export const defaultRunner: Runner = createDefaultRunner()

const bin = (name: string) => (process.platform === "win32" ? `${name}.cmd` : name)

// 本地工具优先直接以 Node 启动：Windows 下参数较多时绕过 cmd.exe 命令行长度限制
export function localNodeToolEntry(cwd: string, name: string): string | null {
  const entries: Record<string, string> = {
    vitest: join("node_modules", "vitest", "vitest.mjs"),
  }
  const rel = entries[name]
  if (!rel) return null
  const entry = join(cwd, rel)
  return existsSync(entry) ? entry : null
}

// 本地工具探测：只认项目内安装，避免把全局命令当项目能力
function localBin(cwd: string, name: string): string {
  return join(cwd, "node_modules", ".bin", process.platform === "win32" ? `${name}.cmd` : name)
}

function hasLocalBin(cwd: string, name: string): boolean {
  return existsSync(localBin(cwd, name))
}

// 文档站标记：存在 VitePress 配置才跑文档校验与构建
function hasDocsSite(cwd: string): boolean {
  return ["ts", "mts", "js", "mjs"].some((ext) => existsSync(join(cwd, "docs", ".vitepress", `config.${ext}`)))
}

// 套件只保留真实存在的测试文件，避免项目没有该测试时 vitest 报「No test files」
function existingSuites(cwd: string, suites: Iterable<string>): string[] {
  return [...suites].filter((suite) => existsSync(join(cwd, suite)))
}

// 按面执行检查；vitest 相关套件合并为一次调用，避免多个测试进程并发争抢；
// 各步不短路，任一步失败仍继续执行，便于一次列全全部问题
export async function runAffected(
  plan: AffectedPlan,
  cwd: string,
  runner: Runner = defaultRunner,
  options: RunAffectedOptions = {},
): Promise<CheckStep[]> {
  const steps: CheckStep[] = []
  const cli = process.argv[1] ?? "dist/cli.js"
  const onStep = options.onStep
  const stepStartedAt = new Map<string, number>()
  const execute = async (name: string, command: string, args: string[]): Promise<RunnerResult> => {
    onStep?.({ type: "start", name })
    stepStartedAt.set(name, Date.now())
    return await runner(command, args, cwd, { label: name })
  }
  const push = (name: string, result: RunnerResult, okDetail: string, id?: string) => {
    // 两路输出都保留：只取非空的一路会丢掉另一路里的诊断信息
    const detail = [result.stderr, result.stdout].map((text) => text.trim()).filter(Boolean).join("\n")
    const ok = result.status === 0
    steps.push({ name, id, ok, detail: ok ? okDetail : detail })
    const startedAt = stepStartedAt.get(name)
    if (startedAt !== undefined) {
      stepStartedAt.delete(name)
      onStep?.({ type: "end", name, ok, detail: ok ? okDetail : detail, seconds: (Date.now() - startedAt) / 1000 })
    }
  }
  let lintRan = false
  if (plan.sources.length > 0) {
    if (hasLocalBin(cwd, "eslint")) {
      const result = await execute("改动文件 lint", bin("eslint"), plan.sources)
      push("改动文件 lint", result, `${plan.sources.length} 个文件`, "lint")
      lintRan = true
    } else {
      steps.push({ name: "改动文件 lint", ok: true, detail: "跳过：未检测到本地 eslint" })
    }
  }
  if (plan.skills) {
    if (existsSync(join(cwd, "skills"))) {
      const result = await execute("技能规范 lint", process.execPath, [cli, "skill", "lint", "skills"])
      push("技能规范 lint", result, "通过", "skill-lint")
    } else {
      steps.push({ name: "技能规范 lint", ok: true, detail: "跳过：未检测到 skills/ 目录" })
    }
  }
  let consistencyRan = false
  if (plan.skills || plan.docs || plan.templates) {
    if (existsSync(join(cwd, "scripts", "check-consistency.mjs"))) {
      const result = await execute("规范一致性", process.execPath, ["scripts/check-consistency.mjs"])
      push("规范一致性", result, "通过", "consistency")
      consistencyRan = true
    } else {
      steps.push({ name: "规范一致性", ok: true, detail: "跳过：未检测到 scripts/check-consistency.mjs" })
    }
  }
  if (plan.docs || plan.templates) {
    if (hasDocsSite(cwd)) {
      const result = await execute("文档校验", process.execPath, [cli, "docs", "check"])
      push("文档校验", result, "四项通过", "docs-check")
      // 文档站构建补在任务级：死链与构建失败不再留到全量才暴露
      if (hasLocalBin(cwd, "vitepress")) {
        const build = await execute("文档站构建", bin("vitepress"), ["build", "docs"])
        push("文档站构建", build, "通过")
      } else {
        steps.push({ name: "文档站构建", ok: true, detail: "跳过：未检测到本地 vitepress" })
      }
    } else {
      steps.push({ name: "文档校验", ok: true, detail: "跳过：未检测到 VitePress 站点" })
      steps.push({ name: "文档站构建", ok: true, detail: "跳过：未检测到 VitePress 站点" })
    }
  }
  // 仓库静态自检：复用 pnpm verify 的 preflight 单一步骤清单（类型 / 派生 / 可读性等），脚本不存在时跳过；
  // 已在上面执行的 lint / 规范一致性按 --exclude 跳过，避免同一次验收重复跑
  if (existsSync(join(cwd, "scripts", "verify.mjs"))) {
    const excludes: string[] = []
    if (lintRan) excludes.push("lint")
    if (consistencyRan) excludes.push("consistency")
    const waiveArgs = (options.waive ?? []).flatMap((id) => ["--waive", id])
    const excludeArgs = excludes.length > 0 ? ["--exclude", excludes.join(",")] : []
    const result = await execute("仓库静态自检（preflight）", process.execPath, ["scripts/verify.mjs", "--preflight", ...excludeArgs, ...waiveArgs])
    push("仓库静态自检（preflight）", result, "通过")
  }
  const suites = new Set(existingSuites(cwd, plan.tests))
  if (plan.sources.length > 0 && existsSync(join(cwd, "src/__tests__/cli-golden.test.ts"))) suites.add("src/__tests__/cli-golden.test.ts")
  if ((plan.skills || plan.docs || plan.templates) && existsSync(join(cwd, "src/__tests__/docs-consistency.test.ts"))) suites.add("src/__tests__/docs-consistency.test.ts")
  if (plan.sources.some((p) => p.startsWith("src/skill/")) && existsSync(join(cwd, "src/__tests__/skills.test.ts"))) suites.add("src/__tests__/skills.test.ts")
  let testsOk = true
  let testsRan = false
  if (suites.size > 0 && hasLocalBin(cwd, "vitest")) {
    // 源码改动时顺带采集改动文件覆盖率，覆盖率不再只靠全量门禁
    const coverageArgs = plan.sources.length > 0 ? ["--coverage", ...plan.sources.map((source) => `--coverage.include=${source}`)] : []
    const vitestEntry = localNodeToolEntry(cwd, "vitest")
    const result = vitestEntry
      ? await execute("映射测试", process.execPath, [vitestEntry, "run", ...coverageArgs, ...suites])
      : await execute("映射测试", bin("vitest"), ["run", ...coverageArgs, ...suites])
    testsOk = result.status === 0
    testsRan = true
    push("映射测试", result, [...suites].join("、"), "mapping-tests")
  } else {
    steps.push({
      name: "映射测试",
      ok: true,
      detail: suites.size === 0 ? "跳过：未找到可运行的映射测试文件" : "跳过：未检测到本地 vitest",
    })
  }
  if (plan.sources.length > 0 && existsSync(join(cwd, "scripts", "check-coverage.mjs"))) {
    // 任务级自足：覆盖率只来自本次映射测试；测试没运行或没通过时不补跑全量，也不引导全量命令
    if (!testsRan) {
      steps.push({ name: "改动行覆盖率", ok: true, detail: "跳过：映射测试未运行" })
    } else if (!testsOk) {
      steps.push({ name: "改动行覆盖率", ok: true, detail: "跳过：映射测试未通过" })
    } else {
      const coverage = await execute("改动行覆盖率", process.execPath, ["scripts/check-coverage.mjs", "--no-floors", "--task-level"])
      push("改动行覆盖率", coverage, "通过", "coverage")
    }
  }
  const check = await execute("任务档体检", process.execPath, [cli, "task", "check"])
  push("任务档体检", check, "无问题")
  const unregistered = options.unregistered ?? []
  steps.push({
    name: "未登记业务改动",
    id: "unregistered-changes",
    ok: unregistered.length === 0 || options.strict !== true,
    detail:
      unregistered.length === 0
        ? "无"
        : `${unregistered.length} 个未登记：${unregistered.join("、")}${
            options.strict ? "（--strict 阻断，先补进「影响范围」）" : "（仅提示：确认属本任务请补进「影响范围」，--strict 可阻断）"
          }`,
  })
  return steps
}

export interface TaskVerifyInput {
  taskDir: string
  key: string
  cwd?: string
  runner?: Runner
  // 未登记业务改动是否阻断；默认仅提示
  strict?: boolean
  // 文本模式实时输出（true 或自定义输出目标）；不传 / false 时只捕获，保护 JSON 输出
  stream?: boolean | VerifyStreamOptions
  // 文本模式步骤生命周期回调；JSON 模式不传
  onStep?: (event: StepProgressEvent) => void
}

export interface TaskVerifyResult {
  plan: AffectedPlan
  steps: CheckStep[]
  // 不阻断的提醒（如计划表漏出），不影响 ok
  warnings: string[]
  ok: boolean
}

// 按任务档登记的合法豁免把失败步骤降为提醒：返回实际放行的检查项标识
export function applyGateWaivers(steps: CheckStep[], content: string): string[] {
  const waived = waivedGateIds(content)
  const applied: string[] = []
  for (const step of steps) {
    if (step.ok || !step.id || !waived.has(step.id)) continue
    step.ok = true
    step.detail = `${step.detail}（已按授权豁免：${step.id}）`
    applied.push(step.id)
  }
  return applied
}

// 验收：所有检查项互不短路，一次列全；全部通过后写戳，失败则清掉旧戳
export async function verifyTask(input: TaskVerifyInput): Promise<TaskVerifyResult> {
  const cwd = input.cwd ?? process.cwd()
  const streamOptions: VerifyStreamOptions = typeof input.stream === "object" ? input.stream : {}
  const runner = input.runner ?? (input.stream ? createDefaultRunner(streamOptions, true) : defaultRunner)
  let file: string
  let content: string
  let archived = false
  try {
    file = findActiveTask(input.taskDir, input.key)
    content = readFileSync(file, "utf8")
  } catch {
    // 归档后修正登记元数据时 active 已不存在：按归档块重算验收戳，不再跑 active 专用门禁
    const found = findTaskContent(input.taskDir, input.key)
    if (found.active) throw new Error(`未找到任务：${input.key}`)
    archived = true
    file = found.file
    content = found.content
  }
  if (archived) {
    stampVerified(cwd, input.key, parseRegisteredPaths(content), input.taskDir)
    return {
      plan: { sources: [], tests: [], docs: false, skills: false, templates: false, unmatched: [] },
      steps: [{ name: "归档任务验收戳", ok: true, detail: "已按当前登记刷新" }],
      warnings: [],
      ok: true,
    }
  }
  const paths = parseRegisteredPaths(content)
  const plan = planAffected(paths, cwd)
  // 已删除源码无文件可 lint / 覆盖：登记的删除路径保留在提交范围，但不参与本次源码检查与未映射提示
  const existingSources = new Set(plan.sources.filter((p) => existsSync(join(cwd, p))))
  plan.sources = plan.sources.filter((p) => existingSources.has(p))
  plan.unmatched = plan.unmatched.filter((p) => existingSources.has(p))
  // 计划租约只作提醒：任务已做到收尾时再阻断没有意义
  const lease = checkPlanLease({ cwd, taskDir: input.taskDir, content })
  const warnings = lease.ok ? [] : [lease.detail ?? "计划表租约已过期"]
  // 计划一致性是硬门：列结构、任务行与标题归属必须与计划表对齐
  const consistency = checkPlanConsistency({ cwd, taskDir: input.taskDir, content })
  // 计划展示是硬门：全新开始、中断重启与中断继续都要求计划表已确认展示
  const display = checkPlanDisplayed({ cwd, taskDir: input.taskDir, content })
  const completeness = inspectTaskCompleteness(content)
  // 开工状态：登记文件已有改动却仍是待办 / 搁置，验收前必须先转进行中（硬门，不可豁免）
  const startIssue = startStateIssue({
    cwd,
    taskDir: input.taskDir,
    key: input.key,
    status: parseFrontmatter(content).status ?? "",
    paths,
  })
  const steps: CheckStep[] = [
    {
      name: "任务档写实",
      id: "task-structure",
      ok: completeness.complete,
      detail: completeness.complete ? "通过" : `缺少：${completeness.missing.join("、")}`,
    },
    {
      name: "开工状态",
      ok: !startIssue,
      detail: startIssue ?? "通过",
    },
    {
      name: "计划表一致性",
      id: "plan-consistency",
      ok: consistency.ok,
      detail: consistency.ok ? "通过" : consistency.detail ?? "任务档与计划表不一致",
    },
    {
      name: "计划表展示",
      ok: display.ok,
      detail: display.ok ? "通过" : display.detail ?? "计划表未确认展示",
    },
  ]
  const unregistered = findUnregistered(cwd, paths, input.taskDir)
  steps.push(
    ...(await runAffected(plan, cwd, runner, {
      strict: input.strict,
      unregistered,
      waive: [...waivedGateIds(content)],
      onStep: input.onStep,
    })),
  )
  applyGateWaivers(steps, content)
  const ok = steps.every((step) => step.ok)
  if (ok) stampVerified(cwd, input.key, paths, input.taskDir)
  else clearVerifyStamp(cwd, input.key)
  return { plan, steps, warnings, ok }
}
