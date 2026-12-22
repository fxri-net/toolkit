// CLI 侧统一子进程执行器：长耗时任务实时转发输出；需要重试或失败诊断时边转发边捕获；
// 短查询与机器消费只捕获；无需解析且依赖 TTY 交互的命令直接继承 stdio。
import { spawn, spawnSync, type ChildProcess } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { clearInterval, clearTimeout, setInterval, setTimeout } from "node:timers"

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
  timeoutMs?: number
  signal?: AbortSignal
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

// 超时 / 取消的统一诊断文案
function terminationMessage(kind: "timeout" | "abort", timeoutMs: number): string {
  return kind === "timeout" ? `子进程超时（${timeoutMs}ms）已终止` : "子进程已取消（AbortSignal）"
}

// 解析 ps 的 pid/ppid 输出，返回指定进程的全部后代 PID（后代在前、父进程在后）
export function listDescendantPids(pid: number, table: string): number[] {
  const children = new Map<number, number[]>()
  for (const line of table.split(/\r?\n/)) {
    const matched = /^\s*(\d+)\s+(\d+)\s*$/.exec(line)
    if (!matched) continue
    const child = Number(matched[1])
    const parent = Number(matched[2])
    const list = children.get(parent)
    if (list) list.push(child)
    else children.set(parent, [child])
  }
  const result: number[] = []
  const queue = [pid]
  while (queue.length > 0) {
    const parent = queue.shift()!
    for (const child of children.get(parent) ?? []) {
      result.push(child)
      queue.push(child)
    }
  }
  return result.reverse()
}

// 读取 Linux /proc 进程表：按 /proc/<pid>/status 的 PPid 生成 pid/ppid 行，缺 /proc 时返回空串
export function readLinuxProcessTable(procRoot = "/proc"): string {
  if (!existsSync(procRoot)) return ""
  let entries: string[]
  try {
    entries = readdirSync(procRoot)
  } catch {
    return ""
  }
  const lines: string[] = []
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue
    try {
      const status = readFileSync(join(procRoot, entry, "status"), "utf8")
      const matched = /^PPid:\s+(\d+)$/m.exec(status)
      if (matched) lines.push(`${entry} ${matched[1]}`)
    } catch {
      // 进程已退出或权限不足时跳过，避免单个条目中断整表读取
    }
  }
  return lines.join("\n")
}

// 读取系统进程表：Linux 优先直读 /proc，缺 /proc 或为空时回退 ps，都不可用返回空串
function readProcessTable(): string {
  if (process.platform === "linux") {
    const table = readLinuxProcessTable()
    if (table) return table
  }
  try {
    const result = spawnSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    return result.status === 0 && result.stdout ? result.stdout : ""
  } catch {
    return ""
  }
}

// 终止子进程及其全部后代：Windows 用 taskkill 递归强杀，POSIX 收集后代后逐级强杀，最后兜底直接终止
function terminateProcessTree(child: ChildProcess): void {
  const pid = child.pid
  if (pid && process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true })
    } catch {
      // taskkill 不可用时退回直接终止子进程
    }
  } else if (pid) {
    const table = readProcessTable()
    const descendants = table ? listDescendantPids(pid, table) : []
    for (const target of [...descendants, pid]) {
      try {
        process.kill(target, "SIGKILL")
      } catch {
        // 进程已退出时 kill 失败属正常竞态
      }
    }
  }
  try {
    child.kill()
  } catch {
    // 进程已退出时 kill 失败属正常竞态
  }
}

// Windows shell 参数转义：shell 为真时 Node 把命令与参数拼成命令行交给 cmd.exe，
// 含 & | < > ^ ( ) 等元字符的参数须用双引号包裹才不会被当作命令分隔或重定向；
// 内部双引号在 cmd.exe 中用两个连续双引号表示；% 会展开环境变量、换行 / NUL 无法安全转义，直接拒绝。
const WINDOWS_SHELL_UNSAFE_CHARS = /[%\r\n\0]/

export function escapeWindowsShellArg(value: string): string | null {
  if (WINDOWS_SHELL_UNSAFE_CHARS.test(value)) return null
  return `"${value.replace(/"/g, '""')}"`
}

// 准备 Windows shell 启动用的命令与参数：命令与每个参数统一走转义出口，遇到无法安全转义的立即返回错误
export function prepareWindowsShellInvocation(
  command: string,
  args: string[],
): { command: string; args: string[] } | { error: string } {
  const escapedCommand = escapeWindowsShellArg(command)
  if (!escapedCommand) return { error: `拒绝以 shell 执行含无法安全转义字符的命令：${command}` }
  const escapedArgs: string[] = []
  for (const arg of args) {
    const escaped = escapeWindowsShellArg(arg)
    if (!escaped) return { error: `拒绝以 shell 执行含无法安全转义字符的参数：${arg}` }
    escapedArgs.push(escaped)
  }
  return { command: escapedCommand, args: escapedArgs }
}

/**
 * 运行子进程并按输出模式处理日志：live / prefix 实时转发并捕获；capture 只捕获；inherit 继承 stdio。
 * 默认不设墙钟超时；仅显式传入 timeoutMs 或 AbortSignal 时取消并终止整个子进程树，诊断写入 stderr 与 error。
 */
