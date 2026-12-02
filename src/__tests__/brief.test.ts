// 进度汇报：单任务 / 末任务出完成总结，中间任务出一行简报
import { describe, expect, it } from "vitest"
import { buildReport, parsePlanPosition, planTasks, renderReport } from "../tasks/brief"

const planTable = [
  "| 顺序 | 需求 ID | 原始指令 | 任务 | 授权 | 状态 |",
  "| --- | --- | --- | --- | --- | --- |",
  "| 1 | R1 | 甲 | 任务甲 | 已授权 | 已完成 |",
  "| 2 | R2 | 乙 | 任务乙 | 已授权 | 进行中 |",
  "| 3 | R3 | 丙 | 任务丙 | 已授权 | 待办 |",
].join("\n")

// 带计划位置与标题的最小归档块
function block(current: number, total: number, next: string): string {
  return [`# 任务乙`, "", `> 计划位置：第 ${current} 个（共 ${total} 个）；前置：无；后继：${next}`].join("\n")
}

describe("进度汇报", () => {
  it("解析计划位置并在非法数值时返回 null", () => {
    expect(parsePlanPosition(block(2, 3, "任务丙"))).toEqual({ current: 2, total: 3, next: "任务丙" })
    expect(parsePlanPosition("> 计划位置：第 4 个（共 3 个）；后继：无")).toBeNull()
    expect(parsePlanPosition("# 无计划位置")).toBeNull()
  })

  it("从计划表按顺序取任务名", () => {
    expect(planTasks(planTable)).toEqual(["任务甲", "任务乙", "任务丙"])
    expect(planTasks(null)).toEqual([])
  })

  it("中间任务输出一行简报", () => {
    const report = buildReport({ file: "x.md", content: block(2, 3, "任务丙"), commit: "abc1234", planTable })
    expect(report?.kind).toBe("brief")
    const lines = renderReport(report!)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain("进度 2/3")
    expect(lines[0]).toContain("下一步：任务丙")
  })

  it("末任务输出完成总结并列计划内全部任务", () => {
    const report = buildReport({ file: "x.md", content: block(3, 3, "无"), commit: "def5678", planTable })
    expect(report?.kind).toBe("summary")
    const lines = renderReport(report!)
    expect(lines[0]).toContain("计划完成：3/3")
    expect(lines).toContain("- 任务甲")
    expect(lines).toContain("- 任务丙")
    expect(lines.join("\n")).toContain("验证：")
    expect(lines.join("\n")).toContain("收尾：")
  })

  it("单任务直接出完成总结", () => {
    const report = buildReport({ file: "x.md", content: block(1, 1, "无"), commit: "abc1234" })
    expect(report?.kind).toBe("summary")
    expect(renderReport(report!)).toContain("- 任务乙")
  })

  it("缺计划位置返回 null，存量任务不产出汇报", () => {
    expect(buildReport({ file: "x.md", content: "# 任务乙", commit: "abc1234" })).toBeNull()
  })
})
