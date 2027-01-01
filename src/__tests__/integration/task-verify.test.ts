// 改动面验收：测试映射与检查编排（用假 runner，不实际跑 eslint / vitest）
import { describe, expect, it } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { canonicalCwdPath, createDefaultRunner, defaultRunner, formatVerifySummaryLine, hasLocalBin, planAffected, runAffected, verifyTask, type Runner, type StepProgressEvent } from "../../task/verify-task"
import { validateVerifyDeclaration } from "../../task/verify-declaration"
import { verifyNoticeLines } from "../../task/verify-notice"
import { markPlanShown } from "../../task/plan"
import { tempDir } from "../helpers"

// 临时仓内造一个本地工具入口，命中「项目已安装该工具」的现场
function createLocalBin(dir: string, name: string): void {
  const bin = join(dir, "node_modules", ".bin")
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, process.platform === "win32" ? `${name}.cmd` : name), "")
}

// 写项目声明：task verify 的仓库扩展（命令与补充测试映射）
function writeDeclaration(dir: string, declaration: unknown): void {
  mkdirSync(join(dir, "scripts"), { recursive: true })
  writeFileSync(join(dir, "scripts", "task-verify.json"), JSON.stringify(declaration), "utf8")
}

describe("改动面验收", () => {
  it("源码映射到同名测试，文档触达置位", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "alpha.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "alpha.test.ts"), "")
    writeFileSync(join(dir, "src", "beta.ts"), "")
    const plan = planAffected(["src/alpha.ts", "src/beta.ts", "src/__tests__/alpha.test.ts", "docs/x.md"], dir)
    expect(plan.sources).toEqual(["src/alpha.ts", "src/beta.ts"])
    expect(plan.tests).toEqual(["src/__tests__/alpha.test.ts"])
    expect(plan.unmatched).toEqual(["src/beta.ts"])
    expect(plan.docs).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("任务登记测试文件时直接纳入映射", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "only.test.ts"), "")
    const plan = planAffected(["src/__tests__/only.test.ts"], dir)
    expect(plan.tests).toEqual(["src/__tests__/only.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("登记测试文件不存在时不纳入映射", () => {
    const dir = tempDir("fxts-tk-affected-")
    const plan = planAffected(["src/__tests__/missing.test.ts"], dir)
    expect(plan.tests).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("声明的仓库契约测试不进入映射测试", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "repo.test.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "only.test.ts"), "")
    writeDeclaration(dir, { repoCheckTests: ["src/__tests__/repo.test.ts"] })
    expect(planAffected(["src/__tests__/repo.test.ts"], dir).tests).toEqual([])
    expect(planAffected(["src/__tests__/repo.test.ts", "src/__tests__/only.test.ts"], dir).tests).toEqual(["src/__tests__/only.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("repoCheckTests 非法形态使声明校验失败", () => {
    const result = validateVerifyDeclaration({ repoCheckTests: [] })
    expect(result.declaration).toBeNull()
    expect(result.error).toContain("repoCheckTests")
  })

  it("config-plan 按别名映射到 upgrade 测试，不列 unmatched", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "upgrade.test.ts"), "")
    writeDeclaration(dir, { testAliases: { "src/upgrade/config-plan.ts": ["src/__tests__/upgrade.test.ts"] } })
    const plan = planAffected(["src/upgrade/config-plan.ts"], dir)
    expect(plan.unmatched).toEqual([])
    expect(plan.tests).toEqual(["src/__tests__/upgrade.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("异名源文件按声明别名映射到各自测试，不列 unmatched", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    for (const name of ["docs-nav.test.ts", "docs-config.test.ts", "usage-hooks.test.ts", "bom-fix.test.ts"]) {
      writeFileSync(join(dir, "src", "__tests__", name), "")
    }
    writeDeclaration(dir, {
      testAliases: {
        "src/docs/nav-format.ts": ["src/__tests__/docs-nav.test.ts", "src/__tests__/docs-config.test.ts"],
        "src/usage/adapters/standard.ts": ["src/__tests__/usage-hooks.test.ts"],
        "src/read-text.ts": ["src/__tests__/bom-fix.test.ts"],
      },
    })
    const multi = planAffected(["src/docs/nav-format.ts"], dir)
    expect(multi.unmatched).toEqual([])
    expect(multi.tests).toEqual(["src/__tests__/docs-nav.test.ts", "src/__tests__/docs-config.test.ts"])
    expect(planAffected(["src/usage/adapters/standard.ts"], dir).tests).toEqual(["src/__tests__/usage-hooks.test.ts"])
    expect(planAffected(["src/read-text.ts"], dir).tests).toEqual(["src/__tests__/bom-fix.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("task- 前缀候选只在任务域生效：非任务域同名模块不吸附任务区用例", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "task-paths.test.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "task-verify.test.ts"), "")

    // 非任务域：只认同名测试，不得吸附 task- 前缀的任务区用例
    const foreign = planAffected(["src/skill/source/paths.ts"], dir)
    expect(foreign.tests).toEqual([])
    expect(foreign.unmatched).toEqual(["src/skill/source/paths.ts"])

    // 任务域：仍推导 task- 前缀，并覆盖 `x-task.ts → task-x.test.ts` 形态
    expect(planAffected(["src/task/paths.ts"], dir).tests).toEqual(["src/__tests__/task-paths.test.ts"])
    expect(planAffected(["src/task/verify-task.ts"], dir).tests).toEqual(["src/__tests__/task-verify.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("技能触达且项目具备声明能力时补技能 lint、规范一致性与文档一致性测试", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "skills", "alpha"), { recursive: true })
    writeFileSync(join(dir, "skills", "alpha", "SKILL.md"), "")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "docs-consistency.test.ts"), "")
    writeDeclaration(dir, {
      checks: { consistency: ["node", "scripts/check-consistency.mjs"] },
      testTriggers: [{ on: "skills", tests: ["src/__tests__/docs-consistency.test.ts"] }],
    })
    createLocalBin(dir, "vitest")
    const flat: string[] = []
    const runner = (command: string, args: string[]) => {
      flat.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    await runAffected(planAffected(["skills/alpha/SKILL.md"], dir), dir, runner)
    expect(flat.some((line) => line.includes("skill lint"))).toBe(true)
    expect(flat.some((line) => line.includes("check-consistency.mjs"))).toBe(true)
    expect(flat.some((line) => line.includes("docs-consistency.test.ts"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("技能触达但项目缺少能力时显式跳过，不误报", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const flat: string[] = []
    const runner = (command: string, args: string[]) => {
      flat.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    const steps = await runAffected({ sources: [], tests: [], docs: false, skills: true, templates: false, unmatched: [] }, dir, runner)
    expect(steps.find((step) => step.name === "技能规范 lint")?.detail).toContain("跳过")
    expect(steps.find((step) => step.name === "规范一致性")?.detail).toContain("未声明")
    expect(steps.find((step) => step.name === "映射测试")?.detail).toContain("跳过")
    expect(flat.some((line) => line.includes("check-consistency.mjs"))).toBe(false)
    expect(flat.some((line) => line.startsWith("vitest"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("项目内规则入口改动映射到规则同步测试", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "rules-sync.test.ts"), "")
    writeDeclaration(dir, { testTriggers: [{ prefix: ".trae/rules/", tests: ["src/__tests__/rules-sync.test.ts"] }] })
    const plan = planAffected([".trae/rules/agents.md"], dir)
    expect(plan.tests).toEqual(["src/__tests__/rules-sync.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("规则页与规则模板映射到 CLI 快照测试", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "cli-golden.test.ts"), "")
    writeDeclaration(dir, {
      testTriggers: [
        { prefix: "templates/rules/", tests: ["src/__tests__/cli-golden.test.ts"] },
        { prefix: "docs/rules/", tests: ["src/__tests__/cli-golden.test.ts"] },
      ],
    })
    for (const path of ["templates/rules/core.md", "docs/rules/ai.md"]) {
      const plan = planAffected([path], dir)
      expect(plan.tests, path).toEqual(["src/__tests__/cli-golden.test.ts"])
    }
    rmSync(dir, { recursive: true, force: true })
  })

  it("命令入口改动映射到选项矩阵测试", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "options-matrix.test.ts"), "")
    writeDeclaration(dir, {
      testTriggers: [
        { prefix: "src/commands/", tests: ["src/__tests__/options-matrix.test.ts"] },
        { file: "src/cli-main.ts", tests: ["src/__tests__/options-matrix.test.ts"] },
      ],
    })
    for (const path of ["src/commands/task.ts", "src/cli-main.ts"]) {
      const plan = planAffected([path], dir)
      expect(plan.tests, path).toContain("src/__tests__/options-matrix.test.ts")
    }
    rmSync(dir, { recursive: true, force: true })
  })

  it("文档触达时任务级显式跳过文档校验与站点构建，由推送 CI 与发版全量承担", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "docs", ".vitepress"), { recursive: true })
    writeFileSync(join(dir, "docs", ".vitepress", "config.ts"), "")
    createLocalBin(dir, "vitepress")
    const flat: string[] = []
    const runner = (command: string, args: string[]) => {
      flat.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    const steps = await runAffected({ sources: [], tests: [], docs: true, skills: false, templates: false, unmatched: [] }, dir, runner)
    expect(steps.find((step) => step.name === "文档校验与构建")?.detail).toContain("跳过")
    expect(flat.some((line) => line.includes("vitepress") && line.includes("build docs"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("文档触达但没有文档站时同样跳过且不调用文档工具", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const flat: string[] = []
    const runner = (command: string, args: string[]) => {
      flat.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    const steps = await runAffected({ sources: [], tests: [], docs: true, skills: false, templates: false, unmatched: [] }, dir, runner)
    expect(steps.find((step) => step.name === "文档校验与构建")?.detail).toContain("跳过")
    expect(flat.some((line) => line.includes("vitepress"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("源码改动时映射测试带覆盖率并跑改动行门禁", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeDeclaration(dir, { checks: { coverage: ["node", "scripts/check-coverage.mjs", "--no-floors"] } })
    writeFileSync(join(dir, "src", "__tests__", "a.test.ts"), "")
    createLocalBin(dir, "vitest")
    const calls: string[] = []
    const runner = (command: string, args: string[]) => {
      calls.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    await runAffected({ sources: ["src/a.ts"], tests: ["src/__tests__/a.test.ts"], docs: false, skills: false, templates: false, unmatched: [] }, dir, runner)
    expect(calls.some((line) => line.includes("vitest") && line.includes("--coverage.include=src/a.ts"))).toBe(true)
    expect(calls.some((line) => line.includes("check-coverage.mjs") && line.includes("--no-floors"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("任务模块测试按 task- 前缀命名也能映射", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "tasks"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "tasks", "alpha.ts"), "")
    writeFileSync(join(dir, "src", "tasks", "beta-task.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "task-alpha.test.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "task-beta.test.ts"), "")
    const plan = planAffected(["src/task/alpha.ts", "src/task/beta-task.ts"], dir)
    expect(plan.tests).toEqual(["src/__tests__/task-alpha.test.ts", "src/__tests__/task-beta.test.ts"])
    expect(plan.unmatched).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档模块映射到 archive-task 测试，不再提示未映射", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "tasks"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "tasks", "archive.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "archive-task.test.ts"), "")
    writeDeclaration(dir, { testAliases: { "src/task/archive.ts": ["src/__tests__/archive-task.test.ts"] } })
    const plan = planAffected(["src/task/archive.ts"], dir)
    expect(plan.tests).toEqual(["src/__tests__/archive-task.test.ts"])
    expect(plan.unmatched).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("scripts 校验脚本按声明别名映射到对应测试", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "coverage-gate.test.ts"), "")
    writeDeclaration(dir, { testAliases: { "scripts/check-coverage.mjs": ["src/__tests__/coverage-gate.test.ts"] } })
    const plan = planAffected(["scripts/check-coverage.mjs"], dir)
    expect(plan.tests).toEqual(["src/__tests__/coverage-gate.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("显式测试别名先于同名候选，消除不同名覆盖的误报", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "scope"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "config-edit.ts"), "")
    writeFileSync(join(dir, "src", "scope", "config-file.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "config-entry.test.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "scope-edit.test.ts"), "")
    writeDeclaration(dir, {
      testAliases: {
        "src/config-edit.ts": ["src/__tests__/config-entry.test.ts"],
        "src/scope/config-file.ts": ["src/__tests__/scope-edit.test.ts"],
      },
    })
    const plan = planAffected(["src/config-edit.ts", "src/scope/config-file.ts"], dir)
    expect(plan.tests).toEqual(["src/__tests__/config-entry.test.ts", "src/__tests__/scope-edit.test.ts"])
    expect(plan.unmatched).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("同一源的多条映射测试全部纳入，不因先命中一条而漏跑", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "changelog"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "changelog", "synthesize.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "changelog-audit.test.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "changelog.test.ts"), "")
    writeDeclaration(dir, {
      testAliases: {
        "src/changelog/synthesize.ts": ["src/__tests__/changelog-audit.test.ts", "src/__tests__/changelog.test.ts"],
      },
    })
    const plan = planAffected(["src/changelog/synthesize.ts"], dir)
    expect(plan.tests).toEqual(["src/__tests__/changelog-audit.test.ts", "src/__tests__/changelog.test.ts"])
    expect(plan.unmatched).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("本地 eslint 失败时整体不通过", async () => {
    const dir = tempDir("fxts-tk-affected-")
    createLocalBin(dir, "eslint")
    const calls: string[] = []
    const runner = (command: string) => {
      calls.push(command)
      return { status: command.includes("eslint") ? 1 : 0, stdout: "", stderr: "lint 失败" }
    }
    const steps = await runAffected({ sources: ["src/a.ts"], tests: [], docs: false, skills: false, templates: false, unmatched: [] }, dir, runner)
    expect(steps.some((step) => step.name === "改动文件 lint" && !step.ok)).toBe(true)
    expect(steps.some((step) => step.name === "任务档体检")).toBe(true)
    expect(calls.length).toBeGreaterThan(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it("本地 eslint 缺失时显式跳过 lint，不误报", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const steps = await runAffected(
      { sources: ["src/a.ts"], tests: [], docs: false, skills: false, templates: false, unmatched: [] },
      dir,
      () => ({ status: 0, stdout: "", stderr: "" }),
    )
    const lint = steps.find((step) => step.name === "改动文件 lint")
    expect(lint?.ok).toBe(true)
    expect(lint?.detail).toContain("跳过")
    rmSync(dir, { recursive: true, force: true })
  })

  it("流式模式失败汇总不重复完整日志，JSON 数据保持完整 detail", () => {
    const longDetail = `完整错误日志 ${"x".repeat(200)}`
    const failed = { name: "映射测试", ok: false, detail: longDetail }
    const line = formatVerifySummaryLine(failed, true)
    expect(line).toBe("✖ 映射测试：失败详情见上方实时输出")
    expect(line).not.toContain("完整错误日志")
    expect(formatVerifySummaryLine(failed, false)).toContain(longDetail)
    // 仅影响文本汇总展示，步骤对象的 detail 保持完整供 --format json 消费
    expect(failed.detail).toBe(longDetail)
    expect(formatVerifySummaryLine({ name: "任务档体检", ok: true, detail: "无问题" }, true)).toBe("✔ 任务档体检：无问题")
  })

  it("默认执行器能启动 node 入口并回传退出码", async () => {
    const result = await defaultRunner(process.execPath, ["-e", "0"], process.cwd())
    expect(result.status).toBe(0)
  })

  it("默认执行器 stream 模式实时转发并捕获，capture 模式只捕获", async () => {
    const stderrChunks: string[] = []
    const stdoutChunks: string[] = []
    const streaming = createDefaultRunner(
      { stdoutSink: { write(chunk: string) { stdoutChunks.push(chunk) } }, stderrSink: { write(chunk: string) { stderrChunks.push(chunk) } } },
      true,
    )
    const result = await streaming(process.execPath, ["-e", "process.stdout.write('out-line\\n'); process.stderr.write('err-line\\n')"], process.cwd(), {
      label: "测试步骤",
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain("out-line")
    expect(stdoutChunks.join("")).toContain("out-line")
    expect(stderrChunks.join("")).toContain("err-line")

    const quietChunks: string[] = []
    const capture = createDefaultRunner(
      { stdoutSink: { write(chunk: string) { quietChunks.push(chunk) } }, stderrSink: { write(chunk: string) { quietChunks.push(chunk) } } },
      false,
    )
    const quiet = await capture(process.execPath, ["-e", "process.stdout.write('quiet-out')"], process.cwd())
    expect(quiet.stdout).toBe("quiet-out")
    expect(quietChunks).toHaveLength(0)
  })

  it("流式验收按步骤发出开始与结束事件，并等待异步 runner", async () => {
    const dir = tempDir("fxts-tk-affected-stream-")
    try {
      mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
      mkdirSync(join(dir, "node_modules", "vitest"), { recursive: true })
      writeFileSync(join(dir, "node_modules", "vitest", "vitest.mjs"), "// fixture\n", "utf8")
      createLocalBin(dir, "vitest")
      writeFileSync(join(dir, "src", "__tests__", "a.test.ts"), "", "utf8")
      const events: StepProgressEvent[] = []
      const runner: Runner = async (_command, args) => {
        await new Promise((resolve) => setTimeout(resolve, 10))
        return args[0] === "run" ? { status: 0, stdout: "streamed", stderr: "" } : { status: 0, stdout: "", stderr: "" }
      }
      const steps = await runAffected(
        { sources: ["src/a.ts"], tests: ["src/__tests__/a.test.ts"], docs: false, skills: false, templates: false, unmatched: [] },
        dir,
        runner,
        { onStep: (event) => events.push(event) },
      )
      expect(steps.find((step) => step.name === "映射测试")?.ok).toBe(true)
      const mapping = events.filter((event) => event.name === "映射测试")
      expect(mapping.map((event) => event.type)).toEqual(["start", "end"])
      expect(mapping[1]?.ok).toBe(true)
      expect(mapping[1]?.seconds ?? -1).toBeGreaterThanOrEqual(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("按任务档登记执行检查编排", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "alpha.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "alpha.test.ts"), "")
    const body = [
      "---",
      "owner: 测试",
      "status: 进行中",
      "created: 20261201",
      "updated: 20261201",
      "completed: ''",
      "depends_on: []",
      "scope: cli",
      "---",
      "",
      "# 任务甲",
      "",
      "## 背景",
      "",
      "背景",
      "",
      "## 实施方案",
      "",
      "1. 步骤",
      "",
      "## 影响范围",
      "",
      "- 文件：src/alpha.ts",
      "",
      "## 验证方式",
      "",
      "- 无",
      "",
      "## 回滚",
      "",
      "单提交回退",
      "",
    ].join("\n")
    writeFileSync(join(taskDir, "active", "202612", "20261201-测试-任务甲.md"), body)
    const result = await verifyTask({ taskDir, key: "任务甲", cwd: dir, runner: () => ({ status: 0, stdout: "", stderr: "" }) })
    expect(result.ok).toBe(true)
    expect(result.steps.map((step) => step.name)).toContain("改动文件 lint")
    rmSync(dir, { recursive: true, force: true })
  })

  it("计划表未确认展示时不通过验收", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    const body = [
      "---",
      "owner: 测试",
      "status: 进行中",
      "created: 20261201",
      "updated: 20261201",
      "completed: ''",
      "depends_on: []",
      "scope: cli",
      "---",
      "",
      "# 任务甲",
      "",
      "> 计划：20261201-abcdef123456",
      "",
      "## 背景",
      "",
      "背景",
      "",
      "## 实施方案",
      "",
      "1. 步骤",
      "",
      "## 影响范围",
      "",
      "- 文件：src/alpha.ts",
      "",
      "## 验证方式",
      "",
      "- 无",
      "",
      "## 回滚",
      "",
      "单提交回退",
      "",
    ].join("\n")
    writeFileSync(join(taskDir, "active", "202612", "20261201-测试-任务甲.md"), body)
    const result = await verifyTask({ taskDir, key: "任务甲", cwd: dir, runner: () => ({ status: 0, stdout: "", stderr: "" }) })
    expect(result.ok).toBe(false)
    expect(result.steps.find((step) => step.name === "计划表展示")?.detail).toContain("未确认展示")
    rmSync(dir, { recursive: true, force: true })
  })

  it("计划已展示但租约缺失时只提示，不阻断验收", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    const body = [
      "---",
      "owner: 测试",
      "status: 进行中",
      "created: 20261201",
      "updated: 20261201",
      "completed: ''",
      "depends_on: []",
      "scope: cli",
      "---",
      "",
      "# 任务甲",
      "",
      "> 计划：20261201-abcdef123456",
      "",
      "## 背景",
      "",
      "背景",
      "",
      "## 实施方案",
      "",
      "1. 步骤",
      "",
      "## 影响范围",
      "",
      "- 文件：notes.txt",
      "",
      "## 验证方式",
      "",
      "- 无",
      "",
      "## 回滚",
      "",
      "单提交回退",
      "",
    ].join("\n")
    writeFileSync(join(taskDir, "active", "202612", "20261201-测试-任务甲.md"), body)
    // 登记路径存在性门禁：验收样本须有真实交付文件（非源码，不触发映射要求）
    writeFileSync(join(dir, "notes.txt"), "x\n")
    markPlanShown(dir, "20261201-abcdef123456")
    const result = await verifyTask({ taskDir, key: "任务甲", cwd: dir, runner: () => ({ status: 0, stdout: "", stderr: "" }) })
    expect(result.warnings.join("\n")).toContain("task plan --show")
    expect(result.ok).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("任务档未写实时不短路，继续列出其余检查项", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    const body = [
      "---",
      "owner: 测试",
      "status: 进行中",
      "created: 20261201",
      "updated: 20261201",
      "completed: ''",
      "depends_on: []",
      "scope: cli",
      "---",
      "",
      "# 任务甲",
      "",
      "## 背景",
      "",
      "（待补）",
      "",
    ].join("\n")
    writeFileSync(join(taskDir, "active", "202612", "20261201-测试-任务甲.md"), body)
    const result = await verifyTask({ taskDir, key: "任务甲", cwd: dir, runner: () => ({ status: 0, stdout: "", stderr: "" }) })
    expect(result.steps[0]?.name).toBe("任务档写实")
    expect(result.steps[0]?.ok).toBe(false)
    // 其余检查仍执行，不只返回写实一项
    expect(result.steps.length).toBeGreaterThan(1)
    expect(result.ok).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("多个检查同时失败时仍全部输出，不短路", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "skills"), { recursive: true })
    mkdirSync(join(dir, "docs", ".vitepress"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeDeclaration(dir, { checks: { consistency: ["node", "scripts/check-consistency.mjs"] } })
    writeFileSync(join(dir, "docs", ".vitepress", "config.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "a.test.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "cli-golden.test.ts"), "")
    writeFileSync(join(dir, "src", "__tests__", "docs-consistency.test.ts"), "")
    createLocalBin(dir, "eslint")
    createLocalBin(dir, "vitest")
    createLocalBin(dir, "vitepress")
    const runner = () => ({ status: 1, stdout: "", stderr: "失败" })
    const steps = await runAffected(
      { sources: ["src/a.ts"], tests: ["src/__tests__/a.test.ts"], docs: true, skills: true, templates: true, unmatched: [] },
      dir,
      runner,
    )
    for (const name of ["改动文件 lint", "技能规范 lint", "规范一致性", "映射测试", "任务档体检"]) {
      expect(steps.find((step) => step.name === name)?.ok).toBe(false)
    }
    rmSync(dir, { recursive: true, force: true })
  })

  it("映射测试未通过时跳过覆盖率检查，不引导全量命令", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeDeclaration(dir, { checks: { coverage: ["node", "scripts/check-coverage.mjs", "--no-floors"] } })
    writeFileSync(join(dir, "src", "__tests__", "a.test.ts"), "")
    createLocalBin(dir, "vitest")
    const runner = (_command: string, args: string[]) =>
      args[0] === "run" ? { status: 1, stdout: "", stderr: "测试失败" } : { status: 0, stdout: "", stderr: "" }
    const steps = await runAffected(
      { sources: ["src/a.ts"], tests: ["src/__tests__/a.test.ts"], docs: false, skills: false, templates: false, unmatched: [] },
      dir,
      runner,
    )
    const coverage = steps.find((step) => step.name === "改动行覆盖率")
    expect(coverage?.ok).toBe(true)
    expect(coverage?.detail).toContain("跳过")
    expect(steps.some((step) => (step.detail ?? "").includes("pnpm test:coverage"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("未登记业务改动默认仅提示，--strict 阻断并列全路径", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const noop = () => ({ status: 0, stdout: "", stderr: "" })
    const plan = { sources: [], tests: [], docs: false, skills: false, templates: false, unmatched: [] }
    const relaxed = await runAffected(plan, dir, noop, { unregistered: ["src/a.ts", "docs/b.md"] })
    const step = relaxed.find((item) => item.name === "未登记业务改动")
    expect(step?.ok).toBe(true)
    expect(step?.detail).toContain("src/a.ts")
    expect(step?.detail).toContain("docs/b.md")
    const strict = await runAffected(plan, dir, noop, { strict: true, unregistered: ["src/a.ts"] })
    expect(strict.find((item) => item.name === "未登记业务改动")?.ok).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("未声明时声明步骤跳过，别名不生效", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "upgrade.test.ts"), "")
    const plan = planAffected(["src/upgrade/config-plan.ts"], dir)
    expect(plan.tests).toEqual([])
    expect(plan.unmatched).toEqual(["src/upgrade/config-plan.ts"])
    const steps = await runAffected(
      { sources: ["src/a.ts"], tests: [], docs: true, skills: false, templates: false, unmatched: [] },
      dir,
      () => ({ status: 0, stdout: "", stderr: "" }),
    )
    expect(steps.find((step) => step.name === "规范一致性")?.detail).toContain("未声明")
    expect(steps.find((step) => step.name === "仓库静态自检（preflight）")?.detail).toContain("未声明")
    expect(steps.find((step) => step.name === "改动行覆盖率")?.detail).toContain("未声明")
    expect(steps.some((step) => step.name === "验收声明")).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("声明结构非法时验收失败并指出字段", async () => {
    const dir = tempDir("fxts-tk-affected-")
    writeDeclaration(dir, { checks: { selfCheck: [] } })
    const steps = await runAffected(
      { sources: [], tests: [], docs: true, skills: false, templates: false, unmatched: [] },
      dir,
      () => ({ status: 0, stdout: "", stderr: "" }),
    )
    const declaration = steps.find((step) => step.name === "验收声明")
    expect(declaration?.ok).toBe(false)
    expect(declaration?.detail).toContain("checks.selfCheck")
    expect(steps.find((step) => step.name === "规范一致性")?.detail).toContain("声明无效")
    rmSync(dir, { recursive: true, force: true })
  })

  it("验收尾部提示按项目实际能力输出", () => {
    const dir = tempDir("fxts-tk-notice-")
    const skipped = [{ ok: true, detail: "跳过：未检测到本地 eslint" }]
    // 无 vitest、无全量门禁：不出现未映射与全量门禁提示，跳过项附启用指引
    const bare = verifyNoticeLines({ cwd: dir, unmatched: ["src/a.ts"], steps: skipped })
    expect(bare.some((line) => line.includes("未映射到测试"))).toBe(false)
    expect(bare.some((line) => line.includes("未覆盖"))).toBe(false)
    expect(bare.some((line) => line.includes("跳过项启用"))).toBe(true)
    // 有本地 vitest：输出未映射提示
    createLocalBin(dir, "vitest")
    const withVitest = verifyNoticeLines({ cwd: dir, unmatched: ["src/a.ts"], steps: [] })
    expect(withVitest.some((line) => line.includes("未映射到测试"))).toBe(true)
    // 声明了静态自检：输出全量门禁提示；无跳过步骤时不出现启用指引
    writeDeclaration(dir, { checks: { selfCheck: ["node", "scripts/verify.mjs", "--preflight"] } })
    const withGate = verifyNoticeLines({ cwd: dir, unmatched: [], steps: [] })
    expect(withGate.some((line) => line.includes("未覆盖"))).toBe(true)
    expect(withGate.some((line) => line.includes("跳过项启用"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("未声明 passWaivers 时静态自检不追加豁免参数", async () => {
    const dir = tempDir("fxts-tk-pass-waivers-")
    const calls: string[] = []
    writeDeclaration(dir, { checks: { selfCheck: ["node", "scripts/verify.mjs", "--preflight"] } })
    const runner = (command: string, args: string[]) => {
      calls.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    await runAffected(
      { sources: ["src/a.ts"], tests: [], docs: false, skills: false, templates: false, unmatched: [] },
      dir,
      runner,
      { waive: ["docs-readability"] },
    )
    const plain = calls.find((line) => line.includes("verify.mjs")) ?? ""
    expect(plain).not.toContain("--waive")
    expect(plain).not.toContain("--exclude")
    writeDeclaration(dir, { checks: { selfCheck: ["node", "scripts/verify.mjs", "--preflight"] }, passWaivers: true })
    calls.length = 0
    await runAffected(
      { sources: ["src/a.ts"], tests: [], docs: false, skills: false, templates: false, unmatched: [] },
      dir,
      runner,
      { waive: ["docs-readability"] },
    )
    const withWaiver = calls.find((line) => line.includes("verify.mjs")) ?? ""
    expect(withWaiver).toContain("--waive")
    expect(withWaiver).toContain("docs-readability")
    rmSync(dir, { recursive: true, force: true })
  })

  it("consistencyOn 含 sources 时纯源码改动也跑一致性", async () => {
    const dir = tempDir("fxts-tk-consistency-on-")
    const calls: string[] = []
    writeDeclaration(dir, { checks: { consistency: ["node", "scripts/check-consistency.mjs"] } })
    const runner = (command: string, args: string[]) => {
      calls.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    const plan = { sources: ["src/a.ts"], tests: [], docs: false, skills: false, templates: false, unmatched: [] }
    await runAffected(plan, dir, runner)
    expect(calls.some((line) => line.includes("check-consistency.mjs"))).toBe(false)
    writeDeclaration(dir, { checks: { consistency: ["node", "scripts/check-consistency.mjs"] }, consistencyOn: ["sources"] })
    calls.length = 0
    await runAffected(plan, dir, runner)
    expect(calls.some((line) => line.includes("check-consistency.mjs"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("非法 passWaivers 与 consistencyOn 报错并指出字段", async () => {
    const dir = tempDir("fxts-tk-decl-invalid-")
    const noop = () => ({ status: 0, stdout: "", stderr: "" })
    const plan = { sources: [], tests: [], docs: false, skills: false, templates: false, unmatched: [] }
    writeDeclaration(dir, { passWaivers: "yes" })
    const badWaivers = await runAffected(plan, dir, noop)
    expect(badWaivers.find((step) => step.name === "验收声明")?.detail).toContain("passWaivers")
    writeDeclaration(dir, { consistencyOn: ["unknown"] })
    const badFace = await runAffected(plan, dir, noop)
    expect(badFace.find((step) => step.name === "验收声明")?.detail).toContain("consistencyOn")
    rmSync(dir, { recursive: true, force: true })
  })

  it("本地工具探测止于工作区根，无工作区标记时不向上跨目录", () => {
    const root = tempDir("fxts-tk-workspace-")
    mkdirSync(join(root, ".git"), { recursive: true })
    createLocalBin(root, "vitest")
    const pkg = join(root, "packages", "app")
    mkdirSync(pkg, { recursive: true })
    expect(hasLocalBin(pkg, "vitest")).toBe(true)
    const loose = tempDir("fxts-tk-noworkspace-")
    createLocalBin(loose, "vitest")
    const child = join(loose, "sub")
    mkdirSync(child, { recursive: true })
    expect(hasLocalBin(child, "vitest")).toBe(false)
    expect(hasLocalBin(loose, "vitest")).toBe(true)
    rmSync(root, { recursive: true, force: true })
    rmSync(loose, { recursive: true, force: true })
  })

  it("本仓声明的补充测试路径全部真实存在", () => {
    const raw = JSON.parse(readFileSync("scripts/task-verify.json", "utf8")) as {
      testAliases: Record<string, string[]>
      testTriggers: Array<{ tests: string[] }>
    }
    const targets = new Set<string>([...Object.values(raw.testAliases).flat(), ...raw.testTriggers.flatMap((item) => item.tests)])
    expect(targets.size).toBeGreaterThan(0)
    for (const target of targets) expect(existsSync(target), target).toBe(true)
  })
})

describe("任务验收执行器工作目录规范化", () => {
  it("win32 下把子进程 cwd 盘符统一为大写，避免 Vite 系工具模块解析失配", () => {
    expect(canonicalCwdPath("d://repo//dir", "win32")).toBe("D://repo//dir")
    expect(canonicalCwdPath("/repo/dir", "linux")).toBe("/repo/dir")
  })
})

describe("自动推导测试映射", () => {
  it("按测试文件的相对导入自动推导映射，无需手工别名", () => {
    const dir = tempDir("fxts-tk-auto-map-")
    mkdirSync(join(dir, "src", "__tests__", "integration"), { recursive: true })
    writeFileSync(join(dir, "src", "feature.ts"), "export const value = 1\n", "utf8")
    writeFileSync(
      join(dir, "src", "__tests__", "integration", "feature-behavior.test.ts"),
      'import { value } from "../../feature"\n',
      "utf8",
    )
    const plan = planAffected(["src/feature.ts"], dir)
    expect(plan.tests).toContain("src/__tests__/integration/feature-behavior.test.ts")
    expect(plan.unmatched).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("目录索引导入与 .js 指向 .ts 的引用都能反查源码", () => {
    const dir = tempDir("fxts-tk-auto-map-index-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    mkdirSync(join(dir, "src", "usage"), { recursive: true })
    writeFileSync(join(dir, "src", "usage", "index.ts"), 'export * from "./config"\n', "utf8")
    writeFileSync(join(dir, "src", "usage", "config.ts"), "export const a = 1\n", "utf8")
    writeFileSync(join(dir, "src", "__tests__", "usage.test.ts"), 'import { a } from "../usage"\nimport { a as b } from "../usage/config.js"\n', "utf8")
    expect(planAffected(["src/usage/index.ts", "src/usage/config.ts"], dir).unmatched).toEqual([])
    expect(planAffected(["src/usage/index.ts"], dir).tests).toEqual(["src/__tests__/usage.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("仅由 testTriggers 覆盖的源码也视为已映射，不落入 unmatched", () => {
    const dir = tempDir("fxts-tk-auto-map-trigger-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    mkdirSync(join(dir, "src", "commands"), { recursive: true })
    writeFileSync(join(dir, "src", "commands", "shared.ts"), "export const shared = 1\n", "utf8")
    writeFileSync(join(dir, "src", "__tests__", "cli-golden.test.ts"), "")
    writeDeclaration(dir, { testTriggers: [{ prefix: "src/commands/", tests: ["src/__tests__/cli-golden.test.ts"] }] })
    const plan = planAffected(["src/commands/shared.ts"], dir)
    expect(plan.unmatched).toEqual([])
    expect(plan.tests).toEqual(["src/__tests__/cli-golden.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("纯类型声明与纯再导出 barrel 不要求和行为测试，普通空文件仍报未映射", () => {
    const dir = tempDir("fxts-tk-auto-map-type-barrel-")
    mkdirSync(join(dir, "src"), { recursive: true })
    writeFileSync(join(dir, "src", "types.ts"), "export interface Shape {\n  id: string\n}\n", "utf8")
    writeFileSync(join(dir, "src", "barrel.ts"), 'export { Shape } from "./types"\n', "utf8")
    writeFileSync(join(dir, "src", "runtime.ts"), "", "utf8")
    const plan = planAffected(["src/types.ts", "src/barrel.ts", "src/runtime.ts"], dir)
    expect(plan.unmatched).toEqual(["src/runtime.ts"])
    expect(plan.tests).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("未映射硬门", () => {
  it("源码改动未映射到测试时返回失败步骤并指出模块", async () => {
    const dir = tempDir("fxts-tk-unmatched-")
    const steps = await runAffected(
      { sources: ["src/orphan.ts"], tests: [], docs: false, skills: false, templates: false, unmatched: ["src/orphan.ts"] },
      dir,
      () => ({ status: 0, stdout: "", stderr: "" }),
    )
    const gate = steps.find((step) => step.name === "源码测试映射")
    expect(gate?.ok).toBe(false)
    expect(gate?.detail).toContain("src/orphan.ts")
    rmSync(dir, { recursive: true, force: true })
  })
})
