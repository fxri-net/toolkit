import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { versionNotice } from "../../version-notice"
import { tempDir } from "../helpers"

const original = process.env.FX_TOOLKIT_NO_UPDATE_CHECK

// 每个用例独立缓存文件，避免共享本机真实缓存
let cacheFile = ""

beforeEach(() => {
  cacheFile = join(tempDir("fxts-tk-version-notice-"), "version-notice.json")
  // 显式置 0 表示未关闭，隔离用户全局 updateCheck 配置对用例的影响
  process.env.FX_TOOLKIT_NO_UPDATE_CHECK = "0"
})

afterEach(() => {
  if (original === undefined) delete process.env.FX_TOOLKIT_NO_UPDATE_CHECK
  else process.env.FX_TOOLKIT_NO_UPDATE_CHECK = original
})

describe("升级后版本提醒", () => {
  it("首次运行只写基线，不提示", () => {
    expect(versionNotice({ version: "1.0.0", cacheFile })).toBeNull()
    expect(JSON.parse(readFileSync(cacheFile, "utf8"))).toEqual({ lastSeenVersion: "1.0.0" })
  })

  it("版本不变时不提示", () => {
    versionNotice({ version: "1.0.0", cacheFile })
    expect(versionNotice({ version: "1.0.0", cacheFile })).toBeNull()
  })

  it("版本变化只提示一次，随后静默", () => {
    versionNotice({ version: "1.0.0", cacheFile })
    const first = versionNotice({ version: "1.0.1", cacheFile })
    expect(first).toContain("已从 1.0.0 升级到 1.0.1")
    expect(first).toContain("skill status --session")
    expect(first).toContain("技能源")
    expect(first).toContain("重读")
    expect(versionNotice({ version: "1.0.1", cacheFile })).toBeNull()
  })

  it("TTY 给完整处置，非 TTY 只给一行", () => {
    versionNotice({ version: "1.0.0", cacheFile })
    const tty = versionNotice({ version: "1.0.1", cacheFile, tty: true })
    expect(tty).toContain("查看完整更新")
    versionNotice({ version: "1.0.0", cacheFile })
    const pipe = versionNotice({ version: "1.0.1", cacheFile })
    expect(pipe).not.toContain("查看完整更新")
  })

  it("关闭 updateCheck 时不提示也不写缓存", () => {
    process.env.FX_TOOLKIT_NO_UPDATE_CHECK = "1"
    expect(versionNotice({ version: "1.0.1", cacheFile })).toBeNull()
    expect(existsSync(cacheFile)).toBe(false)
  })

  it("缓存损坏时按首次运行处理并重写", () => {
    writeFileSync(cacheFile, "{not-json", "utf8")
    expect(versionNotice({ version: "1.0.0", cacheFile })).toBeNull()
    expect(JSON.parse(readFileSync(cacheFile, "utf8"))).toEqual({ lastSeenVersion: "1.0.0" })
  })

  it("缓存字段类型非法时按首次运行处理并重写", () => {
    writeFileSync(cacheFile, JSON.stringify({ lastSeenVersion: 123 }), "utf8")
    expect(versionNotice({ version: "1.0.0", cacheFile })).toBeNull()
    expect(JSON.parse(readFileSync(cacheFile, "utf8"))).toEqual({ lastSeenVersion: "1.0.0" })
  })
})
