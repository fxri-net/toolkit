// 变更集文件身份：润色必须在各自文件内完成，禁止把多个变更集合并成 consolidated-* 聚合文件
import { existsSync, readdirSync } from "node:fs"

// 聚合文件前缀：命中即视为文件身份被破坏
export const CONSOLIDATED_PREFIX = "consolidated-"

// 列出目录下的聚合变更集；目录不存在返回空
export function findConsolidatedChangesets(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.startsWith(CONSOLIDATED_PREFIX) && name.endsWith(".md"))
    .sort()
}

// 发现聚合文件即报错：变更集必须保留文件身份与任务 / 对象关联
export function assertNoConsolidatedChangesets(dir: string): void {
  const found = findConsolidatedChangesets(dir)
  if (found.length === 0) return
  throw new Error(`发现聚合变更集：${found.join("、")}；变更集润色必须在各自文件内完成，禁止合并成 ${CONSOLIDATED_PREFIX}* 文件`)
}
