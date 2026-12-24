// 表格归一单测：单行改写的各边界（填充、缩进、对齐标记、转义竖线、非表格行）、代码块豁免、
// 行尾符保留、1 基行号、填充态检出、文件递归收集
import { describe, it, expect, afterAll } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { compactMarkdown, compactTableLine, filledTableLines, listMarkdownFiles, sortVolumeSections, volumeOrderIssues } from "../../charter/compact"
import { tempDir } from "../helpers"

// 各用例独立建临时目录，结束后统一清理
const dirs: string[] = []
function makeDir(prefix: string): string {
  const dir = tempDir(prefix)
  dirs.push(dir)
  return dir
}

// 在临时目录内写一份相对路径文件（自动建父目录）
function writeFile(root: string, rel: string, content: string): string {
  const file = join(root, rel)
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, content, "utf8")
  return file
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe("compactTableLine 单行归一", () => {
  it("列对齐填充收敛为单空格，分隔行对齐标记保留", () => {
    expect(compactTableLine("| 规则    | 当前语义     |")).toBe("| 规则 | 当前语义 |")
    expect(compactTableLine("| :--- | ---:   |")).toBe("| :--- | ---: |")
  })

  it("分隔行横线按列宽填充一并归为 `---`，对齐标记保留", () => {
    expect(compactTableLine("| ---- | ------------------------------------------------ |")).toBe("| --- | --- |")
    expect(compactTableLine("| :-------- | --------: |")).toBe("| :--- | ---: |")
    expect(compactTableLine("  | :----: | ---- |")).toBe("  | :---: | --- |")
  })

  it("已是紧凑形态时结果不变（写入侧的稳定不动点）", () => {
    expect(compactTableLine("| a | b | c |")).toBe("| a | b | c |")
    expect(compactTableLine("| --- | --- |")).toBe("| --- | --- |")
  })

  it("保留行首缩进前缀", () => {
    expect(compactTableLine("  | a   | b |")).toBe("  | a | b |")
  })

  it("单元格内的转义竖线不参与切分", () => {
    expect(compactTableLine("| a \\| b    | c |")).toBe("| a \\| b | c |")
  })

  it("空单元格保留（相邻竖线间的空白收敛为单空格）", () => {
    expect(compactTableLine("| a |     | c |")).toBe("| a |  | c |")
  })

  it("非表格行原样返回", () => {
    expect(compactTableLine("# 标题")).toBe("# 标题")
    expect(compactTableLine("正文含 | 竖线但非表格行")).toBe("正文含 | 竖线但非表格行")
    expect(compactTableLine("")).toBe("")
  })
})

describe("compactMarkdown 单文件归一", () => {
  it("只改表格行，其余行不动，changedLines 为 1 基行号", () => {
    const src = ["# 标题", "", "| a   | b |", "正文", "| c   | d |"].join("\n")
    const { content, changedLines } = compactMarkdown(src)
    expect(content).toBe(["# 标题", "", "| a | b |", "正文", "| c | d |"].join("\n"))
    expect(changedLines).toEqual([3, 5])
  })

  it("fenced code block 内的表格样例原样保留", () => {
    const src = ["| a   | b |", "```", "| c   | d |", "```", "| e   | f |"].join("\n")
    const { content, changedLines } = compactMarkdown(src)
    expect(content).toBe(["| a | b |", "```", "| c   | d |", "```", "| e | f |"].join("\n"))
    expect(changedLines).toEqual([1, 5])
  })

  it("波浪号围栏（~~~）同样豁免，且异类字符不闭合当前围栏", () => {
    const src = ["```", "| a   | b |", "~~~", "| c   | d |", "```", "| e   | f |"].join("\n")
    const { content, changedLines } = compactMarkdown(src)
    // 第 3 行的 ~~~ 与起始的 ``` 不同类，不闭合，故 2 / 4 两行表格仍在块内
    expect(content).toBe(["```", "| a   | b |", "~~~", "| c   | d |", "```", "| e | f |"].join("\n"))
    expect(changedLines).toEqual([6])
  })

  it("闭合围栏不短于起始串：4 反引号块内的 3 反引号行不闭合", () => {
    const src = ["````", "| a   | b |", "```", "| c   | d |", "````"].join("\n")
    const { content, changedLines } = compactMarkdown(src)
    expect(content).toBe(src)
    expect(changedLines).toEqual([])
  })

  it("保留原行尾符（CRLF 输入输出仍为 CRLF）", () => {
    const src = "| a   | b |\r\n| c | d |"
    const { content, changedLines } = compactMarkdown(src)
    expect(content).toBe("| a | b |\r\n| c | d |")
    expect(content.includes("\r\n")).toBe(true)
    expect(changedLines).toEqual([1])
  })

  it("已是紧凑形态时不产生改动", () => {
    const src = "| a | b |\n| --- | --- |"
    const { content, changedLines } = compactMarkdown(src)
    expect(content).toBe(src)
    expect(changedLines).toEqual([])
  })
})

describe("filledTableLines 填充态检出", () => {
  it("命中填充行号，紧凑行与代码块内行不报", () => {
    const src = ["| a | b |", "| c   | d |", "```", "| e   | f |", "```", "| g  | h |"].join("\n")
    expect(filledTableLines(src)).toEqual([2, 6])
  })

  it("全紧凑内容无命中", () => {
    expect(filledTableLines("| a | b |\n正文")).toEqual([])
  })

  it("分隔行横线偏离紧凑形态时命中", () => {
    expect(filledTableLines("| a | b |\n| ---- | -------- |")).toEqual([2])
    expect(filledTableLines("| a | b |\n| --- | --- |")).toEqual([])
  })
})

describe("分册条文顺序", () => {
  it("乱序分册按 ID 数值升序重排，保留前言与代码块并返回移动标题行号", () => {
    const src = ["# 通用规范", "", "> 归属：common", "", "## C-3. 丙", "", "丙正文", "", "## C-1. 甲", "", "甲正文", "", "```md", "## C-9. 示例", "```", "", "## C-2. 乙", "", "乙正文", ""].join("\n")
    expect(volumeOrderIssues(src).length).toBeGreaterThan(0)
    const sorted = sortVolumeSections(src)
    expect(sorted.content).toBe(["# 通用规范", "", "> 归属：common", "", "## C-1. 甲", "", "甲正文", "", "```md", "## C-9. 示例", "```", "", "## C-2. 乙", "", "乙正文", "", "## C-3. 丙", "", "丙正文", ""].join("\n"))
    expect(sorted.moved).toEqual([5, 9, 17])
    expect(volumeOrderIssues(sorted.content)).toEqual([])
    expect(sortVolumeSections(sorted.content)).toEqual({ content: sorted.content, moved: [] })
  })
})

describe("listMarkdownFiles 递归收集", () => {
  it("收集全部层级 .md 并排序，非 md 文件不计入", () => {
    const root = makeDir("fxts-tk-fmt-list-")
    writeFile(root, "conventions/index.md", "# idx")
    writeFile(root, "conventions/history.md", "# hist")
    writeFile(root, "active/202610/task.md", "# task")
    writeFile(root, "archive/202609/20260915.md", "# archive")
    writeFile(root, "notes.txt", "x")

    const got = listMarkdownFiles(root).map((f) => relative(root, f).replace(/\\/g, "/"))
    expect(got).toEqual([
      "active/202610/task.md",
      "archive/202609/20260915.md",
      "conventions/history.md",
      "conventions/index.md",
    ])
  })
})
