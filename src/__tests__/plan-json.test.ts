// 计划表 JSON 载荷：默认文本输出即展示位，JSON 供机器读取
import { describe, expect, it } from "vitest"
import { planPayload } from "../tasks/plan-json"

describe("计划表 JSON 载荷", () => {
  it("返回 table / hash / id 与固定提醒", () => {
    const payload = planPayload("| 表 |", "abcdef123456", "20261202-abcdef123456")
    expect(payload).toEqual({
      table: "| 表 |",
      hash: "abcdef123456",
      id: "20261202-abcdef123456",
      reminder: "本输出即展示；必要时在回复末尾复述，其后不再调工具",
    })
    expect(payload.reminder).toContain("本输出即展示")
    expect(payload.reminder).toContain("不再调工具")
    expect(payload.reminder).not.toContain("data.table")
  })
})