export function runChild(options: ChildRunOptions): Promise<ChildRunResult> {
  const args = options.args ?? []
  const mode = options.mode ?? "capture"
  const startedAt = Date.now()
  if (!["live", "prefix", "capture", "inherit"].includes(mode)) {
    return Promise.reject(new Error(`未知子进程输出模式：${mode}`))
  }
  const timeoutMs = typeof options.timeoutMs === "number" && options.timeoutMs > 0 ? options.timeoutMs : 0

  // Windows shell 模式：统一转义命令与参数（保留 .cmd/.bat 经 shell 执行的既有设计）
  const shellInvocation =
    options.shell === true && process.platform === "win32" ? prepareWindowsShellInvocation(options.command, args) : null

  const respondError = (message: string): Promise<ChildRunResult> => {
    const live = mode === "live" || mode === "prefix"
    if (live) {
      const sink = options.stderrSink ?? process.stderr
      if (mode === "prefix") {
        const writer = createPrefixWriter(options.prefix ?? "", sink)
        writer.write(`${message}\n`)
        writer.flush()
      } else {
        safeWrite(sink, `${message}\n`)
      }
    }
    return Promise.resolve({ code: 1, signal: null, stdout: "", stderr: `${message}\n`, seconds: 0, error: message })
  }

  // 已触发的取消信号直接返回，不启动子进程
  if (options.signal?.aborted) return respondError(terminationMessage("abort", timeoutMs))

  let spawnCommand = options.command
  let spawnArgs = args
  if (shellInvocation) {
    if ("error" in shellInvocation) return respondError(shellInvocation.error)
    spawnCommand = shellInvocation.command
    spawnArgs = shellInvocation.args
  }

  if (mode === "inherit") {
    return new Promise((resolve) => {
      const child = spawn(spawnCommand, spawnArgs, {
        cwd: options.cwd,
        env: options.env,
        shell: options.shell,
        stdio: "inherit",
      })
      let settled = false
      let termination: "timeout" | "abort" | null = null
      let timer: ReturnType<typeof setTimeout> | null = null
      const terminate = (kind: "timeout" | "abort"): void => {
        if (settled || termination) return
        termination = kind
        terminateProcessTree(child)
      }
      const onAbort = (): void => terminate("abort")
      if (timeoutMs > 0) {
        timer = setTimeout(() => terminate("timeout"), timeoutMs)
        timer.unref?.()
      }
      options.signal?.addEventListener("abort", onAbort, { once: true })
      const cleanup = (): void => {
        if (timer) clearTimeout(timer)
        options.signal?.removeEventListener("abort", onAbort)
      }
      const finish = (code: number, signal: NodeJS.Signals | null, error?: string): void => {
        if (settled) return
        settled = true
        cleanup()
        const message = termination ? terminationMessage(termination, timeoutMs) : ""
        const finalError = error ?? (termination ? message : undefined)
        const finalStderr = finalError ? `${finalError}\n` : ""
        resolve({
          code: termination && code === 0 ? 1 : code,
          signal,
          stdout: "",
          stderr: finalStderr,
          seconds: (Date.now() - startedAt) / 1000,
          ...(finalError ? { error: finalError } : {}),
        })
      }
      child.on("error", (err) => finish(1, null, String(err)))
      child.on("close", (code, signal) => finish(code ?? 1, signal ?? null))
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
    let termination: "timeout" | "abort" | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    const child = spawn(spawnCommand, spawnArgs, {
      cwd: options.cwd,
      env,
      shell: options.shell,
      stdio: ["ignore", "pipe", "pipe"],
    })
    const stopHeartbeat = startHeartbeat(options.heartbeat, stderrSink, startedAt, () => lastOutputAt)
    const terminate = (kind: "timeout" | "abort"): void => {
      if (settled || termination) return
      termination = kind
      terminateProcessTree(child)
    }
    const onAbort = (): void => terminate("abort")
    if (timeoutMs > 0) {
      timer = setTimeout(() => terminate("timeout"), timeoutMs)
      timer.unref?.()
    }
    options.signal?.addEventListener("abort", onAbort, { once: true })
    const finish = (result: ChildRunResult): void => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener("abort", onAbort)
      stopHeartbeat()
      let finalCode = result.code
      let finalStderr = result.stderr
      let finalError = result.error
      if (termination && !finalError) {
        const message = terminationMessage(termination, timeoutMs)
        const text = `${message}\n`
        finalStderr = `${finalStderr}${text}`
        if (live) {
          if (stderrWriter) stderrWriter.write(text)
          else safeWrite(stderrSink, text)
        }
        finalError = message
        if (finalCode === 0) finalCode = 1
      }
      stdoutWriter?.flush()
      stderrWriter?.flush()
      resolve({
        code: finalCode,
        signal: result.signal,
        stdout: result.stdout,
        stderr: finalStderr,
        seconds: result.seconds,
        ...(finalError ? { error: finalError } : {}),
      })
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
