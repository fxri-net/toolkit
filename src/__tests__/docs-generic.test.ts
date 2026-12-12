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

// 对外文档可执行性：用户页面只写读者能执行的命令；维护段落与历史记录按面豁免
const runnableScript = join(process.cwd(), "scripts", "check-docs-runnable.mjs")

function createRunnableFixture(files: Record<string, string>): string {
  const root = tempDir("fxts-tk-runnable-")
  fixtures.push(root)
  for (const [rel, content] of Object.entries(files)) {
    const target = join(root, rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content, "utf8")
  }
  return root
}

function runRunnable(root: string) {
  return spawnSync(process.execPath, [runnableScript], { cwd: root, encoding: "utf8" })
}

describe("对外文档可执行性", () => {
  it("用户页只用 CLI 命令时通过，安装命令与豁免面不误报", () => {
    const root = createRunnableFixture({
      "docs/guide/ok.md": "# 安装\n\n```bash\npnpm add -g @fxri/toolkit\ntoolkit task check\n```\n",
      "docs/changelog/1.x.md": "# 历史\n\n- 门禁：`pnpm verify` 新增检查\n",
      "docs/components/rules.generated.ts": "export const RULESET = { verify: 'pnpm verify' }\n",
      "README.md": "# 工具\n\npnpm add -g @fxri/toolkit\n\n## 开发本仓库\n\n```bash\npnpm verify\n```\n",
    })
    const result = runRunnable(root)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("未出现本仓维护命令")
  })

  it("用户页出现维护命令即退出 1，一次列出全部命中", () => {
    const root = createRunnableFixture({
      "docs/guide/tasks.md": "# 任务\n\n本地跑 `pnpm verify`。\n\n再用 `node dist/cli.js task verify`。\n",
    })
    const result = runRunnable(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("docs/guide/tasks.md:3 用户页面出现本仓维护命令「pnpm verify」")
    expect(result.stderr).toContain("docs/guide/tasks.md:5 用户页面出现本仓维护命令「node dist/cli.js」")
  })

  it("源码路径只拦本仓真实存在的文件，风格示例目录不误报", () => {
    const root = createRunnableFixture({ "docs/guide/code.md": "# 示例\n\n查看 src/api/base/index.ts；实现见 src/tasks/parse.ts。\n" })
    mkdirSync(join(root, "src", "tasks"), { recursive: true })
    writeFileSync(join(root, "src", "tasks", "parse.ts"), "export {}\n", "utf8")
    const result = runRunnable(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("src/tasks/parse.ts")
    expect(result.stderr).not.toContain("src/api/base/index.ts")
  })
})
