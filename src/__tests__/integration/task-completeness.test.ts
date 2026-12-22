// 任务档写实校验：常规档五节、轻量档五字段，占位标记即不合格
import { describe, expect, it } from "vitest"
import { inspectTaskCompleteness } from "../../task/completeness"

const wrap = (body: string): string => ["---", "owner: 甲", "status: 进行中", "---", "", "# 任务", "", body].join("\n")

describe("任务档写实校验", () => {
  it("常规档五节齐全时通过", () => {
    const content = wrap("## 背景\n\n背景\n\n## 实施方案\n\n1. 步骤\n\n## 影响范围\n\n- 文件：a\n\n## 验证方式\n\n- 无\n\n## 回滚\n\n单提交回退")
    expect(inspectTaskCompleteness(content)).toEqual({ complete: true, missing: [] })
  })

  it("轻量档五项字段齐全时通过", () => {
    const content = wrap("- 对象：a\n- 改动：b\n- 时间：2026-12-02 00:00:00\n- 撤销 / 回滚：c\n- 产物位置：d")
    expect(inspectTaskCompleteness(content).complete).toBe(true)
  })

  it("骨架档与缺节档被判定为未写实", () => {
    const skeleton = wrap("## 背景\n\n（补充需求来源与现状）\n\n## 实施方案\n\n1. （待补）\n\n## 影响范围\n\n- 代码：（待补）\n\n## 验证方式\n\n- （待补）")
    const skeletonResult = inspectTaskCompleteness(skeleton)
    expect(skeletonResult.complete).toBe(false)
    expect(skeletonResult.missing.join("、")).toContain("（待补）")

    const partial = wrap("## 背景\n\n背景\n\n## 实施方案\n\n1. 步骤\n\n## 影响范围\n\n- 文件：a")
    expect(inspectTaskCompleteness(partial).missing).toContain("## 验证方式")
  })
})
