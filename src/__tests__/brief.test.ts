// 进度汇报：中间执行行出一行简报，末位执行行出结束汇报
import { describe, expect, it } from "vitest"
import { buildReport, formatReportText, parsePlanPosition, renderReport } from "../tasks/brief"
import { planTasks } from "../tasks/plan"

const planTable = [
  "| 顺序 | 需求 ID | 任务 | 原始指令 | 执行方式 | 授权 | 状态 |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  "| 1 | R1 | 任务甲 | 甲 | 执行 | 已授权 | 已完成 |",
  "| 2 | R2 | 任务乙 | 乙 | 执行 | 已授权 | 进行中 |",
  "| 3 | R3 | 任务丙 | 丙 | 执行 | 已授权 | 待办 |",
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

  it("中间任务输出一行简报，状态取实际值", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "abc1234",
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "进行中", archived: false },
        { title: "任务丙", current: 3, total: 3, status: "待办", archived: false },
      ],
    })
    expect(report?.kind).toBe("brief")
    const lines = renderReport(report!)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain("进度：2/3")
    expect(lines[0]).toContain("任务：任务乙（进行中）")
    expect(lines[0]).toContain("下一步：任务丙")
  })

  it("末位执行行输出结束汇报，只含动态字段", () => {
    const report = buildReport({
      file: "x.md",
      content: block(3, 3, "无"),
      commit: "def5678",
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "已完成", archived: true },
        { title: "任务丙", current: 3, total: 3, status: "已完成", archived: true },
      ],
    })
    expect(report?.kind).toBe("final")
    const lines = renderReport(report!)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain("进度：3/3")
    expect(lines[0]).toContain("任务：任务丙（已完成）")
    expect(lines[0]).not.toContain("下一步")
    expect(lines[1]).toBe("计划结束：已完成（3）")
    expect(lines.join("\n")).not.toMatch(/验证|收尾/)
  })

  it("计划末尾有只读行时，末位执行行结束即出结束汇报", () => {
    const mixedPlan = [
      "| 顺序 | 需求 ID | 任务 | 原始指令 | 执行方式 | 授权 | 状态 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| 1 | R1 | 任务甲 | 甲 | 执行 | 已授权 | 已完成 |",
      "| 2 | R2 | 任务乙 | 乙 | 执行 | 已授权 | 已完成 |",
      "| 3 | R3 | 任务丙 | 丙 | 只读 | 已授权 | 待办 |",
    ].join("\n")
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "def5678",
      planTable: mixedPlan,
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "已完成", archived: true },
      ],
    })
    expect(report?.kind).toBe("final")
    const lines = renderReport(report!)
    expect(lines[0]).toContain("进度：2/2")
    expect(lines[0]).toContain("任务：任务乙（已完成）")
    expect(lines[1]).toBe("计划结束：已完成（2）")
  })

  it("仅建档行不参与结束判定与计数", () => {
    const mixedPlan = [
      "| 顺序 | 需求 ID | 任务 | 原始指令 | 执行方式 | 授权 | 状态 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| 1 | R1 | 任务甲 | 甲 | 执行 | 已授权 | 已完成 |",
      "| 2 | R2 | 任务乙 | 乙 | 仅建档 | 已授权 | 待办 |",
    ].join("\n")
    const report = buildReport({
      file: "x.md",
      content: "# 任务甲\n\n> 计划位置：第 1 个（共 2 个）；前置：无；后继：任务乙",
      commit: "def5678",
      planTable: mixedPlan,
      planTasks: [{ title: "任务甲", current: 1, total: 2, status: "已完成", archived: true }],
    })
    expect(report?.kind).toBe("final")
    expect(renderReport(report!)[1]).toBe("计划结束：已完成（1）")
  })

  it("末位执行行仍有任务未终结时只出简报", () => {
    const mixedPlan = [
      "| 顺序 | 需求 ID | 任务 | 原始指令 | 执行方式 | 授权 | 状态 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| 1 | R1 | 任务甲 | 甲 | 执行 | 已授权 | 已完成 |",
      "| 2 | R2 | 任务乙 | 乙 | 执行 | 已授权 | 已完成 |",
      "| 3 | R3 | 任务丙 | 丙 | 只读 | 已授权 | 待办 |",
    ].join("\n")
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "def5678",
      planTable: mixedPlan,
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "进行中", archived: false },
        { title: "任务乙", current: 2, total: 3, status: "已完成", archived: true },
      ],
    })
    expect(report?.kind).toBe("brief")
    expect(renderReport(report!).join("\n")).not.toContain("计划结束")
  })

  it("简报按执行行排名与取下一步，跳过只读行", () => {
    const mixedPlan = [
      "| 顺序 | 需求 ID | 任务 | 原始指令 | 执行方式 | 授权 | 状态 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| 1 | R1 | 任务甲 | 甲 | 执行 | 已授权 | 已完成 |",
      "| 2 | R2 | 任务乙 | 乙 | 只读 | 已授权 | 待办 |",
      "| 3 | R3 | 任务丙 | 丙 | 执行 | 已授权 | 待办 |",
    ].join("\n")
    const report = buildReport({
      file: "x.md",
      content: "# 任务甲\n\n> 计划位置：第 1 个（共 3 个）；前置：无；后继：任务乙",
      commit: "abc1234",
      planTable: mixedPlan,
      planTasks: [{ title: "任务甲", current: 1, total: 3, status: "已完成", archived: true }],
    })
    expect(report?.kind).toBe("brief")
    const lines = renderReport(report!)
    expect(lines[0]).toContain("进度：1/2")
    expect(lines[0]).toContain("下一步：任务丙")
  })

  it("单任务中途提交只出一行简报", () => {
    const report = buildReport({
      file: "x.md",
      content: block(1, 1, "无"),
      commit: "abc1234",
      planTasks: [{ title: "任务乙", current: 1, total: 1, status: "进行中", archived: false }],
    })
    expect(report?.kind).toBe("brief")
    expect(renderReport(report!)[0]).toContain("任务：任务乙（进行中）")
    expect(renderReport(report!).join("\n")).not.toContain("计划结束")
  })

  it("单任务归档且完成后才出结束汇报", () => {
    const report = buildReport({
      file: "x.md",
      content: block(1, 1, "无"),
      commit: "abc1234",
      planTasks: [{ title: "任务乙", current: 1, total: 1, status: "已完成", archived: true }],
    })
    expect(report?.kind).toBe("final")
    expect(renderReport(report!)[0]).toContain("任务：任务乙（已完成）")
  })

  it("无任务块时只出简报，不推断结束", () => {
    const report = buildReport({ file: "x.md", content: block(1, 1, "无"), commit: "abc1234" })
    expect(report?.kind).toBe("brief")
    expect(renderReport(report!).join("\n")).not.toContain("计划结束")
  })

  it("任务块未全部归档时仍出一行简报，下一步取剩余任务", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "abc1234",
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "进行中", archived: false },
        { title: "任务丙", current: 3, total: 3, status: "待办", archived: false },
      ],
    })
    expect(report?.kind).toBe("brief")
    expect(renderReport(report!)[0]).toContain("下一步：任务丙")
  })

  it("乱序且含已放弃任务时，全部归档仍出结束汇报并标注放弃", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "无"),
      commit: "def5678",
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "已放弃", archived: true },
        { title: "任务丙", current: 3, total: 3, status: "已完成", archived: true },
      ],
    })
    expect(report?.kind).toBe("final")
    const lines = renderReport(report!)
    expect(lines[0]).toContain("进度：2/3")
    expect(lines[1]).toBe("计划结束：已完成（2） · 已放弃（1）")
  })

  it("计划缓存缺失但任务块可扫描时，仍出结束汇报", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 2, "无"),
      commit: "def5678",
      planTasks: [
        { title: "任务甲", current: 1, total: 2, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 2, status: "已完成", archived: true },
      ],
    })
    expect(report?.kind).toBe("final")
    expect(renderReport(report!)[0]).toContain("进度：2/2")
  })

  it("缺计划位置返回 null，存量任务不产出汇报", () => {
    expect(buildReport({ file: "x.md", content: "# 任务乙", commit: "abc1234" })).toBeNull()
  })

  it("展示文本在两行之间保留空行", () => {
    expect(formatReportText(["甲", "乙"])).toBe("甲\n\n乙")
    expect(formatReportText(["甲"])).toBe("甲")
  })
})

