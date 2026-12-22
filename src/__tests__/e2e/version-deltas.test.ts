import { afterEach, describe, expect, it } from "vitest"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cleanupVersionDeltaDirs, commit, fakeRepo, run, runCaptured, skill, theme } from "../support/version-deltas-fixtures"

afterEach(() => cleanupVersionDeltaDirs())
describe("版本增量检查：内容与版本", () => {
  it("技能版本跨级递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.3", "补充说明。\n"), "utf8")
    commit(dir, "跨级")
    const result = run(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("跨级递增：1.0.0 → 1.0.3")
  })

  it("内容有改动但版本未递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.0", "补充说明。\n"), "utf8")
    commit(dir, "只改内容")
    const result = run(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("内容有改动但版本未递增：1.0.0")
  })

  it("内容未变却递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.1"), "utf8")
    commit(dir, "只改版本")
    const result = run(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("内容未变却递增：1.0.0 → 1.0.1")
  })

  it("两段式批次面同批次重复递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', ...theme("2.7") })
    for (const [file, content] of Object.entries(theme("2.8"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "主题 2.8")
    for (const [file, content] of Object.entries(theme("2.9"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "主题 2.9")
    const result = run(dir, "--range", "HEAD~2..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("批次内跨级：2.7 → 2.9")
  })

  it("包版本跨级递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n' })
    writeFileSync(join(dir, "package.json"), '{"version":"2.0.3"}\n', "utf8")
    commit(dir, "包版本跨级")
    const result = run(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("批次内跨级：2.0.0 → 2.0.3")
  })

  it("技能表版本与 frontmatter 不一致报错", () => {
    const dir = fakeRepo({
      "package.json": '{"version":"2.0.0"}\n',
      "skills/fxri-alpha/SKILL.md": skill("1.0.1"),
      "skills/README.md": ["| 技能 | 版本 | 用途 |", "| --- | --- | --- |", "| `fxri-alpha` | 1.0.0 | 示例 |", ""].join("\n"),
    })
    const result = run(dir, "--base", "HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("技能表")
    expect(result.output).toContain("fxri-alpha 版本 1.0.0 ≠ 1.0.1")
  })

  it("工作区改规则正文但未更新锚点时报错", () => {
    const dir = fakeRepo({
      "package.json": '{"version":"2.0.0"}\n',
      "templates/rules/core.md": "> 规则更新时间 2026-01-01 00:00\n\n内容甲\n",
    })
    writeFileSync(join(dir, "templates/rules/core.md"), "> 规则更新时间 2026-01-01 00:00\n\n内容乙\n", "utf8")
    const result = run(dir, "--base", "HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("内容有改动但锚点未更新")
  })

  it("工作区只刷新锚点而正文未变时报错", () => {
    const dir = fakeRepo({
      "package.json": '{"version":"2.0.0"}\n',
      "templates/rules/core.md": "> 规则更新时间 2026-01-01 00:00\n\n内容甲\n",
    })
    writeFileSync(join(dir, "templates/rules/core.md"), "> 规则更新时间 2026-01-02 00:00\n\n内容甲\n", "utf8")
    const result = run(dir, "--base", "HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("内容未变却刷新锚点")
  })

  it("区间内新增规则模块：检查通过且 stderr 无 git fatal", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n' })
    mkdirSync(join(dir, "templates/rules"), { recursive: true })
    writeFileSync(join(dir, "templates/rules/core.md"), "> 规则更新时间 2026-01-01 00:00\n\n内容甲\n", "utf8")
    commit(dir, "新增规则模块")
    const result = runCaptured(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(0)
    expect(result.stderr).not.toContain("fatal:")
  })

})
