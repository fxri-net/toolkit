// 构建触发面纯函数：只有会影响 dist 的文件才算构建改动，供 verify.mjs 与单测共用
// 测试文件不参与 tsup 入口，改测试不重建；源码、构建配置与 tsconfig 仍触发
import { relative, sep } from "node:path"

export const BUILD_TOUCH_FILES = new Set(["package.json", "pnpm-lock.yaml", "tsup.config.ts", "tsup.dev.config.ts"])

// 测试路径：任意层级的 __tests__ 目录，或 *.test.ts 文件
export function isTestPath(name) {
  return name.startsWith("src/__tests__/") || name.includes("/__tests__/") || name.endsWith(".test.ts")
}

// 单个改动文件是否触发构建
export function touchesBuild(name) {
  if (name.startsWith("src/")) return !isTestPath(name)
  if (BUILD_TOUCH_FILES.has(name)) return true
  return /^tsconfig[^/]*\.json$/.test(name)
}

/**
 * 判断改动面是否触及给定前缀 / 文件：--full 时忽略改动面，一律视为触及；
 * diffPaths 为 null 表示取不到改动面，同样保守视为触及。
 * @param {boolean} full 是否 --full 口径
 * @param {string[]|null} diffPaths 改动面
 * @param {string[]} prefixes 前缀清单
 * @param {string[]} files 精确文件清单
 * @return {boolean} true 表示需要执行对应步骤
 */
export function touchesSurface(full, diffPaths, prefixes, files = []) {
  if (full) return true
  if (diffPaths === null) return true
  return diffPaths.some((path) => files.includes(path) || prefixes.some((prefix) => path.startsWith(prefix)))
}

// 仓库契约检查触达面（单源，不写盘副作用）：包含文档 / 概念输入与契约测试、配置、映射实现自身，
// 保证改门禁自身不会跳过契约检查
export const REPO_CHECK_PREFIXES = ["docs/", "skills/", "templates/", "concepts/"]
export const REPO_CHECK_FILES = [
  "README.md",
  "scripts/verify.mjs",
  "scripts/verify-logic.mjs",
  "scripts/task-verify.json",
  "src/task/verify-task.ts",
  "vitest.config.ts",
  "vitest.shared.ts",
  "vitest.repo.config.ts",
  "src/__tests__/integration/docs-consistency.test.ts",
  "src/__tests__/integration/concept-reference.test.ts",
  "src/__tests__/integration/mapping-coverage.test.ts",
]

/**
 * 判断改动面是否触及仓库契约检查；步骤跳过条件与预检裁剪共用此判定，避免两处条件漂移。
 * @param {boolean} full 是否 --full 口径
 * @param {string[]|null} diffPaths 改动面
 * @return {boolean} true 表示需要执行仓库契约检查
 */
export function touchesRepoCheckSurface(full, diffPaths) {
  return touchesSurface(full, diffPaths, REPO_CHECK_PREFIXES, REPO_CHECK_FILES)
}

/**
 * 从 Vitest JSON 报告提取失败测试文件（仓库根相对 posix 路径），供单测步骤定向重试使用。
 * @param {string} text JSON 报告文本
 * @param {string} root 仓库根目录
 * @return {string[]} 去重后的失败测试文件相对路径；报告无法解析时返回空数组
 */
export function failedTestFilesFromReport(text, root) {
  let report
  try {
    report = JSON.parse(text)
  } catch {
    return []
  }
  const names = []
  for (const result of report?.testResults ?? []) {
    if (result?.status !== "failed" || !result?.name) continue
    const rel = relative(root, result.name).split(sep).join("/")
    if (rel) names.push(rel)
  }
  return [...new Set(names)]
}

/**
 * 定向重试参数：去掉覆盖率与 JSON 报告开关，末尾追加失败测试文件路径，避免重跑整步覆盖完整报告。
 * @param {string[]} args 原步骤参数
 * @param {string[]} failedFiles 失败测试文件路径
 * @return {string[]} 定向重试参数
 */
export function targetedRetryArgs(args, failedFiles) {
  const kept = (args ?? []).filter(
    (arg) => arg !== "--coverage" && !arg.startsWith("--coverage.") && arg !== "--reporter=json" && !arg.startsWith("--outputFile.json="),
  )
  return [...kept, ...failedFiles]
}

/**
 * 门禁步骤重复注册检查：同 id 或同 label 且参数序列相同的步骤视为重复，启动前阻断。
 * @param {object[]} steps 步骤定义
 * @return {Array<{id: string|null, label: string, firstLabel: string}>} 重复步骤清单
 */
