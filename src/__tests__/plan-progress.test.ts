// 计划进度：按计划哈希汇总 active 与 archive 任务块
import { describe, expect, it } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parsePlanRows, renderPlanTable } from "../tasks/plan"
import { collectPlanTasks } from "../tasks/plan-progress"
import { tempDir } from "./helpers"

const hash = "20261202-aaaaaaaaaaaa"

// 写一个 active 任务档，含状态、计划位置与计划哈希
function writeActive(dir: string, name: string, current: number, total: number, status = "进行中", plan = hash): void {
  const body = [
    "---",
    "owner: 测试",
    `status: ${status}`,
    "created: 20261201",
    "updated: 20261201",
    "completed: ''",
    "depends_on: []",
    "scope: cli",
    "---",
    "",
    `# ${name}`,
    "",
    `> 计划位置：第 ${current} 个（共 ${total} 个）；前置：无；后继：无`,
    `> 计划：${plan}`,
    "",
  ].join("\n")
  writeFileSync(join(dir, ".tasks", "active", "202612", `${name}.md`), body)
}

// 写一个归档块：元数据行 + 标题 + 计划位置 + 计划哈希
function writeArchive(
  dir: string,
  blocks: Array<{ name: string; current: number; total: number; status: string; plan?: string }>,
): void {
  const text = blocks
    .map((block) =>
      [
        `## 20261201-测试-${block.name}`,
        "",
        `> 负责人：测试　状态：${block.status}　范围：cli　完成时间：2026-12-01 10:00:00`,
        "",
        `# ${block.name}`,
        "",
        `> 计划位置：第 ${block.current} 个（共 ${block.total} 个）；前置：无；后继：无`,
        `> 计划：${block.plan ?? hash}`,
        "",
      ].join("\n"),
    )
    .join("\n---\n\n")
  writeFileSync(join(dir, ".tasks", "archive", "202612", "20261201.md"), text)
}

describe("计划进度", () => {
  it("按计划位置排序并合并 active 与归档任务", () => {
    const dir = tempDir("fxts-tk-plan-progress-")
    mkdirSync(join(dir, ".tasks", "active", "202612"), { recursive: true })
    mkdirSync(join(dir, ".tasks", "archive", "202612"), { recursive: true })
    writeArchive(dir, [
      { name: "任务甲", current: 1, total: 3, status: "已完成" },
      { name: "任务丙", current: 3, total: 3, status: "已放弃" },
    ])
    writeActive(dir, "任务乙", 2, 3)
    const tasks = collectPlanTasks(join(dir, ".tasks"), hash)
    expect(tasks.map((task) => task.title)).toEqual(["任务甲", "任务乙", "任务丙"])
    expect(tasks.map((task) => task.status)).toEqual(["已完成", "进行中", "已放弃"])
    expect(tasks.map((task) => task.archived)).toEqual([true, false, true])
    rmSync(dir, { recursive: true, force: true })
  })

  it("忽略其他计划哈希的任务", () => {
    const dir = tempDir("fxts-tk-plan-progress-")
    mkdirSync(join(dir, ".tasks", "active", "202612"), { recursive: true })
    mkdirSync(join(dir, ".tasks", "archive", "202612"), { recursive: true })
    writeActive(dir, "任务甲", 1, 1, "进行中", "20261202-bbbbbbbbbbbb")
    expect(collectPlanTasks(join(dir, ".tasks"), hash)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("中途换哈希后按同日同负责人与计划位置补齐旧归档块", () => {
    const dir = tempDir("fxts-tk-plan-progress-")
    mkdirSync(join(dir, ".tasks", "active", "202612"), { recursive: true })
    mkdirSync(join(dir, ".tasks", "archive", "202612"), { recursive: true })
    const newHash = "20261202-bbbbbbbbbbbb"
    const table = renderPlanTable(
      parsePlanRows([
        "R1|任务甲|原句一|执行|已授权|已完成",
        "R2|任务乙|原句二|执行|已授权|已完成",
        "R3|任务丙|原句三|执行|已授权|进行中",
      ]),
    )
    writeArchive(dir, [
      { name: "任务甲", current: 1, total: 2, status: "已完成" },
      { name: "任务乙", current: 2, total: 3, status: "已完成" },
    ])
    writeActive(dir, "任务丙", 3, 3, "进行中", newHash)
    expect(collectPlanTasks(join(dir, ".tasks"), newHash)).toHaveLength(1)
    const tasks = collectPlanTasks(join(dir, ".tasks"), newHash, {
      created: "20261201",
      owner: "测试",
      planTable: table,
    })
    expect(tasks.map((task) => task.title)).toEqual(["任务甲", "任务乙", "任务丙"])
    expect(tasks.map((task) => task.archived)).toEqual([true, true, false])
    rmSync(dir, { recursive: true, force: true })
  })
})
