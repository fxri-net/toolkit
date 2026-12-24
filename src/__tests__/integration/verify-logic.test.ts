// 构建触发面：测试文件不触发构建，源码、构建配置与 tsconfig 仍触发
import { describe, expect, it } from "vitest"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { archivePrefixes, blockingOnlyActiveTasks, blockingWorkingTreeChanges, canonicalCwdPath, duplicateStepDefinitions, failedTestFilesFromReport, fullRunIntentProblem, hasArchiveChange, isTransientFailure, parsePorcelainZ, preflightWorktreeGuard, REPO_CHECK_FILES, runPhaseSteps, runSerialSteps, shouldBlockFullRun, targetedRetryArgs, touchesBuild, touchesRepoCheckSurface, touchesSurface } from "../../../scripts/verify-logic.mjs"
import { canonicalCwdPath as taskCanonicalCwdPath, localNodeToolEntry, runAffected, type Runner } from "../../task/verify-task"
import { tempDir } from "../helpers"

describe("task verify 映射测试调用", () => {
  it("仓库契约测试声明与 REPO_CHECK_FILES 的测试文件项一致", () => {
    const declaration = JSON.parse(readFileSync(join(process.cwd(), "scripts", "task-verify.json"), "utf8")) as { repoCheckTests?: string[] }
    expect(declaration.repoCheckTests ?? []).toEqual(REPO_CHECK_FILES.filter((file: string) => file.endsWith(".test.ts")))
  })

  it("concepts 改动映射到概念测试与路由测试", () => {
    const declaration = JSON.parse(readFileSync(join(process.cwd(), "scripts", "task-verify.json"), "utf8")) as {
      testTriggers?: Array<{ prefix?: string; tests: string[] }>
    }
    const trigger = (declaration.testTriggers ?? []).find((item) => item.prefix === "concepts/")
    expect(trigger?.tests ?? []).toEqual(["src/__tests__/integration/concept.test.ts", "src/__tests__/integration/concept-routing.test.ts"])
  })

  it("存在本地 vitest 入口时以 node 直启并保留覆盖率与套件参数", async () => {
    const dir = tempDir("fxts-tk-verify-runner-")
    try {
      mkdirSync(join(dir, "node_modules", "vitest"), { recursive: true })
      mkdirSync(join(dir, "node_modules", ".bin"), { recursive: true })
      mkdirSync(join(dir, "src", "__tests__"), { recursive: true })
      writeFileSync(join(dir, "node_modules", "vitest", "vitest.mjs"), "// fixture\n", "utf8")
      writeFileSync(join(dir, "node_modules", ".bin", process.platform === "win32" ? "vitest.cmd" : "vitest"), "", "utf8")
      writeFileSync(join(dir, "src", "__tests__", "sample.test.ts"), "", "utf8")
      const calls: Array<{ command: string; args: string[] }> = []
      const runner: Runner = (command, args) => {
        calls.push({ command, args })
        return { status: 0, stdout: "", stderr: "" }
      }
      await runAffected(
        { sources: ["src/a.ts"], tests: ["src/__tests__/sample.test.ts"], docs: false, skills: false, templates: false, unmatched: [] },
        dir,
        runner,
      )
      const call = calls.find((item) => item.command === process.execPath && item.args[0]?.endsWith("vitest.mjs"))
      expect(call).toBeTruthy()
      expect(call?.args).toContain("--coverage.include=src/a.ts")
      expect(call?.args).toContain("src/__tests__/sample.test.ts")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("缺少本地 vitest 入口时回退命令名", () => {
    const dir = tempDir("fxts-tk-verify-runner-fallback-")
    try {
      expect(localNodeToolEntry(dir, "vitest")).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("verify 工作区路径解析", () => {
  it("中文名未跟踪任务档解析为原路径并按状态豁免", () => {
    const entries = parsePorcelainZ("?? .tasks/active/202612/20261204-唐启云-任务.md\0")
    expect(entries).toEqual([{ path: ".tasks/active/202612/20261204-唐启云-任务.md" }])
    const path = entries[0]?.path ?? ""
    expect(blockingWorkingTreeChanges(entries, ".tasks", new Map([[path, "搁置"]]))).toHaveLength(0)
  })

  it("重命名条目同时取新旧路径", () => {
    expect(parsePorcelainZ("R  new.md\0old.md\0").map((entry) => entry.path)).toEqual(["new.md", "old.md"])
  })

  it("带空格路径不被拆断", () => {
    expect(parsePorcelainZ("?? dir/a b.md\0")).toEqual([{ path: "dir/a b.md" }])
  })
})

describe("verify 构建触发面", () => {
  it("测试文件不触发构建", () => {
    for (const name of ["src/__tests__/integration/trash.test.ts", "src/skill/__tests__/helper.ts", "src/foo.test.ts"]) {
      expect(touchesBuild(name), name).toBe(false)
    }
  })

  it("源码、构建配置与 tsconfig 触发构建", () => {
    for (const name of [
      "src/index.ts",
      "src/trash/store.ts",
      "package.json",
      "pnpm-lock.yaml",
      "tsup.config.ts",
      "tsup.dev.config.ts",
      "tsconfig.json",
      "tsconfig.typecheck.json",
    ]) {
      expect(touchesBuild(name), name).toBe(true)
    }
  })

  it("文档、技能、任务区与脚本不触发构建", () => {
    for (const name of ["docs/cli.md", "skills/README.md", "README.md", ".tasks/active/x.md", "scripts/verify.mjs"]) {
      expect(touchesBuild(name), name).toBe(false)
    }
  })
})

describe("verify 改动面判定", () => {
  it("--full 时忽略改动面，工作区干净也视为触及", () => {
    expect(touchesSurface(true, [], ["src/"])).toBe(true)
    expect(touchesSurface(true, null, ["docs/"], ["README.md"])).toBe(true)
  })

  it("普通口径按改动面判断，取不到改动面时保守触及", () => {
    expect(touchesSurface(false, ["src/a.ts"], ["src/"])).toBe(true)
    expect(touchesSurface(false, ["docs/a.md"], ["src/"])).toBe(false)
    expect(touchesSurface(false, ["README.md"], ["docs/"], ["README.md"])).toBe(true)
    expect(touchesSurface(false, null, ["src/"])).toBe(true)
  })
})

describe("verify 环境抖动判定", () => {  it("文件占用、权限与超时类错误判为可重试", () => {
    for (const text of [
      "Error: EPERM: operation not permitted, unlink 'docs/.temp/x.js'",
      "EBUSY: resource busy or locked",
      "ETXTBSY: text file is busy",
      "EACCES: permission denied",
      "Error: operation not permitted",
      "Error: resource busy",
      "The process cannot access the file because it is being used by another process",
      "Error: Test timed out in 30000ms.",
    ]) {
      expect(isTransientFailure(text), text).toBe(true)
    }
  })

  it("断言、类型错误与普通失败不重试", () => {
    for (const text of [
      "AssertionError: expected 1 to be 2",
      "error TS2345: Argument of type 'string' is not assignable",
      "✖ 规范一致性检查：缺少小节",
      "",
    ]) {
      expect(isTransientFailure(text), text).toBe(false)
    }
  })
})

describe("verify 单测定向重试样本", () => {
  const root = join(process.cwd(), "fixture-root")

  it("从 Vitest 报告提取失败文件并转为仓库根相对路径", () => {
    const report = JSON.stringify({
      testResults: [
        { status: "failed", name: join(root, "src", "__tests__", "alpha.test.ts") },
        { status: "passed", name: join(root, "src", "__tests__", "beta.test.ts") },
        { status: "failed", name: join(root, "src", "__tests__", "alpha.test.ts") },
      ],
    })
    expect(failedTestFilesFromReport(report, root)).toEqual(["src/__tests__/alpha.test.ts"])
  })

  it("报告损坏或没有失败项时返回空数组，交由整步重试兜底", () => {
    expect(failedTestFilesFromReport("{bad", root)).toEqual([])
    expect(failedTestFilesFromReport(JSON.stringify({ testResults: [{ status: "passed", name: join(root, "a.test.ts") }] }), root)).toEqual([])
  })

  it("定向重试参数去掉覆盖率与 JSON 报告开关并追加失败文件", () => {
    const args = [
      "run",
      "--coverage",
      "--coverage.include=src/a.ts",
      "--reporter=default",
      "--reporter=json",
      "--outputFile.json=.toolkit/cache/test-timing.json",
      "--exclude",
      "src/__tests__/integration/warn-threshold.test.ts",
    ]
    expect(targetedRetryArgs(args, ["src/__tests__/a.test.ts"])).toEqual([
      "run",
      "--reporter=default",
      "--exclude",
      "src/__tests__/integration/warn-threshold.test.ts",
      "src/__tests__/a.test.ts",
    ])
  })
})

describe("verify 门禁步骤重复注册守卫", () => {
  it("同 id 且同参数重复注册时返回重复项", () => {
    const duplicates = duplicateStepDefinitions([
      { id: "docs-check", label: "文档站全量校验", args: ["dist/cli.js", "docs", "check"] },
      { id: "docs-check", label: "文档站产物", args: ["dist/cli.js", "docs", "check"] },
    ])
    expect(duplicates).toHaveLength(1)
    expect(duplicates[0]).toMatchObject({ id: "docs-check", label: "文档站产物", firstLabel: "文档站全量校验" })
  })

  it("同 id 不同参数以及不同检查不误报", () => {
    expect(
      duplicateStepDefinitions([
        { id: "cli-smoke", label: "帮助", args: ["--help"] },
        { id: "cli-smoke", label: "任务帮助", args: ["task", "--help"] },
        { label: "无 id 步骤", args: ["a"] },
      ]),
    ).toEqual([])
  })

  it("无 id 同 label 同参数判重，缺省 args 按空数组归一", () => {
    const duplicates = duplicateStepDefinitions([{ label: "同一检查" }, { label: "同一检查", args: [] }])
    expect(duplicates).toHaveLength(1)
    expect(duplicates[0]?.label).toBe("同一检查")
  })
})

describe("verify 阶段编排", () => {
  const outcome = (label: string, code = 0, stdout = "", stderr = "", seconds = 0.1, retried = false) => ({
    result: { step: { label, id: label }, code, stdout, stderr, seconds },
    retried,
  })

  it("单步独占阶段实时输出且不重复回放", async () => {
    const logs: string[] = []
    const outs: string[] = []
    let seenLive: boolean | undefined
    const failures = await runPhaseSteps({
      label: "重步骤",
      steps: [{ label: "单元测试" }],
      runStep: async (_step: { label: string }, opts: { live: boolean }) => {
        seenLive = opts.live
        outs.push("streamed\n")
        return outcome("单元测试", 0, "captured-should-not-replay\n")
      },
      log: (text: string) => logs.push(text),
      writeOut: (text: string) => outs.push(text),
      writeErr: (text: string) => logs.push(`ERR:${text}`),
    })
    expect(seenLive).toBe(true)
    expect(outs).toEqual(["streamed\n"])
    expect(logs.some((line) => line.includes("开始（实时输出）"))).toBe(true)
    expect(failures).toEqual([])
  })

  it("并行阶段各自完成即输出，不等待最慢步骤", async () => {
    const outs: string[] = []
    let releaseSlow!: () => void
    const slow = new Promise<void>((resolve) => (releaseSlow = resolve))
    const pending = runPhaseSteps({
      label: "并行",
      steps: [{ label: "快" }, { label: "慢" }],
      runStep: async (step: { label: string }) => {
        if (step.label === "快") return outcome("快", 0, "fast\n")
        await slow
        return outcome("慢", 0, "slow\n")
      },
      log: () => {},
      writeOut: (text: string) => outs.push(text),
      writeErr: () => {},
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(outs.join("")).toContain("fast")
    expect(outs.join("")).not.toContain("slow")
    releaseSlow()
    await pending
    expect(outs.join("")).toContain("slow")
  })

  it("串行阶段实时输出、重试标记与失败收集，不重复回放", async () => {
    const logs: string[] = []
    const outs: string[] = []
    const liveFlags: boolean[] = []
    const failures = await runSerialSteps({
      steps: [{ label: "甲" }, { label: "乙" }],
      runStep: async (step: { label: string }, opts: { live: boolean }) => {
        liveFlags.push(opts.live)
        return outcome(step.label, step.label === "乙" ? 1 : 0, `captured-${step.label}`, "", 0.5, step.label === "乙")
      },
      log: (text: string) => logs.push(text),
      writeOut: (text: string) => outs.push(text),
      writeErr: () => {},
    })
    expect(liveFlags).toEqual([true, true])
    expect(outs).toEqual([])
    expect(logs.some((line) => line.includes("重试一次"))).toBe(true)
    expect(failures).toEqual(["乙"])
  })

  it("并行失败与授权豁免按门禁口径汇总", async () => {
    const logs: string[] = []
    const steps = [{ label: "失败步", id: "x" }, { label: "豁免步", id: "y" }]
    const failures = await runPhaseSteps({
      label: "并行",
      steps,
      runStep: async (step: { label: string; id?: string }) => ({
        result: { step, code: 1, stdout: "", stderr: "", seconds: 0.1 },
        retried: false,
      }),
      isWaived: (step: { id?: string }) => step.id === "y",
      log: (text: string) => logs.push(text),
      writeOut: () => {},
      writeErr: () => {},
    })
    expect(failures).toEqual(["失败步"])
    expect(logs.some((line) => line.includes("已按授权豁免"))).toBe(true)
    expect(logs.some((line) => line.includes("✖ 失败步 失败"))).toBe(true)
  })
})

describe("本地全量授权", () => {
  const ok = { allowFull: true, full: false, intent: "全量", reason: "任务级门禁漏了规则快照", kind: "任务级缺口", reasonTask: "20261203-示例任务", forced: false, attempts: 0 }

  it("未申请放行时不限制", () => {
    expect(fullRunIntentProblem({ ...ok, allowFull: false })).toBeNull()
  })

  it("--full 与 --allow-full 走同一全量意图门", () => {
    expect(fullRunIntentProblem({ ...ok, allowFull: false, full: true })).toBeNull()
    expect(fullRunIntentProblem({ ...ok, allowFull: false, full: true, intent: "" })).toContain("--full-intent")
    expect(fullRunIntentProblem({ ...ok, allowFull: false, full: true, intent: "任务级" })).toContain("task verify")
    expect(fullRunIntentProblem({ ...ok, allowFull: false, full: true, reason: "" })).toContain("--full-reason")
  })

  it("缺意图、非法意图或任务级意图都拒绝", () => {
    expect(fullRunIntentProblem({ ...ok, intent: "" })).toContain("--full-intent")
    expect(fullRunIntentProblem({ ...ok, intent: "随便" })).toContain("全量 / 任务级")
    expect(fullRunIntentProblem({ ...ok, intent: "任务级" })).toContain("task verify")
  })

  it("全量意图缺原因拒绝，有原因放行", () => {
    expect(fullRunIntentProblem({ ...ok, reason: "  " })).toContain("--full-reason")
    expect(fullRunIntentProblem(ok)).toBeNull()
  })

  it("原因必须分类；任务级缺口必须关联修复任务", () => {
    expect(fullRunIntentProblem({ ...ok, kind: "" })).toContain("--full-reason-kind")
    expect(fullRunIntentProblem({ ...ok, kind: "随便" })).toContain("发布前 / 任务级缺口")
    expect(fullRunIntentProblem({ ...ok, reasonTask: "" })).toContain("--full-reason-task")
    expect(fullRunIntentProblem({ ...ok, kind: "发布前", reasonTask: "" })).toBeNull()
  })

  it("自由文本不参与判定：只认意图、原因与频次等结构化字段", () => {
    // 函数签名不含授权原句，调用方无法把自然语言塞进判定
    expect(fullRunIntentProblem(ok)).toBeNull()
    expect(fullRunIntentProblem({ ...ok, reason: "   " })).toContain("--full-reason")
  })

  it("同批次两次后第三次须 --force", () => {
    expect(fullRunIntentProblem({ ...ok, attempts: 2 })).toContain("--force")
    expect(fullRunIntentProblem({ ...ok, attempts: 2, forced: true })).toBeNull()
  })
})

describe("本地全量闸门", () => {
  const tasksRel = ".tasks"
  const statusOf = (status: string) => new Map([[".tasks/active/202612/a.md", status]])
  const taskEntry = [{ path: ".tasks/active/202612/a.md" }]

  it("仅阻塞 / 搁置 / 待办任务档未提交时放行", () => {
    for (const status of ["阻塞", "搁置", "待办"]) {
      const gate = shouldBlockFullRun({ isCI: false, preflight: false, allowFull: false, entries: taskEntry, tasksRel, statusByPath: statusOf(status) })
      expect(gate.block, status).toBe(false)
    }
  })

  it("进行中、已完成任务档与其他未提交文件都拦", () => {
    for (const status of ["进行中", "已完成"]) {
      const gate = shouldBlockFullRun({ isCI: false, preflight: false, allowFull: false, entries: taskEntry, tasksRel, statusByPath: statusOf(status) })
      expect(gate.block, status).toBe(true)
    }
    for (const path of ["src/a.ts", "docs/a.md", ".tasks/archive/202612/20261202.md"]) {
      const gate = shouldBlockFullRun({ isCI: false, preflight: false, allowFull: false, entries: [{ path }], tasksRel, statusByPath: new Map() })
      expect(gate.block, path).toBe(true)
    }
  })

  it("阻断项全为 active 任务档时给出定向 stash 提示", () => {
    expect(blockingOnlyActiveTasks([".tasks/active/202612/a.md"], ".tasks")).toBe(true)
    expect(blockingOnlyActiveTasks([".tasks/active/202612/a.md", "src/a.ts"], ".tasks")).toBe(false)
    expect(blockingOnlyActiveTasks([".tasks/archive/202612/20261202.md"], ".tasks")).toBe(false)
    expect(blockingOnlyActiveTasks([], ".tasks")).toBe(false)
  })

  it("CI、预检口径与 --allow-full 不拦", () => {
    const entries = [{ path: "src/a.ts" }]
    const statusByPath = new Map()
    for (const flags of [
      { isCI: true, preflight: false, allowFull: false },
      { isCI: false, preflight: true, allowFull: false },
      { isCI: false, preflight: false, allowFull: true },
    ]) {
      expect(shouldBlockFullRun({ ...flags, entries, tasksRel, statusByPath }).block).toBe(false)
    }
  })
})

describe("预检工作区写副作用守护", () => {
  it("预检前后快照一致时通过", () => {
    const result = preflightWorktreeGuard("hash-a", "hash-a")
    expect(result.ok).toBe(true)
    expect(result.skipped).toBeUndefined()
  })

  it("预检期间受控文件被改写时失败并提示原因", () => {
    const result = preflightWorktreeGuard("hash-a", "hash-b")
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("发生变化")
    expect(result.detail).toContain("写副作用")
  })

  it("非 git 仓库或快照缺失时降级跳过并提示", () => {
    const result = preflightWorktreeGuard(null, "hash-b")
    expect(result.ok).toBe(true)
    expect(result.skipped).toBe(true)
    expect(result.detail).toContain("跳过")
  })
})

describe("提交归档路径判定", () => {
  it("当前任务区路径算归档变更", () => {
    expect(hasArchiveChange([".toolkit/task/archive/202612/20261216.md"], ".toolkit/task")).toBe(true)
  })

  it("历史旧默认归档路径在迁移后仍被承认", () => {
    expect(archivePrefixes(".toolkit/task")).toEqual([".toolkit/task/archive/", ".tasks/archive/"])
    expect(hasArchiveChange([".tasks/archive/202612/20261216.md"], ".toolkit/task")).toBe(true)
  })

  it("自定义任务区不把旧默认路径当归档", () => {
    expect(hasArchiveChange([".tasks/archive/202612/20261216.md"], "custom/tasks")).toBe(false)
    expect(hasArchiveChange(["skills/README.md"], ".toolkit/task")).toBe(false)
  })
})

describe("Windows 工作目录盘符规范化", () => {
  it("win32 下仅把盘符小写转大写，其余路径字符保持原样", () => {
    expect(canonicalCwdPath("d://repo//dir", "win32")).toBe("D://repo//dir")
    expect(canonicalCwdPath("C://repo//Dir", "win32")).toBe("C://repo//Dir")
    expect(canonicalCwdPath("d://repo//dir", "linux")).toBe("d://repo//dir")
  })

  it("verify-logic 与 verify-task 的盘符规范化结果一致", () => {
    for (const [dir, platform] of [
      ["d://repo//dir", "win32"],
      ["C://repo//Dir", "win32"],
      ["/repo/dir", "linux"],
    ] as const) {
      expect(taskCanonicalCwdPath(dir, platform)).toBe(canonicalCwdPath(dir, platform))
    }
  })
})

describe("仓库契约检查触达面", () => {
  it("自身测试、配置与映射实现改动都命中触达面，无关源码不命中", () => {
    const ownPaths = [
      "docs/cli/task.md",
      "src/task/verify-task.ts",
      "scripts/task-verify.json",
      "scripts/verify.mjs",
      "vitest.config.ts",
      "vitest.shared.ts",
      "vitest.repo.config.ts",
      "src/__tests__/integration/docs-consistency.test.ts",
      "src/__tests__/integration/concept-reference.test.ts",
      "src/__tests__/integration/mapping-coverage.test.ts",
    ]
    for (const path of ownPaths) expect(touchesRepoCheckSurface(false, [path]), path).toBe(true)
    expect(touchesRepoCheckSurface(false, ["src/task/commit.ts"])).toBe(false)
    expect(touchesRepoCheckSurface(true, ["src/task/commit.ts"])).toBe(true)
    expect(touchesRepoCheckSurface(false, null)).toBe(true)
  })
})
