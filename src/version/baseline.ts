// 发布基线解析：最近可达稳定标签 > 上游 merge-base > 不可用；供版本递增工具复用
// 与 scripts/version-baseline.mjs 同口径，一致性由集成测试守护；不按 HEAD 猜批次
import { spawnSync } from "node:child_process"

// 稳定发布标签：只认 vX.Y.Z
const STABLE_TAG = /^v\d+\.\d+\.\d+$/

// git 命令输出：失败返回 null
function gitOutput(args: string[], cwd: string): string | null {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  if (result.status !== 0) return null
  return (result.stdout ?? "").replace(/\r\n/g, "\n")
}

// 发布基线：ref 为空表示不可用，调用方须显式降级
export interface ReleaseBaseline {
  ref: string | null
  source: "tag" | "upstream" | "none"
  warnings: string[]
}

// 最近可达稳定标签：按创建时间倒序取第一个稳定标签
function nearestStableTag(cwd: string): string | null {
  const refs = gitOutput(
    ["for-each-ref", "--merged=HEAD", "--sort=-creatordate", "--format=%(refname:short)", "refs/tags"],
    cwd,
  )
  return (refs ?? "").split("\n").find((tag) => STABLE_TAG.test(tag)) ?? null
}

// 上游 merge-base：没有上游返回 null
function upstreamMergeBase(cwd: string): string | null {
  const upstream = gitOutput(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], cwd)?.trim()
  if (!upstream) return null
  return gitOutput(["merge-base", "HEAD", upstream], cwd)?.trim() || null
}

// 解析发布基线：浅克隆与降级写入 warnings，绝不静默回退 HEAD
export function resolveReleaseBaseline(cwd: string = process.cwd()): ReleaseBaseline {
  const inside = gitOutput(["rev-parse", "--is-inside-work-tree"], cwd)?.trim() === "true"
  if (!inside) return { ref: null, source: "none", warnings: ["不在 git 仓库内"] }
  const warnings: string[] = []
  if (gitOutput(["rev-parse", "--is-shallow-repository"], cwd)?.trim() === "true") {
    warnings.push("当前为浅克隆，历史与标签可能不完整；发布基线可能不准")
  }
  const tag = nearestStableTag(cwd)
  if (tag) return { ref: tag, source: "tag", warnings }
  const upstream = upstreamMergeBase(cwd)
  if (upstream) {
    warnings.push("未找到稳定发布标签，回退上游 merge-base")
    return { ref: upstream, source: "upstream", warnings }
  }
  warnings.push("发布基线不可用（无稳定发布标签，也无上游分支）")
  return { ref: null, source: "none", warnings }
}
