// 验证凭证：按面计算内容指纹并读写 receipt，供 verify.mjs、发版预检与单测共用
// 判定键从提交号改为内容指纹：rebase / 补提交只要内容不变即可复用；版本提交只改惰性面，也能继承
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { normalizePackageVersionNeutral } from "./release-surface.mjs"

// 面定义：顺序即状态输出顺序；收集时按 git 清单取路径，内容读工作区，未提交改动同样参与指纹
export const FACES = [
  { id: "deps", prefixes: [], files: ["package.json", "pnpm-lock.yaml"] },
  { id: "code", prefixes: ["src/", "scripts/"], files: ["tsconfig.json", "tsconfig.typecheck.json", "tsup.config.ts", "tsup.dev.config.ts"] },
  { id: "docs", prefixes: ["docs/"], files: ["README.md", "AGENTS.md"] },
  { id: "skills", prefixes: ["skills/"] },
  { id: "templates", prefixes: ["templates/"] },
  { id: "release", prefixes: [".changeset/", "docs/changelog/"], files: ["CHANGELOG.md", "docs/changelog.md"] },
]

// 面归属：只给纯面步骤打标，跨面与秒级检查保持每次执行；步骤受多面影响时列出全部面，全部可复用才跳过
export const STEP_FACES = {
  typecheck: ["code", "deps"],
  "docs-typecheck": ["docs"],
  "exit-codes": ["code"],
  "destructive-fs": ["code"],
  "cli-wording": ["code"],
  "docs-readability": ["docs"],
  "docs-comments": ["docs"],
  "docs-runnable": ["docs"],
  "docs-headings": ["docs"],
  "unit-tests": ["code", "deps", "docs", "skills", "templates"],
  coverage: ["code", "deps", "docs", "skills", "templates"],
  build: ["code", "deps"],
  "docs-build": ["docs"],
  "doc-loss": ["docs"],
  "docs-check": ["code", "docs"],
  "test-budget": ["code"],
  "changelog-mirror": ["code", "docs", "release"],
  "release-check": ["code", "release"],
  "cli-smoke": ["code", "deps"],
  "skill-lint": ["skills"],
}

// 发版预检要求的面：release 面属惰性面，版本号与更新日志变化不要求先重验
export const PREFLIGHT_FACES = ["deps", "code", "docs", "skills", "templates"]

// CI 凭证要求的平台：缺一不算通过
export const CI_PLATFORMS = ["github", "gitlab"]

// CI 凭证提交绑定：空值不匹配；完全一致匹配；短 SHA 至少 7 位才允许前缀匹配
export function matchesCiCommit(receiptCommit, expectedCommit) {
  const receipt = String(receiptCommit ?? "").trim().toLowerCase()
  const expected = String(expectedCommit ?? "").trim().toLowerCase()
  if (!receipt || !expected) return false
  if (receipt === expected) return true
  const prefix = (short, long) => short.length >= 7 && long.startsWith(short)
  return prefix(receipt, expected) || prefix(expected, receipt)
}

// 选平台内属于目标提交的最新凭证；无匹配返回 null
export function selectCiReceipt(receipts, platform, expectedCommit) {
  return (
    receipts
      .filter((entry) => entry.platform === platform && matchesCiCommit(entry.commit, expectedCommit))
      .sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""))[0] ?? null
  )
}

/**
 * 按候选提交（新→旧）取首个有凭证的提交，并返回匹配该提交的全部凭证。
 * 用途：本地 bump 后的版本提交与待发布代码提交只差惰性面时继承代码提交的 CI 凭证。
 * @param {Array<object>} receipts CI 凭证
 * @param {string[]} candidates 候选提交，按新到旧排列
 * @return {{commit: string, receipts: Array<object>}} 命中的提交与凭证；全缺时返回首个候选与空数组
 */
export function selectCiReceiptsByCandidates(receipts, candidates) {
  for (const commit of candidates) {
    const matched = receipts.filter((entry) => matchesCiCommit(entry.commit, commit))
    if (matched.length > 0) return { commit, receipts: matched }
  }
  return { commit: candidates[0] ?? "", receipts: [] }
}