export function duplicateStepDefinitions(steps) {
  const seen = new Map()
  const duplicates = []
  for (const step of steps ?? []) {
    if (!step) continue
    const args = Array.isArray(step.args) ? step.args.map((arg) => String(arg)) : []
    const identity = step.id ? `id:${step.id}` : `label:${step.label ?? ""}`
    const key = `${identity}\u0000${args.join("\u0000")}`
    const first = seen.get(key)
    if (first) {
      duplicates.push({ id: step.id ?? null, label: step.label ?? "", firstLabel: first.label ?? "" })
      continue
    }
    seen.set(key, step)
  }
  return duplicates
}

// 环境抖动特征：Windows 文件占用、杀软扫描与并行负载造成的瞬时失败，重试一次通常即过。
// 只匹配明确的系统级错误；断言失败、类型错误与普通退出码不在其列，避免把真实缺陷当抖动放过
const TRANSIENT_PATTERNS = [
  /EPERM/,
  /EBUSY/,
  /ETXTBSY/,
  /EACCES/,
  /operation not permitted/i,
  /resource busy/i,
  /being used by another process/i,
  /Test timed out/i,
]

/**
 * 判断失败输出是否属于环境抖动。
 * @param {string} output 失败的 stdout 与 stderr 合并文本
 * @return {boolean} true 表示可以重试一次
 */
export function isTransientFailure(output) {
  return TRANSIENT_PATTERNS.some((pattern) => pattern.test(output))
}

// 未提交改动里可豁免全量闸门的任务状态：阻塞 / 搁置 / 待办不是在推进的工作
export const EXEMPT_TASK_STATUSES = ["阻塞", "搁置", "待办"]

/**
 * 过滤出会阻止本地全量的未提交改动：仅任务区 active/ 下状态为阻塞 / 搁置 / 待办的任务档可豁免。
 * @param {Array<{path: string}>} entries git status 解析结果（仓库根相对路径）
 * @param {string} tasksRel 任务区相对仓库根的路径
 * @param {Map<string, string>} statusByPath 任务档相对路径 → 状态
 * @return {Array<{path: string}>} 阻止项
 */
export function blockingWorkingTreeChanges(entries, tasksRel, statusByPath) {
  const prefix = tasksRel ? `${tasksRel.replace(/\\/g, "/")}/active/` : "active/"
  return entries.filter((entry) => {
    const path = entry.path.replace(/\\/g, "/")
    if (!path.startsWith(prefix) || !path.endsWith(".md")) return true
    const status = statusByPath.get(path) ?? statusByPath.get(entry.path) ?? ""
    return !EXEMPT_TASK_STATUSES.includes(status)
  })
}

/**
 * 全量门禁阻断项是否全部为 active 任务档（未入库的任务记录）。
 * @param {string[]} files 阻断文件清单
 * @param {string} tasksRel 任务区相对仓库根的路径
 * @return {boolean} true 表示阻断项全部位于任务区 active/ 下
 */
export function blockingOnlyActiveTasks(files, tasksRel) {
  const prefix = tasksRel ? `${tasksRel.replace(/\\/g, "/")}/active/` : "active/"
  return (
    files.length > 0 &&
    files.every((file) => {
      const path = String(file).replace(/\\/g, "/")
      return path.startsWith(prefix) && path.endsWith(".md")
    })
  )
}

// 归档路径前缀：任务区为迁移后的默认目录 .toolkit/task 时，全量历史审计同时承认迁移前旧默认归档路径
export function archivePrefixes(tasksRel) {
  const normalized = String(tasksRel ?? "").replace(/\\/g, "/").replace(/\/+$/, "")
  const prefixes = [`${normalized}/archive/`]
  if (normalized === ".toolkit/task") prefixes.push(".tasks/archive/")
  return prefixes
}

// 提交的文件清单是否含本任务区的归档变更
export function hasArchiveChange(files, tasksRel) {
  const prefixes = archivePrefixes(tasksRel)
  return files.some((file) => prefixes.some((prefix) => file.startsWith(prefix)))
}

// 全量意图闭集：任务级直接拒绝，只有「全量」才进入原因与频次校验
export const FULL_INTENTS = ["全量", "任务级"]
// 全量原因闭集：发布前属不可逆流程；任务级缺口必须关联修复任务
export const FULL_REASON_KINDS = ["发布前", "任务级缺口"]
// 同一批次最多允许两次全量尝试；第三次起须显式 --force
export const MAX_FULL_RUNS = 2

