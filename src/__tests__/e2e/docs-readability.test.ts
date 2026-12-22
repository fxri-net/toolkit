import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tempDir } from "../helpers"

// 被测脚本按 process.cwd() 定位任务区，测试用临时目录充当仓库根并以子进程实跑，验证真实退出码与输出
const script = join(process.cwd(), "scripts", "check-docs-readability.mjs")
const fixtures: string[] = []

function createFixture(files: Record<string, string>): string {
  const root = tempDir("fxts-tk-readability-")
  fixtures.push(root)
  mkdirSync(join(root, "docs"), { recursive: true })
  mkdirSync(join(root, "skills"), { recursive: true })
  // --write-baseline 会写 scripts/ 下的基线文件，夹具预先建目录
  mkdirSync(join(root, "scripts"), { recursive: true })
  for (const [rel, content] of Object.entries(files)) {
    const target = join(root, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content, "utf8")
  }
  return root
}

function run(root: string) {
  return spawnSync(process.execPath, [script], { cwd: root, encoding: "utf8" })
}

afterEach(() => {
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("文档可读性检查：渲染段与逻辑句", () => {
  it("段落 300 字符放行、301 字符阻断", () => {
    const fit = createFixture({ "docs/fit.md": `${"a".repeat(300)}\n` })
    expect(run(fit).status).toBe(0)
    const over = createFixture({ "docs/over.md": `${"a".repeat(301)}\n` })
    const result = run(over)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("段落 301 字符（上限 300）")
  })

  it("一段跨两个源码行即阻断（要求一段一行）", () => {
    const root = createFixture({ "docs/wrap.md": "第一行。\n第二行。\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("同一段占 2 个源码行")
  })

  it("逻辑句 3 个全角分号即阻断，跨行软换行同样合并计句", () => {
    const single = createFixture({ "docs/semicolon.md": "开头；一；二；三。\n" })
    const singleResult = run(single)
    expect(singleResult.status).toBe(1)
    expect(singleResult.stderr).toContain("第 1 句分号 3（上限 2）")
    const wrapped = createFixture({ "docs/wrapped.md": "开头；一；\n二；三。\n" })
    expect(run(wrapped).status).toBe(1)
  })

  it("标题、代码块与徽章不参与正文段落计长", () => {
    const badge = `[![CI](https://example.com/${"a".repeat(160)}.svg)](https://example.com/ci)`
    const root = createFixture({
      "docs/skip.md": `# ${"标".repeat(200)}\n\n\`\`\`\n${"码".repeat(200)}\n\`\`\`\n\n${badge}\n`,
    })
    expect(run(root).status).toBe(0)
  })

  it("script 与 style 块内多行代码不参与段落判定，正文软换行仍阻断", () => {
    const root = createFixture({
      "docs/script-block.md": [
        "<script setup>",
        "import A from '../a.vue'",
        "import B from '../b.vue'",
        "</script>",
        "",
        "<style>",
        ".a {",
        "  color: red;",
        "}",
        "</style>",
        "",
        "正文一行。",
        "",
      ].join("\n"),
    })
    expect(run(root).status).toBe(0)
    const wrapped = createFixture({ "docs/wrap.md": "第一行。\n第二行。\n" })
    expect(run(wrapped).status).toBe(1)
  })
})

describe("文档可读性检查：表格单元格", () => {
  it("表格数据单元格 120 字符放行、121 字符阻断", () => {
    const fit = createFixture({ "docs/table.md": `| 列 |\n| --- |\n| ${"a".repeat(120)} |\n` })
    expect(run(fit).status).toBe(0)
    const over = createFixture({ "docs/table.md": `| 列 |\n| --- |\n| ${"a".repeat(121)} |\n` })
    const result = run(over)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("第 1 列单元格 121 字符（上限 120）")
  })

  it("表头与分隔行不计单元格长度", () => {
    const root = createFixture({ "docs/header.md": `| ${"表".repeat(200)} |\n| --- |\n| 短值 |\n` })
    expect(run(root).status).toBe(0)
  })

  it("代码块内的表格不参与单元格检查", () => {
    const root = createFixture({
      "docs/code-table.md": `\`\`\`\n| ${"a".repeat(200)} |\n| --- |\n| ${"b".repeat(200)} |\n\`\`\`\n`,
    })
    expect(run(root).status).toBe(0)
  })

  it("生成页 docs/changelog.md 豁免单元格检查", () => {
    const root = createFixture({ "docs/changelog.md": `| 列 |\n| --- |\n| ${"a".repeat(200)} |\n` })
    expect(run(root).status).toBe(0)
  })
})

describe("文档可读性检查：基线语义", () => {
  it("无基线文件时违规即阻断", () => {
    const root = createFixture({ "docs/long.md": `${"a".repeat(310)}\n` })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("段落 310 字符（上限 300）")
  })

  it("基线按文件允许条数放行时退出 0", () => {
    const root = createFixture({
      "docs/long.md": `${"a".repeat(310)}\n`,
      "scripts/docs-readability-baseline.json": `${JSON.stringify({ "docs/long.md": 1 }, null, 2)}\n`,
    })
    expect(run(root).status).toBe(0)
  })

  it("--write-baseline 按实测重写基线后即通过", () => {
    const content = `${"a".repeat(310)}\n`
    const root = createFixture({ "docs/long.md": content })
    expect(run(root).status).toBe(1)
    const written = spawnSync(process.execPath, [script, "--write-baseline"], { cwd: root, encoding: "utf8" })
    expect(written.status).toBe(0)
    expect(run(root).status).toBe(0)
  })
})

describe("文档可读性检查：页面体量只按字符", () => {
  it("行数不设限：200 段短文放行", () => {
    const body = Array.from({ length: 200 }, () => "短段").join("\n\n")
    const root = createFixture({ "docs/many.md": `${body}\n` })
    expect(run(root).status).toBe(0)
  })

  it("正文字符超过 12000 即阻断（代码块不计）", () => {
    const body = Array.from({ length: 120 }, () => "a".repeat(110)).join("\n\n")
    const root = createFixture({ "docs/heavy.md": `${body}\n` })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("字符（上限 12000）")
  })

  it("代码块不计入字符上限：大代码块放行", () => {
    const code = Array.from({ length: 400 }, () => `echo ${"x".repeat(60)}  # 注释`).join("\n")
    const root = createFixture({ "docs/code.md": `说明一行。\n\n\`\`\`bash\n${code}\n\`\`\`\n` })
    expect(run(root).status).toBe(0)
  })
})

describe("文档可读性检查：标题空行", () => {
  it("标题前缺空行即阻断", () => {
    const root = createFixture({ "docs/before.md": "正文段落。\n## 标题\n\n内容。\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("标题前缺空行")
  })

  it("标题后缺空行即阻断", () => {
    const root = createFixture({ "docs/after.md": "正文段落。\n\n## 标题\n内容。\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("标题后缺空行")
  })

  it("代码块内标题、HTML 注释与 frontmatter 不误报", () => {
    const root = createFixture({
      "docs/ok.md": [
        "---",
        "title: 示例",
        "---",
        "# 标题",
        "",
        "正文。",
        "",
        "```bash",
        "# 代码块注释",
        "echo hi",
        "```",
        "",
        "<!--",
        "## 注释里的标题",
        "-->",
        "",
        "## 二级标题",
        "",
        "内容。",
        "",
      ].join("\n"),
    })
    expect(run(root).status).toBe(0)
  })
})

describe("文档可读性检查：中文排版空格", () => {
  it("汉字之间的空格即阻断", () => {
    const root = createFixture({ "docs/cjk.md": "中文 排版。\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("多余空格（汉字之间）")
  })

  it("收尾标点两侧的空格即阻断", () => {
    const root = createFixture({ "docs/punct.md": "结尾） 下一句。\n另一句 ；继续。\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("多余空格（标点与汉字之间）")
    expect(result.stderr).toContain("多余空格（标点前空格）")
  })

  it("粗体标记边界合并后残留的空格即阻断", () => {
    const root = createFixture({ "docs/mark.md": "检索：； **检索型**（查命令）。\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("多余空格（标点与汉字之间）")
  })

  it("表格内边距、链接目标、行内代码与括号前空格不误报", () => {
    const root = createFixture({
      "docs/ok.md": [
        "| 项 | 说明 |",
        "| --- | --- |",
        "| 值 （示例） | [链接](https://example.com/a,b) |",
        "",
        "`a， b` 是代码示例。",
        "",
        "版本 （1.2.3）可用。",
        "",
      ].join("\n"),
    })
    expect(run(root).status).toBe(0)
  })

  it("templates 目录随包分发，同样纳入空格检查", () => {
    const root = createFixture({ "templates/rules/sample.md": "中文 排版。\n" })
    expect(run(root).status).toBe(1)
  })
})

describe("文档可读性检查：缺空格", () => {
  it("汉字紧贴链接或链接后紧贴汉字即阻断", () => {
    const root = createFixture({
      "docs/link.md": ["见[快速开始](./start)。", "[快速开始](./start)后文。", ""].join("\n"),
    })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("缺少空格（汉字紧贴链接）")
    expect(result.stderr).toContain("缺少空格（链接后紧贴汉字）")
  })

  it("行内代码与汉字紧贴即阻断", () => {
    const root = createFixture({ "docs/code.md": "运行`toolkit status`查看。\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("缺少空格（汉字紧贴行内代码）")
    expect(result.stderr).toContain("缺少空格（行内代码后紧贴汉字）")
  })

  it("汉字与西文或数字紧贴即阻断", () => {
    const root = createFixture({ "docs/latin.md": "版本v3三分区。\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("缺少空格（汉字紧贴西文）")
    expect(result.stderr).toContain("缺少空格（西文紧贴汉字）")
  })

  it("已留空格、复选框、脚注与占位符不误报", () => {
    const root = createFixture({
      "docs/ok.md": ["见 [快速开始](./start) 后文。", "", "- [ ] 选中项", "", "中文[^1]与第 <N> 个。", ""].join("\n"),
    })
    expect(run(root).status).toBe(0)
  })
})
