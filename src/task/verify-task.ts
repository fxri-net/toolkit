// 任务级改动面验收：一次覆盖改动面全部检查（lint、映射测试、文档、技能、规范一致性与任务档体检），
// 全部通过后写验收戳；task commit 据此拒绝「验收后又改文件」的提交。
// 仓库扩展（补充命令与测试映射）来自项目声明 scripts/task-verify.json，未声明时只跑通用能力探测。
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { basename, dirname, join, relative, resolve } from "node:path"
import { runChild, type OutputSink } from "../child-process"
import { findActiveTask } from "./edit"
import { findTaskContent, parseRegisteredPaths } from "./commit"
import { registeredPathIssues } from "./registered-paths"
import { checkPlanConsistency, checkPlanDisplayed, checkPlanLease, planRowTypeForContent } from "./plan-gate"
import { hasVerifiableDeliverable } from "./deliverable"
import { deliverableFiles, hashFiles, readVerifyStamp, stampVerified, clearVerifyStamp } from "./verify-stamp"
import { findUnregistered } from "./unregistered"
import { inspectTaskCompleteness } from "./completeness"
import { waivedGateIds } from "./waivers"
import { startStateIssue } from "./start-state"
import { parseFrontmatter } from "./parse"
import { loadVerifyDeclaration, type VerifyTrigger, type VerifyTriggerOn } from "./verify-declaration"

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

// 源码模块键：统一为仓库根相对 posix 路径并去掉 TS 扩展名
function sourceKey(cwd: string, file: string): string {
  return relative(cwd, file).replace(/\\/g, "/").replace(/\.(ts|tsx)$/, "")
}

// 解析测试里的相对引用：支持无扩展名、`.js` 指向 `.ts` 与目录 index 模块
function resolveLocalModule(cwd: string, fromFile: string, spec: string): string | null {
  const raw = resolve(cwd, dirname(fromFile), spec)
  const candidates = [raw, raw.replace(/\.js$/, ".ts"), raw.replace(/\.js$/, ".tsx")]
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return sourceKey(cwd, candidate)
    } catch {
      // 候选不存在时继续尝试扩展名与目录入口
    }
  }
  for (const ext of [".ts", ".tsx"]) {
    const candidate = `${raw}${ext}`
    try {
      if (statSync(candidate).isFile()) return sourceKey(cwd, candidate)
    } catch {
      // 无该扩展名时继续
    }
  }
  for (const ext of [".ts", ".tsx"]) {
    const candidate = join(raw, `index${ext}`)
    try {
      if (statSync(candidate).isFile()) return sourceKey(cwd, candidate)
    } catch {
      // 非目录入口时继续
    }
  }
  return null
}

// 测试文件索引：扫描 src/__tests__ 下全部测试，并按相对导入反查被测源码，供自动映射使用
function testFileIndex(cwd: string): { imports: Map<string, Set<string>> } {
  const imports = new Map<string, Set<string>>()
  const root = join(cwd, "src", "__tests__")
  if (!existsSync(root)) return { imports }
  const files: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.test\.ts$/.test(entry.name)) files.push(relative(cwd, full).replace(/\\/g, "/"))
    }
  }
  walk(root)
  for (const test of files) {
    const content = readFileSync(join(cwd, test), "utf8")
    for (const matched of content.matchAll(/(?:from\s+|import\()\s*["']([^"']+)["']/g)) {
      const spec = matched[1] ?? ""
      if (!spec.startsWith(".")) continue
      const resolved = resolveLocalModule(cwd, test, spec)
      if (!resolved || !resolved.startsWith("src/") || resolved.startsWith("src/__tests__/")) continue
      if (!imports.has(resolved)) imports.set(resolved, new Set())
      imports.get(resolved)!.add(test)
    }
  }
  return { imports }
}

// 类型声明文件：只有 type / interface 与 import type，不要求独立行为测试
function isTypeOnlySource(content: string): boolean {
  const code = content.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")
  if (!/\b(?:export\s+(?:type|interface)|(?:type|interface)\s+[A-Za-z_$])/.test(code)) return false
  if (/\b(?:const|let|var|function|class|enum)\b/.test(code)) return false
  return !/\b(?:import|export)\s+(?!type\b|interface\b)/.test(code)
}