/**
 * 全量放行判定：用闭集意图与原因判授权，自由文本只作审计，不做关键词匹配。
 * @param {object} input 判定输入
 * @param {boolean} input.allowFull 是否给了 --allow-full
 * @param {boolean} input.full 是否给了 --full
 * @param {string} input.intent 全量意图（全量 / 任务级）
 * @param {string} input.reason 为什么任务级门禁不够
 * @param {string} input.kind 原因分类（发布前 / 任务级缺口）
 * @param {string} input.reasonTask 任务级缺口对应的修复任务键
 * @param {boolean} input.forced 是否给了 --force
 * @param {number} input.attempts 本批次已尝试次数
 * @return {string|null} 问题说明；null 表示可放行或未申请放行
 */
export function fullRunIntentProblem({ allowFull, full = false, intent, reason, kind, reasonTask, forced = false, attempts = 0 }) {
  if (!allowFull && !full) return null
  if (!String(intent ?? "").trim()) return "已请求全量（--full / --allow-full）但缺少 --full-intent <全量|任务级>；任务循环请直接用 task verify"
  if (!FULL_INTENTS.includes(intent)) return `--full-intent 只接受 ${FULL_INTENTS.join(" / ")}（实际：${intent}）`
  if (intent === "任务级") return "全量意图为任务级：任务循环请直接用 task verify，不要跑全量"
  if (!String(reason ?? "").trim()) return "全量意图须附 --full-reason \"<为什么任务级门禁不够>\"，用于记录跳过任务级的原因"
  if (!String(kind ?? "").trim()) return `全量原因须分类：--full-reason-kind <${FULL_REASON_KINDS.join("|")}>`
  if (!FULL_REASON_KINDS.includes(kind)) return `--full-reason-kind 只接受 ${FULL_REASON_KINDS.join(" / ")}（实际：${kind}）`
  if (kind === "任务级缺口" && !String(reasonTask ?? "").trim()) {
    return "任务级缺口须附 --full-reason-task <任务键>，把缺口修复落到具体任务，避免泛化原因反复出现"
  }
  if (attempts >= MAX_FULL_RUNS && !forced) {
    return `本批次已跑过 ${attempts} 次全量；第三次起须加 --force 并写明继续原因，避免反复全量掩盖任务级漏项`
  }
  return null
}

/**
 * 解析 `git status --porcelain -z` 输出：NUL 分隔、路径不转义；重命名 / 复制条目随后紧跟原路径。
 * @param {string} output git 原始输出
 * @return {Array<{path: string}>} 路径条目
 */
export function parsePorcelainZ(output) {
  const parts = String(output).split("\0")
  const entries = []
  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i]
    if (!raw) continue
    const code = raw.slice(0, 2)
    const path = raw.slice(3)
    if (path) entries.push({ path })
    if (code[0] === "R" || code[0] === "C") {
      const original = parts[++i]
      if (original) entries.push({ path: original })
    }
  }
  return entries
}

/**
 * 本地全量闸门判定：CI、预检口径与 --allow-full 不拦；git 不可用（entries 为 null）不拦。
 * @param {object} input 判定输入
 * @return {{block: boolean, files: string[]}} 是否拒绝与阻止文件清单
 */
export function shouldBlockFullRun(input) {
  if (input.isCI || input.preflight || input.allowFull) return { block: false, files: [] }
  if (input.entries === null) return { block: false, files: [] }
  const blocking = blockingWorkingTreeChanges(input.entries, input.tasksRel, input.statusByPath)
  return { block: blocking.length > 0, files: blocking.map((entry) => entry.path) }
}

/**
 * 输出单个步骤的结果块：实时模式下子进程输出已转发，只补耗时与失败结论，避免重复回放。
 * @param {{result: object, retried: boolean}} outcome 步骤结果
 * @param {{live?: boolean, log?: Function, writeOut?: Function, writeErr?: Function, isWaived?: Function}} [options] 输出选项
 */
export function reportStepOutcome({ result, retried }, options = {}) {
  const { step, code, stdout, stderr, seconds } = result
  const log = options.log ?? ((...args) => console.log(...args))
  const writeOut = options.writeOut ?? ((text) => process.stdout.write(text))
  const writeErr = options.writeErr ?? ((text) => process.stderr.write(text))
  const isWaived = options.isWaived ?? (() => false)
  log(`\n—— ${step.label} ——（${seconds.toFixed(1)}s${retried ? "，重试一次" : ""}）`)
  if (!options.live) {
    if (stdout) writeOut(stdout)
    if (stderr) writeErr(stderr)
  }
  if (code !== 0) {
    if (isWaived(step)) log(`⚠️ ${step.label} 已按授权豁免（${step.id}），不计入失败`)
    else log(`✖ ${step.label} 失败`)
  }
}

