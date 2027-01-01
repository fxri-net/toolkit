// 发版预检：默认以同一提交的全部 CI 平台 success 为全量门禁证明；--no-ci 时按本地验证凭证判断能否跳过全量；本仓维护者脚本，不随包分发
// 本地五面（deps / code / docs / skills / templates）凭证齐全仅在 --no-ci 分支就绪；release 面属惰性面不要求
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { isVersionOnlyPackageChange } from "./release-surface.mjs"
import {
  CI_PLATFORMS,
  FACES,
  PREFLIGHT_FACES,
  STEP_FACES,
  classifyAuditOutcome,
  collectRepoEntries,
  evaluateFaces,
  evaluatePreflight,
  isLazyPath,
  readCiReceipts,
  releaseDirtyPaths,
  selectCiReceipt,
  selectCiReceiptsByCandidates,
} from "./verify-receipt.mjs"
import { parsePorcelainZ } from "./verify-logic.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const argv = process.argv.slice(2)
const flags = new Set(argv)
// 默认要求 CI；--no-ci 仅供「先发版后推送」显式放行，--require-ci 保留兼容
const requireCi = !flags.has("--no-ci")

// 取选项值：缺省返回 undefined，由调用方判定必填
function option(name) {
  const index = argv.indexOf(name)
  return index >= 0 ? argv[index + 1] : undefined
}

// CI 目标提交：优先 --commit；缺省取当前 HEAD；git 不可用时返回空串由调用方报错
function resolveCommit() {
  const fromArg = option("--commit")
  if (fromArg) return fromArg.trim()
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" })
  return result.status === 0 ? (result.stdout ?? "").trim() : ""
}

// 只读 git 查询：失败返回 null
function gitQuiet(args) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  return result.status === 0 ? (result.stdout ?? "").trim() : null
}

// 惰性差异：路径全属惰性面，且 package.json 仅版本号变化（依赖 / 脚本变化不算惰性）
function lazyOnlyDiff(parent, head) {
  const names = gitQuiet(["diff", "--name-only", parent, head])
  if (names === null) return false
  const paths = names.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  if (paths.length === 0 || !paths.every(isLazyPath)) return false
  if (paths.includes("package.json")) {
    const before = gitQuiet(["show", `${parent}:package.json`])
    const after = gitQuiet(["show", `${head}:package.json`])
    if (!isVersionOnlyPackageChange(before, after)) return false
  }
  return true
}

// CI 候选提交：显式 --commit 只认该提交；否则 HEAD 及其仅差惰性面的祖先，供本地 bump 后的版本提交继承凭证
function ciCandidates(head) {
  const explicit = option("--commit")
  if (explicit) return [explicit.trim()]
  const commits = [head]
  let current = head
  for (;;) {
    const parent = gitQuiet(["rev-parse", "--verify", "--quiet", `${current}^`])
    if (!parent) break
    if (!lazyOnlyDiff(parent, head)) break
    commits.push(parent)
    current = parent
  }
  return commits
}

// 工作区未提交改动：惰性面与任务区 active 记录不阻断，package.json 仅版本号变化才按惰性放行
function workingTreeDirty() {
  const result = spawnSync("git", ["status", "--porcelain", "-z", "--untracked-files=all"], { cwd: root, encoding: "utf8" })
  if (result.status !== 0) return []
  const paths = parsePorcelainZ(result.stdout ?? "").map((entry) => entry.path)
  let packageVersionOnly = false
  if (paths.some((path) => path.replace(/\\/g, "/") === "package.json")) {
    const before = gitQuiet(["show", "HEAD:package.json"])
    let after = null
    try {
      after = readFileSync(join(root, "package.json"), "utf8")
    } catch {
      after = null
    }
    packageVersionOnly = isVersionOnlyPackageChange(before, after)
  }
  return releaseDirtyPaths(paths, { packageVersionOnly })
}

const toolchain = {
  node: process.version.replace(/^v/, ""),
  pnpm: (spawnSync("pnpm", ["--version"], { encoding: "utf8", shell: process.platform === "win32" }).stdout ?? "").trim() || "unknown",
}
const platform = `${process.platform}-${process.arch}`
const cacheRoot = join(root, ".toolkit", "cache")

const entries = collectRepoEntries({
  root,
  runGit: (args) => {
    const result = spawnSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    return { ok: result.status === 0, stdout: result.stdout ?? "" }
  },
})
if (entries === null) {
  console.error("✖ 无法读取 git 文件清单，不能计算验证凭证")
  process.exit(2)
}

