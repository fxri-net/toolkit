// 文档站运行态忽略：theme write / nav init 写入站点产物时，确保 VitePress 缓存与构建产物被项目 .gitignore 覆盖
import { existsSync, readFileSync } from "node:fs"
import { isAbsolute, join, relative, resolve, sep } from "node:path"
import { writeFileAtomic } from "../write-atomic"
import { findProjectRoot } from "../scope/paths"
import { DOCS_FRAGMENT } from "../ignore/fragments"

const MARKER = DOCS_FRAGMENT.comment

export interface DocsIgnoreResult {
  file: string
  added: string[]
  skipped?: string
}

// 确保 <docs>/.vitepress/{cache,dist,.temp} 被忽略；文档目录不在项目根内时跳过并说明
export function ensureDocsIgnore(docsDir: string, cwd = process.cwd()): DocsIgnoreResult {
  const root = findProjectRoot(cwd)
  const rel = relative(root, resolve(docsDir)).split(sep).join("/")
  const file = join(root, ".gitignore")
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    return { file, added: [], skipped: `文档目录不在项目根内：${docsDir}` }
  }
  const lines = [`${rel}/.vitepress/cache`, `${rel}/.vitepress/dist`, `${rel}/.vitepress/.temp`]
  const raw = existsSync(file) ? readFileSync(file, "utf8") : ""
  const eol = raw.includes("\r\n") ? "\r\n" : "\n"
  const current = raw.replace(/\r\n/g, "\n")
  // 移除本工具旧块后重建，保证幂等且不留重复
  const kept = current.split("\n").filter((line) => line.trim() !== MARKER && !lines.includes(line.trim()))
  const body = kept.join("\n").trimEnd()
  const next = `${body ? `${body}\n\n` : ""}${MARKER}\n${lines.join("\n")}\n`
  if (next === current) return { file, added: [] }
  const existing = new Set(current.split("\n").map((line) => line.trim()))
  writeFileAtomic(file, next.replace(/\n/g, eol))
  return { file, added: lines.filter((line) => !existing.has(line)) }
}