// 验证惰性面：版本号与更新日志不影响运行时产物与测试结果，差异只落在这里时可继承凭证
// release 面的精确文件与前缀是更新日志类惰性路径的唯一声明，faceOf 与 LAZY_* 都从它派生
export const LAZY_PATHS = ["package.json", ...(FACES.find((face) => face.id === "release")?.files ?? [])]
export const LAZY_PREFIXES = FACES.find((face) => face.id === "release")?.prefixes ?? []

// 凭证默认有效期：超过后重跑，兜住不可见输入（外部服务、环境变量）带来的漂移
export const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

// 路径是否命中某个面的声明
function matchesFace(face, posix) {
  return (face.files ?? []).includes(posix) || face.prefixes.some((prefix) => posix.startsWith(prefix))
}

/**
 * 判断路径属于哪个面：release 面先判，其余按 FACES 顺序取第一个。
 * release 先判让更新日志镜像归版本惰性面，不参与 docs 指纹，版本提交才能继承文档凭证。
 * @param {string} path 仓库根相对路径
 * @return {string|null} 面 id；不属于任何面返回 null
 */
export function faceOf(path) {
  const posix = path.replace(/\\/g, "/")
  const release = FACES.find((face) => face.id === "release")
  if (release && matchesFace(release, posix)) return "release"
  for (const face of FACES) {
    if (face.id !== "release" && matchesFace(face, posix)) return face.id
  }
  return null
}

// 是否属于验证惰性面：版本号、更新日志与已消费的变更集
export function isLazyPath(path) {
  const posix = path.replace(/\\/g, "/")
  return LAZY_PATHS.includes(posix) || LAZY_PREFIXES.some((prefix) => posix.startsWith(prefix))
}

// 任务区 active 记录属本机任务档，不随发布物交付，也不参与 CI 凭证覆盖判定
const TASK_ACTIVE_PREFIXES = [".toolkit/task/active/", ".tasks/active/"]

/**
 * 发版预检的工作区脏检查：惰性面与任务区 active 记录不阻断，其余未提交改动视为 CI 凭证未覆盖。
 * package.json 须由调用方用 isVersionOnlyPackageChange 复核后传入 packageVersionOnly，默认按非惰性阻断。
 * @param {string[]} paths 工作区改动路径（仓库根相对）
 * @param {{ packageVersionOnly?: boolean }} [options] package.json 是否仅版本号变化
 * @return {string[]} 阻断的未提交改动路径
 */
export function releaseDirtyPaths(paths, { packageVersionOnly = false } = {}) {
  return paths.filter((path) => {
    const posix = String(path).replace(/\\/g, "/")
    if (posix === "package.json") return !packageVersionOnly
    if (isLazyPath(posix)) return false
    if (TASK_ACTIVE_PREFIXES.some((prefix) => posix.startsWith(prefix))) return false
    return true
  })
}

/**
 * 解析 `git ls-files -s` 输出：每行 `mode oid stage<TAB>path`，只取路径。
 * @param {string} output git 原始输出
 * @return {string[]} 仓库根相对路径
 */
export function parseIndexPaths(output) {
  const paths = []
  for (const line of String(output).split(/\r?\n/)) {
    const matched = /^\d+\s+[0-9a-f]+\s+\d+\t(.+)$/.exec(line)
    if (matched) paths.push(matched[1].replace(/\\/g, "/"))
  }
  return paths
}

// 包元数据指纹口径：版本号属惰性面，剔除后再哈希；其余字段（依赖、脚本、engines）仍参与
export function normalizeForFingerprint(path, content) {
  if (path !== "package.json") return content
  return normalizePackageVersionNeutral(content)
}

/**
 * 计算单个文件的内容摘要：文件被删除时用固定标记，保证删除本身也改变指纹。
 * @param {string} path 仓库根相对路径
 * @param {string|null} content 工作区内容；null 表示文件已删除
 * @return {string} sha256 摘要
 */
export function entryDigest(path, content) {
  const payload = content === null ? "<deleted>" : normalizeForFingerprint(path, content)
  return createHash("sha256").update(`${path}\n${payload}`).digest("hex")
}

/**
 * 收集参与指纹的条目：只保留属于某一面的路径，内容由调用方注入以便测试。
 * @param {object} input 输入
 * @param {string[]} input.paths git 清单里的仓库根相对路径
 * @param {(path: string) => string|null} input.readFile 读取工作区内容；缺失返回 null
 * @return {Array<{path: string, digest: string}>} 排序后的条目
 */
