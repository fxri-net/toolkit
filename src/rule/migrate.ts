// 旧规则迁移：只接管可确认属于本工具 compose 产物的文件；含用户内容一律不删不改
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { readTextFile } from "../read-text"
import { loadRuleModules } from "./index"

const ANCHOR_RE = /^>\s*规则更新时间\s+\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/

// 旧 compose 产物签名：首行锚点 + 各二级标题段与已知模块正文逐段一致（含标题与正文），
// 用户追加或改写任意章节都会失配，避免被当成纯旧规则接管
export function isLegacyRulesContent(content: string, knownHeadings: string[]): boolean {
  const lines = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n")
  const firstIndex = lines.findIndex((line) => line.trim() !== "")
  if (firstIndex === -1 || !ANCHOR_RE.test(lines[firstIndex]?.trim() ?? "")) return false
  const sections: Array<{ heading: string; lines: string[] }> = []
  let current: { heading: string; lines: string[] } | null = null
  for (let i = firstIndex + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? ""
    if (line.startsWith("## ")) {
      current = { heading: line.slice(3).trim(), lines: [] }
      sections.push(current)
      continue
    }
    if (!current) {
      if (line.trim() !== "") return false
      continue
    }
    current.lines.push(line)
  }
  if (sections.length === 0) return false
  const known = new Set(knownHeadings)
  const bodies = new Map(loadRuleModules().map((mod) => {
    const heading = /^## (.+)$/m.exec(mod.body)?.[1]?.trim() ?? ""
    return [heading, mod.body.replace(/\r\n?/g, "\n").trim()] as const
  }))
  const seen = new Set<string>()
  for (const section of sections) {
    if (!known.has(section.heading) || seen.has(section.heading)) return false
    seen.add(section.heading)
    const normalized = `## ${section.heading}\n${section.lines.join("\n")}`.trim()
    if (bodies.get(section.heading) !== normalized) return false
  }
  return true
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
