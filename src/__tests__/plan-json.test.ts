// 计划表 JSON 载荷：agent 取 data.table 展示一次
import { describe, expect, it } from "vitest"
import { planPayload } from "../tasks/plan-json"

describe("计划表 JSON 载荷", () => {
  it("返回 table / hash / id 与固定提醒", () => {
    const payload = planPayload("| 表 |", "abcdef123456", "20261202-abcdef123456")
    expect(payload).toEqual({
      table: "| 表 |",
      hash: "abcdef123456",
      id: "20261202-abcdef123456",
      reminder: "把 data.table 贴回回复正文一次；贴后不得再调工具，已授权时先执行、展示放本轮末尾；不要重复贴表",
    })
    expect(payload.reminder).toContain("data.table")
    expect(payload.reminder).toContain("不得再调工具")
    expect(payload.reminder).toContain("展示放本轮末尾")
    expect(payload.reminder).toContain("不要重复贴表")
  })
})