export function collectEntries({ paths, readFile }) {
  const entries = []
  for (const path of [...new Set(paths)]) {
    if (!faceOf(path)) continue
    entries.push({ path, digest: entryDigest(path, readFile(path)) })
  }
  return entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

/**
 * 按面归并条目。
 * @param {Array<{path: string, digest: string}>} entries 条目
 * @return {Map<string, Array<{path: string, digest: string}>>} 面 id → 条目
 */
export function groupByFace(entries) {
  const groups = new Map(FACES.map((face) => [face.id, []]))
  for (const entry of entries) {
    const face = faceOf(entry.path)
    if (face) groups.get(face).push(entry)
  }
  return groups
}

// 步骤清单哈希：只取稳定标识，口径开关（覆盖率、缓存、展示文案）不影响凭证互认；
// 步骤增删会改变哈希，参数与检查逻辑变化由 scripts/ 所属面的内容指纹兜住
export function stepsHash(steps) {
  // 同一 id 可能在多个阶段重复出现（如 docs-check / cli-smoke），按集合去重，保证门禁与预检口径一致
  const ids = [...new Set(steps.map((step) => step.id).filter(Boolean))].sort()
  return createHash("sha256").update(JSON.stringify(ids)).digest("hex")
}

/**
 * 计算单面指纹：面内文件路径与内容摘要 + 步骤清单 + 工具链 + 平台。
 * @param {object} input 输入
 * @param {string} input.face 面 id
 * @param {Array<{path: string, digest: string}>} input.entries 该面条目
 * @param {string} input.stepsHash 步骤清单哈希
 * @param {{node: string, pnpm: string}} input.toolchain 工具链版本
 * @param {string} input.platform 平台标识
 * @return {string} 16 位指纹
 */
export function faceFingerprint({ face, entries, stepsHash: hash, toolchain, platform }) {
  const payload = JSON.stringify({
    face,
    entries: entries.map((entry) => `${entry.path}:${entry.digest}`),
    steps: hash,
    node: toolchain.node,
    pnpm: toolchain.pnpm,
    platform,
  })
  return createHash("sha256").update(payload).digest("hex").slice(0, 16)
}

// 凭证目录：与全量放行记录同处 .toolkit/cache/verify 下，随缓存清理
export function receiptsDir(cacheRoot) {
  return join(cacheRoot, "verify", "receipts")
}

// 凭证文件名：面与指纹共同定位，同面同指纹只保留一份
export function receiptFile(cacheRoot, face, fingerprint) {
  return join(receiptsDir(cacheRoot), `${face}-${fingerprint}.json`)
}

/**
 * 读取单面凭证。
 * @param {string} cacheRoot 仓库内 .toolkit/cache 目录
 * @param {string} face 面 id
 * @param {string} fingerprint 指纹
 * @return {object|null} 凭证；缺失或损坏返回 null
 */
export function readReceipt(cacheRoot, face, fingerprint) {
  const file = receiptFile(cacheRoot, face, fingerprint)
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return null
  }
}

/**
 * 写入单面凭证：失败不阻断门禁本身。
 * @param {string} cacheRoot 仓库内 .toolkit/cache 目录
 * @param {object} receipt 凭证内容
 * @return {void}
 */
export function writeReceipt(cacheRoot, receipt) {
  const file = receiptFile(cacheRoot, receipt.face, receipt.fingerprint)
  mkdirSync(receiptsDir(cacheRoot), { recursive: true })
  writeFileSync(file, `${JSON.stringify(receipt, null, 2)}\n`, "utf8")
}

/**
 * 凭证是否可复用：通过、指纹一致、工具链与平台一致、未超期。
 * @param {object} input 判定输入
 * @return {{ok: boolean, reason: string}} 结论与不可复用原因
 */
export function receiptUsable({ receipt, fingerprint, toolchain, platform, now = Date.now(), maxAgeMs = DEFAULT_MAX_AGE_MS }) {
  if (!receipt) return { ok: false, reason: "无凭证" }
  if (receipt.result !== "passed") return { ok: false, reason: "上次未通过" }
  if (receipt.fingerprint !== fingerprint) return { ok: false, reason: "指纹不匹配" }
  if (receipt.platform !== platform) return { ok: false, reason: "平台变化" }
  if (receipt.toolchain?.node !== toolchain.node || receipt.toolchain?.pnpm !== toolchain.pnpm) {
    return { ok: false, reason: "工具链变化" }
  }
  const at = Date.parse(receipt.at)
  if (!Number.isFinite(at) || now - at > maxAgeMs) return { ok: false, reason: "凭证超期" }
  return { ok: true, reason: "" }
}

