// 标题与索引文案校验：判据取原文比对，覆盖 title/H1 与目录表两条主线
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { checkDocsTitles } from "../../docs/titles"
import { tempDir } from "../helpers"

let root: string
let docs: string

beforeEach(() => {
  root = tempDir("fxts-tk-docs-titles-")
  docs = join(root, "docs")
  mkdirSync(docs, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

// 在文档目录内写文件：自动建父目录
function write(rel: string, content: string): void {
  const file = join(docs, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, "utf8")
}

// 页面内容：frontmatter title 与 H1 均可缺省，extra 为额外 frontmatter 行
function page(title: string | null, h1: string | null, extra: string[] = []): string {
  return [
    ...(title === null ? [] : ["---", `title: ${title}`, ...extra, "---", ""]),
    ...(h1 === null ? [] : [`# ${h1}`, ""]),
  ].join("\n")
}

// 目录表：首列为链接，第二列为说明
function table(rows: [string, string][]): string {
  return ["| 文档 | 说明 |", "| --- | --- |", ...rows.map(([label, href]) => `| [${label}](${href}) | 示例 |`), ""].join("\n")
}

// 取问题 id 集合
function ids(result: ReturnType<typeof checkDocsTitles>): string[] {
  return result.problems.map((problem) => problem.id)
}

describe("docs titles：页面标题", () => {
  it("title 与一级标题一致时不报问题", () => {
    write("a.md", page("甲页", "甲页"))
    const result = checkDocsTitles(docs)
    expect(result.problems).toEqual([])
    expect(result.ok).toBe(true)
  })

  it("title 与一级标题不一致时报 h1-mismatch", () => {
    write("a.md", page("甲页", "乙页"))
    expect(ids(checkDocsTitles(docs))).toContain("title/h1-mismatch")
  })

  it("声明 title 但缺一级标题时报 h1-missing；layout: home 豁免", () => {
    write("no-h1.md", page("首页", null))
    write("home.md", page("首页", null, ["layout: home"]))
    const result = checkDocsTitles(docs)
    expect(result.problems.filter((problem) => problem.id === "title/h1-missing").map((problem) => problem.file)).toEqual([
      expect.stringContaining("no-h1.md"),
    ])
  })
})

describe("docs titles：目录表", () => {
  it("链接文案与目标页标题不一致时报 index-label", () => {
    write("a.md", page("甲页", "甲页"))
    write("b.md", page("乙页", "乙页"))
    write("index.md", ["# 索引", "", "## 文档索引", "", table([["甲", "./a.md"], ["乙页", "./b.md"]]), "## 其他", ""].join("\n"))
    const result = checkDocsTitles(docs)
    expect(ids(result)).toContain("title/index-label")
    const message = result.problems.find((problem) => problem.id === "title/index-label")?.message ?? ""
    expect(message).toContain("甲")
    expect(message).toContain("第 7 行")
    expect(message).toContain("文案改为「甲页」")
  })

  it("链接目标不存在时报 index-target", () => {
    write("a.md", page("甲页", "甲页"))
    write("index.md", ["# 索引", "", "## 文档索引", "", table([["甲页", "./a.md"], ["缺页", "./missing.md"]]), "## 其他", ""].join("\n"))
    expect(ids(checkDocsTitles(docs))).toContain("title/index-target")
  })

  it("不足两行的表不视为目录表", () => {
    write("a.md", page("甲页", "甲页"))
    write("index.md", ["# 索引", "", "## 文档索引", "", table([["甲", "./a.md"]]), "## 其他", ""].join("\n"))
    expect(checkDocsTitles(docs).problems).toEqual([])
  })

  it("extraFiles 可把文档目录之外的文件纳入扫描", () => {
    write("a.md", page("甲页", "甲页"))
    const readme = join(root, "README.md")
    writeFileSync(readme, ["# 项目", "", "## 文档索引", "", table([["甲", "./docs/a.md"], ["乙页", "./docs/a.md"]]), "## 其他", ""].join("\n"), "utf8")
    const result = checkDocsTitles(docs, { config: { extraFiles: [readme], exclude: [] } })
    expect(ids(result)).toContain("title/index-label")
  })

  it("exclude 支持整文件与文件#小节两种豁免", () => {
    write("a.md", page("甲页", "甲页"))
    write("b.md", page("乙页", "乙页"))
    const content = ["# 索引", "", "## 文档索引", "", table([["甲", "./a.md"], ["乙", "./b.md"]]), "## 其他", ""].join("\n")
    write("by-file.md", content)
    write("by-section.md", content)
    const result = checkDocsTitles(docs, { config: { extraFiles: [], exclude: ["by-file.md", "by-section.md#文档索引"] } })
    expect(result.problems).toEqual([])
  })

  it("规则可降级为 warn：保留提示但不阻断", () => {
    write("a.md", page("甲页", "甲页"))
    write("b.md", page("乙页", "乙页"))
    write("index.md", ["# 索引", "", "## 文档索引", "", table([["甲页", "./a.md"], ["乙", "./b.md"]]), "## 其他", ""].join("\n"))
    const result = checkDocsTitles(docs, { rules: { "title/index-label": "warn" } })
    expect(result.ok).toBe(true)
    expect(result.problems.every((problem) => problem.level === "warn")).toBe(true)
    expect(result.problems).toHaveLength(1)
  })
})

// 首页特性卡片：块状 features 的每项是否带 link / linkText，链接目标是否存在
describe("docs titles：首页特性卡片", () => {
  function feature(link: string | null, linkText: string | null): string[] {
    return [
      "  - icon: ✅",
      "    title: 甲",
      "    details: 乙",
      ...(link === null ? [] : [`    link: ${link}`]),
      ...(linkText === null ? [] : [`    linkText: ${linkText}`]),
    ]
  }

  function home(...items: string[][]): string {
    return ["---", "layout: home", "title: 首页", "features:", ...items.flat(), "---", "", "# 首页", ""].join("\n")
  }

  it("卡片带 link 与 linkText 且目标页存在时通过", () => {
    write("target.md", page("目标页", "目标页"))
    write("index.md", home(feature("./target", "查看目标")))
    expect(checkDocsTitles(docs).problems).toEqual([])
  })

  it("缺 link、缺 linkText、目标页不存在分别报 home/feature-link", () => {
    write("target.md", page("目标页", "目标页"))
    write("index.md", home(feature(null, "查看目标"), feature("./missing", "查看缺失"), feature("./target", null)))
    const result = checkDocsTitles(docs)
    expect(result.problems).toHaveLength(3)
    expect(result.problems.every((problem) => problem.id === "home/feature-link")).toBe(true)
    expect(result.ok).toBe(false)
  })

  it("features 的空行与注释跳过，绝对路径与目录 index（尾斜杠）均可解析", () => {
    write("target.md", page("目标页", "目标页"))
    write("dir/index.md", page("目录页", "目录页"))
    write("index.md", [
      "---",
      "layout: home",
      "title: 首页",
      "features:",
      "  # 注释行",
      "",
      ...feature("/target", "查看目标"),
      ...feature("./dir/", "查看目录"),
      "---",
      "",
      "# 首页",
      "",
    ].join("\n"))
    expect(checkDocsTitles(docs).problems).toEqual([])
  })

  it("目录页链接缺尾斜杠时报 home/feature-link（VitePress 会补 .html）", () => {
    write("dir/index.md", page("目录页", "目录页"))
    write("index.md", home(feature("./dir", "查看目录")))
    const result = checkDocsTitles(docs)
    expect(ids(result)).toContain("home/feature-link")
    expect(result.problems.find((problem) => problem.id === "home/feature-link")?.message).toContain("须以 / 结尾")
  })

  it("外链跳过站内页面解析", () => {
    write("index.md", home(feature("https://example.com/doc", "外部文档")))
    expect(checkDocsTitles(docs).problems).toEqual([])
  })

  it("带锚点的链接只校验页面，锚点不参与", () => {
    write("target.md", page("目标页", "目标页"))
    write("index.md", home(feature("./target#任意小节", "查看目标")))
    expect(checkDocsTitles(docs).problems).toEqual([])
  })

  it("无 features 段或空数组不报", () => {
    write("index.md", ["---", "title: 首页", "---", "", "# 首页", ""].join("\n"))
    write("empty.md", ["---", "title: 首页", "features: []", "---", "", "# 首页", ""].join("\n"))
    expect(checkDocsTitles(docs).problems).toEqual([])
  })

  it("内联非空 features 结构无法识别时报错", () => {
    write("target.md", page("目标页", "目标页"))
    write("index.md", ["---", "title: 首页", 'features: [{ icon: "✅", title: "甲", link: "./target", linkText: "查看" }]', "---", "", "# 首页", ""].join("\n"))
    const message = checkDocsTitles(docs).problems.find((problem) => problem.id === "home/feature-link")?.message ?? ""
    expect(message).toContain("结构无法识别")
  })

  it("规则可降级为 warn：保留提示但不阻断", () => {
    write("index.md", home(feature(null, null)))
    const result = checkDocsTitles(docs, { rules: { "home/feature-link": "warn" } })
    expect(result.ok).toBe(true)
    expect(result.problems.every((problem) => problem.id === "home/feature-link" && problem.level === "warn")).toBe(true)
    expect(result.problems).toHaveLength(2)
  })
})

// 首页 hero 按钮：actions 的每项是否带 link，站内链接是否指向存在的页面
describe("docs titles：首页 hero 按钮", () => {
  function action(link: string | null): string[] {
    return ["    - theme: brand", "      text: 查看", ...(link === null ? [] : [`      link: ${link}`])]
  }

  function homeHero(...items: string[][]): string {
    return ["---", "layout: home", "title: 首页", "hero:", "  name: 首页", "  actions:", ...items.flat(), "---", "", "# 首页", ""].join("\n")
  }

  it("按钮 link 指向存在的页面时通过", () => {
    write("target.md", page("目标页", "目标页"))
    write("dir/index.md", page("目录页", "目录页"))
    write("index.md", homeHero(action("./target"), action("./dir/")))
    expect(checkDocsTitles(docs).problems).toEqual([])
  })

  it("缺 link、目录页缺尾斜杠、目标页不存在分别报 home/hero-link", () => {
    write("dir/index.md", page("目录页", "目录页"))
    write("index.md", homeHero(action(null), action("./dir"), action("./missing")))
    const result = checkDocsTitles(docs)
    expect(ids(result)).toEqual(["home/hero-link", "home/hero-link", "home/hero-link"])
    expect(result.problems[1]?.message).toContain("须以 / 结尾")
  })

  it("外链跳过站内页面解析", () => {
    write("index.md", homeHero(action("https://example.com/doc")))
    expect(checkDocsTitles(docs).problems).toEqual([])
  })
})
