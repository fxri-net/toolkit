// 统一子进程执行器契约：维护脚本（scripts/child-process.mjs）与 CLI（src/child-process.ts）共用同一套用例
import { describe, expect, it } from "vitest"
import { runChild as runScriptChild } from "../../scripts/child-process.mjs"
import { runChild as runCliChild, type ChildRunOptions, type ChildRunResult, type OutputSink } from "../child-process"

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
