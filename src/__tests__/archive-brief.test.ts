// 归档简报：归档成功后按计划顺序逐任务生成正文，并写入待交付记录
import { describe, expect, it } from "vitest"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { emitArchiveBriefs } from "../tasks/report"
import { readPendingReports } from "../tasks/commit"
import { tempDir } from "./helpers"

const PLAN = "20261216-abcdef123456"

// 写一份带三行的计划缓存：顺序与工作项是简报的唯一真源
function seedPlan(dir: string, rows: string[]): void {
  const planDir = join(dir, ".toolkit", "cache", "plan")
  mkdirSync(planDir, { recursive: true })
  writeFileSync(
    join(planDir, `${PLAN}.md`),
    ["| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |", "| --- | --- | --- | --- | --- | --- | --- |", ...rows].join("\n") + "\n",
    "utf8",
  )
}

// 归档块：与 archive.ts 渲染结果同构，含负责人行、计划位置与计划标识
function block(title: string, current: number, total: number, next: string, plan = PLAN): string {
  return [
    `## 20261216-测试-${title}`,
    "",
    "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-16 10:00:00",
    `> 计划位置：第 ${current} 个（共 ${total} 个）；前置：无；后继：${next}`,
    `> 计划：${plan}`,
    "",
    `# ${title}`,
    "",
  ].join("\n")
}

describe("归档简报", () => {
  it("批量归档按计划顺序升序输出，并逐任务写待交付记录", () => {
    const dir = tempDir("fxts-tk-archive-brief-")
    seedPlan(dir, [
      "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
      "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 已完成 |",
      "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 待执行 |",
    ])
    const briefs = emitArchiveBriefs(dir, join(dir, ".tasks"), [
      { key: "20261216-测试-任务乙", block: block("任务乙", 2, 3, "任务丙") },
      { key: "20261216-测试-任务甲", block: block("任务甲", 1, 3, "任务乙") },
    ])
    expect(briefs.map((item) => item.task)).toEqual(["20261216-测试-任务甲", "20261216-测试-任务乙"])
    expect(briefs[0]?.text).toEqual(["进度：1/3 · 当前：任务甲（已完成） · 下一步：任务乙"])
    expect(briefs[1]?.text).toEqual(["进度：2/3 · 当前：任务乙（已完成） · 下一步：任务丙"])
    const pending = readPendingReports(dir)
    expect(pending.map((item) => item.task)).toEqual(["20261216-测试-任务甲", "20261216-测试-任务乙"])
    // 归档输出即唯一一次打印：记录直接带 printedAt
    expect(pending.every((item) => item.printedAt)).toBe(true)
  })

  it("无计划标识且无计划位置的块不产出简报", () => {
    const dir = tempDir("fxts-tk-archive-brief-")
    const briefs = emitArchiveBriefs(dir, join(dir, ".tasks"), [
      { key: "20261216-测试-散活", block: "## 20261216-测试-散活\n\n# 散活\n" },
    ])
    expect(briefs).toEqual([])
    expect(readPendingReports(dir)).toEqual([])
  })

  it("计划缓存缺失时按块内计划位置兜底产出", () => {
    const dir = tempDir("fxts-tk-archive-brief-")
    const briefs = emitArchiveBriefs(dir, join(dir, ".tasks"), [
      { key: "20261216-测试-任务乙", block: block("任务乙", 2, 3, "任务丙") },
    ])
    expect(briefs[0]?.text).toEqual(["进度：2/3 · 当前：任务乙（待办） · 下一步：任务丙"])
  })
})
