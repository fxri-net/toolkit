// 全局规则真源：内容只有规则锚点与模块正文，落点通过链接/引用/渲染指向这里
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { getHomeDir } from "../config"
import { readTextFile } from "../read-text"

export const RULES_SOURCE_FILE = "toolkit-global-rules.md"
export const RULES_STATE_FILE = ".toolkit-rules.json"
export const RULES_LOCK_FILE = ".toolkit-rules.lock"

export function rulesSourceDir(): string {
  return join(getHomeDir(), ".agents", "rules")
}

export function rulesSourceFile(): string {
  return join(rulesSourceDir(), RULES_SOURCE_FILE)
}

export function rulesStateFile(): string {
  return join(getHomeDir(), ".agents", RULES_STATE_FILE)
}

export function rulesLockFile(): string {
  return join(getHomeDir(), ".agents", RULES_LOCK_FILE)
}

// 行尾归一：状态与手改判定统一按 LF 比较，避免编辑器换行造成假漂移
export function normalizeRuleText(text: string): string {
  return text.replace(/\r\n/g, "\n")
}

export function sourceHash(content: string): string {
  return createHash("sha256").update(normalizeRuleText(content)).digest("hex")
}

export function readRulesSource(): string | null {
  const file = rulesSourceFile()
  return existsSync(file) ? readTextFile(file) : null
}

// 真源就地重写：硬链目标共享 inode，原子 rename 会让链接指向旧文件
export function writeRulesSource(content: string): void {
  const normalized = normalizeRuleText(content)
  const file = rulesSourceFile()
  if (existsSync(file) && normalizeRuleText(readTextFile(file)) === normalized) return
  mkdirSync(rulesSourceDir(), { recursive: true })
  writeFileSync(file, normalized, "utf8")
}
