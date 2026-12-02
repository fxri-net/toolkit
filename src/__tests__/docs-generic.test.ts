import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tempDir } from "./helpers"

// 被测脚本按 process.cwd() 定位通用面，测试用临时目录充当仓库根并以子进程实跑，验证真实退出码与输出
const script = join(process.cwd(), "scripts", "check-docs-generic.mjs")
const fixtures: string[] = []

// 夹具共用同一份约束真源，避免测试另写一份词表
function createFixture(files: Record<string, string>): string {
  const root = tempDir("fxts-tk-generic-")
  fixtures.push(root)
  mkdirSync(join(root, "scripts"), { recursive: true })
  writeFileSync(
    join(root, "scripts", "docs-constraints.json"),
    `${JSON.stringify(
      {
        businessWords: ["AI", "任务", "归档", "技能", "规范载体", "概念", "工作流", "委托语"],
        genericSurfaces: ["templates/docs-site"],
        allowedIdentifiers: ["toolkit", "fxri"],
      },
      null,
      2,
    )}\n`,
  )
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

describe("通用示例守卫", () => {
  it("合规通用面与配套标识退出 0，SAIL 不误报 AI", () => {
    const root = createFixture({
      "templates/docs-site/ok.md": "# <站点名称>\n\ntoolkit 与 fxriMarkdownTables 属配套标识，SAIL 不是业务词。\n",
    })
    expect(run(root).status).toBe(0)
  })

  it("中文业务词命中即退出 1 并给出文件与行号", () => {
    const root = createFixture({ "templates/docs-site/index.md": "# 站点\n\n归档流程\n" })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("templates/docs-site/index.md:3 出现本仓业务词「归档」")
  })
})
