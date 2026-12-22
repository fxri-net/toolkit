import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { cleanupDerivedFixtures, commitAll, createFixture, initRepoWithBase, releaseFixture, run, tagStable } from "../support/derived-points-fixtures"

afterEach(() => cleanupDerivedFixtures())
describe("派生点自检：diff 范围改动面", () => {
  it("--base 按 diff 范围判定：仅开发侧改动附变更集时退出 1", () => {
    const { root } = createFixture("ok")
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    const base = initRepoWithBase(root)
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 优化：示例\n', "utf8")
    writeFileSync(join(root, "scripts", "dev.mjs"), "// dev\n", "utf8")
    commitAll(root, "dev only")
    const result = run(root, ["--base", base])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("仅开发侧或测试改动不应新增变更集")
  })

  it("--base 按 diff 范围判定：发布面改动附变更集时通过", () => {
    const { root } = createFixture("ok")
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    const base = initRepoWithBase(root)
    mkdirSync(join(root, "docs"), { recursive: true })
    writeFileSync(join(root, "docs", "index.md"), "示例\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 优化：示例\n', "utf8")
    commitAll(root, "release change")
    const result = run(root, ["--base", base])
    expect(result.status).toBe(0)
  })

  it("--base 按 diff 范围判定：删除变更集不误报反向门", () => {
    const { root } = createFixture("ok")
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 优化：示例\n', "utf8")
    writeFileSync(join(root, "CHANGELOG.md"), "# 日志\n", "utf8")
    const base = initRepoWithBase(root)
    rmSync(join(root, ".changeset", "demo.md"))
    writeFileSync(join(root, "CHANGELOG.md"), "# 日志\n\n## 1.0.0\n", "utf8")
    commitAll(root, "release")
    const result = run(root, ["--base", base])
    expect(result.status).toBe(0)
  })

  it("--base 指定的基线不可用时退出 2", () => {
    const { root } = createFixture("ok")
    initRepoWithBase(root)
    const result = run(root, ["--base", "no-such-ref"])
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("--base 指定的基线不可用")
  })

  it("无稳定标签且无上游时告警并回退工作区改动面", () => {
    const { root } = createFixture("ok")
    initRepoWithBase(root)
    const result = run(root)
    expect(result.status).toBe(0)
    expect(result.stderr).toContain("发布基线不可用")
    expect(result.stderr).toContain("变更说明门回退为仅检查工作区改动")
  })
})

describe("变更说明门：发布基线与惰性面", () => {
  it("标签后发布面改动无变更集时退出 1", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n", "utf8")
    commitAll(root, "docs change")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未附变更说明")
  })

  it("同一发布批次多次推送可共用待发布变更集", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 新增：示例\n', "utf8")
    commitAll(root, "feature with changeset")
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n\n补充说明\n", "utf8")
    commitAll(root, "follow-up without touching changeset")
    const result = run(root)
    expect(result.status).toBe(0)
  })

  it("版本提交打上发布标签后不要求新增变更集", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 新增：示例\n', "utf8")
    commitAll(root, "feature with changeset")
    rmSync(join(root, ".changeset", "demo.md"))
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.1" }), "utf8")
    writeFileSync(join(root, "CHANGELOG.md"), "# 日志\n\n## 1.0.1\n", "utf8")
    commitAll(root, "release 1.0.1")
    tagStable(root, "v1.0.1", "2026-01-02T00:00:00Z")
    const result = run(root)
    expect(result.status).toBe(0)
  })

  it("版本提交相对上一提交：package.json 仅版本号变化属惰性面", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 新增：示例\n', "utf8")
    const featureCommit = commitAll(root, "feature with changeset")
    rmSync(join(root, ".changeset", "demo.md"))
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.1" }), "utf8")
    writeFileSync(join(root, "CHANGELOG.md"), "# 日志\n\n## 1.0.1\n", "utf8")
    commitAll(root, "release 1.0.1")
    const result = run(root, ["--base", featureCommit])
    expect(result.status).toBe(0)
  })

  it("package.json 仅版本号变化不要求变更集，依赖变化仍退出 1", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.1" }), "utf8")
    commitAll(root, "bump version only")
    expect(run(root).status).toBe(0)
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.2", dependencies: { a: "1" } }), "utf8")
    commitAll(root, "bump version with dependency")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未附变更说明")
  })

  it("发布基线下仅开发侧改动附变更集仍触发反向门", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "scripts", "dev.mjs"), "// dev\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 新增：示例\n', "utf8")
    commitAll(root, "dev only with changeset")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("仅开发侧或测试改动不应新增变更集")
  })
})
