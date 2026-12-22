// 计划位置：由计划表任务名生成位置行，保证简报 / 汇总能读到「第 N 个（共 M 个）」
import { describe, expect, it } from "vitest"
import { positionFromTasks } from "../../task/plan"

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