// 纯再导出 barrel：只有 `export ... from` 语句，行为由再导出目标与类型检查覆盖
function isPureBarrelSource(content: string): boolean {
  const code = content.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "")
  if (!/\bexport\b/.test(code)) return false
  const rest = code
    .replace(/export\s+(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[\s\S]*?\})\s+from\s+["'][^"']+["']\s*;?/g, "")
    .trim()
  return rest === ""
}

// 测试映射候选：自动引入关系与分层同名优先，显式别名仅作异名补充；任务域额外推导 task- 前缀命名
function testCandidates(source: string, aliases: Record<string, string[]>, index: { imports: Map<string, Set<string>> }): string[] {
  const posixSource = source.replace(/\\/g, "/")
  const key = posixSource.replace(/\.(ts|tsx)$/, "")
  const name = basename(key)
  const candidates = new Set<string>([...(aliases[posixSource] ?? []), ...(index.imports.get(key) ?? [])])
  candidates.add(`src/__tests__/${name}.test.ts`)
  if (key.startsWith("src/task/")) {
    candidates.add(`src/__tests__/task-${name}.test.ts`)
    if (name.endsWith("-task")) candidates.add(`src/__tests__/task-${name.slice(0, -"-task".length)}.test.ts`)
  }
  for (const tier of ["unit", "integration", "e2e"]) {
    candidates.add(`src/__tests__/${tier}/${name}.test.ts`)
    if (key.startsWith("src/task/")) {
      candidates.add(`src/__tests__/${tier}/task-${name}.test.ts`)
      if (name.endsWith("-task")) candidates.add(`src/__tests__/${tier}/task-${name.slice(0, -"-task".length)}.test.ts`)
    }
  }
  return [...candidates]
}

// 单个源码路径命中的触发式测试：与全局触发共用同一套 on / prefix / file 判定语义
function triggerTestsForSource(source: string, triggers: VerifyTrigger[], cwd: string): string[] {
  const posix = source.replace(/\\/g, "/")
  const flags: Record<string, boolean> = { sources: true, docs: false, skills: posix.startsWith("src/skill/"), templates: false }
  const hits = new Set<string>()
  for (const trigger of triggers ?? []) {
    const hit = trigger.on ? flags[trigger.on] === true : trigger.prefix ? posix.startsWith(trigger.prefix) : posix === trigger.file
    if (!hit) continue
    for (const test of trigger.tests) {
      if (existsSync(`${cwd}/${test}`)) hits.add(test)
    }
  }
  return [...hits]
}

// 改动面映射：源码按导入关系、分层同名候选、显式别名与触发式套件统一推导测试；技能 / 文档 / 模板触达各自置位；
// 推导不到测试且非类型声明 / barrel 的源码列入 unmatched（src/__tests__ 下的测试支撑文件不按源码要求映射）
export function planAffected(paths: string[], cwd: string): AffectedPlan {
  const { declaration } = loadVerifyDeclaration(cwd)
  const aliases = declaration?.testAliases ?? {}
  const triggers = declaration?.testTriggers ?? []
  const repoCheckTests = new Set(declaration?.repoCheckTests ?? [])
  const index = testFileIndex(cwd)
  const sources = paths.filter((p) => /^src\/.+\.(ts|tsx)$/.test(p) && !/^src\/__tests__\//.test(p) && !/\.test\./.test(p))
  const tests = new Set<string>()
  const unmatched: string[] = []
  const docs = paths.some((p) => p.startsWith("docs/") || p === "README.md")
  const skills = paths.some((p) => p.startsWith("skills/") || p.startsWith("src/skill/"))
  const templates = paths.some((p) => p.startsWith("templates/"))
  const flags: Record<string, boolean> = { sources: sources.length > 0, docs, skills, templates }
  for (const source of sources) {
    const candidates = [...new Set([...testCandidates(source, aliases, index), ...triggerTestsForSource(source, triggers, cwd)])]
    const matched = candidates.filter((candidate) => existsSync(`${cwd}/${candidate}`))
    if (matched.length === 0) {
      const sourcePath = join(cwd, source)
      const content = existsSync(sourcePath) ? readFileSync(sourcePath, "utf8") : null
      if (content === null || (!isTypeOnlySource(content) && !isPureBarrelSource(content))) unmatched.push(source)
      continue
    }
    for (const test of matched) tests.add(test)
  }
  // 任务档显式登记的测试文件直接纳入，避免只改测试或脚本时被漏跑
  for (const path of paths) {
    const posix = path.replace(/\\/g, "/")
    if (/^src\/__tests__\/.+\.test\.ts$/.test(posix) && existsSync(`${cwd}/${posix}`)) tests.add(posix)
  }
  // 项目声明的路径别名：脚本与异名模块按声明带出对应测试（兼容 Windows 反斜杠写法）
  for (const path of paths) {
    for (const test of aliases[path] ?? aliases[path.replace(/\\/g, "/")] ?? []) {
      if (existsSync(`${cwd}/${test}`)) tests.add(test)
    }
  }
  // 项目声明的触发式套件：按改动面标志、路径前缀或单文件命中后补跑
  for (const trigger of triggers) {
    const prefix = trigger.prefix
    const file = trigger.file
    const hit = trigger.on ? flags[trigger.on] === true : prefix ? paths.some((p) => p.startsWith(prefix)) : paths.some((p) => p === file)
    if (!hit) continue
    for (const test of trigger.tests) {
      if (existsSync(`${cwd}/${test}`)) tests.add(test)
    }
  }
  // 仓库契约测试由仓库契约步骤覆盖，不进入映射测试（默认 Vitest 配置可能排除它们，单独作为 filter 会报无测试文件）
  for (const test of repoCheckTests) tests.delete(test)
  return { sources, tests: [...tests], docs, skills, templates, unmatched }
}

// Windows 工作目录盘符大小写规范化：Vite/Vitest/VitePress 按 cwd 解析模块 ID，小写盘符会让 mock 与临时模块解析失配
export function canonicalCwdPath(dir: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== "win32") return dir
  const matched = /^([a-z]):/.exec(dir)
  return matched ? `${matched[1]!.toUpperCase()}:${dir.slice(2)}` : dir
}

