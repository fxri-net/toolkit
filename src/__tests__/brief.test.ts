// 进度汇报：简报汇报当前任务阶段结束状态；统计行做计划内全量状态统计；两者都不参与业务逻辑
import { describe, expect, it } from "vitest"
import { buildReport, formatReportText, parsePlanPosition, renderReport } from "../tasks/brief"
import { planTasks } from "../tasks/plan"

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

  it("从计划表按顺序取任务名", () => {
    expect(planTasks(table(["| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 待执行 |"]))).toEqual(["任务甲"])
    expect(planTasks(null)).toEqual([])
  })

  it("简报按任务结束数量统计，下一步取首个待办或进行中", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "abc1234",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 阻塞 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 待执行 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "阻塞", archived: false },
        { title: "任务丙", current: 3, total: 3, status: "待办", archived: false },
      ],
    })
    expect(report?.kind).toBe("brief")
    const lines = renderReport(report!)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toBe("进度：2/3 · 提交：abc1234 · 当前：任务乙（阻塞） · 下一步：任务丙")
  })

  it("有非任务行时补一行收口情况", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "abc1234",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 阻塞 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 待执行 |",
        "| 4 | R4 | 仅建档甲 | 戊 | 仅建档 | 已授权 | 待执行 |",
        "| 5 | R5 | 过程甲 | 丁 | 过程 | 已授权 | 待执行 |",
        "| 6 | R6 | 分析甲 | 己 | 分析 | 已授权 | 已完成 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "阻塞", archived: false },
        { title: "任务丙", current: 3, total: 3, status: "待办", archived: false },
        { title: "仅建档甲", current: 4, total: 6, status: "已完成", archived: false },
      ],
    })
    const lines = renderReport(report!)
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe("非任务行：2/3（未收口 1）")
  })

  it("无提交时提交号写「无」", () => {    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 搁置 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 待执行 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "搁置", archived: false },
        { title: "任务丙", current: 3, total: 3, status: "待办", archived: false },
      ],
    })
    expect(renderReport(report!)[0]).toBe("进度：2/3 · 提交：无 · 当前：任务乙（搁置） · 下一步：任务丙")
  })

  it("中间任务完成时只出简报，不追加统计行", () => {
    const report = buildReport({
      file: "x.md",
      content: block(1, 2, "任务乙", "任务甲"),
      commit: "107a9be0",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 待执行 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 2, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 2, status: "待办", archived: false },
      ],
    })
    expect(report?.kind).toBe("brief")
    expect(renderReport(report!).some((line) => line.startsWith("计划统计："))).toBe(false)
  })

  it("全部任务阶段结束时追加纯统计行", () => {
    const report = buildReport({
      file: "x.md",
      content: block(3, 3, "无", "任务丙"),
      commit: "def5678",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 已放弃 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 阻塞 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "已放弃", archived: true },
        { title: "任务丙", current: 3, total: 3, status: "阻塞", archived: false },
      ],
    })
    expect(report?.kind).toBe("statistics")
    const lines = renderReport(report!)
    expect(lines[0]).toBe("进度：3/3 · 提交：def5678 · 当前：任务丙（阻塞） · 下一步：无")
    expect(lines[1]).toBe("计划统计：共（3） · 任务（3） · 已完成（1） · 已放弃（1） · 阻塞（1）")
  })

  it("全部放弃时按 2/2 展示，统计行不展示零计数状态", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 2, "无", "任务乙"),
      commit: "b8c9d0e",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已放弃 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 已放弃 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 2, status: "已放弃", archived: true },
        { title: "任务乙", current: 2, total: 2, status: "已放弃", archived: true },
      ],
    })
    expect(report?.kind).toBe("statistics")
    const lines = renderReport(report!)
    expect(lines[0]).toBe("进度：2/2 · 提交：b8c9d0e · 当前：任务乙（已放弃） · 下一步：无")
    expect(lines[1]).toBe("计划统计：共（2） · 任务（2） · 已放弃（2）")
  })

  it("全部完成时统计行只列已完成", () => {
    const report = buildReport({
      file: "x.md",
      content: block(3, 3, "无", "任务丙"),
      commit: "f6a7b8c",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 已完成 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 已完成 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "已完成", archived: true },
        { title: "任务丙", current: 3, total: 3, status: "已完成", archived: true },
      ],
    })
    expect(report?.kind).toBe("statistics")
    expect(renderReport(report!)[1]).toBe("计划统计：共（3） · 任务（3） · 已完成（3）")
  })

  it("进行中与待办都算未结束，不提前出统计", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 2, "无", "任务乙"),
      commit: "a1b2c3d",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 进行中 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 2, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 2, status: "进行中", archived: false },
      ],
    })
    expect(report?.kind).toBe("brief")
    expect(renderReport(report!)[0]).toBe("进度：1/2 · 提交：a1b2c3d · 当前：任务乙（进行中） · 下一步：任务乙")
  })

  it("仅建档 / 分析行不占计划任务总数，但计入统计行", () => {
    const report = buildReport({
      file: "x.md",
      content: block(1, 3, "任务丙", "任务甲"),
      commit: "def5678",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 仅建档 | 已授权 | 已完成 |",
        "| 3 | R3 | 任务丙 | 丙 | 分析 | 已授权 | 待执行 |",
      ]),
      planTasks: [{ title: "任务甲", current: 1, total: 3, status: "已完成", archived: true }],
    })
    expect(report?.kind).toBe("statistics")
    expect(renderReport(report!)[0]).toBe("进度：1/1 · 提交：def5678 · 当前：任务甲（已完成） · 下一步：无")
    expect(renderReport(report!)[1]).toBe("非任务行：1/2（未收口 1）")
    expect(renderReport(report!)[2]).toBe("计划统计：共（3） · 任务（1） · 仅建档（1） · 分析（1） · 已完成（2） · 待办（1）")
  })

  it("混合计划统计覆盖全部类型的类型计数与状态计数", () => {
    const report = buildReport({
      file: "x.md",
      content: block(1, 4, "无", "任务甲"),
      commit: "abc1234",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 仅建档乙 | 乙 | 仅建档 | 已授权 | 待执行 |",
        "| 3 | R3 | 过程丙 | 丙 | 过程 | 已授权 | 进行中 |",
        "| 4 | R4 | 分析丁 | 丁 | 分析 | 已授权 | 已完成 |",
      ]),
      planTasks: [{ title: "任务甲", current: 1, total: 4, status: "已完成", archived: true }],
    })
    const lines = renderReport(report!)
    expect(lines[0]).toBe("进度：1/1 · 提交：abc1234 · 当前：任务甲（已完成） · 下一步：无")
    expect(lines[1]).toBe("非任务行：1/3（未收口 2）")
    expect(lines[2]).toBe(
      "计划统计：共（4） · 任务（1） · 仅建档（1） · 过程（1） · 分析（1） · 已完成（2） · 进行中（1） · 待办（1）",
    )
  })

  it("输出为纯文本：不含代码块、表格与 Markdown 标记", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 2, "无", "任务乙"),
      commit: "abc1234",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 已完成 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 2, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 2, status: "已完成", archived: true },
      ],
    })
    for (const line of renderReport(report!)) {
      expect(line).not.toContain("`")
      expect(line).not.toContain("|")
      expect(line).not.toContain("**")
      expect(line.startsWith("- ")).toBe(false)
    }
  })

  it("缺计划表时按计划位置与任务块兜底", () => {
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
    expect(renderReport(report!)[0]).toBe("进度：1/3 · 提交：abc1234 · 当前：任务乙（进行中） · 下一步：任务乙")
  })

  it("缺计划表且全部终结时出纯统计行", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 2, "无"),
      commit: "def5678",
      planTasks: [
        { title: "任务甲", current: 1, total: 2, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 2, status: "已放弃", archived: true },
      ],
    })
    expect(report?.kind).toBe("statistics")
    expect(renderReport(report!)[1]).toBe("计划统计：共（2） · 任务（2） · 已完成（1） · 已放弃（1）")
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
  const BRIEF = /^进度：\d+\/\d+ · 提交：(?:[0-9a-f]+|无) · 当前：.+（[^）]+） · 下一步：.+$/
  const STATISTICS = /^计划统计：共（\d+）(?: · [^（）]+（\d+）)+$/

  it("简报为单行且字段顺序固定", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "任务丙"),
      commit: "abc1234",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 阻塞 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 待执行 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "阻塞", archived: false },
        { title: "任务丙", current: 3, total: 3, status: "待办", archived: false },
      ],
    })
    const lines = renderReport(report!)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(BRIEF)
    expect(formatReportText(lines)).toBe(lines[0])
  })

  it("统计行固定两行、中间空一行、第二行以计划统计开头", () => {
    const report = buildReport({
      file: "x.md",
      content: block(2, 3, "无"),
      commit: "def5678",
      planTable: table([
        "| 1 | R1 | 任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 任务乙 | 乙 | 任务 | 已授权 | 已放弃 |",
        "| 3 | R3 | 任务丙 | 丙 | 任务 | 已授权 | 搁置 |",
      ]),
      planTasks: [
        { title: "任务甲", current: 1, total: 3, status: "已完成", archived: true },
        { title: "任务乙", current: 2, total: 3, status: "已放弃", archived: true },
        { title: "任务丙", current: 3, total: 3, status: "搁置", archived: false },
      ],
    })
    const lines = renderReport(report!)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatch(BRIEF)
    expect(lines[1]).toMatch(STATISTICS)
    expect(formatReportText(lines)).toBe(`${lines[0]}\n\n${lines[1]}`)
  })
})
