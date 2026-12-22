// 统一子进程执行器契约：维护脚本（scripts/child-process.mjs）与 CLI（src/child-process.ts）共用同一套用例
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  listDescendantPids as listScriptDescendantPids,
  readLinuxProcessTable as readScriptLinuxProcessTable,
  runChild as runScriptChild,
} from "../../../scripts/child-process.mjs"
import {
  escapeWindowsShellArg,
  listDescendantPids as listCliDescendantPids,
  prepareWindowsShellInvocation,
  readLinuxProcessTable as readCliLinuxProcessTable,
  runChild as runCliChild,
  type ChildRunOptions,
  type ChildRunResult,
  type OutputSink,
} from "../../child-process"
import { tempDir } from "../helpers"

type Runner = (options: ChildRunOptions) => Promise<ChildRunResult>

const implementations: Array<[string, Runner]> = [
  ["scripts/child-process.mjs", runScriptChild as Runner],
  ["src/child-process.ts", runCliChild],
]

// 收集写入内容的流，供断言实时转发与心跳输出
function collector(): { sink: OutputSink; chunks: string[] } {
  const chunks: string[] = []
  return {
    chunks,
    sink: {
      write(chunk: string) {
        chunks.push(chunk)
      },
    },
  }
}

// 轮询等待条件成立：用于等待子进程写出 PID 文件与进程退出
async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return predicate()
}

// 进程是否仍存活：信号 0 只做存在性探测
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe("POSIX 进程树解析", () => {
  const table = ["  100   1", "  200 100", "  201 100", "  300 200", "  301 200", "  400 300", "bad line", ""].join("\n")

  it("按父子关系返回全部后代，后代在前、父进程在后", () => {
    for (const listDescendantPids of [listCliDescendantPids, listScriptDescendantPids]) {
      expect(listDescendantPids(100, table)).toEqual([400, 301, 300, 201, 200])
    }
  })

  it("无后代或进程表为空时返回空列表", () => {
    expect(listCliDescendantPids(999, table)).toEqual([])
    expect(listScriptDescendantPids(999, "")).toEqual([])
  })
})

describe("Linux 进程表读取", () => {
  it("从 /proc/<pid>/status 的 PPid 生成 pid/ppid 表并跳过异常条目", () => {
    const procRoot = tempDir("fxts-tk-proc-")
    mkdirSync(join(procRoot, "100"))
    writeFileSync(join(procRoot, "100", "status"), "Name:\tnode\nPPid:\t1\n", "utf8")
    mkdirSync(join(procRoot, "200"))
    writeFileSync(join(procRoot, "200", "status"), "Name:\tnode\nPPid:\t100\n", "utf8")
    mkdirSync(join(procRoot, "300"))
    mkdirSync(join(procRoot, "not-a-pid"))
    for (const readTable of [readCliLinuxProcessTable, readScriptLinuxProcessTable]) {
      const table = readTable(procRoot)
      expect(table.split("\n").sort()).toEqual(["100 1", "200 100"])
      expect(listCliDescendantPids(100, table)).toEqual([200])
      expect(readTable(join(procRoot, "missing"))).toBe("")
      expect(readTable(join(procRoot, "100", "status"))).toBe("")
    }
  })
})

