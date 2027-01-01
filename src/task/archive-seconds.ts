// 归档完成时间秒位：历史数据只有分钟精度，迁移时优先从「引入该块的提交时间」恢复真实秒；
// 日期与分钟对不上（补档、手改）时无法确定真实秒，按规范补 :00。
// 只在修正指令（task normalize --fix / toolkit upgrade）里全量扫描，日常命令不做额外遍历。
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join, relative, sep } from "node:path"
import {
  blockIdentity,
  completeMetaLine,
  hasCompletedSeconds,
  isRecognizableCompleted,
  normalizeCompleted,
  parseArchiveBlocks,
  renderArchiveFile,
} from "./archive-block"
import { listTaskFiles } from "./scan"
import { writeFileAtomic } from "../write-atomic"

export interface ArchivePrecisionScan {
  // 含分钟精度块的归档文件（绝对路径）
  files: string[]
  blocks: number
}

// 归档目录下全部 markdown 文件（绝对路径）
function archiveFiles(taskDir: string): string[] {
  const dir = join(taskDir, "archive")
  return existsSync(dir) ? listTaskFiles(dir) : []
}

// 读取某提交下的文件内容；文件在该提交不存在时返回空串
function showAt(cwd: string, rev: string, rel: string): string {
  try {
    return execFileSync("git", ["show", `${rev}:${rel}`], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  } catch {
    return ""
  }
}

// 块身份键（标题 + 计划标识）→ 首次出现的提交时间（YYYY-MM-DD HH:mm:ss）；非 git 仓库或取不到时返回空表
export function collectBlockIntroducedAt(taskDir: string, cwd = process.cwd()): Map<string, string> {
  const introduced = new Map<string, string>()
  for (const file of archiveFiles(taskDir)) {
    const rel = relative(cwd, file).split(sep).join("/")
    let log: string
    try {
      log = execFileSync(
        "git",
        ["log", "--reverse", "--format=%H|%cd", "--date=format:%Y-%m-%d %H:%M:%S", "--", rel],
        { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      )
    } catch {
      continue
    }
    const commits = log
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [hash, when] = line.split("|")
        return { hash: hash ?? "", when: when ?? "" }
      })
      .filter((commit) => commit.hash && commit.when)
    let seen = new Set<string>()
    for (const commit of commits) {
      const identities = new Set(parseArchiveBlocks(showAt(cwd, commit.hash, rel)).blocks.map((block) => blockIdentity(block)))
      for (const identity of identities) {
        if (!seen.has(identity) && !introduced.has(identity)) introduced.set(identity, commit.when)
      }
      seen = identities
    }
  }
  return introduced
}

// 记录与引入提交同日期同分钟时采信提交的真实秒；否则无法确定，返回补 :00 的归一值
export function resolveCompletedSeconds(completed: string, introducedAt?: string): string {
  const normalized = normalizeCompleted(completed)
  if (!introducedAt) return normalized
  const minute = normalized.slice(0, 16)
  if (introducedAt.slice(0, 16) !== minute) return normalized
  return `${normalized.slice(0, 16)}:${introducedAt.slice(17, 19)}`
}

// 检测：统计仍为分钟精度（或未补位）且可识别的归档块
export function scanArchivePrecision(taskDir: string): ArchivePrecisionScan {
  const files: string[] = []
  let blocks = 0
  for (const file of archiveFiles(taskDir)) {
    const parsed = parseArchiveBlocks(readFileSync(file, "utf8"))
    const count = parsed.blocks.filter((block) => isRecognizableCompleted(block.completed) && !hasCompletedSeconds(block.completed)).length
    if (count === 0) continue
    files.push(file)
    blocks += count
  }
  return { files, blocks }
}

// 修复：按真实秒（可查时）或 :00 补齐完成时间并重写受影响的归档文件，同时按秒重排
export function fixArchiveCompletedPrecision(taskDir: string, cwd = process.cwd()): { files: number; blocks: number } {
  const introduced = collectBlockIntroducedAt(taskDir, cwd)
  let fixedFiles = 0
  let fixedBlocks = 0
  for (const file of archiveFiles(taskDir)) {
    const content = readFileSync(file, "utf8")
    const { header, blocks } = parseArchiveBlocks(content)
    let touched = 0
    for (const block of blocks) {
      if (!isRecognizableCompleted(block.completed) || hasCompletedSeconds(block.completed)) continue
      block.completed = resolveCompletedSeconds(block.completed, introduced.get(blockIdentity(block)))
      block.metaLine = completeMetaLine(block.title, block.completed, block.metaLine)
      touched++
    }
    if (touched === 0) continue
    const eol = content.includes("\r\n") ? "\r\n" : "\n"
    writeFileAtomic(file, renderArchiveFile(header, blocks, eol))
    fixedFiles++
    fixedBlocks += touched
  }
  return { files: fixedFiles, blocks: fixedBlocks }
}
