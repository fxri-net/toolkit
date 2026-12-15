// 文本读取、BOM 剥离与文本同一性判据的单一入口
// Windows 下 PowerShell 的 Set-Content / 重定向默认写 UTF-8 BOM，散落各处的 `replace(/^\uFEFF/, "")` 容易漏写，统一收敛到此；
// 行尾差异同属表示层噪声，生成物比对与写入策略也在此收口，避免各模块各写一套判据
import { readFileSync, existsSync } from "node:fs"

// 二进制判定探测上限：与 git 的判据一致，只看文件前 8000 字节
const BINARY_PROBE_BYTES = 8000

// 剥离文本开头的 UTF-8 BOM（无 BOM 时原样返回）
export function stripBom(text: string): string {
  return text.replace(/^\uFEFF/, "")
}

// 读文本文件并剥离 BOM
export function readTextFile(file: string): string {
  return stripBom(readFileSync(file, "utf8"))
}

// 行尾归一：CRLF 与裸 CR 一并折成 LF，供所有「比较排版」的场景复用
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n")
}

// 文本同一性：忽略行尾形态与文件末尾空白；逐行尾随空白不归一，保留 markdown 行尾双空格的硬换行语义
export function sameText(a: string, b: string): boolean {
  return normalizeLineEndings(a).trimEnd() === normalizeLineEndings(b).trimEnd()
}

// 文件内容是否与期望文本同一：文件不存在按不一致处理
export function sameTextFile(file: string, expected: string): boolean {
  return existsSync(file) && sameText(readTextFile(file), expected)
}

// 文本既有行尾：已含 CRLF 取 CRLF，否则 LF；写入侧据此尊重目标文件现状，新建文件走 LF
export function eolOf(text: string): "\r\n" | "\n" {
  return text.includes("\r\n") ? "\r\n" : "\n"
}

// 按指定行尾重新拼装文本：先把源文本归一到 LF，再整体替换，避免出现混合行尾
export function toEol(text: string, eol: "\r\n" | "\n"): string {
  return normalizeLineEndings(text).replace(/\n/g, eol)
}

// 二进制判定：前 8000 字节含 NUL 即二进制（git 的判据），其余按文本比较
export function isBinary(buffer: Buffer): boolean {
  return buffer.subarray(0, BINARY_PROBE_BYTES).includes(0)
}
