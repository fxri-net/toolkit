// 派生点自检：源头改动后一次列清需要同步的派生产物，能自动生成的直接补齐
// 用法：node scripts/check-derived.mjs [--fix] [--quiet] [--base <ref>]
// 改动面：显式 --base 为审计覆盖；默认取发布基线（最近稳定标签 / 降级链见 version-baseline.mjs）到 HEAD 并合并工作区改动；
// 基线不可用时告警并回退工作区改动面，不回退 HEAD 或推送范围
// 退出码：生成物与源头不一致时 1；人工确认项只提示，不影响退出码
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { runChild } from "./child-process.mjs"
import { GENERATORS, collectHints, missingChangeNote, unneededChangeNote } from "./derived-points.mjs"
import { devOnlyChanges, isChangesetFile, isVersionOnlyPackageChange } from "./release-surface.mjs"
import { gitOutput, resolveReleaseBaseline } from "./version-baseline.mjs"

const root = process.cwd()
const argv = process.argv.slice(2)
const flags = new Set(argv)
const fix = flags.has("--fix")
const quiet = flags.has("--quiet")
const baseIndex = argv.indexOf("--base")
const explicitBase = baseIndex >= 0 ? (argv[baseIndex + 1] ?? "").trim() : ""

/**
 * 读取 git status 的改动面。
 * @return {Array<{code: string, path: string}>|null} 状态码与仓库根相对路径；非 git 仓库返回 null
 */
function statusEntries() {
  const result = spawnSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], { cwd: root, encoding: "utf8" })
  if (result.status !== 0) return null
  const entries = []
  const parts = (result.stdout ?? "").split("\0")
  for (let i = 0; i < parts.length; i += 1) {
    const raw = parts[i] ?? ""
    if (!raw) continue
    const code = raw.slice(0, 2)
    const path = raw.slice(3)
    if (path) entries.push({ code, path: path.replace(/\\/g, "/") })
    // 重命名 / 复制在 -z 下紧跟原路径，跳过以免把旧路径当改动
    if (code[0] === "R" || code[0] === "C") i += 1
  }
  return entries
}

// 校验 git 引用是否可解析为提交
function isValidCommit(ref) {
  return spawnSync("git", ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { cwd: root, encoding: "utf8" }).status === 0
}

// 解析 diff 基线：显式 --base 为审计覆盖；默认取发布基线
// 发布基线不可用时告警并回退工作区改动面，不回退 HEAD 或推送范围
function resolveBase() {
  if (baseIndex >= 0) {
    if (!explicitBase) {
      console.error("✖ --base 需要提供基线提交（如 --base v1.0.0）")
      process.exit(2)
    }
    if (!isValidCommit(explicitBase)) {
      console.error(`✖ --base 指定的基线不可用：${explicitBase}`)
      process.exit(2)
    }
    return explicitBase
  }
  const baseline = resolveReleaseBaseline(root)
  for (const message of baseline.warnings) console.error(`⚠️ ${message}`)
  if (baseline.ref) return baseline.ref
  console.error("⚠️ 变更说明门回退为仅检查工作区改动")
  return null
}

// 读取 diff 范围的改动面：--no-renames 让重命名拆成删除 + 新增，便于识别删除的变更集
function diffEntries(base) {
  const result = spawnSync("git", ["diff", "--name-status", "-z", "--no-renames", base, "HEAD"], { cwd: root, encoding: "utf8" })
  if (result.status !== 0) return null
  const parts = (result.stdout ?? "").split("\0")
  const entries = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const code = (parts[i] ?? "").trim()
    const path = parts[i + 1] ?? ""
    if (code && path) entries.push({ code, path: path.replace(/\\/g, "/") })
  }
  return entries
}

// 合并 diff 与工作区改动：同一路径以工作区状态为准
function mergeEntries(baseEntries, workEntries) {
  const merged = new Map()
  for (const entry of baseEntries ?? []) merged.set(entry.path, entry)
  for (const entry of workEntries ?? []) merged.set(entry.path, entry)
  return [...merged.values()]
}

/**
 * 跑单个生成器。
 * @param {{script: string}} generator 生成器条目
 * @param {boolean} check true 为只验漂移，false 为写模式
 * @return {Promise<{code: number, stdout: string, stderr: string}>} 执行结果
 */
function runGenerator(generator, check) {
  return runChild({
    command: process.execPath,
    args: [join(root, generator.script), ...(check ? ["--check"] : [])],
    cwd: root,
    mode: "capture",
  })
}

/**
 * 判断是否存在 active 任务：触达登记比对只在归档前有对象。
 * @param {string} dir 任务目录
 * @return {boolean} 是否存在任务档
 */
function hasActiveTasks(dir = join(root, existsSync(join(root, ".toolkit", "task")) || !existsSync(join(root, ".tasks")) ? ".toolkit/task" : ".tasks", "active")) {
  if (!existsSync(dir)) return false
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (hasActiveTasks(join(dir, entry.name))) return true
      continue
    }
    if (entry.name.endsWith(".md")) return true
  }
  return false
}

/**
 * 逐行缩进生成器的全部非空输出：截断会让用户重跑才知道剩余错误。
 * @param {string} text 生成器输出
 * @return {string} 缩进后的全部内容
 */
