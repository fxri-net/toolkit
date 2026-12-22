import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { GENERATORS, collectHints, devOnlyChanges, missingChangeNote, unneededChangeNote } from "../../../scripts/derived-points.mjs"
import { cleanupDerivedFixtures, createFixture, run } from "../support/derived-points-fixtures"
import { initGitDir } from "../support/git-fixtures"

afterEach(() => cleanupDerivedFixtures())
describe("派生点自检：生成物", () => {
  it("生成物与源头不一致时退出 1，并给出同步命令", () => {
    const { root } = createFixture("drift")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("派生点未同步")
    expect(result.stderr).toContain(`node ${GENERATORS[0]!.script}`)
    expect(result.stderr).toContain("生成段已漂移")
  })

  it("生成物一致时退出 0 并给出结论", () => {
    const { root } = createFixture("ok")
    const result = run(root)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(`${GENERATORS.length} 项生成物一致`)
  })

  it("--fix 先写后验，补齐生成物后通过", () => {
    const { root, targets } = createFixture("writable")
    expect(targets.every((target) => !existsSync(target))).toBe(true)
    const result = run(root, ["--fix"])
    expect(result.status).toBe(0)
    expect(targets.every((target) => existsSync(target))).toBe(true)
  })
})

describe("派生点清单：人工确认项", () => {
  it("技能正文改动提示版本、版本表与快照同步", () => {
    const hints = collectHints(["skills/fxri-plan-task/references/task-spec.md"], [])
    expect(hints.map((hint) => hint.id)).toContain("skill-version")
  })

  it("概念目录改动提示参考实现与概念页同步", () => {
    const hints = collectHints(["concepts/catalog.json"], [])
    expect(hints.map((hint) => hint.id)).toContain("concept-reference")
  })

  it("新增文档页提示导航与索引登记", () => {
    const hints = collectHints(["docs/index.md"], ["docs/guide/new.md"])
    expect(hints.map((hint) => hint.id)).toContain("docs-page")
  })

  it("同类改动只提示一次", () => {
    const hints = collectHints(["skills/a/SKILL.md", "skills/b/SKILL.md"], [])
    expect(hints.filter((hint) => hint.id === "skill-version")).toHaveLength(1)
  })

  it("触及用户可见面且无变更说明时判定缺失", () => {
    expect(missingChangeNote(["src/commands/docs.ts"])).toBe(true)
    expect(missingChangeNote(["src/commands/docs.ts", ".changeset/demo.md"])).toBe(false)
    expect(missingChangeNote(["README.md"])).toBe(true)
    expect(missingChangeNote(["SPEC.md"])).toBe(true)
    expect(missingChangeNote(["docs/guide/tasks.md"])).toBe(true)
  })

  it("仅测试、仓库脚本与生成日志不要求变更说明", () => {
    expect(missingChangeNote(["src/__tests__/a.test.ts"])).toBe(false)
    expect(missingChangeNote(["scripts/verify.mjs"])).toBe(false)
    expect(missingChangeNote(["docs/changelog.md"])).toBe(false)
    expect(missingChangeNote(["docs/changelog/1.x.md"])).toBe(false)
  })

  it("发布面由包清单推导：包含 schemas，不包含仓库脚本", () => {
    expect(missingChangeNote(["schemas/agents.json"])).toBe(true)
    expect(missingChangeNote(["src/commands/status.ts"])).toBe(true)
    expect(missingChangeNote(["scripts/check-derived.mjs"])).toBe(false)
  })

  it("反向门：只有开发侧或测试改动时不应新增变更集", () => {
    expect(unneededChangeNote([".changeset/demo.md", "scripts/verify.mjs"])).toBe(true)
    expect(unneededChangeNote([".changeset/demo.md", "src/__tests__/a.test.ts"])).toBe(true)
    expect(unneededChangeNote([".changeset/demo.md", "src/commands/status.ts"])).toBe(false)
    expect(unneededChangeNote(["scripts/verify.mjs"])).toBe(false)
  })

  it("反向门排除删除的变更集：发版消费变更集后不误报", () => {
    expect(unneededChangeNote([".changeset/demo.md", "CHANGELOG.md"], [".changeset/demo.md"])).toBe(false)
    expect(unneededChangeNote([".changeset/demo.md", "scripts/verify.mjs"], [".changeset/demo.md"])).toBe(false)
    expect(unneededChangeNote([".changeset/demo.md", "scripts/verify.mjs", ".changeset/new.md"], [".changeset/demo.md"])).toBe(true)
  })

  it("缺变更说明判定排除删除的变更集", () => {
    expect(missingChangeNote(["src/commands/status.ts", ".changeset/demo.md"], [".changeset/demo.md"])).toBe(true)
    expect(missingChangeNote(["CHANGELOG.md", ".changeset/demo.md"], [".changeset/demo.md"])).toBe(false)
  })

  it("列出混合任务中的开发侧改动", () => {
    const changes = devOnlyChanges([
      "scripts/verify.mjs",
      "src/commands/status.ts",
      "src/__tests__/a.test.ts",
      ".changeset/demo.md",
      ".toolkit/task/archive/202612/20261219.md",
      "CHANGELOG.md",
      "docs/changelog.md",
    ])
    expect(changes).toEqual(["scripts/verify.mjs"])
  })

  it("使用 changesets 的自检现场触及用户可见面无变更说明时退出 1", () => {
    const { root } = createFixture("ok")
    initGitDir(root)
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    mkdirSync(join(root, "docs"), { recursive: true })
    writeFileSync(join(root, "docs", "index.md"), "示例\n", "utf8")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未附变更说明")
  })

  it("仅开发侧改动附变更集时自检退出 1", () => {
    const { root } = createFixture("ok")
    initGitDir(root)
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 优化：示例\n', "utf8")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("仅开发侧或测试改动不应新增变更集")
  })

  it("未使用 changesets 的自检现场不因缺变更说明阻断", () => {
    const { root } = createFixture("ok")
    initGitDir(root)
    mkdirSync(join(root, "docs"), { recursive: true })
    writeFileSync(join(root, "docs", "index.md"), "示例\n", "utf8")
    const result = run(root)
    expect(result.status).toBe(0)
  })
})