/**
 * 执行阶段编排：单步独占实时转发；多步并行各自完成即输出完整结果块，避免互相穿插与等待最慢步骤。
 * @param {object} config 编排配置
 * @return {Promise<string[]>} 失败步骤标签
 */
export async function runPhaseSteps(config) {
  const { label, steps } = config
  const runStep = config.runStep
  const isWaived = config.isWaived ?? (() => false)
  const log = config.log ?? ((...args) => console.log(...args))
  const writeOut = config.writeOut ?? ((text) => process.stdout.write(text))
  const writeErr = config.writeErr ?? ((text) => process.stderr.write(text))
  const now = config.now ?? (() => Date.now())
  for (const step of steps) {
    if (step.skip) log(`\n⊘ ${step.label}（${step.skip}，跳过）`)
  }
  const active = steps.filter((step) => !step.skip)
  if (active.length === 0) return []
  log(`\n▶ ${label}（${active.length} 项：${active.map((step) => step.label).join(" / ")}）`)
  const started = now()
  const live = active.length === 1
  if (live) log(`\n▶ ${active[0].label} 开始（实时输出）`)
  const outcomes = await Promise.all(
    active.map(async (step) => {
      const outcome = await runStep(step, { live })
      if (!live) reportStepOutcome(outcome, { isWaived, log, writeOut, writeErr })
      return outcome
    }),
  )
  if (live) reportStepOutcome(outcomes[0], { live: true, isWaived, log, writeOut, writeErr })
  log(`◀ ${label} 完成（${((now() - started) / 1000).toFixed(1)}s）`)
  return outcomes.filter(({ result }) => result.code !== 0 && !isWaived(result.step)).map(({ result }) => result.step.label)
}

/**
 * 串行阶段编排：输出实时转发，失败步骤收集；重试标记与豁免提示保持与门禁输出一致。
 * @param {object} config 编排配置
 * @return {Promise<string[]>} 失败步骤标签
 */
export async function runSerialSteps(config) {
  const { steps } = config
  const runStep = config.runStep
  const isWaived = config.isWaived ?? (() => false)
  const log = config.log ?? ((...args) => console.log(...args))
  const failures = []
  for (const step of steps) {
    if (step.skip) {
      log(`\n⊘ ${step.label}（${step.skip}，跳过）`)
      continue
    }
    log(`\n▶ ${step.label} 开始（实时输出）`)
    const { result, retried } = await runStep(step, { live: true })
    log(`  ⏱ ${result.seconds.toFixed(1)}s${retried ? "（重试一次）" : ""}`)
    if (result.code !== 0) {
      if (isWaived(step)) log(`⚠️ ${step.label} 已按授权豁免（${step.id}），不计入失败`)
      else failures.push(step.label)
    }
  }
  return failures
}

/**
 * 预检工作区写副作用守护：预检前后对受版本控制改动取快照，任一变化即判定守护失败。
 * 快照为 null 表示非 git 仓库或读取失败，降级跳过并提示（不静默）。
 * @param {string|null|undefined} before 预检前快照
 * @param {string|null|undefined} after 预检后快照
 * @return {{ok: boolean, skipped?: boolean, detail: string}} 守护结果
 */
export function preflightWorktreeGuard(before, after) {
  if (before === null || before === undefined || after === null || after === undefined) {
    return { ok: true, skipped: true, detail: "非 git 仓库或无法读取工作区快照，跳过预检写副作用守护" }
  }
  if (before === after) return { ok: true, detail: "预检期间工作区受控文件未变化" }
  return { ok: false, detail: "预检期间工作区受控文件发生变化（请检查预检步骤是否含 --fix / --ignore 等写副作用参数或外部工具自动回写）" }
}

// Windows 工作目录盘符大小写规范化：Vite/Vitest/VitePress 按 cwd 解析模块 ID，小写盘符会让 mock 与临时模块解析失配
export function canonicalCwdPath(dir, platform = process.platform) {
  if (platform !== "win32") return dir
  const matched = /^([a-z]):/.exec(dir)
  return matched ? `${matched[1].toUpperCase()}:${dir.slice(2)}` : dir
}

// 把当前进程工作目录的盘符统一为大写；仅调整盘符大小写，不解析符号链接，避免改变用户路径语义
export function ensureCanonicalCwd() {
  const current = process.cwd()
  const canonical = canonicalCwdPath(current)
  if (canonical !== current) process.chdir(canonical)
  return process.cwd()
}
