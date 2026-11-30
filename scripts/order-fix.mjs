// 清单顺序自动修正：只处理确定性面（参考实现 / 环境变量 / 配置键 / 技能表 / 概念目录 / 载体索引）
// 命令注册表、命令总览、能力矩阵与概念页涉及注释与长行，保持「检测 + 按提示插入」
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { CATEGORY_ORDER, PINYIN_COLLATOR, compareNames } from "./order-logic.mjs"

/**
 * 读取文本并归一换行。
 * @param {string} root 仓库根
 * @param {string} rel 相对路径
 * @return {string} 文本
 */
function read(root, rel) {
  return readFileSync(join(root, rel), "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
}

/**
 * 写回并返回是否与原文不同。
 * @param {string} root 仓库根
 * @param {string} rel 相对路径
 * @param {string} before 原文
 * @param {string} after 新文
 * @return {boolean} 是否有改动
 */
function writeIfChanged(root, rel, before, after) {
  if (before === after) return false
  writeFileSync(join(root, rel), after, "utf8")
  return true
}

// 参考实现：references 键按概念 id 升序
function fixReference(root) {
  const rel = "concepts/reference.json"
  const before = read(root, rel)
  const lines = before.split("\n")
  const start = lines.findIndex((line) => line.trim() === '"references": {')
  if (start < 0) return false
  let end = -1
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i] === "  }") { end = i; break }
  }
  if (end < 0) return false
  const entries = lines.slice(start + 1, end).filter((line) => line.trim())
  const keyed = entries.map((line) => ({ line, id: /"([^"]+)":/.exec(line)?.[1] ?? "" }))
  keyed.sort((a, b) => compareNames(a.id, b.id))
  const rebuilt = keyed.map((item, index) => `${item.line.replace(/,\s*$/, "")}${index < keyed.length - 1 ? "," : ""}`)
  return writeIfChanged(root, rel, before, [...lines.slice(0, start + 1), ...rebuilt, ...lines.slice(end)].join("\n"))
}

// 环境变量：常量按变量名升序
function fixEnv(root) {
  const rel = "src/env.ts"
  const before = read(root, rel)
  const lines = before.split("\n")
  const rows = lines.filter((line) => line.startsWith("export const ENV_"))
  if (rows.length === 0) return false
  rows.sort((a, b) => compareNames(/"([^"]+)"/.exec(a)?.[1] ?? "", /"([^"]+)"/.exec(b)?.[1] ?? ""))
  const first = lines.findIndex((line) => line.startsWith("export const ENV_"))
  const last = lines.map((line, index) => (line.startsWith("export const ENV_") ? index : -1)).filter((index) => index >= 0).pop()
  return writeIfChanged(root, rel, before, [...lines.slice(0, first), ...rows, ...lines.slice(last + 1)].join("\n"))
}

// 配置键：定义表组内按 key 升序，默认值表跟随定义顺序
function fixConfigKeys(root) {
  const rel = "src/config-keys.ts"
  const before = read(root, rel)
  const startMarker = "const CONFIG_KEY_DEFINITIONS: readonly ConfigKeySpec[] = [\n"
  const start = before.indexOf(startMarker)
  if (start < 0) return false
  const bodyStart = start + startMarker.length
  const end = before.indexOf("\n]\n", bodyStart)
  if (end < 0) return false
  const lines = before.slice(bodyStart, end).split("\n")
  const groups = []
  let current = { comments: [], entries: [] }
  let depth = 0
  let entryLines = []
  let inString = false
  let escaped = false
  const flushEntry = () => {
    if (entryLines.length === 0) return
    current.entries.push(entryLines.join("\n").replace(/\s*,\s*$/, ""))
    entryLines = []
    inString = false
    escaped = false
  }
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (depth === 0 && line.trim().startsWith("//")) {
      flushEntry()
      if (current.entries.length > 0) { groups.push(current); current = { comments: [], entries: [] } }
      current.comments.push(line)
      continue
    }
    if (line.trim() === "") continue
    if (entryLines.length === 0 && depth === 0 && !line.trim().startsWith("{")) continue
    entryLines.push(line)
    for (const ch of line) {
      if (inString) {
        if (escaped) escaped = false
        else if (ch === "\\") escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"') inString = true
      else if (ch === "{" || ch === "[") depth += 1
      else if (ch === "}" || ch === "]") depth -= 1
    }
    if (depth === 0) flushEntry()
  }
  flushEntry()
  if (current.entries.length > 0 || current.comments.length > 0) groups.push(current)
  const keyOf = (entry) => /key:\s*"([^"]+)"/.exec(entry)?.[1] ?? ""
  for (const group of groups) group.entries.sort((a, b) => compareNames(keyOf(a), keyOf(b)))
  const rebuiltLines = []
  for (const group of groups) {
    rebuiltLines.push(...group.comments)
    for (const entry of group.entries) rebuiltLines.push(`${entry},`)
  }
  const next = before.slice(0, start) + startMarker + rebuiltLines.join("\n") + before.slice(end)
  const defaultMarker = 'const CONFIG_KEY_DEFAULTS: Readonly<Record<string, ConfigKeySpec["default"]>> = {\n'
  const defaultStart = next.indexOf(defaultMarker)
  if (defaultStart < 0) return writeIfChanged(root, rel, before, next)
  const defaultBodyStart = defaultStart + defaultMarker.length
  const defaultEnd = next.indexOf("\n}\n", defaultBodyStart)
  const defaultLines = next.slice(defaultBodyStart, defaultEnd).split("\n").filter((line) => line.trim())
  const defaultMap = new Map(defaultLines.map((line) => [/^\s*"([^"]+)":/.exec(line)?.[1] ?? "", line.replace(/\s*,\s*$/, "")]))
  const definitionKeys = groups.flatMap((group) => group.entries.map((entry) => keyOf(entry)))
  const rebuiltDefaults = definitionKeys.map((key) => `${defaultMap.get(key) ?? `"${key}": undefined`},`)
  const finalText = next.slice(0, defaultBodyStart) + rebuiltDefaults.join("\n") + "\n" + next.slice(defaultEnd + 1)
  return writeIfChanged(root, rel, before, finalText)
}

