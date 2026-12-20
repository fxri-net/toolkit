// 规则操作锁：apply / remove 并发改写真源、落点与状态时互斥；复用技能锁的 5 分钟过期口径
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { hostname } from "node:os"
import { dirname } from "node:path"
import { readTextFile } from "../read-text"

export const RULES_LOCK_STALE_MS = 5 * 60 * 1000

interface LockInfo {
  pid: number
  host: string
  startedAt: string
}

function readLock(file: string): LockInfo | null {
  if (!existsSync(file)) return null
  try {
    const parsed = JSON.parse(readTextFile(file)) as Partial<LockInfo>
    if (typeof parsed.pid !== "number" || typeof parsed.host !== "string" || typeof parsed.startedAt !== "string") return null
    return { pid: parsed.pid, host: parsed.host, startedAt: parsed.startedAt }
  } catch {
    return null
  }
}

// 锁内容不可读时按文件年龄判定是否陈旧：刚创建尚未写完的锁仍视为占用，避免误删他人新锁
function unreadableIsStale(file: string): boolean {
  try {
    return Date.now() - statSync(file).mtimeMs > RULES_LOCK_STALE_MS
  } catch {
    return true
  }
}

function isStale(info: LockInfo): boolean {
  const started = Date.parse(info.startedAt)
  if (!Number.isFinite(started)) return true
  if (Date.now() - started > RULES_LOCK_STALE_MS) return true
  if (info.host === hostname()) {
    try {
      process.kill(info.pid, 0)
      return false
    } catch {
      return true
    }
  }
  return false
}

function releaseLock(file: string, info: LockInfo): void {
  const current = readLock(file)
  if (current && current.pid === info.pid && current.host === info.host && current.startedAt === info.startedAt) {
    rmSync(file, { force: true })
  }
}

// 获取锁：锁文件用 O_EXCL 原子创建；陈旧锁清理后重试一次
export function acquireRulesLock(file: string): () => void {
  mkdirSync(dirname(file), { recursive: true })
  const info: LockInfo = { pid: process.pid, host: hostname(), startedAt: new Date().toISOString() }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(file, `${JSON.stringify(info, null, 2)}\n`, { flag: "wx" })
      return () => releaseLock(file, info)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
      const existing = readLock(file)
      if (existing && !isStale(existing)) {
        throw new Error(`规则操作锁被占用：${existing.host} pid ${existing.pid}（始于 ${existing.startedAt}），请稍后重试`, { cause: error })
      }
      if (!existing && !unreadableIsStale(file)) {
        throw new Error(`规则操作锁被占用：${file}（内容尚未写完或不可读），请稍后重试`, { cause: error })
      }
      rmSync(file, { force: true })
    }
  }
  throw new Error(`无法获取规则操作锁：${file}`)
}
