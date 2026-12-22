import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, existsSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { isTouchPath } from "./touch-surface.mjs"
import { runChild } from "./child-process.mjs"
import { blockingOnlyActiveTasks, duplicateStepDefinitions, failedTestFilesFromReport, fullRunIntentProblem, isTransientFailure, parsePorcelainZ, preflightWorktreeGuard, runPhaseSteps, runSerialSteps, shouldBlockFullRun, targetedRetryArgs, touchesBuild, touchesSurface } from "./verify-logic.mjs"
import { FACES, STEP_FACES, collectRepoEntries, evaluateFaces, statusRows, writeReceipt } from "./verify-receipt.mjs"
import { DEFAULT_MAX_AGE_MINUTES, listTempDirs, sweepTempDirs } from "./clean-temp-residue.mjs"

// 单一门禁真源：本仓库全部验收步骤由本脚本定义并按序执行，本地与各 CI 平台（GitHub Actions / GitLab CI）共用同一份清单。
// 目的：消除「各写一份步骤清单、彼此漂移」的结构性问题，使「本地自检通过、CI 才暴露」在清单层面不可能发生。
// 本文件不入 npm 包（files 白名单不含 scripts）
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const isWindows = process.platform === "win32"
const require = createRequire(import.meta.url)

// 工作区受控改动快照：受版本控制文件的 diff 与非忽略未跟踪状态合并哈希；非 git 仓库或读取失败返回 null
function worktreeSnapshot() {
  const diff = spawnSync("git", ["diff", "HEAD", "--binary"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
  const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
  if (diff.error || diff.status !== 0 || status.error || status.status !== 0) return null
  return createHash("sha256").update(diff.stdout ?? "").update("\0").update(status.stdout ?? "").digest("hex")
}

// 授权豁免集合：命令行显式给出 + 提交范围尾注（CI 按 VERIFY_DIFF_BASE 读取）
function collectGateWaivers() {
  const ids = new Set(cliWaiveIds)
  const base = (process.env.VERIFY_DIFF_BASE ?? "").trim()
  if (!base) return ids
  const res = spawnSync("git", ["log", "--format=%B", `${base}..HEAD`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  if (res.status !== 0) return ids
  for (const matched of res.stdout.matchAll(/^Gate-Waiver:\s*([A-Za-z0-9-]+)/gm)) ids.add(matched[1])
  return ids
}

const flags = new Set(process.argv.slice(2))
// 验证凭证：--status 只读列各面凭证；--fresh / --no-reuse 本次忽略已有凭证（发版需要新鲜结论时用）
const freshRun = flags.has("--fresh") || flags.has("--no-reuse")
const statusOnly = flags.has("--status")
// 全量放行与步骤排除：--allow-full 须附 --authorization 用户原句；--exclude <id,...> 跳过调用方已执行的检查
const allowFull = flags.has("--allow-full")
let fullAuthorization = ""
{
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === "--authorization") {
      const value = args[i + 1]
      if (value && !value.startsWith("--")) {
        fullAuthorization = value
        i += 1
      }
      continue
    }
    if (arg.startsWith("--authorization=")) fullAuthorization = arg.slice("--authorization=".length)
  }
}
// 全量意图与原因：闭集意图判授权，原因用于记录「为什么任务级门禁不够」；授权原句只作审计
let fullIntent = ""
let fullReason = ""
let fullReasonKind = ""
let fullReasonTask = ""
{
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    for (const name of ["--full-intent", "--full-reason", "--full-reason-kind", "--full-reason-task"]) {
      const assign = (value) => {
        if (name === "--full-intent") fullIntent = value
        else if (name === "--full-reason") fullReason = value
        else if (name === "--full-reason-kind") fullReasonKind = value
        else fullReasonTask = value
      }
      if (arg === name) {
        const value = args[i + 1]
        if (value && !value.startsWith("--")) {
          assign(value)
          i += 1
        }
        break
      }
      if (arg.startsWith(`${name}=`)) {
        assign(arg.slice(name.length + 1))
        break
      }
    }
  }
}
const excludeIds = new Set()
{
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === "--exclude") {
      const value = args[i + 1]
      if (value && !value.startsWith("--")) {
        value.split(",").forEach((id) => id.trim() && excludeIds.add(id.trim()))
        i += 1
      }
      continue
    }
    if (arg.startsWith("--exclude=")) {
      arg
        .slice("--exclude=".length)
        .split(",")
        .forEach((id) => id.trim() && excludeIds.add(id.trim()))
    }
  }
}
// 授权豁免：--waive <id> / --waive=<id> 显式放行；CI 另从提交尾注 Gate-Waiver 读取
const cliWaiveIds = []
{
  const args = process.argv.slice(2)
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === "--waive") {
      const value = args[i + 1]
      if (value && !value.startsWith("--")) {
        cliWaiveIds.push(value)
        i += 1
      }
      continue
    }
    if (arg.startsWith("--waive=")) cliWaiveIds.push(arg.slice("--waive=".length))
  }
}

// 豁免集合在 CLI 参数解析后构建：命令行显式给出 + 提交范围尾注
const gateWaivers = collectGateWaivers()

// 命中授权豁免的步骤只提醒、不计入失败
function isWaived(step) {
  return Boolean(step.id) && gateWaivers.has(step.id)
}
const skipDocs = flags.has("--skip-docs")
// --tests-only：跨平台 job 专用裁剪——只装依赖并跑单测；静态检查、构建、文档与 CLI 收尾由 ubuntu 全量承担
const testsOnly = flags.has("--tests-only")
// --tests-focused：跨平台差异测试子集（路径 / 大小写 / 符号链接 / shell / git 进程 / CLI 冒烟），用于 Windows / macOS 专项回归
const testsFocused = flags.has("--tests-focused")
const PLATFORM_FOCUSED_TESTS = [
  "src/__tests__/integration/safe-remove.test.ts",
  "src/__tests__/integration/temp-prefix.test.ts",
  "src/__tests__/integration/task-paths.test.ts",
  "src/__tests__/integration/workspace-shell.test.ts",
  "src/__tests__/integration/artifact-naming.test.ts",
  "src/__tests__/integration/naming-prefix.test.ts",
  "src/__tests__/integration/scope-cache-reset.test.ts",
  "src/__tests__/e2e/child-process.test.ts",
  "src/__tests__/e2e/workspace-infer.test.ts",
  "src/__tests__/e2e/workspace-select-cli.test.ts",
]
// --local 强制本地口径：跳过覆盖率、按改动面裁剪并启用缓存；流水线判别只认 FX_TOOLKIT_PIPELINE，通用 CI 变量不参与
// 全量口径由 CI 承担（推送后自动执行），本地 --local 只用于加速自检，裁剪口径不进入 CI。
const forceLocal = flags.has("--local")
// --full 强制全量：忽略本地缓存与改动面判断，等价于 CI 口径；与 --local 同时出现时以 --full 为准
const full = flags.has("--full")
// 概念配套检查需要未推送范围；没有 origin/main 时明确跳过，不静默当成通过
const hasOriginMain = spawnSync("git", ["rev-parse", "--verify", "origin/main"], { cwd: root, stdio: "pipe" }).status === 0
// --preflight：只跑静态与仓库自检，不做安装 / 单测 / 构建 / 文档构建，用于归档前快速发现任务档与文档同步问题
const preflight = flags.has("--preflight")
// 覆盖率是门禁最重单项，本地口径默认跳过；CI 全量仍跑覆盖率（--full 优先）
const skipCoverage = flags.has("--skip-coverage") || testsOnly || testsFocused || (forceLocal && !full)
// 流水线判别用仓库专用变量：通用 CI 会被 IDE / 终端注入，误判会静默关停本地自动修复与改动面裁剪
const pipelineValue = process.env.FX_TOOLKIT_PIPELINE ?? ""
const isCI = !forceLocal && pipelineValue !== "" && pipelineValue !== "0"
// 保留现场开关：只认 1 / true；CI 下忽略，避免环境变量误配把残留门禁静默关掉
const keepTestTempRequested = ["1", "true"].includes((process.env.FX_TOOLKIT_KEEP_TEST_TEMP ?? "").trim().toLowerCase())
const keepTestTemp = keepTestTempRequested && !isCI

