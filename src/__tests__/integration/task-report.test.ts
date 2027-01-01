// 待交付汇报：先打印并标记已打印，贴入回复正文后 --shown 才删除；重复打印不输出正文
import { describe, expect, it } from "vitest"
import { archiveReportHint, readPendingReports, writePendingReport } from "../../task/commit"
import { markReportShown, presentPendingReport } from "../../task/report"
import { tempDir } from "../helpers"

// 造一条待交付记录：键与创建时间固定，便于断言排序与筛选
function seed(cwd: string, task: string, text: string[], createdAt: string): void {
  writePendingReport(cwd, { task, reportText: text, createdAt })
}

describe("待交付汇报交付", () => {
  it("归档提示明确先贴正文再确认", () => {
    const hint = archiveReportHint("20261201-测试-任务甲")
    expect(hint).toContain("先把上方正文贴入回复")
    expect(hint).toContain("--shown --pasted")
    expect(hint).toContain("未贴不得执行")
  })

  it("给任务键时打印该条并标记已打印，不删除记录", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", ["进度：1/2"], "2026-12-01T01:00:00.000Z")
    seed(dir, "20261201-测试-任务乙", ["进度：2/2"], "2026-12-01T02:00:00.000Z")
    const presented = presentPendingReport(dir, "20261201-测试-任务甲")
    expect(presented).toMatchObject({ task: "20261201-测试-任务甲", reportText: ["进度：1/2"], alreadyPrinted: false })
    expect(readPendingReports(dir).map((item) => item.task)).toEqual(["20261201-测试-任务甲", "20261201-测试-任务乙"])
    expect(readPendingReports(dir)[0]?.printedAt).toBeTruthy()
    expect(markReportShown(dir, "20261201-测试-任务甲", "进度：1/2")).toEqual(["20261201-测试-任务甲"])
    expect(readPendingReports(dir).map((item) => item.task)).toEqual(["20261201-测试-任务乙"])
  })

  it("同一记录重复打印只返回已展示标记，不重复输出正文", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(presentPendingReport(dir)?.alreadyPrinted).toBe(false)
    const again = presentPendingReport(dir)
    expect(again?.alreadyPrinted).toBe(true)
    expect(again?.reportText).toEqual(["进度：1/1"])
  })

  it("不给键且多条时列出任务键，要求指定且不删除", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", ["进度：1/2"], "2026-12-01T01:00:00.000Z")
    seed(dir, "20261201-测试-任务乙", ["进度：2/2"], "2026-12-01T02:00:00.000Z")
    let message = ""
    try {
      presentPendingReport(dir)
    } catch (error) {
      message = (error as Error).message
    }
    expect(message).toContain("存在多个待交付汇报")
    expect(message).toContain("20261201-测试-任务甲")
    expect(message).toContain("20261201-测试-任务乙")
    expect(message).toContain("toolkit task report <任务键>")
    expect(readPendingReports(dir)).toHaveLength(2)
  })

  it("任务键片段唯一时匹配该条", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(presentPendingReport(dir, "任务甲")?.task).toBe("20261201-测试-任务甲")
  })

  it("未找到时不删除其它记录", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(() => presentPendingReport(dir, "不存在的任务")).toThrow("未找到待交付汇报")
    expect(readPendingReports(dir)).toHaveLength(1)
  })

  it("未打印禁止确认，打印后确认才清除", () => {
    const dir = tempDir("fxts-tk-report-")
    seed(dir, "20261201-测试-任务甲", ["进度：1/1"], "2026-12-01T01:00:00.000Z")
    expect(() => markReportShown(dir)).toThrow("尚未打印")
    expect(readPendingReports(dir)).toHaveLength(1)
    presentPendingReport(dir)
    expect(markReportShown(dir, undefined, "进度：1/1")).toEqual(["20261201-测试-任务甲"])
    expect(readPendingReports(dir)).toEqual([])
  })

  it("缺少 --pasted 或只贴部分正文时拒绝确认，记录保留", () => {
    const dir = tempDir("fxts-tk-report-")
    const line = "进度：2/2 · 当前：20261201-测试-任务甲（已完成） · 下一步：无"
    seed(dir, "20261201-测试-任务甲", [line], "2026-12-01T01:00:00.000Z")
    presentPendingReport(dir)
    expect(() => markReportShown(dir)).toThrow("缺少 --pasted")
    expect(() => markReportShown(dir, undefined, "进度：2/2")).toThrow("与打印不一致")
    expect(readPendingReports(dir)).toHaveLength(1)
  })

  it("完整正文可通过，CRLF 与行尾空白归一", () => {
    const dir = tempDir("fxts-tk-report-")
    const line = "进度：2/2 · 当前：20261201-测试-任务甲（已完成） · 下一步：无"
    seed(dir, "20261201-测试-任务甲", [line], "2026-12-01T01:00:00.000Z")
    presentPendingReport(dir)
    expect(markReportShown(dir, undefined, `${line}  \r\n`)).toEqual(["20261201-测试-任务甲"])
    expect(readPendingReports(dir)).toEqual([])
  })

  it("无待交付时返回空", () => {
    const dir = tempDir("fxts-tk-report-")
    expect(presentPendingReport(dir)).toBeNull()
    expect(markReportShown(dir)).toEqual([])
  })
})
