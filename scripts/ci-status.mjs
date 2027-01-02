// CI 双平台凭证：读取、记录或按提交查询 GitHub 与 GitLab 的运行结论；两平台都 success 且凭证属于目标提交才算通过
// 本仓维护者脚本，不随包分发；CI 流水线把凭证上传 artifact，本地下载到缓存目录后由本脚本判定
import { execFileSync, spawnSync } from "node:child_process"
import http from "node:http"
import https from "node:https"
import { dirname, join } from "node:path"
import { fileURLToPath, URL } from "node:url"
import {
  CI_PLATFORMS,
  ciFetchHttpMessage,
  ciFetchedReceipt,
  ciQueryUrl,
  classifyGithubRuns,
  classifyGitlabPipelines,
  parseRemoteUrl,
  readCiReceipts,
  recordCiReceipt,
  selectCiReceipt,
} from "./verify-receipt.mjs"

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
  console.log("  node scripts/ci-status.mjs --fetch [--commit <sha>] [--platform <github|gitlab>] [--project <path>]  按提交查询运行结论，通过时写入凭证")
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

// 代理地址：优先 HTTPS_PROXY，其次 HTTP_PROXY；未设置则直连
function proxyUrl() {
  const raw = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || ""
  return raw.trim()
}

// 直连 GET：返回状态码与响应文本，超时或网络错误抛出原因
function directGet(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https:") ? https : http
    const req = client.get(url, { headers: { accept: "application/json", "user-agent": "toolkit-ci-status" } }, (res) => {
      let body = ""
      res.setEncoding("utf8")
      res.on("data", (chunk) => {
        body += chunk
      })
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error("请求超时")))
    req.on("error", reject)
  })
}

// 经 HTTP 代理的 HTTPS 请求：先 CONNECT 建隧道，再在隧道上发请求
function proxiedGet(url, proxy, timeoutMs) {
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const proxyTarget = new URL(proxy.includes("://") ? proxy : `http://${proxy}`)
    const connectReq = http.request({
      host: proxyTarget.hostname,
      port: proxyTarget.port || 80,
      method: "CONNECT",
      path: `${target.hostname}:${target.port || 443}`,
    })
    connectReq.setTimeout(timeoutMs, () => connectReq.destroy(new Error("代理连接超时")))
    connectReq.on("error", reject)
    connectReq.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy()
        reject(new Error(`代理拒绝连接（HTTP ${res.statusCode}）`))
        return
      }
      const req = https.get(
        {
          host: target.hostname,
          port: target.port || 443,
          path: `${target.pathname}${target.search}`,
          headers: { accept: "application/json", "user-agent": "toolkit-ci-status" },
          socket,
          agent: false,
          servername: target.hostname,
        },
        (response) => {
          let body = ""
          response.setEncoding("utf8")
          response.on("data", (chunk) => {
            body += chunk
          })
          response.on("end", () => resolve({ status: response.statusCode ?? 0, body }))
        },
      )
      req.setTimeout(timeoutMs, () => req.destroy(new Error("请求超时")))
      req.on("error", reject)
    })
    connectReq.end()
  })
}

// 读取 git 远端清单（fetch 地址）：用于定位 github 与 GitLab 项目
function gitRemotes() {
  const map = new Map()
  const res = spawnSync("git", ["remote", "-v"], { cwd: root, encoding: "utf8" })
  if (res.status !== 0) return map
  for (const line of String(res.stdout ?? "").split(/\r?\n/)) {
    const matched = /^(\S+)\s+(\S+)\s+\(fetch\)$/.exec(line.trim())
    if (matched) map.set(matched[1], matched[2])
  }
  return map
}

// 按提交查询一个平台：先定位远端项目，再请求并分类结论；任何失败都返回可读原因
async function fetchPlatform(platform, commit, remotes, projectOverride) {
  const names = platform === "github" ? ["github", "origin"] : ["origin"]
  let parsed = null
  for (const name of names) {
    const candidate = parseRemoteUrl(remotes.get(name))
    if (candidate) {
      parsed = candidate
      break
    }
  }
  if (!parsed) return { result: "missing", detail: `未找到可用远端（${names.join(" / ")}）` }
  const url = ciQueryUrl({ platform, host: parsed.host, path: projectOverride || parsed.path, commit })
  let res
  try {
    const proxy = proxyUrl()
    res = proxy ? await proxiedGet(url, proxy, 20000) : await directGet(url, 20000)
  } catch (error) {
    return { result: "error", detail: `查询失败：${error?.message ?? String(error)}` }
  }
  if (res.status !== 200) return { result: "error", detail: ciFetchHttpMessage(res.status) }
  let body
  try {
    body = JSON.parse(res.body)
  } catch {
    return { result: "error", detail: "响应不是合法 JSON" }
  }
  return platform === "github" ? classifyGithubRuns(body, commit) : classifyGitlabPipelines(body, commit)
}

// 按提交查询模式：只写通过平台凭证，任何平台未通过或无法确认即退出 1
if (args.includes("--fetch")) {
  const platformArg = option("--platform")
  const projectOverride = option("--project")
  if (platformArg && !CI_PLATFORMS.includes(platformArg)) {
    console.error(`✖ --platform 只支持 ${CI_PLATFORMS.join(" / ")}`)
    process.exit(2)
  }
  const targetCommit = resolveCommit()
  if (!targetCommit) {
    console.error("✖ 无法确定目标提交：请用 --commit <sha> 指定")
    process.exit(2)
  }
  const platforms = platformArg ? [platformArg] : CI_PLATFORMS
  const remotes = gitRemotes()
  let passed = true
  console.log(`按提交查询 CI 结论（${targetCommit.slice(0, 7)}）：`)
  for (const platformItem of platforms) {
    const outcome = await fetchPlatform(platformItem, targetCommit, remotes, projectOverride)
    console.log(`- ${platformItem}：${outcome.result}（${outcome.detail}）`)
    if (outcome.result === "success") recordCiReceipt(cacheRoot, ciFetchedReceipt({ platform: platformItem, commit: targetCommit }))
    else passed = false
  }
  console.log(passed ? "结论：CI 通过（已写入平台凭证）" : "结论：CI 未通过或无法确认（未写入凭证，可下载 artifact 或用 --record 手工落盘）")
  process.exit(passed ? 0 : 1)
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
