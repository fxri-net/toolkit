// 概念配套工具：历史完整性检查的注册、列出与逐提交解析
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { listConceptActions, runConceptTool } from "../concepts/tools"

let dir = ""

// 临时仓库：固定身份，避免依赖本机 git 配置
const git = (...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=测试", "-c", "user.email=test@example.com", ...args], { cwd: dir, encoding: "utf8" })

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fxri-concept-tools-"))
  git("init")
  writeFileSync(join(dir, "package.json"), "{}\n", "utf8")
  git("add", ".")
  git("commit", "-m", "init")
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("concept run：历史完整性检查", () => {
  it("合法 JSON 与 TS 通过检查", () => {
    writeFileSync(join(dir, "a.json"), '{"a":1}\n', "utf8")
    writeFileSync(join(dir, "b.ts"), "export const b = 1\n", "utf8")
    git("add", ".")
    git("commit", "-m", "ok")
    const result = runConceptTool("history-compaction", "check", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues).toEqual([])
    expect(result.commits).toBe(1)
  })

  it("中间提交 JSON 残缺时逐提交报错", () => {
    writeFileSync(join(dir, "a.json"), '{"a":\n', "utf8")
    git("add", ".")
    git("commit", "-m", "broken")
    const result = runConceptTool("history-compaction", "check", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]?.path).toBe("a.json")
  })

  it("未知概念与未知动作报错并提示可用项", () => {
    expect(() => runConceptTool("nope", "check", { cwd: dir })).toThrow("未知概念工具")
    expect(() => runConceptTool("history-compaction", "nope", { cwd: dir })).toThrow("没有动作")
  })

  it("无 action 时列出可用动作", () => {
    const listing = listConceptActions("history-compaction")
    expect(listing?.actions.map((item) => item.name)).toContain("check")
    expect(listing?.actions[0]?.readOnly).toBe(true)
  })
})