// 默认执行器工厂：stream 为真时实时转发并带心跳，否则只捕获，供 JSON 模式与测试使用
export function createDefaultRunner(options: VerifyStreamOptions = {}, stream = false): Runner {
  return async (command, args, cwd, meta) => {
    const workdir = canonicalCwdPath(cwd)
    const bare = !/[/\\]/.test(command)
    const name = command.replace(/\.(cmd|bat)$/i, "")
    const local = process.platform === "win32" ? join(workdir, "node_modules", ".bin", `${name}.cmd`) : join(workdir, "node_modules", ".bin", name)
    const finalCommand = bare && existsSync(local) ? local : command
    const needsShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(finalCommand)
    const result = await runChild({
      command: finalCommand,
      args,
      cwd: workdir,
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

// 声明中的命令：首项为可执行名；node 按当前进程入口解析，不依赖 PATH 与 shell
function resolveDeclaredCommand(argv: string[]): { command: string; args: string[] } {
  const [command = "", ...args] = argv
  return { command: command === "node" ? process.execPath : command, args }
}

// 工作区边界：pnpm-workspace.yaml、package.json 含 workspaces 字段、或 .git 所在目录
function isWorkspaceBoundary(dir: string): boolean {
  if (existsSync(join(dir, "pnpm-workspace.yaml"))) return true
  if (existsSync(join(dir, ".git"))) return true
  try {
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { workspaces?: unknown }
    return Boolean(pkg && typeof pkg === "object" && pkg.workspaces)
  } catch {
    return false
  }
}

// 本地工具候选目录：当前目录；向上查到工作区根（含根）为止；找不到工作区边界时只看当前目录，避免误命中上级无关目录
function localToolDirs(cwd: string): string[] {
  const start = resolve(cwd)
  const chain: string[] = []
  let cur = start
  let boundary = false
  for (;;) {
    chain.push(cur)
    if (isWorkspaceBoundary(cur)) {
      boundary = true
      break
    }
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return boundary ? chain : [start]
}

// 定位本地工具入口：只认本地安装（含工作区根），全局安装不参与
function localBinPath(cwd: string, name: string): string | null {
  const file = process.platform === "win32" ? `${name}.cmd` : name
  for (const dir of localToolDirs(cwd)) {
    const candidate = join(dir, "node_modules", ".bin", file)
    if (existsSync(candidate)) return candidate
  }
  return null
}

// 本地工具优先直接以 Node 启动：Windows 下参数较多时绕过 cmd.exe 命令行长度限制
export function localNodeToolEntry(cwd: string, name: string): string | null {
  const entries: Record<string, string> = {
    vitest: join("node_modules", "vitest", "vitest.mjs"),
  }
  const rel = entries[name]
  if (!rel) return null
  for (const dir of localToolDirs(cwd)) {
    const entry = join(dir, rel)
    if (existsSync(entry)) return entry
  }
  return null
}

export function hasLocalBin(cwd: string, name: string): boolean {
  return localBinPath(cwd, name) !== null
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
  const { declaration, error: declarationError } = loadVerifyDeclaration(cwd)
  const checks = declaration?.checks ?? {}
  // 声明不可用时先记失败步骤：声明是项目显式意图，拼写或结构错误不能当作「未声明」静默跳过
  if (declarationError) steps.push({ name: "验收声明", ok: false, detail: declarationError })
  const declaredSkip = (field: string) => (declarationError ? "跳过：声明无效" : `跳过：未声明 ${field}`)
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
    const eslint = localBinPath(cwd, "eslint")
    if (eslint) {
      const result = await execute("改动文件 lint", eslint, plan.sources)
      push("改动文件 lint", result, `${plan.sources.length} 个文件`, "lint")
      lintRan = true
    } else {
      steps.push({ name: "改动文件 lint", ok: true, detail: "跳过：未检测到本地 eslint（只认本地安装，含工作区根）" })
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
  // 一致性的触发面由声明控制：默认技能 / 文档 / 模板，声明 consistencyOn 可含 sources
  const consistencyFaces: VerifyTriggerOn[] = declaration ? declaration.consistencyOn : ["skills", "docs", "templates"]
  const consistencyHit =
    (consistencyFaces.includes("sources") && plan.sources.length > 0) ||
    (consistencyFaces.includes("docs") && plan.docs) ||
    (consistencyFaces.includes("skills") && plan.skills) ||
    (consistencyFaces.includes("templates") && plan.templates)
  if (consistencyHit) {
    const argv = checks.consistency
    if (!argv) {
      steps.push({ name: "规范一致性", ok: true, detail: declaredSkip("checks.consistency") })
    } else {
      const { command, args } = resolveDeclaredCommand(argv)
      const result = await execute("规范一致性", command, args)
      push("规范一致性", result, "通过", "consistency")
      consistencyRan = true
    }
  }
  // 文档校验与文档站构建由推送 CI 与发版前全量门禁承担：任务级只保留受影响静态检查与映射测试
  if (plan.docs || plan.templates) {
    steps.push({ name: "文档校验与构建", ok: true, detail: "跳过：任务级默认不跑，由推送 CI 与发版前全量承担" })
  }
  // 未映射硬门：源码改动找不到任何映射测试时直接失败，避免静默少跑测试
  if (plan.unmatched.length > 0) {
    steps.push({
      name: "源码测试映射",
      ok: false,
      detail: `未映射到测试：${plan.unmatched.join("、")}（请补充对应测试，或在 scripts/task-verify.json 登记 testAliases）`,
    })
  }
  // 仓库静态自检：命令与参数来自项目声明，复用全量门禁的 preflight 单一步骤清单；
  // 已在上面执行的 lint / 规范一致性按 --exclude 跳过，避免同一次验收重复跑；
  // 只有声明 passWaivers 为真时才追加 --exclude / --waive，未声明的外部自检命令不被塞未知参数
  const selfCheckArgv = checks.selfCheck
  if (selfCheckArgv) {
    const extras: string[] = []
    if (declaration?.passWaivers) {
      const excludes: string[] = []
      if (lintRan) excludes.push("lint")
      if (consistencyRan) excludes.push("consistency")
      const waiveArgs = (options.waive ?? []).flatMap((id) => ["--waive", id])
      const excludeArgs = excludes.length > 0 ? ["--exclude", excludes.join(",")] : []
      extras.push(...excludeArgs, ...waiveArgs)
    }
    const { command, args } = resolveDeclaredCommand(selfCheckArgv)
    const result = await execute("仓库静态自检（preflight）", command, [...args, ...extras])
    push("仓库静态自检（preflight）", result, "通过")
  } else {
    steps.push({ name: "仓库静态自检（preflight）", ok: true, detail: declaredSkip("checks.selfCheck") })
  }
  const suites = new Set(existingSuites(cwd, plan.tests))
  let testsOk = true
  let testsRan = false
  const vitestBin = localBinPath(cwd, "vitest")
  if (suites.size > 0 && vitestBin) {
    // 源码改动时顺带采集改动文件覆盖率，覆盖率不再只靠全量门禁
    const coverageArgs = plan.sources.length > 0 ? ["--coverage", ...plan.sources.map((source) => `--coverage.include=${source}`)] : []
    const vitestEntry = localNodeToolEntry(cwd, "vitest")
    const result = vitestEntry
      ? await execute("映射测试", process.execPath, [vitestEntry, "run", ...coverageArgs, ...suites])
      : await execute("映射测试", vitestBin, ["run", ...coverageArgs, ...suites])
    testsOk = result.status === 0
    testsRan = true
    push("映射测试", result, [...suites].join("、"), "mapping-tests")
  } else {
    steps.push({
      name: "映射测试",
      ok: true,
      detail: suites.size === 0 ? "跳过：未找到可运行的映射测试文件" : "跳过：未检测到本地 vitest（只认本地安装，含工作区根）",
    })
  }
  if (plan.sources.length > 0) {
    // 任务级自足：覆盖率只来自本次映射测试；测试没运行或没通过时不补跑全量，也不引导全量命令
    const coverageArgv = checks.coverage
    if (!coverageArgv) {
      steps.push({ name: "改动行覆盖率", ok: true, detail: declaredSkip("checks.coverage") })
    } else if (!testsRan) {
      steps.push({ name: "改动行覆盖率", ok: true, detail: "跳过：映射测试未运行" })
    } else if (!testsOk) {
      steps.push({ name: "改动行覆盖率", ok: true, detail: "跳过：映射测试未通过" })
    } else {
      const { command, args } = resolveDeclaredCommand(coverageArgv)
      const coverage = await execute("改动行覆盖率", command, args)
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
    const found = findTaskContent(input.taskDir, input.key, cwd)
    if (found.active) throw new Error(`未找到任务：${input.key}`)
    archived = true
    file = found.file
    content = found.content
  }
  if (archived) {
    const paths = parseRegisteredPaths(content)
    const stamp = readVerifyStamp(cwd, input.key)
    const currentFiles = deliverableFiles(paths, input.taskDir, cwd)
    const verified = new Set(stamp?.files ?? [])
    // 归档后不得免检重验：旧戳覆盖文件须未变，当前登记文件须均曾被验收；允许仅缩减错误登记或元数据修正
    if (!stamp || hashFiles(stamp.files, cwd) !== stamp.hash) {
      throw new Error(`归档后交付文件已变化：不得重新验收；若该块尚未提交，先运行 toolkit task archive restore ${input.key} 还原后补齐并重跑 task verify，已提交块按事实更正处理`)
    }
    const unverifiedNew = currentFiles.filter((file) => !verified.has(file))
    if (unverifiedNew.length > 0) {
      throw new Error(`归档后登记范围含未验收文件：${unverifiedNew.join("、")}；若该块尚未提交，先运行 toolkit task archive restore ${input.key} 还原后补齐并重跑 task verify，已提交块按事实更正处理`)
    }
    stampVerified(cwd, input.key, paths, input.taskDir)
    return {
      plan: { sources: [], tests: [], docs: false, skills: false, templates: false, unmatched: [] },
      steps: [{ name: "归档任务验收戳", ok: true, detail: "交付文件与旧戳一致，已按当前登记续用验收戳" }],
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
  // 登记路径存在性：说明混入 / 路径不存在在验收时拦下，避免坏登记进入归档
  const pathIssues = registeredPathIssues(content, cwd, { checkExists: true })
  const rowType = planRowTypeForContent({ cwd, taskDir: input.taskDir, content })
  const deliverableIssue =
    rowType === "任务" && !hasVerifiableDeliverable(content, input.taskDir, cwd)
      ? "任务行无可核验交付物：补 - 文件：任务区外路径或 - 外部交付物：<平台> / <对象> / <回滚>；若本来无可核验交付物，请把计划行改为「过程」或「分析」"
      : ""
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
      name: "登记路径",
      ok: pathIssues.length === 0,
      detail: pathIssues.length === 0 ? "通过" : pathIssues.map((issue) => issue.message).join("；"),
    },
    {
      name: "交付物登记",
      ok: deliverableIssue === "",
      detail: deliverableIssue || "通过",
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
