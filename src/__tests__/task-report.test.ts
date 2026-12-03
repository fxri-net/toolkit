// 待交付汇报：先打印并标记已打印，贴入回复正文后 --ack 才删除；重复打印不输出正文
import { describe, expect, it } from "vitest"
import { readPendingReports, writePendingReport } from "../tasks/commit"
import { ackPendingReport, presentPendingReport } from "../tasks/report"
import { tempDir } from "./helpers"

// 造一条待交付记录：键与提交固定，便于断言排序与筛选
function seed(cwd: string, task: string, commit: string, text: string[], createdAt: string): void {
  writePendingReport(cwd, { task, commit, reportText: text, createdAt })
}

describe("待交付汇报交付", () => {
  it("给任务键时打印该条并标记已打印，不删除记录", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/2"], "2026-12-01T01:00:00.000Z")
    seed(dir, "20261201-测试-任务乙", "bbbbbbb", ["进度：2/2"], "2026-12-01T02:00:00.000Z")
    const presented = presentPendingReport(dir, "20261201-测试-任务甲")
    expect(presented).toMatchObject({ task: "20261201-测试-任务甲", commit: "aaaaaaa", reportText: ["进度：1/2"], alreadyPrinted: false })
    expect(readPendingReports(dir).map((item) => item.task)).toEqual(["20261201-测试-任务甲", "20261201-测试-任务乙"])
    expect(readPendingReports(dir)[0]?.printedAt).toBeTruthy()
    expect(ackPendingReport(dir, "20261201-测试-任务甲")).toEqual(["20261201-测试-任务甲"])
    expect(readPendingReports(dir).map((item) => item.task)).toEqual(["20261201-测试-任务乙"])
  })

  it("同一记录重复打印只返回已展示标记，不重复输出正文", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(presentPendingReport(dir)?.alreadyPrinted).toBe(false)
    const again = presentPendingReport(dir)
    expect(again?.alreadyPrinted).toBe(true)
    expect(again?.reportText).toEqual(["进度：1/1"])
  })

  it("不给键且多条时列出任务键与提交并要求指定，不删除", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/2"], "2026-12-01T01:00:00.000Z")
    seed(dir, "20261201-测试-任务乙", "bbbbbbb", ["进度：2/2"], "2026-12-01T02:00:00.000Z")
    let message = ""
    try {
      presentPendingReport(dir)
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain("存在多个待交付汇报")
    expect(message).toContain("20261201-测试-任务甲（aaaaaaa）")
    expect(message).toContain("20261201-测试-任务乙（bbbbbbb）")
    expect(message).toContain("toolkit task report <任务键>")
    expect(readPendingReports(dir)).toHaveLength(2)
  })

  it("任务键片段唯一时匹配该条", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(presentPendingReport(dir, "任务甲")?.task).toBe("20261201-测试-任务甲")
  })

  it("未找到时不删除其它记录", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(() => presentPendingReport(dir, "不存在的任务")).toThrow("未找到待交付汇报")
    expect(readPendingReports(dir)).toHaveLength(1)
  })

  it("未打印禁止 ack，打印后 ack 才清除", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(() => ackPendingReport(dir)).toThrow("尚未打印")
    expect(readPendingReports(dir)).toHaveLength(1)
    presentPendingReport(dir)
    expect(ackPendingReport(dir)).toEqual(["20261201-测试-任务甲"])
    expect(readPendingReports(dir)).toEqual([])
  })

  it("无待交付时返回空", () => {
    const dir = tempDir("fxts-tk-report-")
    expect(presentPendingReport(dir)).toBeNull()
    expect(ackPendingReport(dir)).toEqual([])
  })
})