/**
 * 读取文本文件并去除首尾空白。
 * @param {string} file 绝对路径
 * @return {string} 去掉首尾空白后的内容
 */
function readTrimmed(file) {
  return readFileSync(file, "utf8").trim()
}

// 工具链版本仅作对照提示、不拦截：跨环境误判的常见疑点之一就是本地与 CI 的 node / pnpm 版本不同，先让人看见
function reportToolchain() {
  const { packageManager } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  const expectedNode = readTrimmed(join(root, ".node-version"))
  const expectedPnpm = String(packageManager).replace(/^pnpm@/, "")
  const actualNode = process.version.replace(/^v/, "")
  const actualPnpm = (spawnSync("pnpm", ["--version"], { encoding: "utf8", shell: isWindows }).stdout ?? "").trim()

  console.log(`门禁校验：node ${actualNode}（仓库期望 ${expectedNode}）/ pnpm ${actualPnpm}（仓库期望 ${expectedPnpm}）`)
  if (actualNode !== expectedNode) {
    console.warn(
      `⚠️ node 版本与 .node-version 不一致：本地 ${actualNode}、CI ${expectedNode}，行为差异需由 windows job 对向兜底（运行 fnm use ${expectedNode} 切换；未装 fnm 时先安装该 node 版本）`,
    )
  }
  if (actualPnpm !== expectedPnpm) {
    console.warn(
      `⚠️ pnpm 版本与 packageManager 不一致：本地 ${actualPnpm}、仓库声明 ${expectedPnpm}（运行 corepack use pnpm@${expectedPnpm} 切换后重跑 pnpm install）`,
    )
  }
}

/**
 * 收集本地相对 HEAD 的改动文件（含未跟踪文件）。
 * @return {Set<string>|null} 仓库根相对路径集合；git 不可用时返回 null（调用方按「可能触及」保守处理）
 */
function changedFiles() {
  const names = new Set()
  const diff = spawnSync("git", ["diff", "--name-only", "HEAD"], { cwd: root, encoding: "utf8" })
  if (diff.status !== 0) return null
  const untracked = spawnSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
  if (untracked.status !== 0) return null
  for (const raw of `${diff.stdout}\n${untracked.stdout}`.split(/\r?\n/)) {
    const line = raw.trim()
    if (line) names.add(line)
  }
  return names
}

/**
 * 读取工作区状态快照，用于判断自动修复是否改动了文件。
 * @return {string} git status --porcelain 原文；git 不可用时为空串
 */
function workingTreeState() {
  const state = spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" })
  return state.status === 0 ? state.stdout.trim() : ""
}

// 判定一组改动文件是否触及文档站构建面（触达面清单与其它自检脚本共用 scripts/touch-surface.mjs）
function docsTouched(names) {
  for (const name of names) {
    if (isTouchPath(name)) return true
  }
  return false
}

/**
 * 读取 base..HEAD 的改动文件（CI 由工作流传 base；首推 / 强推可能取不到有效基线）。
 * @param {string} base 基线提交
 * @return {string[]|null} 改动文件列表；git 不可用或基线无效时返回 null
 */
