// 归档块登记的交付路径：已完成任务的影响范围随块冻结，供「历史脏改动」认领判定复用
// 只读归档文件、不依赖 git；任务区或归档目录缺失时返回空集
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { parseArchiveBlocks } from "./archive-block"
import { parseRegisteredPaths } from "./registered-paths"

// 单次命令内缓存：同一任务区的归档在一条命令执行期间不变，避免每个 active 任务重复解析
const cache = new Map<string, Set<string>>()

// 归档目录下的全部 markdown（含 {YYYYMM} 月份子目录）
function listArchiveFiles(dir: string): string[] {
  const files: string[] = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return files
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...listArchiveFiles(full))
    else if (entry.name.endsWith(".md")) files.push(full)
  }
  return files
}

// 归档登记路径集合：块正文沿用任务档「- 文件：」「- 文档触达：」写法
export function archivedRegisteredPaths(tasksDir: string): Set<string> {
  const cached = cache.get(tasksDir)
  if (cached) return cached
  const paths = new Set<string>()
  const dir = join(tasksDir, "archive")
  if (!existsSync(dir)) {
    cache.set(tasksDir, paths)
    return paths
  }
  for (const file of listArchiveFiles(dir)) {
    let content = ""
    try {
      content = readFileSync(file, "utf8")
    } catch {
      continue
    }
    for (const block of parseArchiveBlocks(content).blocks) {
      for (const path of parseRegisteredPaths(block.body)) paths.add(path)
    }
  }
  cache.set(tasksDir, paths)
  return paths
}
