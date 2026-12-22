// 进度汇报：进度按计划表顺序计，当前为本行，下一步为下一行；不再输出提交号
import { describe, expect, it } from "vitest"
import { buildReport, formatReportText, parsePlanPosition, renderReport } from "../../task/brief"

function table(rows: string[]): string {
  return [
    "| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n")
}

// 带计划位置与标题的最小归档块
function block(current: number, total: number, next: string, title = "任务乙"): string {
  return [`# ${title}`, "", `> 计划位置：第 ${current} 个（共 ${total} 个）；前置：无；后继：${next}`].join("\n")
}

describe("进度汇报", () => {
  it("解析计划位置并在非法数值时返回 null", () => {
    expect(parsePlanPosition(block(2, 3, "任务丙"))).toEqual({ current: 2, total: 3, next: "任务丙" })
    expect(parsePlanPosition("> 计划位置：第 4 个（共 3 个）；后继：无")).toBeNull()
    expect(parsePlanPosition("# 无计划位置")).toBeNull()
  })

  it("有表按顺序计进度，当前取本行、下一步取下一行", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 进行中 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 待执行 |",
        "| 4 | R4 | 收尾整理 | 丁 | 过程 | 已授权 | 已完成 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 4, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 4, status: "进行中", archived: false },
      ],
    })
    const lines = renderReport(report!)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toBe("进度：2/4 · 当前：任务乙（进行中） · 下一步：任务丙")
  })

  it("末行任务下一步为「无」，当前显示本行终态", () => {
    const report = buildReport({
      file: "x.md",
      content: block(3, 3, "无", "任务丙"),
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 已完成 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 已完成 |",
      ]),
      planTasks: [{ title: "任务丙", current: 3, total: 3, status: "已完成", archived: true }],
    })
    expect(renderReport(report!)[0]).toBe("进度：3/3 · 当前：任务丙（已完成） · 下一步：无")
  })

  it("过程与仅建档行按计划表状态展示，任务行优先取任务档状态", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 2, "无", "收尾整理"),
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 收尾整理 | 乙 | 过程 | 已授权 | 已完成 |",
      ]),
      planTasks: [{ title: "任务甲", current: 1, total: 2, status: "已完成", archived: true }],
    })
    expect(renderReport(report!)[0]).toBe("进度：2/2 · 当前：收尾整理（已完成） · 下一步：无")
  })

  it("有表但标题未命中时按计划位置回落，状态未知写待办", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙", "外部任务"),
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 进行中 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 待执行 |",
      ]),
      planTasks: [],
    })
    expect(renderReport(report!)[0]).toBe("进度：2/3 · 当前：外部任务（待办） · 下一步：任务丙")
  })

  it("无计划表时按任务档计划位置与后继展示", () => {
    const report = buildReport({
      file: "x.md",
      content: block(1, 2, "任务乙", "任务甲"),
      planTasks: [{ title: "任务甲", current: 1, total: 2, status: "阻塞", archived: false }],
    })
    expect(report).not.toBeNull()
    expect(renderReport(report!)[0]).toBe("进度：1/2 · 当前：任务甲（阻塞） · 下一步：任务乙")
  })

  it("标题空白差异时仍按任务档取状态", () => {
    const report = buildReport({
      file: "x.md",
      content: block(1, 1, "无", "任务乙"),
      planTable: table(["| 1 | R1 | 任务乙 | 甲 | 任务 | 已授权 | 待执行 |"]),
      planTasks: [{ title: "任务 乙", current: 1, total: 1, status: "已完成", archived: true }],
    })
    expect(renderReport(report!)[0]).toBe("进度：1/1 · 当前：任务乙（已完成） · 下一步：无")
  })

  it("既无计划表也无计划位置时不产出", () => {
    expect(buildReport({ file: "x.md", content: "# 任务甲\n\n## 背景\n" })).toBeNull()
  })

  it("固定单行纯文本，不再出现提交号与统计行", () => {
    const report = buildReport({
      file: "x.md",
      content: block(1, 1, "无", "任务甲"),
      planTable: table(["| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |"]),
      planTasks: [{ title: "任务甲", current: 1, total: 1, status: "已完成", archived: true }],
    })
    const lines = renderReport(report!)
    expect(lines).toHaveLength(1)
    expect(formatReportText(lines)).toBe(lines[0])
    expect(lines[0]).not.toContain("提交")
    expect(lines.some((line) => line.startsWith("计划统计：") || line.startsWith("非任务行："))).toBe(false)
  })
})
