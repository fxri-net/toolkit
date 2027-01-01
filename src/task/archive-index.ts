// 归档块身份索引：把「标题」升级为「标题 + 计划标识」作为任务身份。
// 同名不同计划是不同任务，允许在同一归档文件共存；同名且同身份（或任一方缺计划标识无法确认）才拦截，防止跨轮覆盖。
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { blockIdentity, blockPlanHash, normalizePlanHash, parseArchiveBlocks, renderBlock } from "./archive-block"
import type { ArchiveBlockInfo } from "./archive-block"
import { listTaskFiles } from "./scan"

export { blockIdentity, blockPlanHash, normalizePlanHash }

// 归档块引用：所在文件、标题、归一后的计划标识与解析结果
export interface ArchivedBlockRef {
  file: string
  title: string
  planHash: string
  block: ArchiveBlockInfo
}

// 扫描归档目录，按标题建立索引（跨年月的同名块全部收在同一条目下，供同名冲突判定）
export function indexArchivedBlocks(archiveDir: string): Map<string, ArchivedBlockRef[]> {
  const index = new Map<string, ArchivedBlockRef[]>()
  if (!existsSync(archiveDir)) return index
  for (const file of listTaskFiles(archiveDir)) {
    const content = readFileSync(file, "utf8")
    for (const block of parseArchiveBlocks(content).blocks) {
      const ref: ArchivedBlockRef = { file, title: block.title, planHash: blockPlanHash(block), block }
      const list = index.get(block.title)
      if (list) list.push(ref)
      else index.set(block.title, [ref])
    }
  }
  return index
}

// 归档身份冲突判定：返回 null 表示可写。同名不同计划属不同任务，允许共存；
// 同身份（同一计划或双方同缺计划标识且内容一致）只允许同文件幂等替换；同身份跨文件、身份不明同名均拒绝
export function archiveIdentityConflict(
  incoming: ArchiveBlockInfo,
  targetFile: string,
  existingRefs: readonly ArchivedBlockRef[],
): string | null {
  const incomingPlan = blockPlanHash(incoming)
  const target = resolve(targetFile)
  for (const ref of existingRefs) {
    // 同名不同计划：身份不同，作为独立块共存，不覆盖
    if (ref.planHash && incomingPlan && ref.planHash !== incomingPlan) continue
    // 双方都缺计划标识：仅接受渲染内容完全一致的幂等重归档
    if (!ref.planHash && !incomingPlan) {
      if (resolve(ref.file) === target && renderBlock(ref.block) === renderBlock(incoming)) continue
      return `归档块身份不明：${incoming.title} 已存在于 ${ref.file}（计划标识 无），本次归档同样缺计划标识；请给任务档补 > 计划： 或改任务标题后重归档`
    }
    // 一方缺计划标识：无法确认是否同一任务，拒绝覆盖
    if (!ref.planHash || !incomingPlan) {
      const left = ref.planHash || "无"
      const right = incomingPlan || "无"
      return `归档块身份不明：${incoming.title} 已存在于 ${ref.file}（计划标识 ${left}），本次归档计划标识 ${right}；请补齐 > 计划： 或改任务标题后重归档`
    }
    // 同一计划即同一任务：只允许在同一归档文件内幂等替换
    if (resolve(ref.file) !== target) {
      return `归档块跨文件同名：${incoming.title}（计划 ${incomingPlan}）已在 ${ref.file}，与本次目标 ${targetFile} 不是同一文件；请核对完成时间或改任务标题后重归档`
    }
  }
  return null
}