describe("汇报格式强制模板", () => {
  const BRIEF = /^进度：\d+\/\d+ · 提交：[0-9a-f]+ · 任务：.+（[^）]+） · 下一步：.+$/
  const FINAL_FIRST = /^进度：\d+\/\d+ · 提交：[0-9a-f]+ · 任务：.+（[^）]+）$/
  const FINAL_SECOND = /^计划结束：已完成（\d+）(?: · 已放弃（\d+）)?$/

  it("简报为单行且字段顺序固定", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "abc1234",
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "进行中", archived: false },
        { title: "任务丙", current: 3, total: 3, status: "待办", archived: false },
      ],
    })
    const lines = renderReport(report!)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(BRIEF)
    expect(formatReportText(lines)).toBe(lines[0])
  })

  it("汇总固定两行、中间空一行、末行以计划结束开头", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "无"),
      commit: "def5678",
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "已完成", archived: true },
        { title: "任务丙", current: 3, total: 3, status: "已放弃", archived: true },
      ],
    })
    const lines = renderReport(report!)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(FINAL_FIRST)
    expect(lines[0]).not.toContain("下一步")
    expect(lines[1]).toMatch(FINAL_SECOND)
    expect(formatReportText(lines)).toBe(`${lines[0]}\n\n${lines[1]}`)
  })
})
