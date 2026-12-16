// 仓库自检：一提交一归档——基线到 HEAD 的每个提交，凡触及业务面（src / skills / templates / concepts），
// 必须同时增改任务归档。任务区在仓库外或尚未初始化时整步跳过并说明原因，不报错；仅变更集等非业务面提交天然豁免。
// 只服务本仓库（不属产品能力）：脚本不进 npm 包，由 scripts/verify.mjs 统一挂载
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { hasArchiveChange } from "./verify-logic.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
// 业务面：这些目录承载对外行为或随包内容，改动须留下归档块
const BUSINESS_PREFIXES = ["src/", "skills/", "templates/", "concepts/"]
// 基线取本次推送范围（CI 传入 VERIFY_DIFF_BASE）或显式 --base；本地未提供时不扫历史：
// 每次提交的归档一致性已在 task commit 中逐次校验，历史审计改为按需手动执行
const args = process.argv.slice(2)
const baseIndex = args.indexOf("--base")
const base = baseIndex >= 0 ? (args[baseIndex + 1] ?? "") : (process.env.VERIFY_DIFF_BASE ?? "").trim()

// 执行 git 并取 stdout；失败返回 null，由调用方决定跳过还是报错
function git(list) {
  const result = spawnSync("git", list, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  return result.status === 0 ? (result.stdout ?? "").trim() : null
}

// 任务目录：读项目层 / 本地层配置（向上查找，同目录本地层优先）；全局层属个人跨项目偏好，不在本仓自检面内
function configuredTaskDir() {
  let dir = root
  for (;;) {
    for (const name of [".toolkitrc.local.json", ".toolkitrc.json"]) {
      const file = join(dir, name)
      if (!existsSync(file)) continue
      try {
        const config = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
        const taskDir = config?.task?.dir
        if (typeof taskDir === "string" && taskDir.trim()) return taskDir
      } catch {
        // 配置损坏由 CLI 统一告警：此处按未配置继续向上查找
      }
    }
    const parent = dirname(dir)
    if (parent === dir) {
      return existsSync(join(root, ".toolkit", "task")) || !existsSync(join(root, ".tasks")) ? ".toolkit/task" : ".tasks"
    }
    dir = parent
  }
}

const tasksSetting = configuredTaskDir()
const tasksAbs = isAbsolute(tasksSetting) ? tasksSetting : resolve(root, tasksSetting)
const tasksRel = relative(root, tasksAbs).split(sep).join("/")
const outside = tasksRel === "" || tasksRel.startsWith("..") || isAbsolute(tasksRel)

if (outside) {
  console.log(`提交归档一致性：跳过（任务区在仓库外：${tasksAbs.split(sep).join("/")}；归档留在任务库，不与代码同提交）`)
  process.exit(0)
}

if (!existsSync(join(tasksAbs, "archive"))) {
  console.log(`提交归档一致性：跳过（未发现 ${tasksRel}/archive，任务区尚未初始化）`)
  process.exit(0)
}

if (!base) {
  console.log("提交归档一致性：跳过（本地未提供推送范围；每次提交已由 task commit 逐次校验，历史审计用 --base 手动执行）")
  process.exit(0)
}

if (!git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`])) {
  console.log(`提交归档一致性：跳过（基线 ${base} 不可解析：浅克隆或未配置远端；推送后由 CI 全量口径校验）`)
  process.exit(0)
}

// 归档全文：补录块会在正文写明原提交号，用于识别「本提交缺归档、但后续补录块已覆盖」的历史提交
function archiveCorpus() {
  const parts = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith(".md")) parts.push(readFileSync(full, "utf8"))
    }
  }
  walk(join(tasksAbs, "archive"))
  return parts.join("\n")
}
const corpus = archiveCorpus()

const commits = (git(["rev-list", "--reverse", `${base}..HEAD`]) ?? "").split("\n").filter(Boolean)
const missing = []
for (const commit of commits) {
  const files = (git(["show", "--name-only", "--format=", commit]) ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
  const business = files.filter((file) => BUSINESS_PREFIXES.some((prefix) => file.startsWith(prefix)))
  if (business.length === 0) continue
  if (hasArchiveChange(files, tasksRel)) continue
  const subject = git(["show", "-s", "--format=%s", commit]) ?? ""
  missing.push({ commit: commit.slice(0, 8), subject, sample: business[0] })
}

// 补录识别：提交已入历史、无法再同提交补归档，允许由后续补录块在正文点名原提交号兜底
const backfilled = missing.filter((item) => corpus.includes(item.commit))
const pending = missing.filter((item) => !corpus.includes(item.commit))
for (const item of backfilled) {
  console.log(`提交归档一致性：${item.commit} 由补录归档块覆盖（${item.subject}）`)
}

if (pending.length === 0) {
  console.log(`提交归档一致性：${commits.length} 个提交均带归档（基线 ${base}）`)
  process.exit(0)
}

console.error(`提交归档一致性：${pending.length} 个提交触及业务面但没有归档变更`)
for (const item of pending) {
  console.error(`  ${item.commit} ${item.subject}：${item.sample}`)
}
console.error("  ↳ 修复提示：为这些提交补归档块（事实补录），或确认该提交只涉变更集 / 文档等非业务面；提交信息带 `Task: <任务键>` 尾注可直接定位对应任务")
process.exit(1)
