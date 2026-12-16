// 改动面验收：测试映射与检查编排（用假 runner，不实际跑 eslint / vitest）
import { describe, expect, it } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createDefaultRunner, defaultRunner, formatVerifySummaryLine, planAffected, runAffected, verifyTask, type Runner, type StepProgressEvent } from "../task/verify-task"
import { markPlanShown } from "../task/plan"
import { tempDir } from "./helpers"

// 临时仓内造一个本地工具入口，命中「项目已安装该工具」的现场
function createLocalBin(dir: string, name: string): void {
  const bin = join(dir, "node_modules", ".bin")
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, process.platform === "win32" ? `${name}.cmd` : name), "")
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

  it("config-plan 按别名映射到 upgrade 测试，不列 unmatched", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "upgrade.test.ts"), "")
    const plan = planAffected(["src/upgrade/config-plan.ts"], dir)
    expect(plan.unmatched).toEqual([])
    expect(plan.tests).toEqual(["src/__tests__/upgrade.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("异名源文件按别名映射到各自测试，不列 unmatched", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    // 覆盖全部异名别名涉及的目标测试：缺任一文件即视为映射落空
    const targets = [
      "docs-nav.test.ts",
      "docs-config.test.ts",
      "skills.test.ts",
      "version-status.test.ts",
      "upgrade.test.ts",
      "usage-hooks.test.ts",
      "usage-agents.test.ts",
      "changelog-audit.test.ts",
      "docs-dist.test.ts",
      "docs-ignore.test.ts",
      "docs-migrate.test.ts",
      "docs-titles.test.ts",
      "privacy-scan.test.ts",
      "rules-select.test.ts",
      "rules-sync.test.ts",
      "scope-decide.test.ts",
      "scope-glob.test.ts",
      "scope-linkage.test.ts",
      "scope-print.test.ts",
      "skills-delivery.test.ts",
      "skills-gate.test.ts",
      "skills-list.test.ts",
      "skills-matrix.test.ts",
      "skills-summary.test.ts",
      "usage-record.test.ts",
      "usage-upload.test.ts",
      "usage-interactive.test.ts",
      "usage-dsh.test.ts",
      "bom-fix.test.ts",
      "privacy-paths.test.ts",
      "scope-edit.test.ts",
      "scope-resolve.test.ts",
      "scope-plan.test.ts",
      "skills-project-delivery.test.ts",
    ]
    for (const name of targets) writeFileSync(join(dir, "src", "__tests__", name), "")
    const sources = [
      "src/docs/nav-format.ts",
      "src/skill/state.ts",
      "src/upgrade/data.ts",
      "src/usage/adapters/standard.ts",
      "src/usage/transcript.ts",
      "src/changelog/audit.ts",
      "src/docs/dist.ts",
      "src/docs/ignore.ts",
      "src/docs/migrate.ts",
      "src/docs/nav.ts",
      "src/docs/titles.ts",
      "src/privacy/scan.ts",
      "src/rule/select.ts",
      "src/rule/sync.ts",
      "src/scope/decide.ts",
      "src/scope/glob.ts",
      "src/scope/linkage.ts",
      "src/scope/print.ts",
      "src/skill/delivery.ts",
      "src/skill/gate.ts",
      "src/skill/list.ts",
      "src/skill/matrix.ts",
      "src/skill/summary.ts",
      "src/usage/record.ts",
      "src/usage/upload.ts",
      "src/usage/interactive.ts",
      "src/usage/adapters/dsh.ts",
      "src/read-text.ts",
      "src/skill/source/paths.ts",
      "src/privacy/paths.ts",
      "src/scope/edit.ts",
      "src/scope/paths.ts",
      "src/scope/plan.ts",
      "src/skill/plan.ts",
    ]
    for (const source of sources) {
      const plan = planAffected([source], dir)
      expect(plan.unmatched, source).toEqual([])
      expect(plan.tests.length, source).toBeGreaterThan(0)
    }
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

  it("技能触达且项目具备能力时补技能 lint、规范一致性与文档一致性测试", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "skills"), { recursive: true })
    mkdirSync(join(dir, "scripts"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "scripts", "check-consistency.mjs"), "")
    writeFileSync(join(dir, "src", "__tests__", "docs-consistency.test.ts"), "")
    createLocalBin(dir, "vitest")
    const flat: string[] = []
    const runner = (command: string, args: string[]) => {
      flat.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    await runAffected({ sources: [], tests: [], docs: false, skills: true, templates: false, unmatched: [] }, dir, runner)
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
    expect(steps.find((step) => step.name === "规范一致性")?.detail).toContain("跳过")
    expect(steps.find((step) => step.name === "映射测试")?.detail).toContain("跳过")
    expect(flat.some((line) => line.includes("check-consistency.mjs"))).toBe(false)
    expect(flat.some((line) => line.startsWith("vitest"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("项目内规则入口改动映射到规则同步测试", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "rules-sync.test.ts"), "")
    const plan = planAffected([".trae/rules/agents.md"], dir)
    expect(plan.tests).toEqual(["src/__tests__/rules-sync.test.ts"])
    rmSync(dir, { recursive: true, force: true })
  })

  it("规则页与规则模板映射到 CLI 快照测试", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "cli-golden.test.ts"), "")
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
    for (const path of ["src/commands/task.ts", "src/cli-main.ts"]) {
      const plan = planAffected([path], dir)
      expect(plan.tests, path).toContain("src/__tests__/options-matrix.test.ts")
    }
    rmSync(dir, { recursive: true, force: true })
  })

  it("文档触达且存在文档站时补文档站构建", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "docs", ".vitepress"), { recursive: true })
    writeFileSync(join(dir, "docs", ".vitepress", "config.ts"), "")
    createLocalBin(dir, "vitepress")
    const flat: string[] = []
    const runner = (command: string, args: string[]) => {
      flat.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    await runAffected({ sources: [], tests: [], docs: true, skills: false, templates: false, unmatched: [] }, dir, runner)
    expect(flat.some((line) => line.includes("vitepress") && line.includes("build docs"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("文档触达但没有文档站时显式跳过文档校验与构建", async () => {
    const dir = tempDir("fxts-tk-affected-")
    const flat: string[] = []
    const runner = (command: string, args: string[]) => {
      flat.push([command, ...args].join(" "))
      return { status: 0, stdout: "", stderr: "" }
    }
    const steps = await runAffected({ sources: [], tests: [], docs: true, skills: false, templates: false, unmatched: [] }, dir, runner)
    expect(steps.find((step) => step.name === "文档校验")?.detail).toContain("跳过")
    expect(steps.find((step) => step.name === "文档站构建")?.detail).toContain("跳过")
    expect(flat.some((line) => line.includes("vitepress"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("源码改动时映射测试带覆盖率并跑改动行门禁", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "scripts"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "scripts", "check-coverage.mjs"), "")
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
    const plan = planAffected(["src/task/archive.ts"], dir)
    expect(plan.tests).toEqual(["src/__tests__/archive-task.test.ts"])
    expect(plan.unmatched).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("scripts 校验脚本映射到对应测试", () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "src", "__tests__", "coverage-gate.test.ts"), "")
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
    mkdirSync(join(dir, "src"), { recursive: true })
    writeFileSync(join(dir, "src", "alpha.ts"), "")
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
    mkdirSync(join(dir, "scripts"), { recursive: true })
    mkdirSync(join(dir, "docs", ".vitepress"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "scripts", "check-consistency.mjs"), "")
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
    for (const name of ["改动文件 lint", "技能规范 lint", "规范一致性", "文档校验", "映射测试", "任务档体检"]) {
      expect(steps.find((step) => step.name === name)?.ok).toBe(false)
    }
    rmSync(dir, { recursive: true, force: true })
  })

  it("映射测试未通过时跳过覆盖率检查，不引导全量命令", async () => {
    const dir = tempDir("fxts-tk-affected-")
    mkdirSync(join(dir, "scripts"), { recursive: true })
    mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
    writeFileSync(join(dir, "scripts", "check-coverage.mjs"), "")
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
})