function brief(text) {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => `      ${line}`)
    .join("\n")
}

const base = resolveBase()
const workEntries = statusEntries()
const baseEntries = base ? diffEntries(base) : null
if (base && baseEntries === null) console.error(`⚠️ 无法读取 ${base}..HEAD 的改动面，回退工作区改动面`)
const entries = base && baseEntries !== null ? mergeEntries(baseEntries, workEntries) : workEntries
const effectiveBase = base && baseEntries !== null ? base : null
const gitReady = entries !== null
const changed = entries ? entries.map((entry) => entry.path) : []
const deleted = entries ? entries.filter((entry) => entry.code.includes("D")).map((entry) => entry.path) : []
const added = entries ? entries.filter((entry) => entry.code.includes("A") || entry.code === "??").map((entry) => entry.path) : []

// 版本惰性面：package.json 相对基线（或 HEAD）与工作区内容仅版本号变化时，不视为发布面改动
function packageVersionOnly() {
  if (!changed.includes("package.json")) return false
  const before = gitOutput(["show", `${effectiveBase ?? "HEAD"}:package.json`], root)
  let after = null
  try {
    after = readFileSync(join(root, "package.json"), "utf8")
  } catch {
    after = null
  }
  return isVersionOnlyPackageChange(before, after)
}

const effectiveChanged = packageVersionOnly() ? changed.filter((path) => path !== "package.json") : changed

// 自动修复：先跑写模式，再进入只读复检；只改生成器算出的派生文件
if (fix) {
  const state = () => (gitReady ? (spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).stdout ?? "") : "")
  const before = state()
  const failed = []
  for (const generator of GENERATORS) {
    if ((await runGenerator(generator, false)).code !== 0) failed.push(generator)
  }
  if (state() !== before) console.log("派生文件已自动同步，请复核 git diff 后再提交")
  if (failed.length > 0) {
    console.error(`派生同步有 ${failed.length} 项执行失败：${failed.map((item) => item.label).join("、")}`)
  }
}

// 只读复检：生成物必须与源头一致；各生成器互不写盘，可并发校验后按登记顺序汇总
const checkResults = await Promise.all(GENERATORS.map((generator) => runGenerator(generator, true)))
const drift = []
GENERATORS.forEach((generator, index) => {
  const result = checkResults[index]
  if (result.code === 0) return
  drift.push({ generator, output: `${result.stdout ?? ""}${result.stderr ?? ""}` })
})

if (drift.length > 0) {
  console.error(`✖ 派生点未同步：${drift.length} 项生成物与源头不一致`)
  for (const { generator, output } of drift) {
    console.error(`  - ${generator.label}`)
    console.error(`    同步命令：node ${generator.script}`)
    const detail = brief(output)
    if (detail) console.error(detail)
  }
  process.exit(1)
}

// 触达登记比对：只在归档前的显式自检里做——归档后 active 已清空，比对只会产生噪声
if (!quiet && gitReady && hasActiveTasks()) {
  const result = spawnSync(process.execPath, [join(root, "scripts", "check-consistency.mjs"), "--diff"], {
    cwd: root,
    encoding: "utf8",
  })
  const warns = `${result.stdout ?? ""}${result.stderr ?? ""}`
    .split(/\r?\n/)
    .filter((line) => line.includes("【warn】"))
  if (warns.length > 0) console.log(`触达登记比对（不阻断）：\n${warns.join("\n")}`)
}

// 变更说明硬门：项目使用 changesets 时，发布面改动必须有变更集、仅开发侧改动不得新增变更集
if (gitReady && existsSync(join(root, ".changeset")) && missingChangeNote(effectiveChanged, deleted)) {
  console.error("✖ 触及用户可见面但未附变更说明：请新增或更新 .changeset/*.md，并登记到任务档")
  process.exit(1)
}
if (gitReady && existsSync(join(root, ".changeset")) && unneededChangeNote(effectiveChanged, deleted)) {
  console.error("✖ 仅开发侧或测试改动不应新增变更集：变更集只登记随发布物交付的用户可感知变化（发布面按项目显式声明的发布面清单界定）")
  process.exit(1)
}

// 混合改动的边界提醒：同批改了发布面与开发侧时，开发侧文件不进入变更集与用户分组（主日志「本仓变化」段由发布说明综合阶段另写）
const activeChangesets = changed.filter((path) => isChangesetFile(path) && !deleted.includes(path))
if (!quiet && gitReady && activeChangesets.length > 0) {
  const devOnly = devOnlyChanges(changed)
  if (devOnly.length > 0) {
    console.log("发布面边界提醒：以下开发侧改动不进入变更集与用户分组（主日志「本仓变化」段另写）：")
    for (const path of devOnly) console.log(`  - ${path}`)
  }
}

// 人工确认项：门禁内静默，避免每次全量门禁重复打印同样的提醒
if (!quiet && gitReady) {
  const hints = collectHints(changed, added)
  if (hints.length > 0) {
    console.log("派生点提示（不阻断）：")
    for (const hint of hints) console.log(`  - ${hint.message}；${hint.command}`)
  }
}

if (!gitReady) console.log("派生点自检：非 git 仓库，跳过改动面与人工确认项")
console.log(`派生点自检：${GENERATORS.length} 项生成物一致${gitReady ? "" : "（改动面不可得）"}`)
