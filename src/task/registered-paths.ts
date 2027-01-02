// 从任务档「影响范围」解析登记路径：- 文件：… / - 文档触达：…，顿号或逗号分隔；
// 去掉反引号、引号、行尾括注（如「（生成）」），只收含路径分隔符或点号的项
import { existsSync } from "node:fs"
import { join } from "node:path"
import { spawnSync } from "node:child_process"
export function normalizePathToken(raw: string): string {
  return raw
    .replace(/`/g, "")
    .replace(/[（(][^）)]*[）)]\s*$/g, "")
    .replace(/^["']|["']$/g, "")
    .trim()
    .replace(/[。；;]+$/g, "")
    .replace(/\\/g, "/")
}

// 占位写法：表示「没有登记」，带括注说明同样算占位（如「无（不改用户文档）」）
const PLACEHOLDER_RE = /^(无|不涉及|—|-)$/

// 是否占位词：占位不代表路径，也不是登记不规范
export function isPlaceholderToken(token: string): boolean {
  return PLACEHOLDER_RE.test(token)
}

// 是否按路径处理：占位与说明性取值不算路径
export function isPathToken(token: string): boolean {
  if (!token) return false
  if (isPlaceholderToken(token)) return false
  return /[./]/.test(token)
}

// 登记行取值分类：路径 / 占位 / 非路径说明，供任务档与归档块共用同一口径
export interface RegistrationValue {
  paths: string[]
  placeholders: string[]
  invalid: string[]
}

// 按分隔符切项，但括号内的分隔符不切：括注里常写「a，b」这类说明
function splitTokens(value: string): string[] {
  const tokens: string[] = []
  let buffer = ""
  let depth = 0
  for (const char of value) {
    if (char === "（" || char === "(") depth += 1
    else if (char === "）" || char === ")") depth = Math.max(0, depth - 1)
    if (depth === 0 && /[、,，]/.test(char)) {
      tokens.push(buffer)
      buffer = ""
      continue
    }
    buffer += char
  }
  tokens.push(buffer)
  return tokens
}

// 登记值分类：先去反引号、行尾括注与尾标点，再按占位 / 路径 / 非路径说明归类
export function classifyRegistrationValue(value: string): RegistrationValue {
  const result: RegistrationValue = { paths: [], placeholders: [], invalid: [] }
  for (const raw of splitTokens(value)) {
    const token = normalizePathToken(raw)
    if (!token) continue
    if (isPlaceholderToken(token)) result.placeholders.push(token)
    else if (isPathToken(token)) result.paths.push(token)
    else result.invalid.push(token)
  }
  return result
}

// 按行收集登记路径；pattern 决定收哪些行（文件 / 文档触达 / 只看触达）
function collectPaths(content: string, pattern: RegExp): string[] {
  const paths = new Set<string>()
  for (const line of content.replace(/\r\n?/g, "\n").split("\n")) {
    const matched = pattern.exec(line)
    if (!matched) continue
    for (const path of classifyRegistrationValue(matched[1] ?? "").paths) paths.add(path)
  }
  return [...paths]
}

export function parseRegisteredPaths(content: string): string[] {
  return collectPaths(content, /^\s*-\s*(?:文件|文档触达)：(.*)$/)
}

// 只取「文档触达」：该行指向的路径必须真实存在，文件行允许登记已删除对象
export function parseTouchPaths(content: string): string[] {
  return collectPaths(content, /^\s*-\s*文档触达：(.*)$/)
}

// 登记路径问题：说明文字混入行内或路径缺失；kind 区分语法诊断与存在性诊断
export interface RegisteredPathIssue {
  path: string
  line: number
  kind: "missing" | "suspect"
  label: "文件" | "文档触达"
  message: string
}

export interface RegisteredPathOptions {
  checkExists?: boolean
  scope?: "all" | "touch"
}

// 说明文字混入特征：路径 token 内出现空白、分号或句号；不按标题词表猜意图
function isSuspectNoteToken(token: string): boolean {
  return /[\s；;。]/.test(token)
}

// 已登记但工作区不存在的路径：只有 git 确认是删除（暂存或未暂存）才放行，避免把漏建文件当成删除
export function isGitDeleted(cwd: string, path: string): boolean {
  const result = spawnSync("git", ["status", "--porcelain", "--", path], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  if (result.status !== 0) return false
  return (result.stdout ?? "")
    .split("\n")
    .some((line) => line.length > 2 && (line[0] === "D" || line[1] === "D"))
}

// 登记路径统一校验：语法层（checkExists=false）只判说明混入，存在层再判路径存在或 git 删除
export function registeredPathIssues(content: string, root: string, options: RegisteredPathOptions = {}): RegisteredPathIssue[] {
  const { checkExists = false, scope = "all" } = options
  const issues: RegisteredPathIssue[] = []
  const lines = content.replace(/\r\n?/g, "\n").split("\n")
  lines.forEach((line, index) => {
    const matched = /^\s*-\s*(文件|文档触达)：(.*)$/.exec(line)
    if (!matched) return
    const label = matched[1] as RegisteredPathIssue["label"]
    if (scope === "touch" && label !== "文档触达") return
    for (const raw of splitTokens(matched[2] ?? "")) {
      const path = normalizePathToken(raw)
      if (!isPathToken(path)) continue
      const suspect = isSuspectNoteToken(path)
      if (suspect) {
        const validPath = checkExists && (existsSync(join(root, path)) || isGitDeleted(root, path))
        if (!validPath) {
          issues.push({
            path,
            line: index + 1,
            kind: "suspect",
            label,
            message: `疑似把说明文字写进「- ${label}：」行：${path}；请把说明另起一行`,
          })
        }
        continue
      }
      if (!checkExists) continue
      if (existsSync(join(root, path)) || isGitDeleted(root, path)) continue
      issues.push({
        path,
        line: index + 1,
        kind: "missing",
        label,
        message: `登记路径不存在（- ${label}：）：${path}`,
      })
    }
  })
  return issues
}