function diffNames(base) {
  const res = spawnSync("git", ["diff", "--name-only", base, "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  if (res.status !== 0) return null
  return res.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
}

// 本次改动面：CI 取事件 diff，本地取工作区未提交改动；取不到时返回 null（按可能触及保守执行）
function currentDiffPaths() {
  const base = (process.env.VERIFY_DIFF_BASE ?? "").trim()
  if (base) return diffNames(base)
  const names = changedFiles()
  return names === null ? null : [...names]
}
const diffPaths = currentDiffPaths()

// 改动面是否触及给定前缀 / 文件：--full 忽略改动面，diffPaths 未知时保守返回 true
function touched(prefixes, files = []) {
  return touchesSurface(full, diffPaths, prefixes, files)
}

/**
 * 判断本次是否需要构建文档站（死链检查）。
 * 判断口径只在本脚本内维护：CI 传 VERIFY_DIFF_BASE，本地按工作区改动面，其余情况保守全跑。
 * @return {boolean} true 表示需要执行 docs:build
 */
function needDocsBuild() {
  if (full) return true
  const base = (process.env.VERIFY_DIFF_BASE ?? "").trim()
  if (base) {
    const names = diffNames(base)
    // 取不到改动面（首推 / 强推 / 基线失效）时保守执行，宁可多跑一次也不漏检
    return names === null ? true : docsTouched(names)
  }
  if (isCI) return true
  const names = changedFiles()
  if (names === null) return true
  return docsTouched(names)
}

/**
 * 判断依赖是否需要重装：lockfile 比已安装快照更新，或安装目录缺失。
 * @return {boolean} true 表示需要执行 pnpm install
 */
function needInstall() {
  if (isCI || full) return true
  try {
    const lock = statSync(join(root, "pnpm-lock.yaml")).mtimeMs
    const installed = statSync(join(root, "node_modules", ".pnpm", "lock.yaml")).mtimeMs
    return lock > installed
  } catch {
    return true
  }
}

// 构建的触发面：dist/ 只由源码、构建配置与依赖决定；只改文档 / 技能 / 测试时复用既有产物，收尾步骤不受影响
/**
 * 判断本次是否需要重新构建。
 * @return {string} 空串表示需要构建；非空为跳过原因
 */
function buildSkipReason() {
  if (isCI || full) return ""
  const names = changedFiles()
  // 拿不到改动面时保守构建
  if (names === null) return ""
  // dist 缺失时无从复用
  if (!existsSync(join(root, "dist", "cli.js"))) return ""
  for (const name of names) {
    if (touchesBuild(name)) return ""
  }
  return "未触及源码、构建配置与依赖"
}

// 单测的触发面：测试会读 docs/、skills/、templates/ 与根规则文件，只有任务区与变更集不影响测试结果；
// 真实任务区自检（warn-threshold）是独立步骤，不受本裁剪影响
const TEST_INERT_PREFIXES = [".tasks/", ".toolkit/task/", ".changeset/"]

/**
 * 判断本次是否需要跑单测。
 * @return {string} 空串表示需要执行；非空为跳过原因
 */
function testSkipReason() {
  if (isCI || full || testsOnly || testsFocused) return ""
  const names = changedFiles()
  // 拿不到改动面或工作区干净时保守执行
  if (names === null || names.size === 0) return ""
  const inert = [...names].every((name) => TEST_INERT_PREFIXES.some((prefix) => name.startsWith(prefix)))
  return inert ? "改动面仅任务区 / 变更集" : ""
}

// 本地包 bin 解析：直调 node + 入口，绕过 pnpm / corepack 垫片（Windows 上每步可省约 1 秒）；失败返回 null 由调用方回落
const TOOL_PACKAGES = {
  tsc: "typescript",
  "vue-tsc": "vue-tsc",
  eslint: "eslint",
  vitest: "vitest",
  tsup: "tsup",
  vitepress: "vitepress",
}
function localBin(tool) {
  const pkg = TOOL_PACKAGES[tool]
  if (!pkg) return null
  try {
    const pkgFile = require.resolve(`${pkg}/package.json`)
    const meta = JSON.parse(readFileSync(pkgFile, "utf8"))
    const rel = typeof meta.bin === "string" ? meta.bin : meta.bin?.[tool]
    return rel ? join(dirname(pkgFile), rel) : null
  } catch {
    return null
  }
}

/**
 * 步骤执行方式：声明了 tool 时优先直调本地入口，解析失败回落 pnpm exec；其余按 node 脚本或 pnpm 执行。
 * @param {object} step 步骤定义
 * @return {{command: string, args: string[], shell: boolean, env?: object}} 启动参数
 */
function commandOf(step) {
  if (step.tool) {
    const bin = localBin(step.tool)
    if (bin) return { command: process.execPath, args: [bin, ...step.args], shell: false, env: step.env }
    return { command: "pnpm", args: ["exec", step.tool, ...step.args], shell: isWindows, env: step.env }
  }
  if (step.command) return { command: step.command, args: step.args, shell: step.command === "pnpm" && isWindows, env: step.env }
  return { command: process.execPath, args: step.args, shell: false, env: step.env }
}

// 长耗时步骤无输出超过该间隔时写心跳提示，CI 日志不再长时间静默
const STEP_HEARTBEAT_MS = 60_000

/**
 * 运行单个步骤并捕获输出：始终收集完整文本供重试判定；live 为真时子进程输出实时转发。
 * @param {object} step 步骤定义
 * @param {{live?: boolean}} [options] 运行选项
 * @return {Promise<{step: object, code: number, signal: NodeJS.Signals|null, stdout: string, stderr: string, seconds: number}>} 步骤与退出码、输出、耗时
 */
async function runCaptured(step, options = {}) {
  const { command, args, shell, env } = commandOf(step)
  const live = Boolean(options.live)
  const result = await runChild({
    command,
    args,
    cwd: root,
    shell,
    env: { ...process.env, ...env },
    mode: live ? "live" : "capture",
    heartbeat: live ? { intervalMs: STEP_HEARTBEAT_MS, label: step.label } : undefined,
  })
  return { step, ...result }
}

/**
 * 带一次环境抖动重试地运行步骤：只在失败且命中系统级特征时重试，且必定打印提示。
 * @param {object} step 步骤定义
 * @param {{live?: boolean}} [options] 运行选项
 * @return {Promise<{result: object, retried: boolean}>} 最终结果与是否重试过
 */
async function runWithRetry(step, options = {}) {
  const first = await runCaptured(step, options)
  if (first.code === 0) return { result: first, retried: false }
  if (!isTransientFailure(`${first.stdout}\n${first.stderr}`)) return { result: first, retried: false }
  console.log(`\n⚠️ ${step.label} 命中环境抖动特征（文件占用 / 超时），重试一次`)
  // 单测步骤定向重试：从 Vitest JSON 报告取失败文件，只重跑失败文件，避免整步重跑放大耗时
  if (step.id === "unit-tests") {
    let reportText = ""
    try {
      reportText = readFileSync(join(root, ".toolkit", "cache", "test-timing.json"), "utf8")
    } catch {
      reportText = ""
    }
    const failed = failedTestFilesFromReport(reportText, root)
    if (failed.length > 0) {
      console.log(`  → 定向重试失败文件 ${failed.length} 个：${failed.join("、")}`)
      const retryStep = { ...step, args: targetedRetryArgs(step.args, failed) }
      const targeted = await runCaptured(retryStep, options)
      return { result: targeted, retried: true }
    }
  }
  const second = await runCaptured(step, options)
  return { result: second, retried: true }
}

const cliEnv = { FX_TOOLKIT_NO_UPDATE_CHECK: "1" }
// 技能规范校验基线：优先最近标签，浅克隆 / 无标签时回落 HEAD（lint 自行说明跳过原因）
const skillBase = (() => {
  const tagged = spawnSync("git", ["describe", "--tags", "--abbrev=0"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  const ref = tagged.status === 0 ? tagged.stdout.trim() : ""
  return ref || "HEAD"
})()
// 归档落位检查只看本地待提交改动：不依赖远端基线，也不重放历史提交（历史审计用 --range 手工执行）
const installNeeded = needInstall()
const docsNeeded = needDocsBuild()
const buildSkip = buildSkipReason()
const docsSkip = skipDocs ? "--skip-docs" : docsNeeded ? "" : "未触及 docs/、README.md、skills/"
// 文档类型检查只随改动面跳过：--skip-docs 只裁文档构建与产物校验，不裁类型检查（跨平台 job 走 --tests-only 时整段不进入）
const docsTypeSkip = docsNeeded ? "" : "未触及 docs/、README.md、skills/"

// 本地覆盖率采集范围：只采集本次改动的 src 文件，避免 200+ 文件的报告开销；流水线与 --full 走全量
const scopedCoverageFiles = (() => {
  if (isCI || full || skipCoverage || testsOnly) return []
  const names = changedFiles()
  if (!names) return []
  return [...names].filter((name) => name.startsWith("src/") && name.endsWith(".ts") && !name.includes("__tests__"))
})()
const scopedCoverage = !isCI && !full && !skipCoverage && !testsOnly && scopedCoverageFiles.length > 0
// 空串表示照常采集；非空为「为何不采集」的说明（本地无改动时把全量覆盖率留给流水线）
const coverageSkipReason = skipCoverage
  ? "覆盖率本地默认跳过（--full 可跑）"
  : !isCI && !full && !testsOnly && scopedCoverageFiles.length === 0
    ? "本次无 src 改动，覆盖率交由流水线校验"
    : ""
// 任务区 / 变更集改动不影响单测结果，跳过时覆盖率也一并无意义
const testSkip = testSkipReason()
// 运行态缓存目录：类型检查增量与验收戳统一落 .toolkit/cache
mkdirSync(join(root, ".toolkit", "cache"), { recursive: true })

// 阶段一：互不依赖、可并行的前置检查；类型 / 规范一致性 / 静态检查都不读 dist、不写工作区
const parallelSteps = [
  { id: "typecheck", label: "类型检查", tool: "tsc", args: ["--noEmit", "--incremental", "--tsBuildInfoFile", join(root, ".toolkit", "cache", "tsconfig.tsbuildinfo"), "-p", "tsconfig.typecheck.json"], skip: touched(["src/"], ["tsconfig.json", "tsconfig.typecheck.json"]) ? undefined : "未触及 src / tsconfig" },
  // 文档站类型检查：VitePress 构建只转译不类型检查，?raw / JSON / .vue 导入需 vue-tsc 兜住
  { id: "docs-typecheck", label: "文档类型检查", tool: "vue-tsc", args: ["--noEmit", "-p", "docs/tsconfig.json"], skip: docsTypeSkip || (touched(["docs/"], ["README.md"]) ? undefined : "未触及 docs / README") },
  // 派生点自检：生成器清单与自动修复共用 scripts/derived-points.mjs，避免步骤枚举两处维护
  { id: "derived-sync", label: "派生点自检（生成物同步）", args: ["scripts/check-derived.mjs", "--quiet"] },
  { id: "ci-independence", label: "CI 双平台独立性", args: ["scripts/check-ci-independence.mjs"] },
  // 仓库自检：文本落盘形态（无 BOM、LF 行尾、末尾恰好一个换行）；不按改动面裁剪，逐文件读盘开销为毫秒级
  { id: "text-form", label: "文本形态（BOM / 行尾 / 末尾换行）", args: ["scripts/check-text-form.mjs"] },
  { id: "version-markers", label: "版本标记统一两段式", args: ["scripts/check-version-markers.mjs"] },
  // 依赖漏洞审计：只读不改依赖；触及依赖清单/锁文件时查官方源
  { id: "audit", label: "依赖漏洞审计（pnpm audit --prod）", command: "pnpm", args: ["audit", "--prod", "--registry=https://registry.npmjs.org/"], skip: touched(["package.json", "pnpm-lock.yaml"]) ? undefined : "未触及依赖清单 / 锁文件" },
  // 版本增量：跳级 / 发布批次净增 / 内容与版本不联动 / 镜像不一致；基线取发布标签
  { id: "version-deltas", label: "版本增量（跳级 / 重复递增）", args: ["scripts/check-version-deltas.mjs", ...(full ? ["--last-tag"] : [])] },
  // 退出码数值唯一来源：阻止 src 下重新出现 2 / 3 / 130 字面量
  { id: "exit-codes", label: "退出码单一真源（字面量检查）", args: ["scripts/check-exit-codes.mjs"], skip: touched(["src/"]) ? undefined : "未触及 src" },
  // 仓库自检：技能版本四点一致、技能表用途列不残留旧术语、active 任务触达路径存在
  { id: "consistency", label: "规范一致性（技能版本 / 用途列 / 触达）", args: ["scripts/check-consistency.mjs"], skip: touched(["skills/", "docs/", "templates/", ".tasks/active/", ".toolkit/task/active/"]) ? undefined : "未触及技能 / 文档 / active 任务" },
  // 仓库自检：一提交一归档——本次提交的校验已在 task commit 完成，历史审计只在推送范围或手动 --base 时执行
  { id: "commit-archive", label: "提交归档一致性（一提交一归档）", args: ["scripts/check-commit-archive.mjs"], skip: preflight ? "预检口径不扫历史（提交时已逐次校验）" : undefined },
  // 仓库自检：演进记录只允许在表格末尾追加，插到中间即失败
  { id: "charter-history", label: "演进记录追加位次", args: ["scripts/check-charter-history.mjs"], skip: touched([".toolkit/charter/history.md"]) ? undefined : "未触及演进记录" },
  // 仓库自检：清单顺序（命令注册表 / 总览 / 能力矩阵 / 技能表 / 概念目录与概念页 / 载体索引）
  { id: "order", label: "清单顺序（清单排序）", args: ["scripts/check-order.mjs"], skip: touched(["concepts/", "templates/rules/", "docs/.vitepress/", "scripts/order"], ["src/command-registry.ts"]) ? undefined : "未触及清单排序相关面" },
  // 仓库自检：src 下除 safe-remove 与缓存白名单外，禁止裸递归删除
  { id: "destructive-fs", label: "破坏性删除检查", args: ["scripts/check-destructive-fs.mjs"], skip: touched(["src/"]) ? undefined : "未触及 src" },
  // 仓库自检：正文段落单行行宽与分号数（规范 C-43），存量按基线棘轮、只在超出时失败
  { id: "docs-readability", label: "文档可读性（段落行宽 / 分号）", args: ["scripts/check-docs-readability.mjs"], skip: touched(["docs/", "skills/", "templates/"], ["README.md"]) ? undefined : "未触及 docs / skills / README" },
  // 仓库自检：代码块内联注释按分组基准对齐（C-40 配套，口径见 skills/fxri-writing-docs）
  { id: "docs-comments", label: "文档注释对齐（代码块内联注释）", args: ["scripts/check-docs-comments.mjs"], skip: touched(["docs/", "skills/", "templates/"], ["README.md"]) ? undefined : "未触及 docs / skills / README" },
  // 仓库自检：模板骨架与对应文档页不预设本仓业务词（同一份词表供测试与脚本共用）
  { id: "docs-generic", label: "通用示例守卫（模板与文档页业务词）", args: ["scripts/check-docs-generic.mjs"], skip: touched(["templates/", "docs/cli/docs-theme", "docs/cli/docs-check", "scripts/docs-constraints", "scripts/check-docs-generic"]) ? undefined : "未触及通用模板面" },
  // 仓库自检：用户页面只写读者能执行的命令，本仓维护命令与源码路径回仓库维护文档
  { id: "docs-runnable", label: "对外文档可执行性（用户页面命令）", args: ["scripts/check-docs-runnable.mjs"], skip: touched(["docs/"], ["README.md"]) ? undefined : "未触及 docs / README" },
  // 仓库自检：命令 / 配置标题统一「显示名（标识）」，括号不写长说明
  { id: "docs-headings", label: "文档标题形态（显示名（标识））", args: ["scripts/check-docs-headings.mjs"], skip: touched(["docs/cli", "docs/config", "scripts/check-docs-headings"]) ? undefined : "未触及 CLI / 配置文档" },
  // 仓库自检：命令总览引用的命令必须存在于命令注册表，防止已移除命令残留
  { id: "command-docs", label: "命令总览对照（docs/cli.md × registry）", args: ["scripts/check-command-docs.mjs"], skip: touched(["docs/cli", "src/command-registry.ts"]) ? undefined : "未触及命令注册表 / 命令文档" },
  // 仓库自检：中文提示里的枚举原值按「中文（原值）」或命令片段书写（口径见 docs/cli.md 文案约定）
  { id: "cli-wording", label: "CLI 文案中英混用（裸枚举）", args: ["scripts/check-cli-wording.mjs"], skip: touched(["src/commands/", "src/cli-main.ts", "src/status.ts"]) ? undefined : "未触及 CLI 文案" },
  // eslint 默认缓存加速本地重复运行；流水线与 --full 走冷缓存，且本地冷缓存抖动时缓存本身也会造成「本地绿、CI 红」，故只作本地提速手段
  // 告警与错误一并阻断：警告不许放行，避免靠提级规则层层补漏
  {
    id: "lint",
    label: isCI || full ? "静态检查（冷缓存）" : "静态检查",
    tool: "eslint",
    args: [".", "--max-warnings", "0", ...(isCI || full ? ["--no-cache"] : ["--cache"])],
  },
]

// 阶段二：单测独占。覆盖率插桩 + 真实 git 操作用例对 CPU / 磁盘敏感，与构建、文档构建并发会触发随机超时（实测 15s 上限被打穿），
// 因此单测不与其它重步骤并发；构建、文档构建、仓库自检互不依赖，放到下一阶段并发。
const heavySteps = [
  {
    id: "unit-tests",
    label: testSkip
      ? "单元测试"
      : coverageSkipReason
        ? "单元测试（不含覆盖率）"
        : scopedCoverage
          ? `单元测试 + 覆盖率采集（仅改动 ${scopedCoverageFiles.length} 个文件）`
          : "单元测试 + 覆盖率采集",
    tool: "vitest",
    // 覆盖率与单测合并为一次运行：同一批测试不再跑两遍；报告器由 vitest.config 决定（text / json / json-summary）
    args: [
      "run",
      ...(coverageSkipReason
        ? []
        : ["--coverage", ...scopedCoverageFiles.flatMap((file) => [`--coverage.include=${file}`])]),
      "--reporter=default",
      "--reporter=json",
      "--outputFile.json=.toolkit/cache/test-timing.json",
      "--exclude",
      "src/__tests__/integration/warn-threshold.test.ts",
      ...(testsFocused ? PLATFORM_FOCUSED_TESTS : []),
    ],
    env: { TZ: "UTC", ...(isCI ? { FX_TOOLKIT_KEEP_TEST_TEMP: "" } : {}) },
    skip: testSkip,
  },
]

const testBudgetStep = {
  id: "test-budget",
  label: "测试耗时预算",
  args: ["scripts/check-test-budget.mjs"],
  skip: testSkip ? "未运行测试" : undefined,
}

// 阶段三：构建（写 dist）、文档构建（写文档产物）、仓库自检（只读真实任务区）互不依赖，并发压缩墙钟时间
const buildSteps = [
  // 构建：tsup 直接调用，NODE_ENV 与 package.json 的 build 脚本保持一致
  { id: "build", label: "构建", tool: "tsup", args: [], env: { NODE_ENV: "production" }, skip: buildSkip },
  // 覆盖率双轨门禁：只读单测产出的报告（改动行 + 全局下限），与构建并发无副作用；
  // 本地局部采集时全局下限算不出，跳过并提示，仅流水线与 --full 校验
  {
    id: "coverage",
    label: scopedCoverage ? "覆盖率门禁（改动行，局部采集）" : "覆盖率门禁（改动行 + 全局下限）",
    args: ["scripts/check-coverage.mjs", ...(scopedCoverage ? ["--no-floors"] : [])],
    skip: coverageSkipReason,
  },
  testBudgetStep,
  { id: "docs-build", label: "文档站构建（死链检查）", tool: "vitepress", args: ["build", "docs"], skip: docsSkip },
  // 本仓库自检：读真实任务区（.toolkit/task 或未迁移旧 .tasks）与 .changeset 断言双零，须在数据原地时区（Asia/Shanghai）判定
  { id: "task-structure", label: "本源仓库自检（真实数据双零）", tool: "vitest", args: ["run", "src/__tests__/integration/warn-threshold.test.ts"], env: { TZ: "Asia/Shanghai" } },
]

// 阶段四：依赖 dist / 文档产物的收尾步骤，按序执行
const tailSteps = [
  // 仓库自检：与最近版本 tag 比对整句，提示可能被删掉的事实（只告警不阻断）
  { id: "doc-loss", label: "文档无损（整句比对）", args: ["scripts/check-doc-loss.mjs"] },
  // 文档站全量校验：主题 + 导航 + 标题与索引 + 产物（产物一项依赖上面的文档构建），
  // 原先分列的 nav / titles 两项已并入本条，避免同一站点被反复扫
  { id: "docs-check", label: "文档站全量校验（主题 / 导航 / 产物 / 标题与索引）", args: ["dist/cli.js", "docs", "check"], skip: docsSkip, env: cliEnv },
  // 镜像校验依赖 dist/cli.js，须置于构建之后；仅本仓自举产物，不依赖全局工具
  { id: "changelog-mirror", label: "CHANGELOG 镜像一致（release mirror --check）", args: ["dist/cli.js", "release", "mirror", "--check"], env: cliEnv },
  // 发布门禁：三段式结构 + 版本意图 + 体量；与本地发版前手工检查同一入口
  { id: "release-check", label: "发布门禁（release check）", args: ["dist/cli.js", "release", "check"], env: cliEnv },
  { id: "cli-smoke", label: "CLI 冒烟 --help", args: ["dist/cli.js", "--help"], env: cliEnv },
  { id: "cli-smoke", label: "CLI 冒烟 task --help", args: ["dist/cli.js", "task", "--help"], env: cliEnv },
  { id: "cli-smoke", label: "CLI 冒烟 release --help", args: ["dist/cli.js", "release", "--help"], env: cliEnv },
  // 技能规范：本仓技能必须通过 lint；--base 下内容变更未递增即失败，默认档只告警篇幅
  { id: "skill-lint", label: "技能规范校验（skill lint）", args: ["dist/cli.js", "skill", "lint", "skills", "--base", skillBase], env: cliEnv },
  // 计划表硬门：列结构、整表预建档、最新哈希与任务档一致性；只读，不修复
  { id: "plan-schema", label: "计划表结构与预建档（只读）", args: ["dist/cli.js", "task", "check", "--plan-only"], env: { TZ: "Asia/Shanghai", ...cliEnv } },
  { label: "任务区体检与 active 暂存检查（task check --staged）", args: ["dist/cli.js", "task", "check", "--staged"], env: { TZ: "Asia/Shanghai", ...cliEnv } },
  // 隐私扫描：档位 off（未启用）时立即通过，业务仓库默认零噪音
  { id: "privacy", label: "隐私扫描（privacy.localPaths 档位）", args: ["dist/cli.js", "privacy", "scan"], env: cliEnv },
  { id: "archive-normalize", label: "归档块归一核验（task normalize）", args: ["dist/cli.js", "task", "normalize"], env: { TZ: "Asia/Shanghai", ...cliEnv } },
  // 归档落位检查：检查本地未提交的归档变化（新增块置顶、完成时间、既有块只追加）；历史审计用 --range 手工执行
  {
    id: "archive-placement",
    label: "归档落位检查（task archive check，本地）",
    args: ["dist/cli.js", "task", "archive", "check"],
    env: { TZ: "Asia/Shanghai", ...cliEnv },
  },
  // 概念配套检查：全量门禁逐提交解析未推送历史，防止中间提交被逐行改坏
  {
    id: "concept-history",
    label: "概念配套检查（历史完整性）",
    args: ["dist/cli.js", "concept", "run", "history-compaction", "check"],
    env: { TZ: "Asia/Shanghai", ...cliEnv },
    skip: (full || isCI) && !testsOnly ? (hasOriginMain ? undefined : "无 origin/main，无法确定检查范围") : "仅全量门禁执行",
  },
]

// 门禁步骤重复注册守卫：同一检查按 id 或 label 与参数序列判重，发现重复在运行前阻断
const duplicateSteps = duplicateStepDefinitions([...parallelSteps, ...heavySteps, ...buildSteps, ...tailSteps])
if (duplicateSteps.length > 0) {
  console.error("✖ 门禁步骤存在重复注册：同一检查只允许注册一次")
  for (const item of duplicateSteps) {
    const target = item.id ?? item.label
    console.error(`  - ${target}：${item.firstLabel} ↔ ${item.label}`)
  }
  process.exit(1)
}

// 执行阶段编排：委托 verify-logic 的可测函数，保留重试、授权豁免与实时输出语义
const runPhase = (label, steps) => runPhaseSteps({ label, steps, runStep: runWithRetry, isWaived })

/**
 * 单测阶段：开跑前清扫过期临时目录，跑完比对新增；流水线失败、本地只告警，避免并发运行误判。
 * @param {string} label 阶段名
 * @param {object[]} steps 步骤定义
 * @return {Promise<string[]>} 失败步骤标签
 */
async function runTestsPhase(label, steps) {
  if (steps.every((step) => step.skip)) return runPhase(label, steps)
  // 保留现场开关下跳过清扫与残留判定：否则超过 6 小时的现场会被下一次门禁静默删除
  if (keepTestTempRequested && isCI) console.warn("⚠️ CI 下忽略 FX_TOOLKIT_KEEP_TEST_TEMP，残留判定继续生效")
  if (keepTestTemp) {
    console.log("\n▶ 保留测试临时目录（FX_TOOLKIT_KEEP_TEST_TEMP 已开启，跳过过期清扫与残留判定）")
    return runPhase(label, steps)
  }
  const before = new Set(listTempDirs().map((dir) => dir.name))
  const swept = sweepTempDirs()
  const sweptNames = new Set(swept.removed.map((dir) => dir.name))
  if (swept.removed.length > 0) console.log(`\n▶ 清理过期测试临时目录：${swept.removed.length} 个（早于 ${DEFAULT_MAX_AGE_MINUTES} 分钟）`)
  const failures = await runPhase(label, steps)
  const leaked = listTempDirs().map((dir) => dir.name).filter((name) => !before.has(name) && !sweptNames.has(name))
  if (leaked.length === 0) return failures
  const names = `${leaked.slice(0, 10).join("、")}${leaked.length > 10 ? " 等" : ""}`
  if (isCI) {
    console.error(`\n✖ 测试临时目录残留 ${leaked.length} 个：${names}（查用例是否漏写清理，或进程是否被强杀）`)
    return [...failures, "测试临时目录残留"]
  }
  console.warn(`\n⚠️ 测试临时目录残留 ${leaked.length} 个：${names}（查用例是否漏写清理；本地不阻断，流水线会失败）`)
  return failures
}

/**
 * 串行执行收尾步骤：委托 verify-logic 的可测编排函数，输出实时转发并收集失败步骤。
 * @param {object[]} steps 步骤定义
 * @return {Promise<string[]>} 失败步骤标签
 */
const runSerial = (steps) => runSerialSteps({ steps, runStep: runWithRetry, isWaived })

// 面归属与步骤清单哈希同处 verify-receipt，发版预检与门禁共用同一份口径
/**
 * 取步骤受影响的面：未登记的步骤返回空数组，表示每次执行。
 * @param {object} step 步骤定义
 * @return {string[]} 面 id 列表
 */
function stepFaces(step) {
  return STEP_FACES[step.id ?? ""] ?? []
}

// 工具链与平台参与指纹：换 node / pnpm 或换操作系统后不复用
const receiptToolchain = {
  node: process.version.replace(/^v/, ""),
  pnpm: (spawnSync("pnpm", ["--version"], { encoding: "utf8", shell: isWindows }).stdout ?? "").trim() || "unknown",
}
const receiptPlatform = `${process.platform}-${process.arch}`
const receiptCache = join(root, ".toolkit", "cache")

// 收集参与指纹的条目：git 清单由适配函数注入，内容读工作区
const receiptEntries = collectRepoEntries({
  root,
  runGit: (args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    return { ok: result.status === 0, stdout: result.stdout ?? "" }
  },
})
const receiptStepsByFace = new Map(FACES.map((face) => [face.id, []]))
for (const step of [...parallelSteps, ...heavySteps, ...buildSteps, ...tailSteps]) {
  for (const face of stepFaces(step)) receiptStepsByFace.get(face).push(step)
}
const reuseAllowed = !freshRun && !isCI && !full && !preflight && !testsOnly && receiptEntries !== null

// 只读状态：列出各面凭证与可复用结论，不跑任何检查
if (statusOnly) {
  if (receiptEntries === null) {
    console.error("✖ 无法读取 git 文件清单，不能计算验证凭证")
    process.exit(2)
  }
  const rows = statusRows({ cacheRoot: receiptCache, entries: receiptEntries, stepsByFace: receiptStepsByFace, toolchain: receiptToolchain, platform: receiptPlatform, reuse: true })
  console.log("验证凭证（面 / 结果 / 时间 / 结论）：")
  for (const row of rows) {
    const state = row.usable ? "可复用" : `不可复用（${row.reason}）`
    console.log(`- ${row.face}：${row.result}${row.at ? `（${row.at}）` : ""}；${state}`)
  }
  process.exit(0)
}

// 复用凭证：仅当步骤涉及的全部面都可复用时跳过；产物缺失（dist / 文档产物）时不跳过
if (reuseAllowed) {
  const evaluated = evaluateFaces({ entries: receiptEntries, stepsByFace: receiptStepsByFace, toolchain: receiptToolchain, platform: receiptPlatform, cacheRoot: receiptCache, reuse: true })
  const artifactReady = (step) => {
    if (step.id === "build") return existsSync(join(root, "dist", "cli.js"))
    if (step.id === "docs-build") return existsSync(join(root, "docs", ".vitepress", "dist"))
    return true
  }
  for (const step of [...parallelSteps, ...heavySteps, ...buildSteps, ...tailSteps]) {
    const faces = stepFaces(step)
    if (step.skip || faces.length === 0 || !artifactReady(step)) continue
    if (faces.every((face) => evaluated.get(face)?.usable)) step.skip = `复用凭证：${faces.join(" + ")}`
  }
}

// 调用方已执行的检查：按 --exclude 跳过，避免 task verify 与 preflight 重复
if (excludeIds.size > 0) {
  for (const step of [...parallelSteps, ...heavySteps, ...buildSteps, ...tailSteps]) {
    if (step.id && excludeIds.has(step.id) && !step.skip) step.skip = "调用方已执行该检查"
  }
}

// 任务区解析：读项目层 / 本地层配置的 task.dir，默认 .toolkit/task；未迁移旧目录只读兼容时回落 .tasks（供全量闸门判断）
function resolveTaskDir() {
  let dir = root
  for (;;) {
    for (const name of [".toolkitrc.local.json", ".toolkitrc.json"]) {
      const file = join(dir, name)
      if (!existsSync(file)) continue
      try {
        const config = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
        const taskDir = config?.task?.dir
        if (typeof taskDir === "string" && taskDir.trim()) return resolve(root, taskDir.trim())
      } catch {
        // 配置损坏由 CLI 统一告警：此处按未配置继续向上查找
      }
    }
    const parent = dirname(dir)
    if (parent === dir) {
      return existsSync(join(root, ".toolkit", "task")) || !existsSync(join(root, ".tasks"))
        ? join(root, ".toolkit/task")
        : join(root, ".tasks")
    }
    dir = parent
  }
}

// active 任务状态：仓库根相对路径 → frontmatter status
function activeTaskStatuses(taskDir) {
  const statuses = new Map()
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith(".md")) {
        try {
          const text = readFileSync(full, "utf8").replace(/\r\n?/g, "\n")
          const status = /^status:\s*(.+)$/m.exec(text)?.[1]?.trim().replace(/^['"]|['"]$/g, "")
          if (status) statuses.set(relative(root, full).split(sep).join("/"), status)
        } catch {
          // 读不到的任务档不参与豁免
        }
      }
    }
  }
  try {
    walk(join(taskDir, "active"))
  } catch {
    // 任务区不存在时无豁免项
  }
  return statuses
}

// 全量尝试计数与原因记录：同一提交轮次（按 HEAD 判定）最多两次，第三次须 --force
const FULL_RUN_ATTEMPTS = join(root, ".toolkit", "cache", "verify", "full-run-attempts.json")
const FULL_RUN_REASON = join(root, ".toolkit", "cache", "verify", "full-run-reason.md")

function currentHead() {
  const res = spawnSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  return res.status === 0 ? res.stdout.trim() : "no-head"
}

function readFullRunAttempts() {
  try {
    const parsed = JSON.parse(readFileSync(FULL_RUN_ATTEMPTS, "utf8"))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// 本提交轮次尝试次数：只数同一 HEAD 的记录，提交后自然进入下一轮次
function batchAttempts(head) {
  return readFullRunAttempts().filter((item) => item?.head === head).length
}

function recordFullRunAttempt(head) {
  const attempts = readFullRunAttempts()
  attempts.push({ at: new Date().toISOString(), head })
  mkdirSync(dirname(FULL_RUN_ATTEMPTS), { recursive: true })
  writeFileSync(FULL_RUN_ATTEMPTS, `${JSON.stringify(attempts, null, 2)}\n`, "utf8")
}

// 进行中任务键：全量门禁跳过任务级时，用它反查 task verify 是否漏跑
function inProgressTaskKeys(taskDir) {
  return [...activeTaskStatuses(taskDir).entries()]
    .filter(([, status]) => status === "进行中")
    .map(([path]) => basename(path, ".md"))
}

// 验收戳键：`<YYYYMMDD>-<任务键 sha256 前 12 位>`，与 task verify 的落盘规则一致
function verifyStampFile(key) {
  const date = /^(\d{8})-/.exec(key)?.[1] ?? new Date().toLocaleDateString("sv-SE").replace(/-/g, "")
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 12)
  return join(root, ".toolkit", "cache", "verify", `${date}-${hash}.json`)
}

// 没有验收戳表示该任务可能没跑 task verify，或验收后文件已变；只提醒，不阻断
function missingVerifyStamps(keys) {
  return keys.filter((key) => !existsSync(verifyStampFile(key)))
}

// 原因落盘：记录时间、提交轮次、任务键、授权原句（审计）与任务级门禁反查结果
function recordFullRunReason({ head, reason, authorization, taskKeys, missing }) {
  const now = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" })
  const lines = [
    `- 时间：${now}`,
    `- 提交轮次：${head}`,
    `- 意图：${fullIntent}`,
    `- 原因分类：${fullReasonKind}`,
    `- 修复任务：${fullReasonTask || "无（发布前流程）"}`,
    `- 原因：${reason}`,
    `- 授权原句（审计）：${authorization || "(未提供)"}`,
    `- 进行中任务：${taskKeys.length > 0 ? taskKeys.join("、") : "无"}`,
    `- 任务级门禁反查：${missing.length > 0 ? `以下任务没有验收戳：${missing.join("、")}` : "进行中任务均有验收戳"}`,
  ]
  mkdirSync(dirname(FULL_RUN_REASON), { recursive: true })
  if (!existsSync(FULL_RUN_REASON)) appendFileSync(FULL_RUN_REASON, "# 全量门禁放行记录\n", "utf8")
  appendFileSync(FULL_RUN_REASON, `\n${lines.join("\n")}\n`, "utf8")
}

// 工作区未提交改动：忽略文件不出现在 git status 里
function workingTreeEntries() {
  const res = spawnSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], { cwd: root, encoding: "utf8" })
  if (res.status !== 0) return null
  return parsePorcelainZ(res.stdout)
}

reportToolchain()
if (gateWaivers.size > 0) console.log(`授权豁免（只提醒、不计入失败）：${[...gateWaivers].join("、")}`)
const startedAt = Date.now()

// 本地全量闸门：任务期间只要有未提交改动（阻塞 / 搁置 / 待办的 active 任务档除外）就拒绝全量；
// 确需全量时用闭集意图 + 原因放行，授权原句只记录审计，不做关键词匹配
const fullHead = currentHead()
if (!isCI && !preflight) {
  const problem = fullRunIntentProblem({
    allowFull,
    full,
    intent: fullIntent,
    reason: fullReason,
    kind: fullReasonKind,
    reasonTask: fullReasonTask,
    forced: flags.has("--force"),
    attempts: batchAttempts(fullHead),
  })
  if (problem) {
    console.error(`\n✖ ${problem}`)
    process.exit(1)
  }
}
if (!isCI && !preflight && !allowFull) {
  const taskDir = resolveTaskDir()
  const gate = shouldBlockFullRun({
    isCI,
    preflight,
    allowFull,
    entries: workingTreeEntries(),
    tasksRel: relative(root, taskDir).split(sep).join("/"),
    statusByPath: activeTaskStatuses(taskDir),
  })
  if (gate.block) {
    console.error(`\n✖ 本地全量门禁被拒绝：存在 ${gate.files.length} 个未提交改动`)
    for (const file of gate.files.slice(0, 10)) console.error(`  - ${file}`)
    if (gate.files.length > 10) console.error(`  …另有 ${gate.files.length - 10} 个`)
    const tasksRel = relative(root, taskDir).split(sep).join("/")
    if (blockingOnlyActiveTasks(gate.files, tasksRel)) {
      console.error(`  ↳ 阻断项均为 active 任务档（默认不入库）：先归档/提交，或临时 \`git stash push -u -- ${tasksRel}/active\` 收起后再跑`)
    }
    console.error('  ↳ 任务循环请用 task verify；确需全量（如发版准备）加 --full --full-intent 全量 --full-reason "<为什么任务级门禁不够>" --full-reason-kind 发布前')
    process.exit(1)
  }
}
if ((allowFull || full) && !isCI && !preflight) {
  const taskDir = resolveTaskDir()
  const taskKeys = inProgressTaskKeys(taskDir)
  const missing = missingVerifyStamps(taskKeys)
  recordFullRunAttempt(fullHead)
  recordFullRunReason({ head: fullHead, reason: fullReason, authorization: fullAuthorization, taskKeys, missing })
  console.log(`\n⚠️ 已按全量意图放行本地全量门禁：${fullReason}`)
  console.log(`  原因分类：${fullReasonKind}；修复任务：${fullReasonTask || "无（发布前流程）"}`)
  console.log(`  授权原句（仅审计）：${fullAuthorization || "(未提供)"}；记录：.toolkit/cache/verify/full-run-reason.md`)
  if (missing.length > 0) {
    console.warn(`⚠️ 全量门禁将跳过任务级门禁；以下进行中任务没有验收戳，请确认已跑 task verify 且映射测试无漏项：${missing.join("、")}`)
  }
}

// 预检口径：只复用静态与仓库自检清单，不安装依赖、不跑单测 / 构建 / 文档构建 / 收尾步骤
if (preflight) {
  console.log("\n⊘ 预检口径（--preflight）：只跑静态与仓库自检，跳过安装、单测、构建、文档构建与收尾步骤")
  const beforeSnapshot = worktreeSnapshot()
  const preflightFailures = await runPhase("预检", parallelSteps)
  const guard = preflightWorktreeGuard(beforeSnapshot, worktreeSnapshot())
  if (!guard.ok) {
    console.error(`\n✖ ${guard.detail}`)
    preflightFailures.push("预检工作区写副作用守护")
  } else if (guard.skipped) {
    console.warn(`⚠️ ${guard.detail}`)
  }
  const preflightSeconds = ((Date.now() - startedAt) / 1000).toFixed(1)
  if (preflightFailures.length > 0) {
    console.error(`\n✖ 预检未通过：${preflightFailures.length} 步失败（用时 ${preflightSeconds}s）`)
    for (const label of preflightFailures) console.error(`  - ${label}`)
    process.exit(1)
  }
  console.log(`\n✔ 预检通过（用时 ${preflightSeconds}s；不含安装 / 单测 / 构建 / 文档构建，不能替代全量 pnpm verify）`)
  process.exit(0)
}

if (installNeeded) {
  console.log("\n▶ 安装依赖（frozen 锁文件）")
  // pnpm 在 Windows 上是 .cmd，需经 shell 调用；node 用 process.execPath 直呼，避免路径含空格时被 shell 拆断
  const install = spawnSync("pnpm", ["install", "--frozen-lockfile"], { cwd: root, stdio: "inherit", shell: isWindows })
  if (install.status !== 0) {
    // 依赖装不上则后续步骤的失败都是噪音，直接中止
    console.error("\n✖ 门禁未通过：1 步失败\n  - 安装依赖（frozen 锁文件）")
    process.exit(1)
  }
} else {
  console.log("\n⊘ 安装依赖（lockfile 未变化，跳过；--full 强制全量）")
}

// 跨平台 job 的裁剪口径：只跑安装与单测（或跨平台差异测试子集），其余步骤由各自平台的完整全量任务承担
if (testsOnly || testsFocused) {
  console.log(
    testsFocused
      ? "\n⊘ 跨平台差异测试口径（--tests-focused）：只跑跨平台差异测试子集与耗时预算门禁"
      : "\n⊘ 仅单测口径（--tests-only）：跳过静态检查、构建、文档与收尾 CLI 步骤",
  )
  const testsFailures = await runTestsPhase(testsFocused ? "跨平台差异测试（子集口径）" : "单元测试（单测口径）", heavySteps)
  const budgetFailures = await runSerialSteps({ steps: [testBudgetStep], runStep: runWithRetry, isWaived })
  const testsSeconds = ((Date.now() - startedAt) / 1000).toFixed(1)
  const allFailures = [...testsFailures, ...budgetFailures]
  if (allFailures.length > 0) {
    console.error(`\n✖ 门禁未通过：${allFailures.length} 步失败（用时 ${testsSeconds}s）`)
    for (const label of allFailures) console.error(`  - ${label}`)
    process.exit(1)
  }
  console.log(`\n✔ 门禁全部通过（${testsFocused ? "跨平台差异测试子集" : "仅单测口径"}，用时 ${testsSeconds}s）`)
  process.exit(0)
}

// 本地自动修复：先同步派生文件、再修静态问题，改动了工作区时提示复核 diff（流水线与 --full 不改写工作区）
if (isCI || full) {
  console.log("\n⊘ 自动修复（流水线或 --full 口径，不改写工作区，跳过）")
} else {
  console.log("\n▶ 派生同步（自动修复）")
  const sync = spawnSync(process.execPath, ["scripts/check-derived.mjs", "--fix", "--quiet"], { cwd: root, stdio: "inherit" })
  if (sync.error) console.error(`✖ 派生同步执行失败：${sync.error.message}`)
  const before = workingTreeState()
  console.log("\n▶ 静态检查（自动修复）")
  // 与正式 lint 步骤同源解析：优先直调本地入口，Windows 下不依赖系统 PATH
  const fixCommand = commandOf({ tool: "eslint", args: [".", "--fix"] })
  const fix = spawnSync(fixCommand.command, fixCommand.args, { cwd: root, stdio: "inherit", shell: fixCommand.shell, env: { ...process.env, ...fixCommand.env } })
  if (fix.error) console.error(`✖ 自动修复执行失败：${fix.error.message}`)
  else if (fix.status !== 0) console.error(`✖ 自动修复执行失败：eslint 退出码 ${fix.status}`)
  if (workingTreeState() !== before) console.log("提示：已自动修复工作区文件，请复核 git diff 后再提交")
}

const phaseStarted = Date.now()
const failures = [
  ...(await runPhase("并行检查", parallelSteps)),
  ...(await runTestsPhase("重步骤（单测独占）", heavySteps)),
  ...(await runPhase("构建与文档", buildSteps)),
  ...(await runSerial(tailSteps)),
]
// 写验证凭证：只认本地全量口径（--full），CI 以平台结论为证明、不再写面级凭证；本地裁剪口径不写，避免局部结论被当成整面通过；失败也记录但不参与复用
if (full && !isCI && !preflight && !testsOnly && receiptEntries !== null) {
  const failedLabels = new Set(failures)
  const evaluated = evaluateFaces({ entries: receiptEntries, stepsByFace: receiptStepsByFace, toolchain: receiptToolchain, platform: receiptPlatform, cacheRoot: receiptCache, reuse: false })
  const at = new Date().toISOString()
  for (const face of FACES) {
    const steps = receiptStepsByFace.get(face.id) ?? []
    if (steps.length === 0) continue
    const passed = steps.every((step) => step.skip || !failedLabels.has(step.label))
    writeReceipt(receiptCache, {
      face: face.id,
      fingerprint: evaluated.get(face.id).fingerprint,
      result: passed ? "passed" : "failed",
      commit: fullHead,
      platform: receiptPlatform,
      toolchain: receiptToolchain,
      at,
    })
  }
}

const seconds = ((Date.now() - startedAt) / 1000).toFixed(1)

if (failures.length > 0) {
  console.error(`\n✖ 门禁未通过：${failures.length} 步失败（用时 ${seconds}s）`)
  for (const label of failures) console.error(`  - ${label}`)
  process.exit(1)
}

console.log(`\n✔ 门禁全部通过（三步阶段共 ${((Date.now() - phaseStarted) / 1000).toFixed(1)}s，总计 ${seconds}s）`)
