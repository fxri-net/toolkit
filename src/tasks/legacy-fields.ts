// 旧字段名迁移：把改名前的字段改为当前字段名，供 normalize 与 upgrade 一次性迁移。
// 先探测后改写：探测只做目录遍历与字符串包含判断，未命中的文件不解析、不写盘；
// 归一化（task normalize --fix）与升级（toolkit upgrade）共用本模块，保证改写口径只有一份。
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { DEFAULT_TASKS_DIR } from "./defaults"

// 旧字段行 → 新字段行（按行首锚定，避免误伤正文里提到的旧词）
const LEGACY_FIELD_RULES: Array<{ from: string; to: string }> = [
  { from: "> 执行授权：", to: "> 用户原话：" },
  { from: "> 授权：", to: "> 需求来源：" },
  { from: "> 开工凭据：", to: "> 用户原话：" },
  { from: "> 执行意图：", to: "> 意图判定：" },
]

// 迁移范围：任务档可能落在 active 与 archive 两处
const TASK_SUBDIRS = ["active", "archive"]

// 探测结果：命中文件（绝对或相对入参口径）与可改写行数
export interface LegacyFieldScan {
  files: string[]
  lines: number
}

// 递归列出目录下的 .md 文件；目录不存在时返回空
function listMarkdown(dir: string): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listMarkdown(full))
    else if (entry.name.endsWith(".md")) out.push(full)
  }
  return out
}

// 统计文本里可改写的旧字段行数
function countLegacyLines(text: string): number {
  let count = 0
  for (const line of text.split(/\r?\n/)) {
    const t = line.trimStart()
    if (LEGACY_FIELD_RULES.some((rule) => t.startsWith(rule.from))) count += 1
  }
  return count
}

// 按规则改写文本，保留原有行尾形态；凭据行迁移时补上意图判定
function rewriteLegacy(text: string): { text: string; lines: number } {
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const source = text.split(/\r?\n/)
  // 文件里已有意图行时不再插入，避免一份档出现两条
  const hasIntent = source.some((line) => /^\s*>\s*(执行意图|意图判定)\s*[：:]/.test(line))
  let lines = 0
  const out: string[] = []
  for (const line of source) {
    const indent = line.slice(0, line.length - line.trimStart().length)
    const body = line.trimStart()
    const proof = /^>\s*(执行授权|开工凭据)\s*[：:]\s*(.*)$/.exec(body)
    if (proof) {
      const raw = (proof[2] ?? "").trim().replace(/^用户原句「([\s\S]*)」$/, "$1")
      lines += 1
      out.push(`${indent}> 用户原话：${raw}`)
      if (!hasIntent) {
        const intent = raw.startsWith("无需执行") ? "无需执行" : raw === "（待补）" ? "（待补）" : "执行"
        out.push(`${indent}> 意图判定：${intent}`)
      }
      continue
    }
    if (body.startsWith("> 执行意图：")) {
      lines += 1
      out.push(`${indent}> 意图判定：${body.slice("> 执行意图：".length)}`)
      continue
    }
    if (body.startsWith("> 授权：")) {
      lines += 1
      out.push(`${indent}> 需求来源：${body.slice("> 授权：".length)}`)
      continue
    }
    out.push(line)
  }
  return { text: out.join(eol), lines }
}

// 探测任务目录内的旧字段：只读，不写盘
export function scanLegacyTaskFields(tasksDir = DEFAULT_TASKS_DIR): LegacyFieldScan {
  const files: string[] = []
  let lines = 0
  for (const sub of TASK_SUBDIRS) {
    for (const file of listMarkdown(join(tasksDir, sub))) {
      const count = countLegacyLines(readFileSync(file, "utf8"))
      if (count > 0) {
        files.push(file)
        lines += count
      }
    }
  }
  return { files, lines }
}

// 改写任务目录内的旧字段：返回实际改写的文件与实际改写行数；已是新名时为空结果
export function migrateLegacyTaskFields(tasksDir = DEFAULT_TASKS_DIR): LegacyFieldScan {
  const changed: string[] = []
  let lines = 0
  for (const sub of TASK_SUBDIRS) {
    for (const file of listMarkdown(join(tasksDir, sub))) {
      const before = readFileSync(file, "utf8")
      const result = rewriteLegacy(before)
      if (result.lines === 0) continue
      writeFileSync(file, result.text, "utf8")
      changed.push(file)
      lines += result.lines
    }
  }
  return { files: changed, lines }
}