describe("Windows shell 参数转义", () => {
  it("用双引号包裹参数并转义内部双引号，含元字符按字面量传递", () => {
    expect(escapeWindowsShellArg("src/a&b.ts")).toBe('"src/a&b.ts"')
    expect(escapeWindowsShellArg('a"b')).toBe('"a""b"')
    expect(escapeWindowsShellArg("a|b <c> ^d(e)")).toBe('"a|b <c> ^d(e)"')
  })

  it("拒绝无法安全转义的参数：百分号展开与换行 / NUL", () => {
    expect(escapeWindowsShellArg("%PATH%")).toBeNull()
    expect(escapeWindowsShellArg("a\nb")).toBeNull()
    expect(escapeWindowsShellArg("a\0b")).toBeNull()
  })

  it("prepareWindowsShellInvocation 统一转义命令与参数，遇危险字符返回错误", () => {
    expect(prepareWindowsShellInvocation("C:\\Program Files\\tool\\run.cmd", ["src/a&b.ts", "--x=1"])).toEqual({
      command: '"C:\\Program Files\\tool\\run.cmd"',
      args: ['"src/a&b.ts"', '"--x=1"'],
    })
    const bad = prepareWindowsShellInvocation("run.cmd", ["%COMSPEC%"])
    expect("error" in bad && bad.error).toContain("无法安全转义")
  })

  it.skipIf(process.platform !== "win32")("Windows shell 模式：含 & 参数按字面量传给 .cmd，危险参数被拒绝", async () => {
    const dir = tempDir("fxts-tk-shell-")
    writeFileSync(join(dir, "echoargs.js"), "process.stdout.write(JSON.stringify(process.argv.slice(2)))\n", "utf8")
    writeFileSync(join(dir, "echoargs.cmd"), '@node "%~dp0echoargs.js" %*\n', "utf8")
    const command = join(dir, "echoargs.cmd")
    const ok = await runCliChild({ command, args: ["src/a&b.ts"], cwd: dir, shell: true })
    expect(ok.code).toBe(0)
    expect(ok.stdout).toContain('["src/a&b.ts"]')
    const rejected = await runCliChild({ command, args: ["%PATH%"], cwd: dir, shell: true })
    expect(rejected.code).toBe(1)
    expect(rejected.stderr).toContain("无法安全转义")
  })
})

