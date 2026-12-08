// 发版预检：读验证凭证判断能否跳过全量；本仓维护者脚本，不随包分发
// 五面（deps / code / docs / skills / templates）凭证齐全即已就绪；release 面属惰性面不要求
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  CI_PLATFORMS,
  FACES,
  PREFLIGHT_FACES,
  STEP_FACES,
  collectRepoEntries,
  evaluateFaces,
  evaluatePreflight,
  readCiReceipts,
} from "./verify-receipt.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const flags = new Set(process.argv.slice(2))
const requireCi = flags.has("--require-ci")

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
const ci = requireCi ? readCiReceipts(cacheRoot) : null
const verdict = evaluatePreflight({ faceState, ci })

console.log("发版预检：")
for (const face of FACES) {
  const state = faceState.get(face.id)
  const required = PREFLIGHT_FACES.includes(face.id)
  if (state?.usable) {
    console.log(`- ${face.id}：可复用`)
  } else if (required) {
    console.log(`- ${face.id}：需补验（${state?.reason ?? "无凭证"}）`)
  } else {
    console.log(`- ${face.id}：不要求（惰性面）`)
  }
}
if (requireCi) {
  for (const item of CI_PLATFORMS) {
    const receipt = ci.find((entry) => entry.platform === item)
    console.log(`- CI ${item}：${receipt ? receipt.result : "缺失"}`)
  }
}

if (verdict.ready) {
  console.log("结论：已就绪")
  process.exit(0)
}
if (verdict.kind === "ci") {
  console.log(`结论：需 CI：${verdict.missing.join("、")}`)
  process.exit(1)
}
console.log(`结论：需补验：${verdict.missing.join("、")}`)
process.exit(1)
