// 待交付汇报：task report 打印并删除记录，一次完成展示与交付；多条时要求指定任务键
import { describe, expect, it } from "vitest"
import { readPendingReports, writePendingReport } from "../tasks/commit"
import { deliverPendingReport } from "../tasks/report"
import { tempDir } from "./helpers"

// 造一条待交付记录：键与提交固定，便于断言排序与筛选
function seed(cwd: string, task: string, commit: string, text: string[], createdAt: string): void {
  writePendingReport(cwd, { task, commit, reportText: text, createdAt })
}

describe("待交付汇报交付", () => {
  it("给任务键时打印该条并删除记录", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/2"], "2026-12-01T01:00:00.000Z")
    seed(dir, "20261201-测试-任务乙", "bbbbbbb", ["进度：2/2"], "2026-12-01T02:00:00.000Z")
    const delivered = deliverPendingReport(dir, "20261201-测试-任务甲")
    expect(delivered).toEqual([{ task: "20261201-测试-任务甲", commit: "aaaaaaa", reportText: ["进度：1/2"] }])
    expect(readPendingReports(dir).map((item) => item.task)).toEqual(["20261201-测试-任务乙"])
  })

  it("不给键且只有一条时打印并删除", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(deliverPendingReport(dir).map((item) => item.reportText)).toEqual([["进度：1/1"]])
    expect(readPendingReports(dir)).toEqual([])
  })

  it("不给键且多条时列出任务键与提交并要求指定，不删除", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/2"], "2026-12-01T01:00:00.000Z")
    seed(dir, "20261201-测试-任务乙", "bbbbbbb", ["进度：2/2"], "2026-12-01T02:00:00.000Z")
    let message = ""
    try {
      deliverPendingReport(dir)
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain("存在多个待交付汇报")
    expect(message).toContain("20261201-测试-任务甲（aaaaaaa）")
    expect(message).toContain("20261201-测试-任务乙（bbbbbbb）")
    expect(message).toContain("toolkit task report <任务键>")
    // 未指定键不消耗记录
    expect(readPendingReports(dir)).toHaveLength(2)
  })

  it("任务键片段唯一时匹配该条", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(deliverPendingReport(dir, "任务甲").map((item) => item.task)).toEqual(["20261201-测试-任务甲"])
  })

  it("未找到时不删除其它记录", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(() => deliverPendingReport(dir, "不存在的任务")).toThrow("未找到待交付汇报")
    expect(readPendingReports(dir)).toHaveLength(1)
  })

  it("无待交付时返回空", () => {
    const dir = tempDir("fxts-tk-report-")
    expect(deliverPendingReport(dir)).toEqual([])
  })
})
