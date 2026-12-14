// 待交付汇报：先打印并标记已打印，贴入回复正文后 --shown 才删除；重复打印不输出正文
import { describe, expect, it } from "vitest"
import { readPendingReports, writePendingReport } from "../tasks/commit"
import { markReportShown, presentPendingReport } from "../tasks/report"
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
    expect(markReportShown(dir, "20261201-测试-任务甲", "进度：1/2")).toEqual(["20261201-测试-任务甲"])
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

  it("未打印禁止确认，打印后确认才清除", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "aaaaaaa", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(() => markReportShown(dir)).toThrow("尚未打印")
    expect(readPendingReports(dir)).toHaveLength(1)
    presentPendingReport(dir)
    expect(markReportShown(dir, undefined, "进度：1/1")).toEqual(["20261201-测试-任务甲"])
    expect(readPendingReports(dir)).toEqual([])
  })

  it("缺少 --pasted 或只贴首行时拒绝确认，记录保留", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", "bbbbbbb", [
      "进度：2/2 · 提交：bbbbbbb · 当前：20261201-测试-任务甲（已完成） · 下一步：无",
      "计划统计：共（2） · 任务（2） · 已完成（2）",
    ], "2026-12-01T01:00:00.000Z")
    presentPendingReport(dir)
    expect(() => markReportShown(dir)).toThrow("缺少 --pasted")
    expect(() => markReportShown(dir, undefined, "进度：2/2 · 提交：bbbbbbb · 当前：20261201-测试-任务甲（已完成） · 下一步：无")).toThrow("未完整贴出")
    expect(readPendingReports(dir)).toHaveLength(1)
  })

  it("完整正文含空行时可通过，CRLF 与行尾空白归一", () => {
    const dir = tempDir("fxts-tk-report-")
    const lines = [
      "进度：2/2 · 提交：bbbbbbb · 当前：20261201-测试-任务甲（已完成） · 下一步：无",
      "计划统计：共（2） · 任务（2） · 已完成（2）",
    ]
    seed(dir, "20261201-测试-任务甲", "bbbbbbb", lines, "2026-12-01T01:00:00.000Z")
    presentPendingReport(dir)
    const pasted = `${lines[0]}  \r\n\r\n${lines[1]}\r\n`
    expect(markReportShown(dir, undefined, pasted)).toEqual(["20261201-测试-任务甲"])
    expect(readPendingReports(dir)).toEqual([])
  })

  it("无待交付时返回空", () => {
    const dir = tempDir("fxts-tk-report-")
    expect(presentPendingReport(dir)).toBeNull()
    expect(markReportShown(dir)).toEqual([])
  })
})
