// 归档前置校验：只认验收戳，不重跑检查；戳缺失或验收后改过文件都拒绝归档
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { precheckArchiveTask, archiveTasks } from "../../task/archive"
import { stampVerified } from "../../task/verify-stamp"
import { tempDir } from "../helpers"

const root = tempDir("fxts-tk-archive-gate-")
const taskDir = join(root, ".tasks")
mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
mkdirSync(join(root, "docs"), { recursive: true })
writeFileSync(join(root, "docs", "a.md"), "v1", "utf8")
const file = join(taskDir, "active", "202612", "20261215-测试-归档前置校验用例.md")
writeFileSync(file, ["---", "owner: 测试", "status: 已完成", "---", "", "# 用例", ""].join("\n"), "utf8")
const key = "20261215-测试-归档前置校验用例"
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe("归档前置校验", () => {
  it("没有验收戳时拒绝归档", () => {
    expect(precheckArchiveTask(file, taskDir, root)[0]).toContain("尚未验收")
  })

  it("验收后未改动时放行", () => {
    stampVerified(root, key, ["docs/a.md"], taskDir)
    expect(precheckArchiveTask(file, taskDir, root)).toEqual([])
  })

  it("验收后又改了交付文件时拒绝", () => {
    stampVerified(root, key, ["docs/a.md"], taskDir)
    writeFileSync(join(root, "docs", "a.md"), "v2", "utf8")
    expect(precheckArchiveTask(file, taskDir, root)[0]).toContain("重跑")
  })

  it("登记行混入说明文字时归档前置直接报错", () => {
    const dir = tempDir("fxts-tk-archive-gate-suspect-")
    const dirTasks = join(dir, ".tasks")
    mkdirSync(join(dirTasks, "active", "202612"), { recursive: true })
    const badFile = join(dirTasks, "active", "202612", "20261215-测试-坏登记.md")
    writeFileSync(
      badFile,
      ["---", "owner: 测试", "status: 已完成", "---", "", "# 坏登记", "", "## 影响范围", "", "- 文件：docs/a.md；说明文字", ""].join("\n"),
      "utf8",
    )
    stampVerified(dir, "20261215-测试-坏登记", [], dirTasks)
    const issues = precheckArchiveTask(badFile, dirTasks, dir)
    expect(issues.some((issue) => issue.includes("说明文字"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("点名归档未验收任务时报错，批量归档时计入 blocked", () => {
    const dir = tempDir("fxts-tk-archive-gate-flow-")
    mkdirSync(join(dir, "active", "202612"), { recursive: true })
    const name = "20261215-测试-未验收任务"
    writeFileSync(
      join(dir, "active", "202612", `${name}.md`),
      [
        "---",
        "owner: 测试",
        "status: 已完成",
        "created: 20261215",
        "updated: 20261215",
        "completed: '2026-12-15 10:00:00'",
        "depends_on: []",
        "scope: docs",
        "---",
        "",
        "# 未验收任务",
        "",
        "> 用户原话：执行",
        "> 意图判定：执行",
        "",
        "## 完成情况",
        "",
        "- 用例",
        "",
      ].join("\n"),
      "utf8",
    )
    expect(() => archiveTasks(dir, false, { task: name, cwd: dir })).toThrow(/尚未验收/)
    expect(archiveTasks(dir, false, { cwd: dir }).blocked).toContain(name)
    rmSync(dir, { recursive: true, force: true })
  })
})
