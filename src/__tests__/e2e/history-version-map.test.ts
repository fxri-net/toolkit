// 历史整理版本映射：跳级场景给出净增量、无内容变化保持、重复运行结果一致
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { tempDir } from "../helpers"

function makeRepo(): { dir: string; git: (args: string[]) => string } {
  const dir = tempDir("fxts-tk-version-map-")
  const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
  git(["init", "-q"])
  git(["config", "user.name", "测试"])
  git(["config", "user.email", "test@example.com"])
  mkdirSync(join(dir, "skills", "fxri-demo"), { recursive: true })
  writeFileSync(join(dir, "skills", "fxri-demo", "SKILL.md"), '---\nname: fxri-demo\nmetadata:\n  version: "1.2.17"\n---\n\n> 本技能版本 1.2.17\n\n正文\n')
  git(["add", "."])
  git(["commit", "-q", "-m", "base"])
  return { dir, git }
}

function runMap(dir: string, base: string, head = "HEAD"): unknown {
  const result = spawnSync(process.execPath, ["scripts/history-version-map.mjs", "--cwd", dir, "--base", base, "--head", head], {
    cwd: process.cwd(),
    encoding: "utf8",
  })
  // 新增技能 / 缺失 SKILL.md 是预期探测，不得把 git fatal 泄漏到 stderr
  expect(result.stderr).toBe("")
  return JSON.parse(result.stdout)
}

describe("历史整理版本映射", () => {
  it("跳级提交给出上一提交 +1，无内容变化保持", () => {
    const { dir, git } = makeRepo()
    const base = git(["rev-parse", "HEAD"]).trim()
    writeFileSync(join(dir, "skills", "fxri-demo", "SKILL.md"), '---\nname: fxri-demo\nmetadata:\n  version: "1.2.19"\n---\n\n> 本技能版本 1.2.19\n\n正文改动\n')
    git(["add", "."])
    git(["commit", "-q", "-m", "内容改动"])
    writeFileSync(join(dir, "other.txt"), "x\n")
    git(["add", "."])
    git(["commit", "-q", "-m", "无关改动"])

    const map = runMap(dir, base) as Array<{ commit: string; skills: Record<string, { current: string; suggested: string }> }>
    expect(map[0]?.skills["fxri-demo"]).toEqual({ current: "1.2.19", suggested: "1.2.18" })
    expect(map[1]?.skills["fxri-demo"]).toEqual({ current: "1.2.19", suggested: "1.2.18" })
  })

  it("仅 references 变化也建议递增", () => {
    const { dir, git } = makeRepo()
    const base = git(["rev-parse", "HEAD"]).trim()
    mkdirSync(join(dir, "skills", "fxri-demo", "references"), { recursive: true })
    writeFileSync(join(dir, "skills", "fxri-demo", "references", "extra.md"), "a\n")
    git(["add", "."])
    git(["commit", "-q", "-m", "新增参考"])
    writeFileSync(join(dir, "skills", "fxri-demo", "references", "extra.md"), "b\n")
    git(["add", "."])
    git(["commit", "-q", "-m", "修改参考"])

    const map = runMap(dir, base) as Array<{ commit: string; skills: Record<string, { current: string; suggested: string }> }>
    expect(map[0]?.skills["fxri-demo"]).toEqual({ current: "1.2.17", suggested: "1.2.18" })
    expect(map[1]?.skills["fxri-demo"]).toEqual({ current: "1.2.17", suggested: "1.2.19" })
  })

  it("区间内新增技能不打印 git fatal", () => {
    const { dir, git } = makeRepo()
    const base = git(["rev-parse", "HEAD"]).trim()
    mkdirSync(join(dir, "skills", "fxri-extra"), { recursive: true })
    writeFileSync(join(dir, "skills", "fxri-extra", "SKILL.md"), '---\nname: fxri-extra\nmetadata:\n  version: "0.1.0"\n---\n\n> 本技能版本 0.1.0\n\n正文\n')
    git(["add", "."])
    git(["commit", "-q", "-m", "新增技能"])

    const map = runMap(dir, base) as Array<{ commit: string; skills: Record<string, { current: string; suggested: string }> }>
    expect(map[0]?.skills["fxri-extra"]).toEqual({ current: "0.1.0", suggested: "0.1.0" })
  })

  it("重复运行输出一致", () => {
    const { dir, git } = makeRepo()
    const base = git(["rev-parse", "HEAD"]).trim()
    writeFileSync(join(dir, "skills", "fxri-demo", "SKILL.md"), '---\nname: fxri-demo\nmetadata:\n  version: "1.2.21"\n---\n\n> 本技能版本 1.2.21\n\n正文改动\n')
    git(["add", "."])
    git(["commit", "-q", "-m", "内容改动"])

    const first = runMap(dir, base)
    const second = runMap(dir, base)
    expect(second).toEqual(first)
  })
})