describe.each(implementations)("runChild 契约（%s）", (_name, runChild) => {
  it("live 时 stdout / stderr 首块在进程结束前到达，且完整文本仍被收集", async () => {
    let resolved = false
    let markStdout!: () => void
    let markStderr!: () => void
    const stdoutFirst = new Promise<void>((resolve) => (markStdout = resolve))
    const stderrFirst = new Promise<void>((resolve) => (markStderr = resolve))
    const out = collector()
    const err = collector()
    const script = [
      "process.stdout.write('first-out\\n')",
      "process.stderr.write('first-err\\n')",
      "setTimeout(() => { process.stdout.write('second-out\\n'); process.stderr.write('second-err\\n') }, 120)",
    ].join(";")
    const pending = runChild({
      command: process.execPath,
      args: ["-e", script],
      mode: "live",
      stdoutSink: {
        write(chunk: string) {
          out.chunks.push(chunk)
          if (chunk.includes("first-out")) markStdout()
        },
      },
      stderrSink: {
        write(chunk: string) {
          err.chunks.push(chunk)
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
    expect(result.stdout).toBe("first-out\nsecond-out\n")
    expect(result.stderr).toBe("first-err\nsecond-err\n")
    expect(out.chunks.join("")).toContain("first-out")
    expect(err.chunks.join("")).toContain("first-err")
  })

  it("capture 只收集输出，不向目标流写入", async () => {
    const out = collector()
    const err = collector()
    const result = await runChild({
      command: process.execPath,
      args: ["-e", "process.stdout.write('quiet-out'); process.stderr.write('quiet-err')"],
      mode: "capture",
      stdoutSink: out.sink,
      stderrSink: err.sink,
    })
    expect(result.code).toBe(0)
    expect(result.stdout).toBe("quiet-out")
    expect(result.stderr).toBe("quiet-err")
    expect(out.chunks).toHaveLength(0)
    expect(err.chunks).toHaveLength(0)
  })

  it("prefix 为每个新行加一次前缀，跨 chunk 半行不重复加且结束后补齐换行", async () => {
    const out = collector()
    const err = collector()
    const script = [
      "process.stdout.write('a\\nb')",
      "setTimeout(() => { process.stdout.write('\\nc\\n'); process.stderr.write('e1\\ne2') }, 80)",
    ].join(";")
    const result = await runChild({
      command: process.execPath,
      args: ["-e", script],
      mode: "prefix",
      prefix: "[步骤] ",
      stdoutSink: out.sink,
      stderrSink: err.sink,
    })
    expect(result.code).toBe(0)
    expect(out.chunks.join("")).toBe("[步骤] a\n[步骤] b\n[步骤] c\n")
    expect(err.chunks.join("")).toBe("[步骤] e1\n[步骤] e2\n")
  })

  it("静默超过心跳间隔时输出一条仍在运行提示", async () => {
    const out = collector()
    const err = collector()
    const result = await runChild({
      command: process.execPath,
      args: ["-e", "setTimeout(() => process.stdout.write('done'), 180)"],
      mode: "live",
      stdoutSink: out.sink,
      stderrSink: err.sink,
      heartbeat: { intervalMs: 50, label: "长任务", sink: err.sink },
    })
    expect(result.code).toBe(0)
    expect(result.stdout).toBe("done")
    expect(err.chunks.join("")).toContain("[长任务] 仍在运行")
  })

  it("未传 timeoutMs 时不设默认超时，慢命令可正常跑完", async () => {
    const result = await runChild({
      command: process.execPath,
      args: ["-e", "setTimeout(() => process.stdout.write('done'), 250)"],
      mode: "capture",
    })
    expect(result.code).toBe(0)
    expect(result.stdout).toBe("done")
    expect(result.error).toBeUndefined()
  })

  it("AbortSignal 触发时终止整个子进程树，不残留孙进程", async () => {
    const dir = tempDir("fxts-tk-child-tree-")
    const pidFile = join(dir, "grandchild.pid")
    const script = [
      "const { spawn } = require('node:child_process')",
      "const { writeFileSync } = require('node:fs')",
      "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })",
      `writeFileSync(${JSON.stringify(pidFile)}, String(child.pid))`,
      "setInterval(() => {}, 1000)",
    ].join(";")
    let grandchildPid = 0
    try {
      const controller = new AbortController()
      const pending = runChild({
        command: process.execPath,
        args: ["-e", script],
        mode: "capture",
        signal: controller.signal,
      })
      // 文件出现不代表内容已落盘：轮询到能读到有效 PID 再继续，避免读到空内容
      expect(
        await waitFor(() => {
          try {
            const pid = Number(readFileSync(pidFile, "utf8").trim())
            if (pid <= 0) return false
            grandchildPid = pid
            return true
          } catch {
            return false
          }
        }),
      ).toBe(true)
      expect(grandchildPid).toBeGreaterThan(0)
      expect(isAlive(grandchildPid)).toBe(true)
      controller.abort()
      const result = await pending
      expect(result.code).not.toBe(0)
      expect(result.error).toContain("取消")
      expect(await waitFor(() => !isAlive(grandchildPid), 3000)).toBe(true)
    } finally {
      if (grandchildPid > 0) {
        try {
          process.kill(grandchildPid, "SIGKILL")
        } catch {
          // 已退出时忽略清理失败
        }
      }
    }
  })

  it("非 Windows 平台路径同样能强制终止子进程", async () => {
    const original = process.platform
    Object.defineProperty(process, "platform", { value: "linux" })
    try {
      const result = await runChild({
        command: process.execPath,
        args: ["-e", "setTimeout(() => {}, 1000)"],
        mode: "capture",
        timeoutMs: 120,
      })
      expect(result.code).not.toBe(0)
      expect(result.error).toContain("超时")
    } finally {
      Object.defineProperty(process, "platform", { value: original })
    }
  })

  it("timeoutMs 到点终止子进程并保留已产出的输出与诊断", async () => {
    const out = collector()
    const err = collector()
    const result = await runChild({
      command: process.execPath,
      args: ["-e", "process.stdout.write('partial'); setTimeout(() => {}, 1000)"],
      mode: "live",
      stdoutSink: out.sink,
      stderrSink: err.sink,
      timeoutMs: 80,
    })
    expect(result.code).not.toBe(0)
    expect(result.error).toContain("超时")
    expect(result.stderr).toContain(result.error ?? "")
    expect(result.stdout).toContain("partial")
    expect(err.chunks.join("")).toContain(result.error ?? "")
  })

  it("AbortSignal 触发后终止子进程并返回取消诊断", async () => {
    const err = collector()
    const controller = new AbortController()
    const pending = runChild({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 1000)"],
      mode: "live",
      stderrSink: err.sink,
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 60)
    const result = await pending
    expect(result.code).not.toBe(0)
    expect(result.error).toContain("取消")
    expect(result.stderr).toContain(result.error ?? "")
    expect(err.chunks.join("")).toContain(result.error ?? "")
  })

  it("已取消的 AbortSignal 不启动子进程，直接返回取消结果", async () => {
    const controller = new AbortController()
    controller.abort()
    const result = await runChild({
      command: process.execPath,
      args: ["-e", "process.stdout.write('should-not-run')"],
      mode: "capture",
      signal: controller.signal,
    })
    expect(result.code).not.toBe(0)
    expect(result.error).toContain("取消")
    expect(result.stdout).toBe("")
    expect(result.seconds).toBe(0)
  })

  it("已取消信号在 live / prefix 模式下也写诊断到 stderr", async () => {
    const controller = new AbortController()
    controller.abort()
    const liveErr = collector()
    const live = await runChild({
      command: process.execPath,
      args: ["-e", "0"],
      mode: "live",
      stderrSink: liveErr.sink,
      signal: controller.signal,
    })
    expect(live.error).toContain("取消")
    expect(liveErr.chunks.join("")).toContain("取消")
    const prefixErr = collector()
    const prefixed = await runChild({
      command: process.execPath,
      args: ["-e", "0"],
      mode: "prefix",
      prefix: "[任务] ",
      stderrSink: prefixErr.sink,
      signal: controller.signal,
    })
    expect(prefixed.error).toContain("取消")
    expect(prefixErr.chunks.join("")).toBe("[任务] 子进程已取消（AbortSignal）\n")
  })

  it("inherit 模式超时与取消会终止子进程并返回诊断", async () => {
    const timed = await runChild({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 1000)"],
      mode: "inherit",
      timeoutMs: 80,
    })
    expect(timed.code).not.toBe(0)
    expect(timed.error).toContain("超时")
    expect(timed.stderr).toContain("超时")

    const controller = new AbortController()
    const pending = runChild({
      command: process.execPath,
      args: ["-e", "setTimeout(() => {}, 1000)"],
      mode: "inherit",
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 60)
    const aborted = await pending
    expect(aborted.code).not.toBe(0)
    expect(aborted.error).toContain("取消")
  })

  it("inherit 模式启动失败返回错误诊断", async () => {
    const result = await runChild({ command: "fxri-no-such-command-for-test", args: [], mode: "inherit" })
    expect(result.code).not.toBe(0)
    expect(result.error).toBeTruthy()
    expect(result.stderr).toContain(result.error ?? "")
  })

  it("prefix 模式超时保留已产出行并补充终止诊断", async () => {
    const out = collector()
    const err = collector()
    const result = await runChild({
      command: process.execPath,
      args: ["-e", "process.stdout.write('part'); setTimeout(() => {}, 1000)"],
      mode: "prefix",
      prefix: "[步] ",
      stdoutSink: out.sink,
      stderrSink: err.sink,
      timeoutMs: 80,
    })
    expect(result.code).not.toBe(0)
    expect(result.error).toContain("超时")
    expect(out.chunks.join("")).toContain("[步] part")
    expect(err.chunks.join("")).toContain("[步] 子进程超时")
  })

  it("子进程启动失败返回非零并保留错误，live 时同步写到 stderr", async () => {
    const err = collector()
    const result = await runChild({
      command: "fxri-no-such-command-for-test",
      args: [],
      mode: "live",
      stdoutSink: collector().sink,
      stderrSink: err.sink,
    })
    expect(result.code).not.toBe(0)
    expect(result.error).toBeTruthy()
    expect(result.stderr).toContain(result.error ?? "")
    expect(err.chunks.join("")).toContain(result.error ?? "")
  })

  it("inherit 模式正常执行且不捕获输出", async () => {
    const result = await runChild({ command: process.execPath, args: ["-e", "process.exit(0)"], mode: "inherit" })
    expect(result.code).toBe(0)
    expect(result.stdout).toBe("")
    expect(result.stderr).toBe("")
  })
})