/**
 * 计算各面指纹与可复用结论。
 * @param {object} input 输入
 * @param {Array<{path: string, digest: string}>} input.entries 全部面内条目
 * @param {Map<string, object[]>} input.stepsByFace 面 → 步骤定义
 * @param {{node: string, pnpm: string}} input.toolchain 工具链
 * @param {string} input.platform 平台
 * @param {string} input.cacheRoot 缓存根
 * @param {boolean} input.reuse 是否允许复用
 * @param {number} [input.now] 当前时间
 * @return {Map<string, {fingerprint: string, usable: boolean, reason: string, receipt: object|null}>} 面 → 结论
 */
export function evaluateFaces({ entries, stepsByFace, toolchain, platform, cacheRoot, reuse, now = Date.now() }) {
  const groups = groupByFace(entries)
  const results = new Map()
  for (const face of FACES) {
    const faceEntries = groups.get(face.id) ?? []
    const steps = stepsByFace.get(face.id) ?? []
    const fingerprint = faceFingerprint({ face: face.id, entries: faceEntries, stepsHash: stepsHash(steps), toolchain, platform })
    if (!reuse) {
      results.set(face.id, { fingerprint, usable: false, reason: "本次不复用", receipt: null })
      continue
    }
    const receipt = readReceipt(cacheRoot, face.id, fingerprint)
    const verdict = receiptUsable({ receipt, fingerprint, toolchain, platform, now })
    results.set(face.id, { fingerprint, usable: verdict.ok, reason: verdict.reason, receipt })
  }
  return results
}

/**
 * 从仓库收集参与指纹的条目：git 清单注入，内容读工作区；git 不可用返回 null。
 * @param {object} input 输入
 * @param {string} input.root 仓库根
 * @param {(args: string[]) => {ok: boolean, stdout: string}} input.runGit 执行 git 的命令适配
 * @return {Array<{path: string, digest: string}>|null} 条目
 */
export function collectRepoEntries({ root, runGit }) {
  const tracked = runGit(["ls-files", "-s"])
  const untracked = runGit(["ls-files", "--others", "--exclude-standard"])
  if (!tracked.ok || !untracked.ok) return null
  const extra = untracked.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const paths = [...parseIndexPaths(tracked.stdout), ...extra]
  return collectEntries({
    paths,
    readFile: (path) => {
      try {
        return readFileSync(join(root, path), "utf8")
      } catch {
        return null
      }
    },
  })
}

