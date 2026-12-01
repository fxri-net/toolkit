import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tempDir } from "./helpers"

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

describe("文档可读性检查：正文阈值", () => {
  it("121 字符的段落退出 1，120 字符放行", () => {
    const long = createFixture({ "docs/long.md": `${"a".repeat(121)}\n` })
    expect(run(long).status).toBe(1)
    const fit = createFixture({ "docs/fit.md": `${"a".repeat(120)}\n` })
    expect(run(fit).status).toBe(0)
  })

  it("一行 3 个全角分号即退出 1", () => {
    const root = createFixture({ "docs/semicolon.md": "开头；一；二；三\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("分号 3")
  })

  it("表格行、标题、代码块不参与计长", () => {
    const root = createFixture({
      "docs/skip.md": `# ${"标".repeat(200)}\n\n| ${"表".repeat(200)} |\n\n\`\`\`\n${"码".repeat(200)}\n\`\`\`\n`,
    })
    expect(run(root).status).toBe(0)
  })

  it("徽章与图片行是机器生成的标记，不计入正文长度", () => {
    const badge = `[![CI](https://example.com/${"a".repeat(160)}.svg)](https://example.com/ci)`
    const root = createFixture({ "README.md": `${badge}\n` })
    expect(run(root).status).toBe(0)
  })
})

describe("文档可读性检查：基线语义", () => {
  it("无基线文件时违规即阻断", () => {
    const root = createFixture({ "docs/long.md": `${"a".repeat(130)}\n` })
    const result = run(root)
    expect(result.status).toBe(1)
    // 报错逐项标出阈值，长度超限可直接定位，不会与分号数混淆
    expect(result.stderr).toContain(`长度 130（上限 120）`)
    expect(result.stderr).toContain("分号 0（上限 2）")
  })

  it("基线按文件允许行数放行时退出 0", () => {
    const content = `${"a".repeat(130)}\n`
    const root = createFixture({
      "docs/long.md": content,
      "scripts/docs-readability-baseline.json": `${JSON.stringify({ "docs/long.md": 1 }, null, 2)}\n`,
    })
    expect(run(root).status).toBe(0)
  })

  it("--write-baseline 按实测重写基线后即通过", () => {
    const content = `${"a".repeat(130)}\n`
    const root = createFixture({ "docs/long.md": content })
    expect(run(root).status).toBe(1)
    const written = spawnSync(process.execPath, [script, "--write-baseline"], { cwd: root, encoding: "utf8" })
    expect(written.status).toBe(0)
    expect(run(root).status).toBe(0)
  })
})

describe("文档可读性检查：页面体量（C-40）", () => {
  it("正文超过 150 行即阻断，正好 150 行放行", () => {
    const over = createFixture({ "docs/long.md": `${Array.from({ length: 151 }, () => "a").join("\n")}\n` })
    const result = run(over)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("正文 151 行")
    const fit = createFixture({ "docs/fit.md": `${Array.from({ length: 150 }, () => "a").join("\n")}\n` })
    expect(run(fit).status).toBe(0)
  })

  it("正文字符超过 12k 即阻断（按正文字符计，代码块不计）", () => {
    const body = Array.from({ length: 120 }, () => "a".repeat(110)).join("\n")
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
