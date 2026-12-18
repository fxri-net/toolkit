// 系统剪贴板写入：按平台选择命令，失败时返回错误交由 CLI 明确报错
// Windows 不在 stdin 上送文本：PowerShell 5.1 从重定向管道读 $input 时按 ANSI 代码页解码，
// Node 写出的是 UTF-8 字节，中文会被误解码；改为写入 UTF-8 临时文件，路径经环境变量交给 PowerShell 读取
import { spawnSync } from "node:child_process"
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync, writeSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ENV_CLIP_FILE } from "../env"

export interface ClipboardResult {
  ok: boolean
  // 成功通道：原生剪贴板命令或终端 OSC 52
  via?: "native" | "osc52"
  // 成功执行的可执行文件名：供用户提示使用，避免暴露完整命令
  label?: string
  // 完整命令串：仅用于诊断与错误信息
  command?: string
  error?: string
}

// 临时文件路径的环境变量名：带产品标识，避免与其它工具撞名
export const CLIP_FILE_ENV = ENV_CLIP_FILE

// Windows 命令：按 UTF-8 读取环境变量给出的文件全文后写入剪贴板
const WINDOWS_CLIP_COMMAND = `Set-Clipboard -Value (Get-Content -Raw -Encoding UTF8 -LiteralPath $env:${CLIP_FILE_ENV})`

// 平台 → 候选命令；Windows 只保留 PowerShell（clip 走 ANSI 通道，中文必然乱码，不作为兜底）
// Linux 按显示环境排序：仅 X11 时 xclip 优先，其余 wl-copy 优先
export function clipboardCommands(platform: string, env: NodeJS.ProcessEnv = process.env): string[][] {
  if (platform === "win32") return [["powershell", "-NoProfile", "-Command", WINDOWS_CLIP_COMMAND]]
  if (platform === "darwin") return [["pbcopy"]]
  const x11Only = Boolean(env.DISPLAY) && !env.WAYLAND_DISPLAY
  return x11Only
    ? [["xclip", "-selection", "clipboard"], ["wl-copy"]]
    : [["wl-copy"], ["xclip", "-selection", "clipboard"]]
}

// OSC 52 终端剪贴板序列：ESC ] 52 ; c ; <base64> BEL
const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
export function osc52Sequence(text: string): string {
  return `${ESC}]52;c;${Buffer.from(text, "utf8").toString("base64")}${BEL}`
}

// 向控制终端写 OSC 52 序列：无原生剪贴板时由终端模拟器设置剪贴板
export function writeOsc52(text: string, write: (sequence: string) => boolean = writeToTty): boolean {
  return write(osc52Sequence(text))
}

export interface WriteToTtyDeps {
  platform?: NodeJS.Platform
  open?: (path: string, flags: string) => number
  write?: (fd: number, data: string) => number
  close?: (fd: number) => void
  stderr?: { isTTY?: boolean; write: (chunk: string) => unknown }
}

// 写控制终端：POSIX 写 /dev/tty，Windows 仅在 stderr 为 TTY 时写 stderr；依赖可注入以便测试
export function writeToTty(sequence: string, deps: WriteToTtyDeps = {}): boolean {
  const platform = deps.platform ?? process.platform
  const open = deps.open ?? openSync
  const write = deps.write ?? writeSync
  const close = deps.close ?? closeSync
  const stderr = deps.stderr ?? process.stderr
  if (platform === "win32") {
    if (!stderr.isTTY) return false
    try {
      stderr.write(sequence)
      return true
    } catch {
      return false
    }
  }
  let fd: number | null = null
  try {
    fd = open("/dev/tty", "w")
    write(fd, sequence)
    return true
  } catch {
    return false
  } finally {
    if (fd !== null) {
      try {
        close(fd)
      } catch {
        // 关闭失败不影响已写入结果
      }
    }
  }
}

// 依次尝试候选命令：任一成功即返回；全部失败后尝试终端 OSC 52；仍失败返回错误明细
export function copyToClipboard(
  text: string,
  platform = process.platform,
  spawn: typeof spawnSync = spawnSync,
  osc52: (text: string) => boolean = writeOsc52,
): ClipboardResult {
  // Windows：文本走临时文件，绕开 stdin 的 ANSI 解码；成功与失败路径都要清理
  if (platform === "win32") {
    const dir = mkdtempSync(join(tmpdir(), "fxts-tk-clip-"))
    try {
      const file = join(dir, "content.txt")
      writeFileSync(file, text, "utf8")
      const [command, ...args] = clipboardCommands(platform)[0] ?? []
      if (!command) return { ok: false, error: "未找到可用的剪贴板命令" }
      const result = spawn(command, args, {
        env: { ...process.env, [CLIP_FILE_ENV]: file },
        windowsHide: true,
      })
      if (!result.error && result.status === 0) return { ok: true, via: "native", label: command, command: [command, ...args].join(" ") }
      if (osc52(text)) return { ok: true, via: "osc52", label: "osc52", command: "OSC 52" }
      return { ok: false, error: `${command}：${result.error?.message ?? `退出码 ${String(result.status)}`}；OSC 52：无控制终端` }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const errors: string[] = []
  for (const candidate of clipboardCommands(platform)) {
    const [command, ...args] = candidate
    if (!command) continue
    // 剪贴板命令会 fork 后台进程持有选区并继承 stdout/stderr 管道，忽略这两路管道，只等直接子进程退出
    const result = spawn(command, args, { input: text, stdio: ["pipe", "ignore", "ignore"] })
    if (!result.error && result.status === 0) return { ok: true, via: "native", label: command, command: [command, ...args].join(" ") }
    errors.push(`${command}：${result.error?.message ?? `退出码 ${String(result.status)}`}`)
  }
  if (osc52(text)) return { ok: true, via: "osc52", label: "osc52", command: "OSC 52" }
  errors.push("OSC 52：无控制终端")
  return { ok: false, error: errors.join("；") }
}
