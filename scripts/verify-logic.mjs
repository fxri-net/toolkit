// 构建触发面纯函数：只有会影响 dist 的文件才算构建改动，供 verify.mjs 与单测共用
// 测试文件不参与 tsup 入口，改测试不重建；源码、构建配置与 tsconfig 仍触发
import { spawn } from "node:child_process"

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
 * 运行子进程并捕获完整输出：始终累积 stdout / stderr 供重试判定与失败诊断；
 * live 为真时在每个 chunk 到达即转发到目标流，避免子进程结束前日志整段空白。
 * @param {string} command 可执行文件
 * @param {string[]} args 参数列表
 * @param {{cwd?: string, shell?: boolean, env?: NodeJS.ProcessEnv, live?: boolean, stdoutSink?: {write(chunk: string): unknown}, stderrSink?: {write(chunk: string): unknown}}} [options] 运行选项
 * @return {Promise<{code: number, stdout: string, stderr: string, seconds: number}>} 退出码、完整输出与耗时
 */
export function runProcessCaptured(command, args, options = {}) {
  const started = Date.now()
  const live = Boolean(options.live)
  const stdoutSink = options.stdoutSink ?? process.stdout
  const stderrSink = options.stderrSink ?? process.stderr
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: options.cwd, shell: options.shell, env: options.env })
    let stdout = ""
    let stderr = ""
    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stdout.on("data", (chunk) => {
      stdout += chunk
      if (live) stdoutSink.write(chunk)
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk
      if (live) stderrSink.write(chunk)
    })
    child.on("error", (err) => {
      if (live) stderrSink.write(`${err}\n`)
      resolve({ code: 1, stdout, stderr: `${stderr}${err}`, seconds: (Date.now() - started) / 1000 })
    })
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr, seconds: (Date.now() - started) / 1000 }))
  })
}
