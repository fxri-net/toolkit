// 导航数据排版：叶子对象一行、含 items 的分组与数组多行，供 nav init / nav check / nav format 共用
// 项目存在 Prettier 配置时视为项目自有排版，由调用方跳过强制紧凑，避免与项目格式化工具互相覆盖
import { existsSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { readTextFile } from "../read-text"

// 缩进固定两空格：与站点数据、JSON 工具默认口径一致
const INDENT = "  "

// 普通对象判定：数组与 null 不按对象排版
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// 叶子对象判定：所有字段都是原始值，可直接压成一行
function isLeafObject(value: Record<string, unknown>): boolean {
  return Object.values(value).every((item) => typeof item !== "object" || item === null)
}

// 标量序列化：字符串、数字、布尔与 null 交给 JSON.stringify；undefined 不在合法 JSON 内，兜底为 null
function formatScalar(value: unknown): string {
  return JSON.stringify(value) ?? "null"
}

// 对象排版：叶子对象一行；含子结构的对象按字段逐行展开
function formatObject(record: Record<string, unknown>, depth: number): string {
  const keys = Object.keys(record)
  if (keys.length === 0) return "{}"
  if (isLeafObject(record)) {
    return `{ ${keys.map((key) => `${JSON.stringify(key)}: ${formatScalar(record[key])}`).join(", ")} }`
  }
  const pad = INDENT.repeat(depth)
  const innerPad = INDENT.repeat(depth + 1)
  const lines = keys.map((key) => `${innerPad}${JSON.stringify(key)}: ${formatValue(record[key], depth + 1)}`)
  return `{\n${lines.join(",\n")}\n${pad}}`
}

// 数组排版：每个元素一行；空数组保持内联
function formatArray(items: unknown[], depth: number): string {
  if (items.length === 0) return "[]"
  const pad = INDENT.repeat(depth)
  const innerPad = INDENT.repeat(depth + 1)
  const lines = items.map((item) => `${innerPad}${formatValue(item, depth + 1)}`)
  return `[\n${lines.join(",\n")}\n${pad}]`
}

// 值排版：按数组 / 对象 / 标量分派，递归维护缩进
function formatValue(value: unknown, depth: number): string {
  if (Array.isArray(value)) return formatArray(value, depth)
  if (isPlainObject(value)) return formatObject(value, depth)
  return formatScalar(value)
}

// 换行归一：比较排版时忽略 CRLF 与 LF 差异，避免 Windows 换行误报
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, "\n")
}

// 规范化文本：整篇数据排版后补文件末尾换行
export function formatSiteNavText(data: unknown): string {
  return `${formatValue(data, 0)}\n`
}

// 是否已是紧凑格式：调用方传入原始文本与已解析数据，避免二次读盘
export function isCompactSiteNavText(text: string, data: unknown): boolean {
  return normalizeLineEndings(text) === formatSiteNavText(data)
}

// Prettier 配置文件名：覆盖官方支持的常见形态
const PRETTIER_CONFIG_FILES = [
  ".prettierrc",
  ".prettierrc.json",
  ".prettierrc.json5",
  ".prettierrc.yml",
  ".prettierrc.yaml",
  ".prettierrc.js",
  ".prettierrc.cjs",
  ".prettierrc.mjs",
  ".prettierrc.ts",
  ".prettierrc.cts",
  ".prettierrc.mts",
  "prettier.config.js",
  "prettier.config.cjs",
  "prettier.config.mjs",
  "prettier.config.ts",
  "prettier.config.cts",
  "prettier.config.mts",
]

// 当前目录是否声明 Prettier：独立配置文件，或 package.json 的 prettier 字段
function hasPrettierConfig(dir: string): boolean {
  if (PRETTIER_CONFIG_FILES.some((name) => existsSync(join(dir, name)))) return true
  const pkgFile = join(dir, "package.json")
  if (!existsSync(pkgFile)) return false
  try {
    const data = JSON.parse(readTextFile(pkgFile)) as unknown
    return isPlainObject(data) && "prettier" in data
  } catch {
    // package.json 无法解析时不据此判定项目格式化配置，交给项目自身校验
    return false
  }
}

// 项目是否自带 Prettier 配置：从运行目录向上查找，遇到仓库边界即停，避免读到仓库外的个人配置
export function hasProjectPrettierConfig(cwd: string): boolean {
  let current = resolve(cwd)
  for (;;) {
    if (hasPrettierConfig(current)) return true
    if (existsSync(join(current, ".git"))) return false
    const parent = dirname(current)
    if (parent === current) return false
    current = parent
  }
}
