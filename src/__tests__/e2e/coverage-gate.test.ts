// 覆盖率双轨门禁：改动行判定与全局下限的假现场用例（C-44）
// 被测脚本按 process.cwd() 读 coverage 报告，测试用临时目录充当仓库根并以子进程实跑，验证真实退出码与输出
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { tempDir } from "../helpers"

const script = join(process.cwd(), "scripts", "check-coverage.mjs")
const fixtures: string[] = []

interface FixtureOptions {
  // 每个语句的起始行与命中次数
  statements: Array<{ line: number; hits: number }>
  // 被统计的源文件路径（缺省 src/demo.ts），用于区分核心域与编排层
  file?: string
  // 覆盖率汇总百分比，缺省全部 90（高于下限）
  summary?: { statements: number; branches: number; functions: number; lines: number }
  // 注入的 unified diff；缺省按语句行生成「全部新增」
  diff?: string
  // 模拟报告缺失
  coverageMissing?: boolean
}

// 构造 unified diff：把给定行区间标为新增
function buildDiff(lines: number[], file = "src/demo.ts"): string {
  if (lines.length === 0) return ""
  const start = Math.min(...lines)
  const end = Math.max(...lines)
  const body = Array.from({ length: end - start + 1 }, () => "+const value = 1").join("\n")
  return `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -0,0 +${start},${end - start + 1} @@\n${body}\n`
}

function createFixture(options: FixtureOptions): string {
  const root = tempDir("fxts-tk-coverage-")
  fixtures.push(root)
  const statements = options.statements
  const summary = options.summary ?? { statements: 90, branches: 90, functions: 90, lines: 90 }
  const total = Object.fromEntries(Object.entries(summary).map(([metric, pct]) => [metric, { pct }]))
  const coverage = {
    [join(root, options.file ?? "src/demo.ts")]: {
      statementMap: Object.fromEntries(
        statements.map((item, index) => [String(index), { start: { line: item.line, column: 0 }, end: { line: item.line, column: 1 } }]),
      ),
      s: Object.fromEntries(statements.map((item, index) => [String(index), item.hits])),
    },
  }
  mkdirSync(join(root, "coverage"), { recursive: true })
  if (!options.coverageMissing) {
    writeFileSync(join(root, "coverage", "coverage-final.json"), JSON.stringify(coverage), "utf8")
    writeFileSync(join(root, "coverage", "coverage-summary.json"), JSON.stringify({ total }), "utf8")
  }
  writeFileSync(join(root, "diff.txt"), options.diff ?? buildDiff(statements.map((item) => item.line), options.file), "utf8")
  return root
}

// 隔离作业摘要：子进程显式写入夹具独立摘要文件，避免继承 CI 注入的真实 GITHUB_STEP_SUMMARY
function isolatedSummaryEnv(root: string): NodeJS.ProcessEnv {
  return { ...process.env, GITHUB_STEP_SUMMARY: join(root, "job-summary.md") }
}

function run(root: string) {
  return spawnSync(process.execPath, [script, "--coverage", "coverage", "--diff", "diff.txt"], {
    cwd: root,
    encoding: "utf8",
    env: isolatedSummaryEnv(root),
  })
}

// 任务级调用：提示应指向 task verify，而不是全量覆盖率命令
function runTaskLevel(root: string) {
  return spawnSync(process.execPath, [script, "--coverage", "coverage", "--diff", "diff.txt", "--task-level"], {
    cwd: root,
    encoding: "utf8",
    env: isolatedSummaryEnv(root),
  })
}

// 隔离外部作业摘要：测试期间移除 CI 注入的真实 GITHUB_STEP_SUMMARY，摘要用例显式注入夹具路径
let externalStepSummary: string | undefined

beforeEach(() => {
  externalStepSummary = process.env.GITHUB_STEP_SUMMARY
  delete process.env.GITHUB_STEP_SUMMARY
})

afterEach(() => {
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true })
  if (externalStepSummary === undefined) delete process.env.GITHUB_STEP_SUMMARY
  else process.env.GITHUB_STEP_SUMMARY = externalStepSummary
})

