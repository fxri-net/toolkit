// 升级后的一次性提醒：比对本次运行的包版本与本机记录的 lastSeenVersion。
// 只在版本变化时提示一次；首次运行静默；关闭 updateCheck 时整体跳过。
// 只读一个小缓存、比对两个字符串，不扫目录、不联网、不阻断命令。
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { getConfigSection, getHomeDir } from "./config"
import { resolveCacheEntry } from "./cache"
import { singletonPath } from "./runtime-artifacts"
import { readTextFile } from "./read-text"
import { writeFileAtomic } from "./write-atomic"
import { ENV_NO_UPDATE_CHECK } from "./env"

// 本机记录：只保留上次运行看到的包版本
interface VersionNoticeCache {
  lastSeenVersion?: string
}

// 关闭判定与 update-check 同口径：环境变量优先，其次 updateCheck.enabled
function disabled(): boolean {
  const raw = process.env[ENV_NO_UPDATE_CHECK]
  if (raw !== undefined && raw !== "") return !["0", "false", "off", "no"].includes(raw.trim().toLowerCase())
  return getConfigSection("updateCheck")?.enabled === false
}

// 缓存落点：与其它本机缓存同级，便于统一清理
function defaultCacheFile(): string {
  return resolveCacheEntry(singletonPath(getHomeDir(), "version-notice"), join(getHomeDir(), ".toolkit-version-notice.json"), "file")
}

function readCache(file: string): VersionNoticeCache | null {
  if (!existsSync(file)) return null
  try {
    const parsed: unknown = JSON.parse(readTextFile(file))
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      console.warn(`⚠️ 版本提示缓存格式非法，已按首次运行处理：${file}`)
      return null
    }
    const lastSeenVersion = (parsed as { lastSeenVersion?: unknown }).lastSeenVersion
    if (lastSeenVersion !== undefined && typeof lastSeenVersion !== "string") {
      console.warn(`⚠️ 版本提示缓存字段非法，已按首次运行处理：${file}`)
      return null
    }
    return { lastSeenVersion }
  } catch {
    console.warn(`⚠️ 版本提示缓存损坏，已按首次运行处理：${file}`)
    return null
  }
}

function writeCache(file: string, cache: VersionNoticeCache): void {
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileAtomic(file, JSON.stringify(cache))
  } catch {
    // 提醒不是关键路径：缓存不可写时本次仍提示，下次最多重复一次
  }
}

export interface VersionNoticeInput {
  version: string
  tty?: boolean
  cacheFile?: string
}

// 返回需要展示的提示；无需提示返回 null
export function versionNotice(input: VersionNoticeInput): string | null {
  if (disabled()) return null
  const file = input.cacheFile ?? defaultCacheFile()
  const current = input.version
  const cache = readCache(file)
  if (!cache?.lastSeenVersion) {
    writeCache(file, { lastSeenVersion: current })
    return null
  }
  if (cache.lastSeenVersion === current) return null
  writeCache(file, { lastSeenVersion: current })
  const from = cache.lastSeenVersion
  // 人工直接调用给完整处置；AI 协作只给一行，避免每条命令重复打扰
  return input.tty
    ? `⚠️ toolkit 已从 ${from} 升级到 ${current}。本会话加载的技能正文可能已过期：运行 toolkit skill status --session 查看落后项，从技能源目录重读对应 SKILL.md 即可，不必开新会话。查看完整更新：toolkit skill status`
    : `⚠️ toolkit 已从 ${from} 升级到 ${current}；本会话加载的技能正文可能已过期：运行 toolkit skill status --session 查看落后项，从技能源目录重读对应 SKILL.md 即可，不必开新会话`
}
