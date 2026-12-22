import { afterEach, describe, expect, it } from "vitest"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { cleanupVersionDeltaDirs, commit, fakeRepo, git, run, runCaptured, runEnv, skill, theme } from "../support/version-deltas-fixtures"

afterEach(() => cleanupVersionDeltaDirs())
describe("版本增量检查：发布基线与批次", () => {
  it("--last-tag 以最近标签为基线：单步递增通过、跳级报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    git(dir, "tag", "v2.0.0")
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.1", "补充甲。\n"), "utf8")
    commit(dir, "单步递增")
    expect(run(dir, "--last-tag").status).toBe(0)
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.5", "补充乙。\n"), "utf8")
    commit(dir, "跳级递增")
    const result = run(dir, "--last-tag")
    expect(result.status).toBe(1)
    expect(result.output).toContain("跨级")
  }, 120000)

  it("默认取发布标签：两段式面两次内容变更只升一次版本，且不受 VERIFY_DIFF_BASE 影响", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', ...theme("2.7") })
    git(dir, "tag", "v2.0.0")
    for (const [file, content] of Object.entries(theme("2.8"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "第一次")
    for (const [file, content] of Object.entries(theme("2.8"))) writeFileSync(join(dir, file), `${content}\n`, "utf8")
    commit(dir, "第二次")
    const result = runEnv(dir, { VERIFY_DIFF_BASE: "HEAD~1" })
    expect(result.status).toBe(0)
    expect(result.output).toContain("发布基线 v2.0.0")
  })

  it("发布基线不可用：告警并跳过批次判定，--strict 失败", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.1", "补充说明。\n"), "utf8")
    commit(dir, "无标签仓库")
    const loose = runCaptured(dir)
    expect(loose.status).toBe(0)
    expect(`${loose.stdout}${loose.stderr}`).toContain("发布基线不可用")
    expect(run(dir, "--strict").status).toBe(1)
  })

  it("陈旧分支按同线最高发布版本拦截", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', ...theme("2.0") })
    git(dir, "tag", "v2.0.0")
    for (const [file, content] of Object.entries(theme("2.5"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "主线版本")
    git(dir, "tag", "v2.0.5")
    git(dir, "checkout", "-b", "old", "v2.0.0")
    for (const [file, content] of Object.entries(theme("2.1"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "旧分支版本")
    const result = run(dir)
    expect(result.status).toBe(1)
    expect(result.output).toContain("低于同线最高发布版本 2.5")
  })

  it("新增技能无基线时不阻断", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n' })
    git(dir, "tag", "v2.0.0")
    mkdirSync(join(dir, "skills", "fxri-new"), { recursive: true })
    writeFileSync(join(dir, "skills/fxri-new/SKILL.md"), skill("0.1.0"), "utf8")
    commit(dir, "新增技能")
    const result = run(dir)
    expect(result.status).toBe(0)
  })
})