describe("覆盖率门禁：双轨判定", () => {
  it("通过时输出一行含判定范围的结论", () => {
    const root = createFixture({ statements: [3, 4, 5, 6, 7, 8].map((line) => ({ line, hits: 1 })) })
    const result = run(root)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("覆盖率门禁通过")
    expect(result.stdout).toContain("改动行 100.0%（6/6）")
  })

  it("改动行覆盖不足时失败并列出未覆盖文件行", () => {
    const root = createFixture({
      statements: [3, 4, 5, 6, 7, 8].map((line, index) => ({ line, hits: index < 3 ? 1 : 0 })),
    })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("改动行覆盖率 50.0%")
    expect(result.stderr).toContain("src/demo.ts:6")
    expect(result.stderr).toContain("pnpm test:coverage")
  })

  it("没有新增行时结论注明未判定", () => {
    const root = createFixture({
      statements: [3, 4, 5, 6, 7, 8].map((line) => ({ line, hits: 0 })),
      diff: "",
    })
    const result = run(root)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("无新增行，未判定")
  })

  it("改动语句少于 5 条时放行并注明未达门槛", () => {
    const root = createFixture({ statements: [3, 4].map((line) => ({ line, hits: 0 })) })
    const result = run(root)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("未达判定门槛")
  })

  it("全局下限跌破时失败", () => {
    const root = createFixture({
      statements: [3, 4, 5, 6, 7, 8].map((line) => ({ line, hits: 1 })),
      summary: { statements: 70, branches: 90, functions: 90, lines: 90 },
    })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("全局 statements 70% 低于下限 78%")
  })

  it("覆盖率报告缺失时按失败处理", () => {
    const root = createFixture({ statements: [{ line: 3, hits: 1 }], coverageMissing: true })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("请先执行带覆盖率的单测（pnpm test:coverage）")
  })

  it("任务级缺报告时说明数据来源，不引导全量命令", () => {
    const root = createFixture({ statements: [{ line: 3, hits: 1 }], coverageMissing: true })
    const result = runTaskLevel(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("task verify")
    expect(result.stderr).not.toContain("pnpm test:coverage")
  })

  it("任务级覆盖不足时修复提示改为重跑 task verify", () => {
    const root = createFixture({ statements: [3, 4, 5, 6, 7, 8].map((line, index) => ({ line, hits: index < 3 ? 1 : 0 })) })
    const result = runTaskLevel(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("toolkit task verify")
    expect(result.stderr).not.toContain("pnpm test:coverage")
  })

  it("--no-floors 时局部采集跳过全局下限", () => {
    const root = createFixture({
      statements: [3, 4, 5, 6, 7, 8].map((line) => ({ line, hits: 1 })),
      summary: { statements: 10, branches: 10, functions: 10, lines: 10 },
    })
    const result = spawnSync(process.execPath, [script, "--coverage", "coverage", "--diff", "diff.txt", "--no-floors"], {
      cwd: root,
      encoding: "utf8",
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("未校验全局下限")
  })

  it("通过时 job summary 写一行结论", () => {
    const root = createFixture({ statements: [3, 4, 5, 6, 7, 8].map((line) => ({ line, hits: 1 })) })
    const target = join(root, "summary.md")
    const result = spawnSync(process.execPath, [script, "--coverage", "coverage", "--diff", "diff.txt"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: target },
    })
    expect(result.status).toBe(0)
    expect(readFileSync(target, "utf8")).toContain("覆盖率门禁通过（改动行 100.0%（6/6））")
  })

  it("失败时写入 job summary", () => {
    const root = createFixture({
      statements: [3, 4, 5, 6, 7, 8].map((line, index) => ({ line, hits: index < 3 ? 1 : 0 })),
    })
    const target = join(root, "summary.md")
    const result = spawnSync(process.execPath, [script, "--coverage", "coverage", "--diff", "diff.txt"], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: target },
    })
    expect(result.status).toBe(1)
    expect(readFileSync(target, "utf8")).toContain("## 覆盖率")
  })

  it("编排层文件的改动行不计入判定", () => {
    const root = createFixture({
      file: "src/commands/rule.ts",
      statements: [3, 4, 5, 6, 7, 8].map((line) => ({ line, hits: 0 })),
    })
    const result = run(root)
    expect(result.status).toBe(0)
    expect(result.stderr).toBe("")
    expect(result.stdout).toContain("本次改动全在编排层，未判定")
  })

  it("核心域文件的改动行仍按 80% 判定", () => {
    const root = createFixture({
      file: "src/rule/sync.ts",
      statements: [3, 4, 5, 6, 7, 8].map((line, index) => ({ line, hits: index < 3 ? 1 : 0 })),
    })
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("src/rule/sync.ts:6")
  })

  it("test:coverage 同时产出文本、json 与 json-summary 报告", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { scripts: Record<string, string> }
    const command = pkg.scripts["test:coverage"] ?? ""
    for (const reporter of ["--coverage.reporter=text", "--coverage.reporter=json", "--coverage.reporter=json-summary"]) {
      expect(command, reporter).toContain(reporter)
    }
  })
})
