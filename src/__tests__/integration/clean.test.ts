// 统一清理：预览不删除、按类别选择、保护 active 引用缓存与迁移备份
import { describe, expect, it } from "vitest"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cleanToolkit, parseCategories } from "../../clean/clean"
import { tempDir } from "../helpers"

function seed(dir: string): void {
  mkdirSync(join(dir, ".toolkit", "cache", "plan"), { recursive: true })
  mkdirSync(join(dir, ".toolkit", "cache", "report"), { recursive: true })
  mkdirSync(join(dir, ".toolkit", "cache", "verify"), { recursive: true })
  mkdirSync(join(dir, ".toolkit", "backup", "20260101-000000"), { recursive: true })
  mkdirSync(join(dir, ".toolkit", "backup", "history-redo-20261203-000000"), { recursive: true })
  mkdirSync(join(dir, ".toolkit", "backup", "tmp-old"), { recursive: true })
  mkdirSync(join(dir, ".tasks", "active"), { recursive: true })
  writeFileSync(join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.md"), "plan\n")
  writeFileSync(join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.shown"), "1\n")
  writeFileSync(join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.note"), "note\n")
  writeFileSync(join(dir, ".toolkit", "cache", "plan", "20261202-000000000000.md"), "old\n")
  writeFileSync(join(dir, ".toolkit", "cache", "plan", "20261202-000000000000.note"), "old note\n")
  writeFileSync(join(dir, ".toolkit", "cache", "report", "20261203-abcdef123456.json"), "{}\n")
  writeFileSync(join(dir, ".toolkit", "cache", "verify", "任务甲.json"), "{}\n")
  writeFileSync(join(dir, ".toolkit", "cache", "tsconfig.tsbuildinfo"), "x\n")
  writeFileSync(join(dir, ".toolkit", "backup", "20260101-000000", "manifest.json"), "{}\n")
  writeFileSync(join(dir, ".toolkit", "backup", "history-redo-20261203-000000", "state"), "x\n")
  writeFileSync(join(dir, ".toolkit", "backup", "history-redo-20261203-000000.md"), "log\n")
  writeFileSync(join(dir, ".toolkit", "backup", "tmp-old", "file"), "x\n")
  writeFileSync(join(dir, ".tasks", "active", "任务.md"), "> 计划：20261203-abcdef123456\n")
}

describe("统一清理", () => {
  it("预览与未指定方式都不删除任何条目", () => {
    const dir = tempDir("fxts-tk-clean-")
    seed(dir)
    const preview = cleanToolkit(dir, { categories: ["cache", "backup", "history"], target: "project", selection: null, dryRun: true })
    expect(preview.removed).toEqual([])
    expect(preview.items.length).toBeGreaterThan(0)
    expect(existsSync(join(dir, ".toolkit", "cache", "verify", "任务甲.json"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("缓存清理保护 active 引用的计划与汇报，其余按选择删除", () => {
    const dir = tempDir("fxts-tk-clean-")
    seed(dir)
    const result = cleanToolkit(dir, { categories: ["cache"], target: "project", selection: { kind: "all" }, dryRun: false })
    expect(result.protectedItems.map((item) => item.path)).toEqual(
      expect.arrayContaining([
        join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.md"),
        join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.shown"),
        join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.note"),
        join(dir, ".toolkit", "cache", "report", "20261203-abcdef123456.json"),
      ]),
    )
    expect(existsSync(join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.md"))).toBe(true)
    expect(existsSync(join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.shown"))).toBe(true)
    expect(existsSync(join(dir, ".toolkit", "cache", "plan", "20261203-abcdef123456.note"))).toBe(true)
    expect(existsSync(join(dir, ".toolkit", "cache", "plan", "20261202-000000000000.md"))).toBe(false)
    expect(existsSync(join(dir, ".toolkit", "cache", "plan", "20261202-000000000000.note"))).toBe(false)
    expect(existsSync(join(dir, ".toolkit", "cache", "verify", "任务甲.json"))).toBe(false)
    expect(existsSync(join(dir, ".toolkit", "cache", "tsconfig.tsbuildinfo"))).toBe(false)
    // 其它类别不受影响
    expect(existsSync(join(dir, ".toolkit", "backup", "tmp-old", "file"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("备份清理跳过迁移备份，历史清理只动 history-redo", () => {
    const dir = tempDir("fxts-tk-clean-")
    seed(dir)
    const backup = cleanToolkit(dir, { categories: ["backup"], target: "project", selection: { kind: "all" }, dryRun: false })
    expect(backup.migrationBackups).toEqual([join(dir, ".toolkit", "backup", "20260101-000000")])
    expect(existsSync(join(dir, ".toolkit", "backup", "20260101-000000", "manifest.json"))).toBe(true)
    expect(existsSync(join(dir, ".toolkit", "backup", "tmp-old"))).toBe(false)
    expect(existsSync(join(dir, ".toolkit", "backup", "history-redo-20261203-000000"))).toBe(true)

    const history = cleanToolkit(dir, { categories: ["history"], target: "project", selection: { kind: "all" }, dryRun: false })
    expect(history.removed.length).toBe(2)
    expect(existsSync(join(dir, ".toolkit", "backup", "history-redo-20261203-000000"))).toBe(false)
    expect(existsSync(join(dir, ".toolkit", "backup", "history-redo-20261203-000000.md"))).toBe(false)
    expect(existsSync(join(dir, ".toolkit", "backup", "20260101-000000", "manifest.json"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("新布局：迁移备份在 migration，历史档案在 history，各自归类", () => {
    const dir = tempDir("fxts-tk-clean-")
    const migration = join(dir, ".toolkit", "backup", "migration", "20260101-000000-abcdef123456")
    const history = join(dir, ".toolkit", "backup", "history", "20261203-000000-abcdef123456.md")
    mkdirSync(migration, { recursive: true })
    mkdirSync(join(dir, ".toolkit", "backup", "history"), { recursive: true })
    writeFileSync(join(migration, "manifest.json"), "{}\n")
    writeFileSync(history, "过程档案\n")

    const backup = cleanToolkit(dir, { categories: ["backup"], target: "project", selection: { kind: "all" }, dryRun: true })
    expect(backup.migrationBackups).toEqual([migration])
    expect(backup.items.some((item) => item.path === history)).toBe(false)

    const historyResult = cleanToolkit(dir, { categories: ["history"], target: "project", selection: { kind: "all" }, dryRun: false })
    expect(historyResult.removed).toEqual([history])
    expect(existsSync(join(migration, "manifest.json"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("类别解析：all 展开三类，未知值拒绝", () => {
    expect(parseCategories("all")).toEqual(["cache", "backup", "history"])
    expect(parseCategories("cache,history")).toEqual(["cache", "history"])
    expect(parseCategories("cache,unknown")).toBeNull()
    expect(parseCategories(undefined)).toBeNull()
  })
})
