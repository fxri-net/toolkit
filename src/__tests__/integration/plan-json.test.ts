// 计划表 JSON 载荷：默认文本输出即展示位，JSON 供机器读取
import { describe, expect, it } from "vitest"
import { planPayload } from "../../task/plan-json"

describe("计划表 JSON 载荷", () => {
  it("返回 table / hash / id / notePath 与固定提醒", () => {
    const payload = planPayload("| 表 |", "abcdef123456", "20261202-abcdef123456", ".toolkit/cache/plan/20261202-abcdef123456.note")
    expect(payload).toEqual({
      table: "| 表 |",
      hash: "abcdef123456",
      id: "20261202-abcdef123456",
      notePath: ".toolkit/cache/plan/20261202-abcdef123456.note",
      reminder: "工具输出用户不可见，必须贴入回复正文；同一计划哈希贴过一次后不再重复打印",
    })
    expect(payload.reminder).toContain("工具输出用户不可见")
    expect(payload.reminder).toContain("必须贴入回复正文")
    expect(payload.reminder).not.toContain("data.table")
  })
})