// 读取 CI 平台凭证：CI 流水线把各平台结果落盘，本地预检只消费不改写
export function readCiReceipts(cacheRoot) {
  const dir = join(cacheRoot, "verify", "ci")
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      try {
        return JSON.parse(readFileSync(join(dir, name), "utf8"))
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

// 写入单平台 CI 凭证：同一平台只保留最新一次，供发版预检消费
export function recordCiReceipt(cacheRoot, receipt) {
  const dir = join(cacheRoot, "verify", "ci")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${receipt.platform}.json`), `${JSON.stringify(receipt, null, 2)}\n`, "utf8")
}

/**
 * 解析远端地址：支持 https / ssh / scp 形态，去协议、凭据、端口与 .git 后缀。
 * @param {string} remoteUrl 远端地址
 * @return {{host: string, path: string}|null} 主机与项目路径；无法识别返回 null
 */
export function parseRemoteUrl(remoteUrl) {
  const raw = String(remoteUrl ?? "").trim().replace(/\/+$/, "")
  if (!raw) return null
  const url = /^(?:https?|ssh):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/.exec(raw)
  const scp = url ? null : /^(?:[^@/]+@)([^/:]+):(.+)$/.exec(raw)
  const host = (url?.[1] ?? scp?.[1] ?? "").toLowerCase()
  const path = (url?.[2] ?? scp?.[2] ?? "").replace(/\.git$/, "").replace(/^\/+|\/+$/g, "")
  if (!host || !path) return null
  return { host, path }
}

/**
 * CI 查询地址：GitHub 查该提交的运行，GitLab 查该提交的流水线；API 入口由主机决定。
 * @param {object} input 输入
 * @param {"github"|"gitlab"} input.platform 平台
 * @param {string} input.host 远端主机
 * @param {string} input.path 项目路径（owner/repo 或 group/subgroup/project）
 * @param {string} input.commit 目标提交
 * @return {string} 查询地址
 */
export function ciQueryUrl({ platform, host, path, commit }) {
  if (platform !== "github" && platform !== "gitlab") throw new Error(`未知 CI 平台：${platform}`)
  if (!host || !path || !commit) throw new Error("CI 查询地址缺少主机、项目路径或提交")
  if (platform === "github") {
    const api = host === "github.com" ? "https://api.github.com" : `https://${host}/api/v3`
    return `${api}/repos/${path}/actions/runs?head_sha=${encodeURIComponent(commit)}&per_page=1`
  }
  return `https://${host}/api/v4/projects/${encodeURIComponent(path)}/pipelines?sha=${encodeURIComponent(commit)}&per_page=1`
}

/**
 * GitHub Actions 运行结论：completed 且 success 才算通过；没有该提交的运行返回 missing。
 * @param {unknown} body GitHub 响应体
 * @param {string} commit 目标提交
 * @return {{result: string, detail: string}} 结论与说明
 */
export function classifyGithubRuns(body, commit) {
  const runs = Array.isArray(body?.workflow_runs) ? body.workflow_runs : []
  const matched = runs.filter((run) => matchesCiCommit(run?.head_sha, commit))
  if (matched.length === 0) return { result: "missing", detail: "没有该提交的运行" }
  const latest = matched[0]
  if (latest?.status !== "completed") return { result: "running", detail: `运行未结束（${latest?.status ?? "unknown"}）` }
  if (latest?.conclusion === "success") return { result: "success", detail: "已通过" }
  return { result: "failed", detail: `未通过（${latest?.conclusion ?? "unknown"}）` }
}

/**
 * GitLab 流水线结论：status 为 success 才算通过；没有该提交的流水线返回 missing。
 * @param {unknown} body GitLab 响应体
 * @param {string} commit 目标提交
 * @return {{result: string, detail: string}} 结论与说明
 */
export function classifyGitlabPipelines(body, commit) {
  const pipelines = Array.isArray(body) ? body : Array.isArray(body?.pipelines) ? body.pipelines : []
  const matched = pipelines.filter((item) => matchesCiCommit(item?.sha, commit))
  if (matched.length === 0) return { result: "missing", detail: "没有该提交的流水线" }
  const latest = matched[0]
  const status = String(latest?.status ?? "unknown")
  if (["running", "pending", "created", "preparing", "waiting_for_resource"].includes(status)) {
    return { result: "running", detail: `运行未结束（${status}）` }
  }
  if (status === "success") return { result: "success", detail: "已通过" }
  return { result: "failed", detail: `未通过（${status}）` }
}

/**
 * 查询失败的处置提示：鉴权、项目不可见与限流时给出手工兜底，不静默通过。
 * @param {number} status HTTP 状态码
 * @return {string} 提示文本
 */
export function ciFetchHttpMessage(status) {
  if (status === 401 || status === 403) {
    return `查询被拒绝（HTTP ${status}）：公开只读查询需要项目可见；请下载流水线 artifact 到 .toolkit/cache/verify/ci/，或用 --record 手工落盘`
  }
  if (status === 404) return "查询目标不存在（HTTP 404）：核对远端与 --project 参数，或下载流水线 artifact 后手工记录"
  if (status === 429) return "查询被限流（HTTP 429）：稍后重试，或下载流水线 artifact 后手工记录"
  return `查询失败（HTTP ${status}）：可下载流水线 artifact 到 .toolkit/cache/verify/ci/，或用 --record 手工落盘`
}

/**
 * 查询通过的平台凭证：与 --record 写入同格式，提交与时间由调用方给出。
 * @param {object} input 输入
 * @param {string} input.platform 平台
 * @param {string} input.commit 目标提交
 * @param {string} [input.at] 记录时间
 * @return {{platform: string, commit: string, result: string, at: string}} 凭证
 */
export function ciFetchedReceipt({ platform, commit, at = new Date().toISOString() }) {
  return { platform, commit, result: "success", at }
}

// 审计结果分类：区分通过、确有漏洞与网络不可达（环境失败），供发版预检决定是否重试
const AUDIT_NETWORK_PATTERNS = [/ERR_PNPM_AUDIT/i, /ENOTFOUND/i, /ECONNREFUSED/i, /ECONNRESET/i, /ETIMEDOUT/i, /EAI_AGAIN/i, /fetch failed/i, /network/i, /proxy/i]

/**
 * 判定一次依赖审计的结果：通过 / 存在漏洞 / 网络不可达。
 * @param {object} input 判定输入
 * @param {number} input.status pnpm audit 退出码
 * @param {string} [input.output] 合并后的输出文本
 * @return {"passed"|"vulnerable"|"network"} 分类结果
 */
export function classifyAuditOutcome({ status, output = "" }) {
  if (status === 0) return "passed"
  const text = String(output)
  return AUDIT_NETWORK_PATTERNS.some((pattern) => pattern.test(text)) ? "network" : "vulnerable"
}

/**
 * 发版预检判定：要求 CI 时以 CI 双平台 success 为全量门禁证明（工作区须无未提交的非惰性改动）；
 * 不要求 CI（--no-ci）时按本地五面凭证判定。
 * @param {object} input 判定输入
 * @param {Map<string, {usable: boolean, reason: string}>} input.faceState 各面可复用结论
 * @param {Array<{platform: string, result: string}>|null} input.ci CI 凭证；null 表示不要求
 * @param {string[]} [input.dirty] 工作区未提交的非惰性改动路径
 * @return {{ready: boolean, kind: "ready"|"verify"|"ci"|"dirty", missing: string[]}} 判定结果
 */
export function evaluatePreflight({ faceState, ci, dirty = [] }) {
  if (ci !== null) {
    const green = new Set(ci.filter((item) => item.result === "success").map((item) => item.platform))
    const missingCi = CI_PLATFORMS.filter((platform) => !green.has(platform))
    if (missingCi.length > 0) return { ready: false, kind: "ci", missing: missingCi }
    if (dirty.length > 0) return { ready: false, kind: "dirty", missing: dirty }
    return { ready: true, kind: "ready", missing: [] }
  }
  const missing = PREFLIGHT_FACES.filter((face) => !faceState.get(face)?.usable)
  if (missing.length > 0) return { ready: false, kind: "verify", missing }
  return { ready: true, kind: "ready", missing: [] }
}

/**
 * 只读状态：列出各面最近一次凭证与判定，供 `--status` 输出。
 * @param {object} input 输入
 * @param {string} input.cacheRoot 缓存根
 * @param {Array<{path: string, digest: string}>} input.entries 面内条目
 * @param {Map<string, object[]>} input.stepsByFace 面 → 步骤
 * @param {{node: string, pnpm: string}} input.toolchain 工具链
 * @param {string} input.platform 平台
 * @param {boolean} input.reuse 是否按可复用口径判定
 * @return {Array<{face: string, result: string, at: string, usable: boolean, reason: string}>} 各面状态
 */
export function statusRows({ cacheRoot, entries, stepsByFace, toolchain, platform, reuse = true }) {
  const evaluated = evaluateFaces({ entries, stepsByFace, toolchain, platform, cacheRoot, reuse })
  const all = listReceipts(cacheRoot)
  const rows = []
  for (const face of FACES) {
    const item = evaluated.get(face.id)
    let receipt = item?.receipt ?? null
    let reason = item?.usable ? "" : item?.reason ?? ""
    // 精确指纹无凭证时回退到该面最近一次记录，让「上次验过但内容已变」可见，而不是只显示「无」
    if (!receipt) {
      const latest = all
        .filter((entry) => entry.face === face.id)
        .sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""))[0]
      if (latest) {
        receipt = latest
        reason = "指纹不匹配（内容已变）"
      }
    }
    rows.push({
      face: face.id,
      result: receipt?.result ?? "无",
      at: receipt?.at ?? "",
      usable: Boolean(item?.usable),
      reason,
    })
  }
  return rows
}

// 读取凭证目录下的全部凭证：仅供状态展示与测试断言
export function listReceipts(cacheRoot) {
  const dir = receiptsDir(cacheRoot)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => {
      try {
        return JSON.parse(readFileSync(join(dir, name), "utf8"))
      } catch {
        return null
      }
    })
    .filter(Boolean)
}
