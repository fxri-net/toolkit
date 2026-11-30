// 文档叙事口径守卫：面向使用者的页面不得出现「本仓纪律 / 强制」类表述，对应 C-58 的机检部分。
// 技术参考页（CLI / 配置 / API / 变更日志 / 规则模板 / 使用统计）以命令与规则正文为主体，不在扫描范围。
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const DOCS_DIR = join(process.cwd(), "docs")
// 参考页与模板页前缀：按目录/文件名排除，新增叙事页会被自动纳入扫描
const REFERENCE_PREFIXES = ["cli/", "config", "api", "changelog/", "rules/", "usage/"]
// 禁忌词：本仓开发纪律被写成使用者义务时的典型措辞
// 定位：回归护栏，不承担覆盖面——换同义词即可绕过；主判据是下面的入口页委托路径与结构判据
const FORBIDDEN = ["核心纪律", "强制约束", "你必须", "建议开启"]
// 入口叙事页：读者最可能先读的三页，须给出「对 AI 说什么」的委托路径
const ENTRY_PAGES = ["index.md", "getting-started.md", "handbook.md"]
// 委托路径标记：出现任一即说明该页给了可执行的委托语
const DELEGATION_MARKS = ["对 AI 说", "你该说", "让 AI"]

/**
 * 递归收集参与叙事口径检查的页面。
 * @param dir 起始目录
 * @return 页面绝对路径列表
 */
function narrativeFiles(dir = DOCS_DIR): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      out.push(...narrativeFiles(path))
      continue
    }
    if (!name.endsWith(".md") || name === "404.md") continue
    const rel = relative(DOCS_DIR, path).replace(/\\/g, "/")
    if (REFERENCE_PREFIXES.some((prefix) => rel.startsWith(prefix))) continue
    out.push(path)
  }
  return out
}

/**
 * 在给定文本中查找命中的禁忌词。
 * @param text 页面正文
 * @return 命中的禁忌词列表
 */
function scan(text: string): string[] {
  return FORBIDDEN.filter((word) => text.includes(word))
}

/**
 * 在给定文本中查找委托语标记。
 * @param text 页面正文
 * @return 命中的委托语标记列表
 */
function delegationMarks(text: string): string[] {
  return DELEGATION_MARKS.filter((mark) => text.includes(mark))
}

describe("文档叙事口径", () => {
  it("面向使用者的页面不含本仓纪律类表述", () => {
    const offenders: string[] = []
    for (const file of narrativeFiles()) {
      const rel = relative(process.cwd(), file).replace(/\\/g, "/")
      for (const word of scan(readFileSync(file, "utf8"))) offenders.push(`${rel}: ${word}`)
    }
    expect(offenders).toEqual([])
  })

  it("扫描函数能识别禁忌词（词表失效时本用例先红）", () => {
    expect(scan("这里把归档顺序写成核心纪律，并且你必须遵守；另建议开启统计")).toEqual([
      "核心纪律",
      "你必须",
      "建议开启",
    ])
  })

  it("入口叙事页给出对 AI 说什么的委托路径", () => {
    const offenders = ENTRY_PAGES.filter((rel) => delegationMarks(readFileSync(join(DOCS_DIR, rel), "utf8")).length === 0)
    expect(offenders).toEqual([])
  })

  it("委托语扫描能识别标记（标记失效时本用例先红）", () => {
    expect(delegationMarks("不需要懂命令，直接对 AI 说：把方案落盘")).toEqual(["对 AI 说"])
    expect(delegationMarks("只列能力清单，没有告诉读者下一句该说什么")).toEqual([])
  })
})
