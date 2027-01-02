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

  it("多提交按去重文件计数，后续提交修改的文件仍被解析", () => {
    writeFileSync(join(dir, "a.json"), '{"a":1}\n', "utf8")
    git("add", ".")
    git("commit", "-m", "c1")
    writeFileSync(join(dir, "a.json"), '{"a":\n', "utf8")
    writeFileSync(join(dir, "b.ts"), "export const b = 1\n", "utf8")
    git("add", ".")
    git("commit", "-m", "c2")
    const result = runConceptTool("history-compaction", "check", { cwd: dir, range: "HEAD~2..HEAD" })
    // 路径去重：package.json、a.json、b.ts 共 3 个（旧口径按两提交整树出现计 5）
    expect(result.files).toBe(3)
    expect(result.checked[".json"]).toBe(2)
    expect(result.checked[".ts"]).toBe(1)
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0]?.path).toBe("a.json")
    expect(result.issues[0]?.commit).toBe(git("rev-parse", "HEAD").trim().slice(0, 8))
  })

  it(".mjs 语法检查：合法通过、残缺报错", () => {
    writeFileSync(join(dir, "good.mjs"), "export const ok = 1\n", "utf8")
    writeFileSync(join(dir, "bad.mjs"), "export const bad = (\n", "utf8")
    git("add", ".")
    git("commit", "-m", "mjs")
    const result = runConceptTool("history-compaction", "check", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues.map((issue) => issue.path)).toEqual(["bad.mjs"])
    expect(result.checked[".mjs"]).toBe(2)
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

describe("concept run：归档登记核对", () => {
  const title = "20270102-测试-示例任务"
  // 写一个只含登记行的归档块；文件落在任务区内，属登记核对的噪音路径
  const writeBlock = (files: string[], docs?: string): void => {
    const file = join(dir, ".toolkit", "task", "archive", "202701", "20270102.md")
    mkdirSync(dirname(file), { recursive: true })
    const touchLine = docs === undefined ? "" : `\n- 文档触达：${docs}`
    writeFileSync(
      file,
      `# 20270102 归档\n\n## ${title}\n\n> 负责人：测试　状态：已完成　范围：cli　完成时间：2027-01-02 10:00:00\n\n# 示例任务\n\n## 影响范围\n\n- 文件：${files.join("、")}${touchLine}\n\n---\n`,
      "utf8",
    )
  }
  const commitTask = (changed: string[], task = title): void => {
    for (const path of changed) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), "export const x = 1\n", "utf8")
    }
    git("add", ".")
    git("commit", "-m", "修改：示例", "-m", `Task: ${task}`)
  }

  it("登记与实际改动一致时通过", () => {
    writeBlock(["src/a.ts"])
    commitTask(["src/a.ts"])
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues).toEqual([])
    expect(result.summary?.[0]).toContain("核对归档块 1 个")
    expect(result.files).toBe(1)
  })

  it("登记未改与改未登记都报出", () => {
    writeBlock(["src/a.ts", "src/b.ts"])
    commitTask(["src/a.ts", "src/c.ts"])
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~1..HEAD" })
    const messages = result.issues.map((issue) => `${issue.path}|${issue.message}`)
    expect(messages).toContain(`src/b.ts|归档「${title}」登记了但该提交未改动`)
    expect(messages).toContain(`src/c.ts|提交改动了但归档「${title}」未登记`)
  })

  it("目录登记按前缀覆盖，登记项不是路径时单独报出", () => {
    writeBlock(["src/", "typecheck"])
    commitTask(["src/a.ts"])
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues.map((issue) => issue.path)).toEqual(["typecheck"])
    expect(result.issues[0]?.message).toContain("登记项不是路径")
  })

  it("占位写法「无（理由）」视为未登记，不报登记项", () => {
    writeBlock(["src/a.ts"], "无（维护者脚本，仅 `--help` 文本，不属随包文档页）")
    commitTask(["src/a.ts"])
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues).toEqual([])
  })

  it("带括注的路径按括注前取路径参与核对", () => {
    writeBlock(["src/a.ts"], "docs/x.md（由发布工具生成）")
    commitTask(["src/a.ts", "docs/x.md"])
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues).toEqual([])
  })

  it("变更集与更新日志路径按普通路径核对，不再豁免", () => {
    writeBlock(["CHANGELOG.md", "docs/changelog/1.x.md", "src/a.ts"])
    commitTask(["src/a.ts"])
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~1..HEAD" })
    const messages = result.issues.map((issue) => `${issue.path}|${issue.message}`)
    expect(messages).toContain(`CHANGELOG.md|归档「${title}」登记了但该提交未改动`)
    expect(messages).toContain(`docs/changelog/1.x.md|归档「${title}」登记了但该提交未改动`)
  })

  it("提交改了变更集但未登记时报出", () => {
    writeBlock(["src/a.ts"])
    commitTask([".changeset/demo.md", "src/a.ts"])
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.issues.map((issue) => `${issue.path}|${issue.message}`)).toContain(
      `.changeset/demo.md|提交改动了但归档「${title}」未登记`,
    )
  })

  it("无 Task 尾注但新增归档块时按块反查核对", () => {
    writeBlock(["src/a.ts"])
    mkdirSync(join(dir, "src"), { recursive: true })
    writeFileSync(join(dir, "src", "a.ts"), "export const x = 1\n", "utf8")
    git("add", ".")
    git("commit", "-m", "修改：无尾注但有归档块")
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~1..HEAD" })
    expect(result.summary?.[0]).toContain("核对归档块 1 个")
    expect(result.issues).toEqual([])
  })

  it("既无尾注也未新增归档块的提交跳过", () => {
    writeBlock(["src/a.ts"])
    commitTask(["src/a.ts"])
    mkdirSync(join(dir, "src"), { recursive: true })
    writeFileSync(join(dir, "src", "b.ts"), "export const y = 1\n", "utf8")
    git("add", ".")
    git("commit", "-m", "修改：无尾注")
    const result = runConceptTool("history-compaction", "files", { cwd: dir, range: "HEAD~2..HEAD" })
    expect(result.issues).toEqual([])
    expect(result.summary?.[0]).toContain("无 Task 尾注的提交 1 个")
  })

  it("动作列表包含 files", () => {
    expect(listConceptActions("history-compaction")?.actions.map((item) => item.name)).toContain("files")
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
