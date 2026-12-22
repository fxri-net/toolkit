// 概念配套工具：历史完整性检查的注册、列出与逐提交解析
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { listConceptActions, runConceptTool } from "../../concept/tools"
import { tempDir } from "../helpers"

let dir = ""

// 临时仓库：固定身份，避免依赖本机 git 配置
const git = (...args: string[]): string =>
  execFileSync("git", ["-c", "user.name=测试", "-c", "user.email=test@example.com", ...args], { cwd: dir, encoding: "utf8" })

beforeEach(() => {
  dir = tempDir("fxts-tk-concept-tools-")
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

  it("普通 JSON 失败后按 JSONC 兜底，注释与尾逗号不误报", () => {
    writeFileSync(join(dir, "config.json"), '{\n  // 注释\n  "a": 1,\n}\n', "utf8")
    git("add", ".")
    git("commit", "-m", "jsonc")
    const result = runConceptTool("history-compaction", "check", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues).toEqual([])
    // 每个提交按完整树统计，package.json 与 config.json 都计入
    expect(result.checked[".json"]).toBe(2)
  })

  it("Vue / Svelte 的 script 块参与语法检查", () => {
    writeFileSync(join(dir, "Good.vue"), '<template><div /></template>\n<script setup lang="ts">\nconst a = 1\n</script>\n', "utf8")
    writeFileSync(join(dir, "Bad.svelte"), "<script>const a = (</script>\n", "utf8")
    git("add", ".")
    git("commit", "-m", "sfc")
    const result = runConceptTool("history-compaction", "check", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues.map((issue) => issue.path)).toEqual(["Bad.svelte"])
    expect(result.checked[".vue"]).toBe(1)
    expect(result.checked[".svelte"]).toBe(1)
  })

  it("未覆盖的扩展名计入已跳过并显式列出", () => {
    writeFileSync(join(dir, "a.py"), "print(1)\n", "utf8")
    writeFileSync(join(dir, "b.yaml"), "a: 1\n", "utf8")
    writeFileSync(join(dir, "c.png"), "not-really-png\n", "utf8")
    git("add", ".")
    git("commit", "-m", "others")
    const result = runConceptTool("history-compaction", "check", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues).toEqual([])
    expect(result.skipped).toEqual({ ".py": 1, ".yaml": 1, ".png": 1 })
  })

  it("未知概念与未知动作报错并提示可用项", () => {
    expect(() => runConceptTool("nope", "check", { cwd: dir })).toThrow("未知概念工具")
    expect(() => runConceptTool("history-compaction", "nope", { cwd: dir })).toThrow("没有动作")
  })

  it("无 action 时列出可用动作", () => {
    const listing = listConceptActions("history-compaction")
    expect(listing?.actions.map((item) => item.name)).toContain("check")
    expect(listing?.actions.map((item) => item.name)).toContain("preflight")
    expect(listing?.actions[0]?.readOnly).toBe(true)
  })
})

describe("concept run：历史整理工作区预检", () => {
  it("工作区干净时预检通过", () => {
    const result = runConceptTool("history-compaction", "preflight", { cwd: dir })
    expect(result.preflight?.status).toBe("clean")
    expect(result.preflight?.taskDir).toBe(".toolkit/task")
    expect(result.preflight?.commands).toEqual([])
    expect(result.issues).toEqual([])
  })

  it("仅 active 任务档未入库时给出定向 stash 与还原命令", () => {
    const active = join(dir, ".toolkit", "task", "active", "202612", "20261218-测试-任务.md")
    mkdirSync(dirname(active), { recursive: true })
    writeFileSync(active, "# 测试\n", "utf8")
    const result = runConceptTool("history-compaction", "preflight", { cwd: dir })
    expect(result.preflight?.status).toBe("active-only")
    expect(result.preflight?.activeTaskFiles).toEqual([".toolkit/task/active/202612/20261218-测试-任务.md"])
    expect(result.preflight?.otherChanges).toEqual([])
    expect(result.preflight?.commands).toEqual([
      'git stash push -u -m "toolkit-active-tasks" -- ".toolkit/task/active"',
      "git stash pop",
    ])
    expect(result.issues).toEqual([])
  })

  it("存在其他未提交改动时列为阻塞项，不建议一起 stash", () => {
    writeFileSync(join(dir, "src-a.ts"), "export const a = 1\n", "utf8")
    const result = runConceptTool("history-compaction", "preflight", { cwd: dir })
    expect(result.preflight?.status).toBe("blocked")
    expect(result.preflight?.otherChanges).toEqual(["src-a.ts"])
    expect(result.preflight?.commands).toEqual([])
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]?.path).toBe("src-a.ts")
  })

  it("任务区在仓库外时报告无需处理", () => {
    writeFileSync(join(dir, ".toolkitrc.json"), JSON.stringify({ task: { dir: "../external-tasks" } }), "utf8")
    git("add", ".")
    git("commit", "-m", "config")
    const result = runConceptTool("history-compaction", "preflight", { cwd: dir })
    expect(result.preflight?.taskDirInRepo).toBe(false)
    expect(result.preflight?.taskDir).toBe("../external-tasks")
    expect(result.preflight?.status).toBe("clean")
    expect(result.issues).toEqual([])
  })
})
