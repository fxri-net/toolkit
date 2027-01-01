// 门禁登记与验证步骤的一致性：新增步骤漏登记、登记项失效或归面缺失时直接失败
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { GATE_CHECKS } from "../../gate/registry"
import { STEP_FACES } from "../../../scripts/verify-receipt.mjs"

// verify.mjs 是执行入口不导出步骤清单，按步骤定义形态解析 id
const verifyIds = [...new Set([...readFileSync("scripts/verify.mjs", "utf8").matchAll(/\bid: "([^"]+)"/g)].map((match) => match[1]!))]

// 故意每次执行的步骤：跨面或秒级检查，不归面
const NO_FACE = new Set([
  "archive-normalize",
  "archive-placement",
  "audit",
  "command-docs",
  "commit-archive",
  "concept-history",
  "consistency",
  "charter-history",
  "ci-independence",
  "derived-sync",
  "docs-consistency",
  "docs-generic",
  "lint",
  "order",
  "plan-schema",
  "privacy",
  "task-structure",
  "text-form",
  "version-deltas",
  "version-markers",
])

describe("门禁登记与 verify 步骤一致", () => {
  it("verify 的每个步骤都在门禁登记中", () => {
    const registryIds = new Set(GATE_CHECKS.map((check) => check.id))
    expect(verifyIds.filter((id) => !registryIds.has(id))).toEqual([])
  })

  it("登记为 verify 来源的门禁都能在 verify.mjs 找到", () => {
    const verifySet = new Set(verifyIds)
    const stale = GATE_CHECKS.filter((check) => (check.source ?? "verify") === "verify" && !verifySet.has(check.id))
    expect(stale.map((check) => check.id)).toEqual([])
  })

  it("步骤归面 key 都能对应 verify 步骤，未归面步骤在白名单内", () => {
    const verifySet = new Set(verifyIds)
    expect(Object.keys(STEP_FACES).filter((id) => !verifySet.has(id))).toEqual([])
    const unlisted = verifyIds.filter((id) => !(id in STEP_FACES) && !NO_FACE.has(id))
    expect(unlisted).toEqual([])
  })
})
