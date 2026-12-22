import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tempDir } from "../helpers"

// 被测脚本按 process.cwd() 定位 docs/cli 与 docs/config，测试用临时目录充当仓库根并以子进程实跑
const script = join(process.cwd(), "scripts", "check-docs-headings.mjs")
const fixtures: string[] = []

function createFixture(files: Record<string, string>): string {
  const root = tempDir("fxts-tk-headings-")
  fixtures.push(root)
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

describe("文档标题形态检查", () => {
  it("显示名（标识）、短限定语与叙事标题放行", () => {
    const root = createFixture({
      "docs/cli/ok.md": [
        "# 技能分发（skill）",
        "",
        "## 常用命令",
        "",
        "### 安装技能（install）",
        "",
        "### 包根状态（status --path）",
        "",
        "### 关于 AI 技能包（skills）",
        "",
        "### 可选：首页右侧展示",
        "",
      ].join("\n"),
    })
    expect(run(root).status).toBe(0)
  })

  it("裸标识、标识加冒号、标识加中文、长括号说明均退出 1", () => {
    const root = createFixture({
      "docs/cli/bad.md": [
        "# 示例",
        "",
        "### install",
        "",
        "### show：查看现场",
        "",
        "### status 输出构成",
        "",
        "### 技能触发（fxri-* 的 description 是主路由；本段只补漏与兜底）",
        "",
      ].join("\n"),
    })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("标题「install」须写成「显示名（标识）」")
    expect(result.stderr).toContain("标题「show：查看现场」须写成「显示名（标识）」")
    expect(result.stderr).toContain("标题「status 输出构成」须写成「显示名（标识）」")
    expect(result.stderr).toContain("括号写成了说明")
  })
})
