// 基线解析：发布基线（版本面）与推送基线（按推送判定的检查）分开，禁止互相顶替
// 发布基线 = 最近可达的稳定发布标签；无标签才回退上游 merge-base；再不可用则显式降级，绝不静默用 HEAD
import { spawnSync } from "node:child_process"

// 稳定发布标签：只认 vX.Y.Z，预发布与构建元数据不参与
export const STABLE_TAG = /^v\d+\.\d+\.\d+$/

// git 命令输出：失败返回 null，由调用方按「不可用」处理
export function gitOutput(args, cwd = process.cwd()) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  if (result.status !== 0) return null
  return (result.stdout ?? "").replace(/\r\n/g, "\n")
}

// 是否浅克隆：历史与标签可能不完整
export function isShallow(cwd = process.cwd()) {
  return gitOutput(["rev-parse", "--is-shallow-repository"], cwd)?.trim() === "true"
}

// 稳定标签清单
export function stableTags(cwd = process.cwd()) {
  return (gitOutput(["tag", "--list", "v*"], cwd) ?? "").split("\n").filter((tag) => STABLE_TAG.test(tag))
}

// 版本比较：按数字逐段比较，段数不足补 0
export function compareVersion(left, right) {
  const a = String(left).replace(/^v/, "").split(".").map(Number)
  const b = String(right).replace(/^v/, "").split(".").map(Number)
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0)
    if (diff !== 0) return diff > 0 ? 1 : -1
  }
  return 0
}

// 最近可达的稳定标签：按创建时间倒序取第一个稳定标签
export function nearestStableTag(cwd = process.cwd()) {
  const refs = gitOutput(
    ["for-each-ref", "--merged=HEAD", "--sort=-creatordate", "--format=%(refname:short)", "refs/tags"],
    cwd,
  )
  return (refs ?? "").split("\n").find((tag) => STABLE_TAG.test(tag)) ?? null
}

// 同线最高稳定标签：按主版本分组后取最大版本
export function highestSameLine(cwd, ref) {
  const major = String(ref).replace(/^v/, "").split(".")[0]
  const tags = stableTags(cwd).filter((tag) => tag.replace(/^v/, "").split(".")[0] === major)
  return tags.sort(compareVersion).at(-1) ?? null
}

// 上游 merge-base：没有上游时返回 null
export function upstreamMergeBase(cwd = process.cwd()) {
  const upstream = gitOutput(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], cwd)?.trim()
  if (!upstream) return null
  return gitOutput(["merge-base", "HEAD", upstream], cwd)?.trim() || null
}

// 发布基线：标签 > 上游 merge-base > 不可用；浅克隆与降级都写入 warnings
export function resolveReleaseBaseline(cwd = process.cwd()) {
  const warnings = []
  // 一次 rev-parse 同时取仓库判定与浅克隆状态，减少启动 git 子进程
  const status = gitOutput(["rev-parse", "--is-inside-work-tree", "--is-shallow-repository"], cwd)
  const [insideLine, shallowLine] = (status ?? "").split("\n")
  const inside = insideLine?.trim() === "true"
  if (!inside) return { ref: null, source: "none", highest: null, shallow: false, warnings: ["不在 git 仓库内"] }
  const shallow = shallowLine?.trim() === "true"
  if (shallow) warnings.push("当前为浅克隆，历史与标签可能不完整；发布基线可能不准，CI 应使用完整克隆")
  const tag = nearestStableTag(cwd)
  if (tag) {
    return { ref: tag, source: "tag", highest: highestSameLine(cwd, tag), shallow, warnings }
  }
  const upstream = upstreamMergeBase(cwd)
  if (upstream) {
    warnings.push("未找到稳定发布标签，回退上游 merge-base；该基线只保证「未发布改动」完整")
    return { ref: upstream, source: "upstream", highest: null, shallow, warnings }
  }
  warnings.push("发布基线不可用（无稳定发布标签，也无上游分支）")
  return { ref: null, source: "none", highest: null, shallow, warnings }
}

// 推送基线：显式参数 > VERIFY_DIFF_BASE > 上游 merge-base > HEAD 并告警；只给按推送判定的检查用
export function resolvePushBaseline(explicit, cwd = process.cwd()) {
  if (explicit) return { ref: explicit, source: "explicit", warning: null }
  const env = (process.env.VERIFY_DIFF_BASE ?? "").trim()
  if (env && gitOutput(["rev-parse", "--verify", "--quiet", env], cwd) !== null) {
    return { ref: env, source: "env", warning: null }
  }
  const upstream = upstreamMergeBase(cwd)
  if (upstream) return { ref: upstream, source: "upstream", warning: null }
  return { ref: "HEAD", source: "head", warning: "推送基线不可用，回退 HEAD：只检查工作区，已提交未推送的改动不在范围内" }
}

// 直接执行：打印发布基线，供脚本与人工诊断
if (process.argv[1] && process.argv[1].endsWith("version-baseline.mjs")) {
  const baseline = resolveReleaseBaseline()
  console.log(JSON.stringify(baseline, null, 2))
  for (const warning of baseline.warnings) console.error(`⚠️ ${warning}`)
  if (!baseline.ref) process.exitCode = 1
}
