// 测试超时与预算策略：分层超时在共享配置单源声明，耗时成本仍由预算门禁约束
import { describe, expect, it } from "vitest"
import { TIER_TIMEOUTS } from "../../../vitest.shared"

describe("测试超时与预算策略", () => {
  it("分层超时按层递增且保持收紧后的上限", () => {
    expect(TIER_TIMEOUTS.unit).toEqual({ test: 5000, hook: 10000 })
    expect(TIER_TIMEOUTS.integration).toEqual({ test: 15000, hook: 10000 })
    expect(TIER_TIMEOUTS.e2e).toEqual({ test: 30000, hook: 15000 })
    expect(TIER_TIMEOUTS.unit.test).toBeLessThan(TIER_TIMEOUTS.integration.test)
    expect(TIER_TIMEOUTS.integration.test).toBeLessThan(TIER_TIMEOUTS.e2e.test)
  })
})
