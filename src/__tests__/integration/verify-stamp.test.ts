// 验收戳：哈希随交付文件变化、任务区文件不计入、写读清除闭环
import { describe, expect, it, vi } from "vitest"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { clearVerifyStamp, deliverableFiles, hashFiles, readVerifyStamp, stampVerified } from "../../task/verify-stamp"
import { cacheKeyFor } from "../../task/cache-key"
import { tempDir } from "../helpers"

describe("验收戳", () => {
  it("交付文件哈希随内容变化，任务区文件不计入", () => {
    const dir = tempDir("fxts-tk-stamp-")
    mkdirSync(join(dir, "docs"), { recursive: true })
    mkdirSync(join(dir, ".tasks"), { recursive: true })
    writeFileSync(join(dir, "docs/a.md"), "a\n")
    writeFileSync(join(dir, ".tasks/archive.md"), "x\n")
    const files = deliverableFiles(["docs/a.md", ".tasks/archive.md"], join(dir, ".tasks"), dir)
    expect(files).toEqual(["docs/a.md"])

    const before = hashFiles(files, dir)
    writeFileSync(join(dir, "docs/a.md"), "b\n")
    expect(hashFiles(files, dir)).not.toBe(before)
    rmSync(dir, { recursive: true, force: true })
  })

  it("写戳、读戳与清除闭环", () => {
    const dir = tempDir("fxts-tk-stamp-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    mkdirSync(join(dir, "docs"), { recursive: true })
    mkdirSync(join(dir, ".tasks"), { recursive: true })
    writeFileSync(join(dir, "docs/a.md"), "a\n")
    stampVerified(dir, "20261201-任务甲", ["docs/a.md"], join(dir, ".tasks"))
    // 戳按日期-哈希命名，与计划 / 汇报缓存同款
    const file = join(dir, ".toolkit", "cache", "verify", `${cacheKeyFor("20261201-任务甲")}.json`)
    expect(file).toMatch(/20261201-[0-9a-f]{12}\.json$/)
    expect(existsSync(file)).toBe(true)
    const stamp = readVerifyStamp(dir, "20261201-任务甲")
    expect(stamp?.files).toEqual(["docs/a.md"])
    expect(stamp?.hash).toBe(hashFiles(["docs/a.md"], dir))
    clearVerifyStamp(dir, "20261201-任务甲")
    expect(readVerifyStamp(dir, "20261201-任务甲")).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })

  it("验收戳损坏或结构非法时告警并按未验收处理", () => {
    const dir = tempDir("fxts-tk-stamp-bad-")
    const file = join(dir, ".toolkit", "cache", "verify", `${cacheKeyFor("20261201-任务甲")}.json`)
    mkdirSync(join(dir, ".toolkit", "cache", "verify"), { recursive: true })
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      writeFileSync(file, "{bad", "utf8")
      expect(readVerifyStamp(dir, "20261201-任务甲")).toBeNull()
      writeFileSync(file, JSON.stringify({ key: "x", hash: "h", verifiedAt: "t", files: "bad" }), "utf8")
      expect(readVerifyStamp(dir, "20261201-任务甲")).toBeNull()
      expect(warn.mock.calls.length).toBeGreaterThanOrEqual(2)
    } finally {
      warn.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
