// 测试超时与预算策略：分层超时在配置单源声明，CI 作业带安全上限，耗时成本仍由预算门禁约束
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { TIER_TIMEOUTS } from "../../../vitest.config"

describe("测试超时与预算策略", () => {
  it("分层超时按层递增且保持收紧后的上限", () => {
    expect(TIER_TIMEOUTS.unit).toEqual({ test: 5000, hook: 10000 })
    expect(TIER_TIMEOUTS.integration).toEqual({ test: 15000, hook: 10000 })
    expect(TIER_TIMEOUTS.e2e).toEqual({ test: 30000, hook: 15000 })
    expect(TIER_TIMEOUTS.unit.test).toBeLessThan(TIER_TIMEOUTS.integration.test)
    expect(TIER_TIMEOUTS.integration.test).toBeLessThan(TIER_TIMEOUTS.e2e.test)
  })

  it("GitHub 与 GitLab 作业均设安全超时上限", () => {
    const github = readFileSync(".github/workflows/ci.yml", "utf8")
    for (const job of ["check", "pack", "node18", "windows", "macos", "node24", "ci-gate"]) {
      const matched = new RegExp(`^  ${job}:\\n(?:    [^\\n]+\\n)*?    timeout-minutes: \\d+$`, "m")
      expect(matched.test(github), `${job} 缺少 timeout-minutes`).toBe(true)
    }
    const gitlab = readFileSync(".gitlab-ci.yml", "utf8")
    expect(gitlab.match(/^\s+timeout: 30 minutes\s*$/gm)?.length ?? 0).toBeGreaterThanOrEqual(2)
  })
})
