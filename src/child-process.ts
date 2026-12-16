// CLI 侧统一子进程执行器：长耗时任务实时转发输出；需要重试或失败诊断时边转发边捕获；
// 短查询与机器消费只捕获；无需解析且依赖 TTY 交互的命令直接继承 stdio。
import { spawn } from "node:child_process"

export type ChildOutputMode = "live" | "prefix" | "capture" | "inherit"

// 写入目标流的最小接口：测试可注入内存收集器
export interface OutputSink {
  write(chunk: string): unknown
}

export interface ChildHeartbeat {
  intervalMs: number
  label?: string
  sink?: OutputSink
}

export interface ChildRunOptions {
  command: string
  args?: string[]
  cwd?: string
  env?: NodeJS.ProcessEnv
  shell?: boolean
  mode?: ChildOutputMode
  prefix?: string
  stdoutSink?: OutputSink
  stderrSink?: OutputSink
  heartbeat?: ChildHeartbeat
}

export interface ChildRunResult {
  code: number
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  seconds: number
  error?: string
}

// 安全写入目标流：下游管道关闭（EPIPE 等）时不阻断子进程与其余输出
function safeWrite(sink: OutputSink | undefined, text: string): void {
  if (!sink || !text) return
  try {
    sink.write(text)
  } catch {
    // 下游提前结束（如管道接 head）属正常场景，由进程退出码表达结果
  }
}

// 行前缀写入器：每个新行只加一次前缀，末尾半行在流结束时补齐换行
function createPrefixWriter(prefix: string, sink: OutputSink | undefined): { write(chunk: string): void; flush(): void } {
  let atLineStart = true
  return {
    write(chunk) {
      let out = ""
      for (const char of chunk) {
        if (atLineStart) {
          out += prefix
          atLineStart = false
        }
        out += char
        if (char === "\n") atLineStart = true
      }
      safeWrite(sink, out)
    },
    flush() {
      if (!atLineStart) {
        safeWrite(sink, "\n")
        atLineStart = true
      }
    },
  }
}

// 静默心跳：长任务无输出超过间隔时写一条换行提示，CI 日志不用 \r 覆盖
function startHeartbeat(
  heartbeat: ChildHeartbeat | undefined,
  defaultSink: OutputSink | undefined,
  startedAt: number,
  getLastOutputAt: () => number,
): () => void {
  const interval = heartbeat?.intervalMs ?? 0
  if (!heartbeat || !(interval > 0)) return () => {}
  const sink = heartbeat.sink ?? defaultSink
  const label = heartbeat.label ?? "子进程"
  const timer = setInterval(() => {
    if (Date.now() - getLastOutputAt() < interval) return
    const elapsed = Math.max(0, Math.round((Date.now() - startedAt) / 1000))
    safeWrite(sink, `\n[${label}] 仍在运行，已用时 ${elapsed}s\n`)
  }, interval)
  timer.unref?.()
  return () => clearInterval(timer)
}

/**
 * 运行子进程并按输出模式处理日志：live / prefix 实时转发并捕获；capture 只捕获；inherit 继承 stdio。
 */
export function runChild(options: ChildRunOptions): Promise<ChildRunResult> {
  const args = options.args ?? []
  const mode = options.mode ?? "capture"
  const startedAt = Date.now()
  if (!["live", "prefix", "capture", "inherit"].includes(mode)) {
    return Promise.reject(new Error(`未知子进程输出模式：${mode}`))
  }

  if (mode === "inherit") {
    return new Promise((resolve) => {
      const child = spawn(options.command, args, {
        cwd: options.cwd,
        env: options.env,
        shell: options.shell,
        stdio: "inherit",
      })
      let settled = false
      const finish = (result: ChildRunResult): void => {
        if (settled) return
        settled = true
        resolve(result)
      }
      child.on("error", (err) => {
        const text = String(err)
        finish({ code: 1, signal: null, stdout: "", stderr: text, seconds: (Date.now() - startedAt) / 1000, error: text })
      })
      child.on("close", (code, signal) => {
        finish({ code: code ?? 1, signal: signal ?? null, stdout: "", stderr: "", seconds: (Date.now() - startedAt) / 1000 })
      })
    })
  }

  const live = mode === "live" || mode === "prefix"
  const stdoutSink = options.stdoutSink ?? process.stdout
  const stderrSink = options.stderrSink ?? process.stderr
  const env: NodeJS.ProcessEnv = { ...(options.env ?? process.env) }
  // 管道会让子进程失去 TTY；本地交互终端下尽量保留颜色，CI 非 TTY 不受影响
  if (live && !("FORCE_COLOR" in env) && !("NO_COLOR" in env) && (process.stdout.isTTY || process.stderr.isTTY)) {
    env.FORCE_COLOR = "1"
  }

  return new Promise((resolve) => {
    const stdoutWriter = mode === "prefix" ? createPrefixWriter(options.prefix ?? "", stdoutSink) : null
    const stderrWriter = mode === "prefix" ? createPrefixWriter(options.prefix ?? "", stderrSink) : null
    let stdout = ""
    let stderr = ""
    let lastOutputAt = Date.now()
    let settled = false
    const child = spawn(options.command, args, {
      cwd: options.cwd,
      env,
      shell: options.shell,
      stdio: ["ignore", "pipe", "pipe"],
    })
    const stopHeartbeat = startHeartbeat(options.heartbeat, stderrSink, startedAt, () => lastOutputAt)
    const finish = (result: ChildRunResult): void => {
      if (settled) return
      settled = true
      stopHeartbeat()
      stdoutWriter?.flush()
      stderrWriter?.flush()
      resolve(result)
    }
    child.stdout?.setEncoding("utf8")
    child.stderr?.setEncoding("utf8")
    child.stdout?.on("data", (chunk) => {
      const text = String(chunk)
      stdout += text
      lastOutputAt = Date.now()
      if (!live) return
      if (stdoutWriter) stdoutWriter.write(text)
      else safeWrite(stdoutSink, text)
    })
    child.stderr?.on("data", (chunk) => {
      const text = String(chunk)
      stderr += text
      lastOutputAt = Date.now()
      if (!live) return
      if (stderrWriter) stderrWriter.write(text)
      else safeWrite(stderrSink, text)
    })
    child.on("error", (err) => {
      const text = String(err)
      if (live) {
        if (stderrWriter) {
          stderrWriter.write(text)
          stderrWriter.flush()
        } else {
          safeWrite(stderrSink, text)
        }
      }
      finish({ code: 1, signal: null, stdout, stderr: `${stderr}${text}`, seconds: (Date.now() - startedAt) / 1000, error: text })
    })
    child.on("close", (code, signal) => {
      finish({ code: code ?? 1, signal: signal ?? null, stdout, stderr, seconds: (Date.now() - startedAt) / 1000 })
    })
  })
}
