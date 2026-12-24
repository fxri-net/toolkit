// 计划表输出契约：JSON 载荷与计划位置生成（由 plan-json / plan-position 碎片合并）
import { describe, expect, it } from "vitest"
import { planPayload } from "../../task/plan-json"
import { positionFromTasks } from "../../task/plan"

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

describe("计划位置生成", () => {
  it("按任务标题生成位置行", () => {
    expect(positionFromTasks(["甲", "乙", "丙"], "乙")).toBe("> 计划位置：第 2 个（共 3 个）；前置：甲；后继：丙")
    expect(positionFromTasks(["甲"], "甲")).toBe("> 计划位置：第 1 个（共 1 个）；前置：无；后继：无")
  })

  it("找不到或标题重名时返回 null", () => {
    expect(positionFromTasks(["甲", "乙"], "丙")).toBeNull()
    expect(positionFromTasks(["甲", "甲"], "甲")).toBeNull()
  })
})
