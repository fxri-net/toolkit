// 共享记忆文件引用行：只维护以 @ 开头的精确一行，不插块、不改用户内容
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, isAbsolute, relative } from "node:path"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { trashAwareRemove } from "../trash/store"
import { getHomeDir } from "../config"

// 引用行：优先相对路径；跨盘符时用绝对路径；统一 POSIX 分隔
export function buildImportLine(targetFile: string, sourceFile: string): string {
  const rel = relative(dirname(targetFile), sourceFile)
  const value = isAbsolute(rel) ? sourceFile : rel
  return `@${value.split(/[\\/]+/).join("/")}`
}

export function isImportLinePresent(file: string, line: string): boolean {
  if (!existsSync(file)) return false
  return readTextFile(file)
    .split(/\r?\n/)
    .some((item) => item.trim() === line.trim())
}

interface RawText {
  bom: boolean
  eol: "\n" | "\r\n"
  text: string
}

// 读取原文形态：保留 BOM 与行尾，写回时沿用
function readRaw(file: string): RawText {
  const raw = readFileSync(file, "utf8")
  const bom = raw.startsWith("\uFEFF")
  const text = bom ? raw.slice(1) : raw
  return { bom, eol: text.includes("\r\n") ? "\r\n" : "\n", text }
}

function writeRaw(file: string, raw: RawText): void {
  mkdirSync(dirname(file), { recursive: true })
  const body = raw.text.replace(/\r?\n/g, raw.eol)
  writeFileAtomic(file, raw.bom ? `\uFEFF${body}` : body)
}

// 追加引用行：已存在跳过；文件不存在则创建
export function ensureImportLine(file: string, line: string): "created" | "added" | "present" {
  if (!existsSync(file)) {
    writeRaw(file, { bom: false, eol: "\n", text: `${line}\n` })
    return "created"
  }
  if (isImportLinePresent(file, line)) return "present"
  const raw = readRaw(file)
  const text = raw.text.replace(/\s*$/, "")
  writeRaw(file, { ...raw, text: `${text}${text ? raw.eol : ""}${line}${raw.eol}` })
  return "added"
}

// 删除引用行：只删精确匹配行；删空且文件由本工具创建时回收
export function removeImportLine(file: string, line: string, removeEmpty: boolean): boolean {
  if (!existsSync(file)) return false
  const raw = readRaw(file)
  const lines = raw.text.split(/\r?\n/)
  const kept = lines.filter((item) => item.trim() !== line.trim())
  if (kept.length === lines.length) return false
  const text = kept.join(raw.eol).replace(/\s*$/, "")
  if (removeEmpty && text.trim() === "") {
    trashAwareRemove(file, getHomeDir())
    return true
  }
  writeRaw(file, { ...raw, text: `${text}${text ? raw.eol : ""}` })
  return true
}
