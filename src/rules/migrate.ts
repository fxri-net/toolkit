// 旧规则迁移：只接管可确认属于本工具 compose 产物的文件；含用户内容一律不删不改
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { readTextFile } from "../read-text"

const ANCHOR_RE = /^>\s*规则更新时间\s+\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/

// 旧 compose 产物签名：首行锚点 + 所有二级标题都属于模块正文标题
export function isLegacyRulesContent(content: string, knownHeadings: string[]): boolean {
  const lines = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n")
  const first = lines.find((line) => line.trim() !== "")?.trim() ?? ""
  if (!ANCHOR_RE.test(first)) return false
  const known = new Set(knownHeadings)
  const headings = lines.filter((line) => line.startsWith("## ")).map((line) => line.slice(3).trim())
  return headings.length > 0 && headings.every((heading) => known.has(heading))
}

// 目录内命中旧规则的 .md 文件；.bak 与其它扩展名忽略
export function findLegacyRuleFiles(dir: string, knownHeadings: string[]): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md") && statSync(join(dir, name)).isFile())
    .map((name) => join(dir, name))
    .filter((file) => isLegacyRulesContent(readTextFile(file), knownHeadings))
}

// 接管前备份：保留原文件名与来源 Agent 子目录，恢复时路径可读
export function ruleBackupPath(file: string, backupDir: string, agent: string): string {
  return join(backupDir, agent, basename(file))
}

export function backupRuleFile(file: string, backupDir: string, agent: string): string {
  const target = ruleBackupPath(file, backupDir, agent)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(file, target)
  return target
}
