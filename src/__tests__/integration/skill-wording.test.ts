// 技能文案可读性：锁住已知的斜杠压缩条件坏形态，防止面向 AI 的正文再退回缩写链
import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const root = process.cwd()

// 只锁已确认会误导读者的压缩写法；正常的二选一（如「发布或推送」）不在检查面内
const BAD_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /发布\s*\/\s*推送且/, label: "「发布 / 推送且」把两个条件压成斜杠链" },
  { pattern: /且版本\s*\/\s*远端/, label: "「且版本 / 远端」把两个条件压成斜杠链" },
  { pattern: /版本\s*\/\s*远端/, label: "「版本 / 远端」把两个对象压成斜杠链" },
  { pattern: /多远端[、,，]\s*多版本/, label: "「多远端、多版本」把多种情形压成并列缩写" },
]

// 递归收集技能目录下的 Markdown：SKILL.md 与 references 都在检查面内
function collectMarkdown(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) collectMarkdown(rel, found)
    else if (entry.name.endsWith(".md")) found.push(rel)
  }
  return found
}

describe("技能文案可读性：压缩条件护栏", () => {
  it("skills 下的 Markdown 不含已知的斜杠压缩条件坏形态", () => {
    const hits: string[] = []
    for (const file of collectMarkdown("skills")) {
      const text = readFileSync(join(root, file), "utf8").replace(/\r\n/g, "\n")
      for (const { pattern, label } of BAD_PATTERNS) {
        for (const matched of text.matchAll(new RegExp(pattern.source, "g"))) {
          // 行号用于定位；命中即列出文件、坏形态与原文
          const line = text.slice(0, matched.index ?? 0).split("\n").length
          hits.push(`${file} L${line}：${label}（${matched[0] as string}）`)
        }
      }
    }
    expect(hits).toEqual([])
  })
})
