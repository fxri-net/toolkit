// 实体缓存键：`<YYYYMMDD>-<任务键 sha256 前 12 位>`，汇报与验收戳共用同一形态
import { createHash } from "node:crypto"
import { compactDate } from "../date"

// 日期取任务键前缀，缺失时按当天补；哈希取任务键，保证同任务稳定、不同任务可区分
export function cacheKeyFor(taskKey: string, now = new Date()): string {
  const date = /^(\d{8})-/.exec(taskKey)?.[1] ?? compactDate(now)
  return `${date}-${createHash("sha256").update(taskKey).digest("hex").slice(0, 12)}`
}