// 技能表：数据行按技能名升序
function fixSkillTable(root, rel) {
  const before = read(root, rel)
  const lines = before.split("\n")
  const header = lines.findIndex((line) => /^\|\s*技能\s*\|/.test(line))
  if (header < 0) return false
  let firstRow = header + 1
  if (!/^\|\s*---/.test(lines[firstRow] ?? "")) return false
  firstRow += 1
  let end = firstRow
  while (end < lines.length && lines[end].startsWith("|")) end += 1
  const rows = lines.slice(firstRow, end)
  if (rows.length < 2) return false
  const nameOf = (line) => /(?:\[|`)(fxri-[a-z0-9-]+)/.exec(line)?.[1] ?? ""
  rows.sort((a, b) => compareNames(nameOf(a), nameOf(b)))
  return writeIfChanged(root, rel, before, [...lines.slice(0, firstRow), ...rows, ...lines.slice(end)].join("\n"))
}

// 概念目录：分类序 + 名称拼音序
function fixConceptCatalog(root) {
  const rel = "concepts/catalog.json"
  const before = read(root, rel)
  const marker = '"concepts": ['
  const start = before.indexOf(marker)
  if (start < 0) return false
  const arrayStart = start + marker.length - 1
  let depth = 0
  let inString = false
  let escaped = false
  let arrayEnd = -1
  for (let i = arrayStart; i < before.length; i += 1) {
    const ch = before[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') { inString = true; continue }
    if (ch === "[" || ch === "{") depth += 1
    else if (ch === "]" || ch === "}") {
      depth -= 1
      if (depth === 0 && ch === "]") { arrayEnd = i; break }
    }
  }
  if (arrayEnd < 0) return false
  const inner = before.slice(arrayStart + 1, arrayEnd)
  const blocks = []
  depth = 0
  inString = false
  escaped = false
  let blockStart = -1
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') { inString = true; continue }
    if (ch === "{") {
      if (depth === 0) blockStart = i
      depth += 1
    } else if (ch === "}") {
      depth -= 1
      if (depth === 0 && blockStart >= 0) {
        blocks.push(inner.slice(blockStart, i + 1))
        blockStart = -1
      }
    }
  }
  const rank = (category) => {
    const index = CATEGORY_ORDER.indexOf(category)
    return index < 0 ? CATEGORY_ORDER.length : index
  }
  const keyed = blocks.map((block) => ({
    block,
    category: /"category":\s*"([^"]+)"/.exec(block)?.[1] ?? "",
    id: /"id":\s*"([^"]+)"/.exec(block)?.[1] ?? "",
    name: /"name":\s*"([^"]+)"/.exec(block)?.[1] ?? "",
  }))
  keyed.sort((a, b) => {
    const diff = rank(a.category) - rank(b.category)
    if (diff !== 0) return diff
    const byName = PINYIN_COLLATOR.compare(a.name, b.name)
    return byName !== 0 ? byName : compareNames(a.id, b.id)
  })
  const rebuilt = `"concepts": [\n${keyed.map((item) => `    ${item.block.trim()}`).join(",\n")}\n  ]`
  const after = before.slice(0, start) + rebuilt + before.slice(arrayEnd + 1)
  try {
    JSON.parse(after)
  } catch {
    return false
  }
  return writeIfChanged(root, rel, before, after)
}

// 载体索引：C-id 行按数值升序
function fixConventionsIndex(root) {
  const rel = ".tasks/conventions/index.md"
  const before = read(root, rel)
  const lines = before.split("\n")
  const indexes = lines.map((line, index) => (/^\|\s*C-\d+\s*\|/.test(line) ? index : -1)).filter((index) => index >= 0)
  if (indexes.length < 2) return false
  const rows = indexes.map((index) => lines[index])
  rows.sort((a, b) => Number(/C-(\d+)/.exec(a)?.[1] ?? 0) - Number(/C-(\d+)/.exec(b)?.[1] ?? 0))
  const next = [...lines]
  indexes.forEach((lineIndex, position) => { next[lineIndex] = rows[position] })
  return writeIfChanged(root, rel, before, next.join("\n"))
}

/**
 * 执行全部自动修正。
 * @param {string} root 仓库根
 * @return {string[]} 被修改的仓库根相对路径
 */
export function runOrderFix(root) {
  const changed = []
  const tasks = [
    ["concepts/reference.json", () => fixReference(root)],
    ["src/env.ts", () => fixEnv(root)],
    ["src/config-keys.ts", () => fixConfigKeys(root)],
    ["skills/README.md", () => fixSkillTable(root, "skills/README.md")],
    ["docs/guide/skills.md", () => fixSkillTable(root, "docs/guide/skills.md")],
    ["concepts/catalog.json", () => fixConceptCatalog(root)],
    [".tasks/conventions/index.md", () => fixConventionsIndex(root)],
  ]
  for (const [rel, run] of tasks) {
    try {
      if (run()) changed.push(rel)
    } catch {
      // 文件缺失或形态变化时跳过，由随后的校验给出具体错误
    }
  }
  return changed
}
