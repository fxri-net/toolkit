// 发现层缓存：TTL 命中 / 过期重扫、home 变化、空结果缓存、写失败降级、黑名单一级跳过
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { CACHE_TTL, discoverSkillDirs, loadDiscoveredDirs, readDiscoveredScannedAt, scanDiscoveredDirs } from "../../skill/source/discover"
import { tempDir } from "../helpers"

let home = ""

// 造一个含 SKILL.md 的技能目录
function makeSkillsDir(rel: string): string {
  const dir = join(home, rel)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "SKILL.md"), "---\nname: demo\n---\n", "utf8")
  return dir
}

// 缓存文件路径：与实现同源（用户级缓存）
function cacheFile(): string {
  return join(home, ".toolkit", "cache", "skills-discovered.json")
}

beforeEach(() => {
  home = tempDir("fxts-tk-discover-")
  setHomeDirForTest(home)
  resetToolkitConfigCache()
})

afterEach(() => {
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  rmSync(home, { recursive: true, force: true })
})

describe("发现层缓存", () => {
  it("首次扫描写缓存并返回扫描时点，TTL 内复用不再扫盘", () => {
    makeSkillsDir(".foo/skills")
    const first = loadDiscoveredDirs(home)
    expect(first.dirs.some((dir) => dir.endsWith(join(".foo", "skills")))).toBe(true)
    expect(existsSync(cacheFile())).toBe(true)
    // 修改现场后 TTL 内仍返回缓存结果
    makeSkillsDir(".bar/skills")
    const second = loadDiscoveredDirs(home)
    expect(second.scannedAt).toBe(first.scannedAt)
    expect(second.dirs.some((dir) => dir.endsWith(join(".bar", "skills")))).toBe(false)
  })

  it("超过 TTL 或 home 变化时重扫", () => {
    makeSkillsDir(".foo/skills")
    loadDiscoveredDirs(home)
    // 把扫描时点改到 TTL 之前
    const cache = JSON.parse(readFileSync(cacheFile(), "utf8"))
    cache.scannedAt = new Date(Date.now() - CACHE_TTL - 1000).toISOString()
    writeFileSync(cacheFile(), JSON.stringify(cache), "utf8")
    makeSkillsDir(".bar/skills")
    const rescanned = loadDiscoveredDirs(home)
    expect(rescanned.dirs.some((dir) => dir.endsWith(join(".bar", "skills")))).toBe(true)
    // home 变化同样触发重扫
    const other = tempDir("fxts-tk-discover-other-")
    try {
      makeSkillsDir(".baz/skills")
      const moved = loadDiscoveredDirs(other)
      expect(moved.dirs).toEqual([])
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  })

  it("空结果同样落缓存，避免每条命令空扫", () => {
    loadDiscoveredDirs(home)
    const cache = JSON.parse(readFileSync(cacheFile(), "utf8"))
    expect(cache.dirs).toEqual([])
    expect(readDiscoveredScannedAt(home)).toBe(cache.scannedAt)
  })

  it("缓存文件损坏时静默重扫，不抛错", () => {
    makeSkillsDir(".foo/skills")
    mkdirSync(join(home, ".toolkit", "cache"), { recursive: true })
    writeFileSync(cacheFile(), "{ not json", "utf8")
    const scan = loadDiscoveredDirs(home)
    expect(scan.dirs.some((dir) => dir.endsWith(join(".foo", "skills")))).toBe(true)
  })

  it("黑名单一级目录在拼接前跳过，.cache/skills 与 Documents/skills 不入选", () => {
    const cacheDir = makeSkillsDir(".cache/skills")
    const docsDir = makeSkillsDir("Documents/skills")
    const picked = scanDiscoveredDirs(home)
    expect(picked).not.toContain(cacheDir)
    expect(picked).not.toContain(docsDir)
  })

  it("强制重扫跳过缓存，能看到刚出现的目录", () => {
    const takenPaths = new Set<string>()
    const takenNames = new Set<string>()
    expect(discoverSkillDirs(home, takenPaths, takenNames)).toEqual([])
    makeSkillsDir(".late/skills")
    // 未强制时命中缓存看不到；强制后可见
    expect(discoverSkillDirs(home, takenPaths, takenNames)).toEqual([])
    const forced = discoverSkillDirs(home, takenPaths, takenNames, true)
    expect(forced.map((item) => item.name)).toContain("late")
  })
})
