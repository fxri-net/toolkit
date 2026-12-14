// CI 双平台凭证：读取或记录 GitHub 与 GitLab 的运行结论；两平台都 success 且凭证属于目标提交才算通过
// 本仓维护者脚本，不随包分发；CI 流水线把凭证上传 artifact，本地下载到缓存目录后由本脚本判定
import { execFileSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { CI_PLATFORMS, readCiReceipts, recordCiReceipt, selectCiReceipt } from "./verify-receipt.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
const cacheRoot = join(root, ".toolkit", "cache")

// 取选项值：缺省返回 undefined，由调用方判定必填
function option(name) {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

// 目标提交：优先 --commit；缺省取当前 HEAD；git 不可用时返回空串由调用方报错
function resolveCommit() {
  const fromArg = option("--commit")
  if (fromArg) return fromArg.trim()
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim()
  } catch {
    return ""
  }
}

if (args.includes("--help") || args.includes("-h")) {
  console.log("用法：")
  console.log("  node scripts/ci-status.mjs [--commit <sha>]  读取并判定指定提交的双平台凭证")
  console.log("  node scripts/ci-status.mjs --record <github|gitlab> --commit <sha> --result <success|failed>")
  console.log("说明：凭证必须属于 --commit 指定提交；未指定时取当前 HEAD。")
  process.exit(0)
}

const recordMode = args.includes("--record")
if (recordMode) {
  const platform = option("--record")
  const commit = option("--commit")
  const result = option("--result")
  if (!CI_PLATFORMS.includes(platform) || !commit || !["success", "failed"].includes(result)) {
    console.error("✖ --record 需要 --record <github|gitlab> --commit <sha> --result <success|failed>")
    process.exit(2)
  }
  recordCiReceipt(cacheRoot, { platform, commit, result, at: new Date().toISOString() })
  console.log(`已记录 CI 凭证：${platform} ${result}（${commit.slice(0, 7)}）`)
  process.exit(0)
}

const expected = resolveCommit()
if (!expected) {
  console.error("✖ 无法确定目标提交：请用 --commit <sha> 指定")
  process.exit(2)
}

const receipts = readCiReceipts(cacheRoot)
if (receipts.length === 0) {
  console.error("✖ 未找到 CI 凭证：先把流水线 artifact 下载到 .toolkit/cache/verify/ci/，或用 --record 落盘")
  process.exit(2)
}

let passed = true
console.log(`CI 凭证（目标提交 ${expected.slice(0, 7)}）：`)
for (const platform of CI_PLATFORMS) {
  const receipt = selectCiReceipt(receipts, platform, expected)
  if (!receipt) {
    const latest = receipts
      .filter((entry) => entry.platform === platform)
      .sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""))[0]
    if (!latest) {
      console.log(`- ${platform}：缺失`)
    } else {
      console.log(`- ${platform}：${latest.result}（${String(latest.commit).slice(0, 7)}）（不属于 ${expected.slice(0, 7)}）`)
    }
    passed = false
    continue
  }
  const commit = receipt.commit ? `（${String(receipt.commit).slice(0, 7)}）` : ""
  console.log(`- ${platform}：${receipt.result}${commit}`)
  if (receipt.result !== "success") passed = false
}

console.log(passed ? "结论：CI 通过（双平台均 success，且凭证属于目标提交）" : "结论：CI 未通过（双平台 success 且凭证属于目标提交才通过）")
process.exit(passed ? 0 : 1)
