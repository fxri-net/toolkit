// 旧字段名迁移：探测、改写、幂等、行尾保持，以及与归一化 / 升级两处接入
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { tempDir } from "../helpers"
import { migrateLegacyTaskFields, scanLegacyTaskFields } from "../../task/legacy-fields"
import { checkArchive, fixArchive } from "../../task/normalize"
import { detectUpgradeItems } from "../../upgrade/detect"

// 建含 active / archive 的任务区，返回任务目录
function makeTasks(files: Record<string, string>): string {
  const dir = tempDir()
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel)
    mkdirSync(join(full, ".."), { recursive: true })
    writeFileSync(full, content, "utf8")
  }
  return dir
}

describe("旧字段名迁移", () => {
  it("探测命中 active 与 archive，且只数旧字段行", () => {
    const tasks = makeTasks({
      "active/20261130-甲-任务.md": "# 任务\n\n> 授权：用户原句「做」\n> 执行授权：用户原句「开始」\n",
      "archive/202611/20261130.md": "## 20261130-甲-旧任务\n\n> 需求来源：用户原句「做」\n",
    })
    const scan = scanLegacyTaskFields(tasks)
    expect(scan.files).toHaveLength(1)
    expect(scan.lines).toBe(2)
  })

  it("改写为新字段名并保持 CRLF", () => {
    const tasks = makeTasks({
      "active/20261130-甲-任务.md": "# 任务\r\n\r\n> 授权：用户原句「做」\r\n> 执行授权：用户原句「开始」\r\n",
    })
    const result = migrateLegacyTaskFields(tasks)
    expect(result.lines).toBe(2)
    const text = readFileSync(join(tasks, "active/20261130-甲-任务.md"), "utf8")
    expect(text).toContain("> 需求来源：用户原句「做」")
    expect(text).toContain("> 用户原话：开始\r\n> 意图判定：执行")
    expect(text.includes("\r\n")).toBe(true)
  })

  it("重复执行幂等：第二次零改动、零写盘", () => {
    const tasks = makeTasks({ "active/20261130-甲-任务.md": "# 任务\n\n> 授权：用户原句「做」\n" })
    expect(migrateLegacyTaskFields(tasks).lines).toBe(1)
    const again = migrateLegacyTaskFields(tasks)
    expect(again.lines).toBe(0)
    expect(again.files).toHaveLength(0)
  })

  it("无旧字段的文件不改动", () => {
    const content = "# 任务\n\n> 需求来源：用户原句「做」\n> 用户原话：开始\n> 意图判定：执行\n"
    const tasks = makeTasks({ "active/20261130-甲-任务.md": content })
    expect(migrateLegacyTaskFields(tasks).lines).toBe(0)
    expect(readFileSync(join(tasks, "active/20261130-甲-任务.md"), "utf8")).toBe(content)
  })

  it("归一化：只读检查报可修问题，--fix 后清零", () => {
    const tasks = makeTasks({
      "active/20261130-甲-任务.md": "# 任务\n\n> 授权：用户原句「做」\n",
      "archive/202611/20261130.md": "## 20261130-甲-旧任务\n\n> 负责人：甲　状态：已完成　范围：docs　完成时间：2026-11-30 12:00\n",
    })
    const issues = checkArchive(tasks)
    expect(issues.some((i) => i.message.includes("旧字段名") && i.fixable)).toBe(true)
    const result = fixArchive(tasks)
    expect(result.fieldsMigrated).toBe(1)
    expect(checkArchive(tasks).some((i) => i.message.includes("旧字段名"))).toBe(false)
  })

  it("升级检测：项目层产出迁移项，改写后项消失", () => {
    const project = tempDir()
    const tasks = join(project, ".tasks")
    mkdirSync(join(tasks, "active"), { recursive: true })
    writeFileSync(join(tasks, "active/20261130-甲-任务.md"), "# 任务\n\n> 执行授权：用户原句「开始」\n", "utf8")
    const items = detectUpgradeItems(project).filter((item) => item.id === "project:task-field-legacy")
    expect(items).toHaveLength(1)
    expect(items[0]?.layers).toEqual(["project"])
    migrateLegacyTaskFields(tasks)
    expect(detectUpgradeItems(project).some((item) => item.id === "project:task-field-legacy")).toBe(false)
  })
})