// 面 → 步骤 id：与 verify.mjs 共用 STEP_FACES，保证指纹口径一致
const stepsByFace = new Map(FACES.map((face) => [face.id, []]))
for (const [id, faces] of Object.entries(STEP_FACES)) {
  for (const face of faces) stepsByFace.get(face).push({ id, label: id })
}

const faceState = evaluateFaces({ entries, stepsByFace, toolchain, platform, cacheRoot, reuse: true })
const expected = requireCi ? resolveCommit() : ""
if (requireCi && !expected) {
  console.error("✖ 无法确定 CI 目标提交：请用 --commit <sha> 指定，或确保 git 可用")
  process.exit(2)
}
const picked = requireCi ? selectCiReceiptsByCandidates(readCiReceipts(cacheRoot), ciCandidates(expected)) : null
const ci = requireCi ? picked.receipts : null
const ciCommit = requireCi ? picked.commit : ""
const dirty = requireCi ? workingTreeDirty() : []
const verdict = evaluatePreflight({ faceState, ci, dirty })

// 发布产物一致性：镜像归档页与根 CHANGELOG 不一致时阻断，避免依赖 CI 事后发现
const mirrorCheck = spawnSync(process.execPath, [join(root, "dist", "cli.js"), "release", "mirror", "--check"], {
  cwd: root,
  encoding: "utf8",
})
if (mirrorCheck.status !== 0) {
  console.log("发布产物一致性：CHANGELOG 镜像不一致")
  const detail = `${mirrorCheck.stdout ?? ""}${mirrorCheck.stderr ?? ""}`.trim()
  if (detail) console.log(detail)
  process.exit(1)
}
console.log("发布产物一致性：CHANGELOG 镜像一致")

// 发版前现场审计：不读缓存、不看 CI 凭证；网络不可达重试一次，仍失败或存在漏洞即阻断
function runAudit() {
  const result = spawnSync("pnpm", ["audit", "--prod", "--registry=https://registry.npmjs.org/"], {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  })
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` }
}
let auditRun = runAudit()
if (classifyAuditOutcome(auditRun) === "network") auditRun = runAudit()
const auditVerdict = classifyAuditOutcome(auditRun)
if (auditVerdict === "passed") {
  console.log("发版前现场审计：通过（pnpm audit --prod）")
} else if (auditVerdict === "vulnerable") {
  console.log("发版前现场审计：存在漏洞（pnpm audit --prod）")
  console.log(auditRun.output.trim())
  process.exit(1)
} else {
  console.log("发版前现场审计：审计无法执行（网络不可达，已重试一次）")
  console.log(auditRun.output.trim())
  process.exit(1)
}

console.log("发版预检：")
for (const face of FACES) {
  const state = faceState.get(face.id)
  const required = PREFLIGHT_FACES.includes(face.id)
  if (!required) {
    console.log(`- ${face.id}：不要求（惰性面）`)
  } else if (requireCi) {
    console.log(`- ${face.id}：本地凭证${state?.usable ? "可复用" : "缺失"}（CI 模式下不阻断）`)
  } else if (state?.usable) {
    console.log(`- ${face.id}：可复用`)
  } else {
    console.log(`- ${face.id}：需补验（${state?.reason ?? "无凭证"}）`)
  }
}
if (requireCi) {
  const inherited = ciCommit && ciCommit !== expected ? "（继承仅差惰性面的代码提交凭证）" : ""
  console.log(`CI 目标提交：${ciCommit.slice(0, 7)}${inherited}`)
  for (const item of CI_PLATFORMS) {
    const receipt = selectCiReceipt(ci, item, ciCommit)
    console.log(`- CI ${item}：${receipt ? `${receipt.result}（${String(receipt.commit).slice(0, 7)}）` : "缺失"}`)
  }
} else {
  console.log("CI：本次不要求（--no-ci）")
}

if (verdict.ready) {
  console.log(requireCi ? "结论：已就绪（CI 双平台通过）" : "结论：已就绪")
  process.exit(0)
}
if (verdict.kind === "ci") {
  console.log(`结论：需 CI：${verdict.missing.join("、")}`)
  process.exit(1)
}
if (verdict.kind === "dirty") {
  console.log(`结论：工作区有未提交改动，CI 凭证不覆盖当前内容：${verdict.missing.join("、")}`)
  process.exit(1)
}
console.log(`结论：需补验：${verdict.missing.join("、")}`)
process.exit(1)
