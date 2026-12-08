// CI 双平台凭证：读取或记录 GitHub 与 GitLab 的运行结论；两平台都 success 才算通过
// 本仓维护者脚本，不随包分发；CI 流水线把凭证上传 artifact，本地下载到缓存目录后由本脚本判定
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { CI_PLATFORMS, readCiReceipts, recordCiReceipt } from "./verify-receipt.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)
const cacheRoot = join(root, ".toolkit", "cache")

// 取选项值：缺省返回 undefined，由调用方判定必填
function option(name) {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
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

const receipts = readCiReceipts(cacheRoot)
if (receipts.length === 0) {
  console.error("✖ 未找到 CI 凭证：先把流水线 artifact 下载到 .toolkit/cache/verify/ci/，或用 --record 落盘")
  process.exit(2)
}

let passed = true
console.log("CI 凭证：")
for (const platform of CI_PLATFORMS) {
  const receipt = receipts.find((entry) => entry.platform === platform)
  if (!receipt) {
    console.log(`- ${platform}：缺失`)
    passed = false
    continue
  }
  const commit = receipt.commit ? `（${String(receipt.commit).slice(0, 7)}）` : ""
  console.log(`- ${platform}：${receipt.result}${commit}`)
  if (receipt.result !== "success") passed = false
}

console.log(passed ? "结论：CI 通过（双平台均 success）" : "结论：CI 未通过")
process.exit(passed ? 0 : 1)
