// 构建触发面：测试文件不触发构建，源码、构建配置与 tsconfig 仍触发
import { describe, expect, it } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { archivePrefixes, blockingWorkingTreeChanges, fullRunIntentProblem, hasArchiveChange, isTransientFailure, parsePorcelainZ, runProcessCaptured, shouldBlockFullRun, touchesBuild, touchesSurface } from "../../scripts/verify-logic.mjs"
import { localNodeToolEntry, runAffected, type Runner } from "../task/verify-task"
import { tempDir } from "./helpers"

describe("task verify 映射测试调用", () => {
  it("存在本地 vitest 入口时以 node 直启并保留覆盖率与套件参数", () => {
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
      runAffected(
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
    for (const name of ["src/__tests__/trash.test.ts", "src/skill/__tests__/helper.ts", "src/foo.test.ts"]) {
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

describe("verify 子进程输出转发", () => {
  it("live 时 stdout / stderr 首块在进程结束前到达，且完整文本仍被收集", async () => {
    let resolved = false
    let markStdout!: () => void
    let markStderr!: () => void
    const stdoutFirst = new Promise<void>((resolve) => (markStdout = resolve))
    const stderrFirst = new Promise<void>((resolve) => (markStderr = resolve))
    const outChunks: string[] = []
    const errChunks: string[] = []
    const script = [
      "process.stdout.write('first-out\\n')",
      "process.stderr.write('first-err\\n')",
      "setTimeout(() => { process.stdout.write('second-out\\n'); process.stderr.write('second-err\\n') }, 120)",
    ].join(";")
    const pending = runProcessCaptured(process.execPath, ["-e", script], {
      live: true,
      stdoutSink: {
        write(chunk: string) {
          outChunks.push(chunk)
          if (chunk.includes("first-out")) markStdout()
        },
      },
      stderrSink: {
        write(chunk: string) {
          errChunks.push(chunk)
          if (chunk.includes("first-err")) markStderr()
        },
      },
    }).then((result) => {
      resolved = true
      return result
    })
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("超时：首块未在进程结束前转发")), 2000))
    await Promise.race([Promise.all([stdoutFirst, stderrFirst]), timeout])
    expect(resolved).toBe(false)
    const result = await pending
    expect(resolved).toBe(true)
    expect(result.code).toBe(0)
    expect(result.stdout).toContain("first-out")
    expect(result.stdout).toContain("second-out")
    expect(result.stderr).toContain("first-err")
    expect(result.stderr).toContain("second-err")
    expect(outChunks.join("")).toContain("first-out")
    expect(errChunks.join("")).toContain("first-err")
  })

  it("非 live 只收集输出，不向目标流写入", async () => {
    const outChunks: string[] = []
    const errChunks: string[] = []
    const script = "process.stdout.write('quiet-out'); process.stderr.write('quiet-err')"
    const result = await runProcessCaptured(process.execPath, ["-e", script], {
      live: false,
      stdoutSink: { write(chunk: string) { outChunks.push(chunk) } },
      stderrSink: { write(chunk: string) { errChunks.push(chunk) } },
    })
    expect(result.code).toBe(0)
    expect(result.stdout).toBe("quiet-out")
    expect(result.stderr).toBe("quiet-err")
    expect(outChunks).toHaveLength(0)
    expect(errChunks).toHaveLength(0)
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
