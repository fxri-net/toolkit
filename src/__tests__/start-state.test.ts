// 开工状态闸门：待办 / 搁置有登记文件改动即阻断，进行中放行，仓库外与无 git 跳过
import { describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { startStateIssue } from "../tasks/start-state"
import { tempDir } from "./helpers"

// 写入最小任务档：只保留状态与影响范围，供认领判定读取
function writeTask(tasksDir: string, key: string, status: string, files: string[]): void {
  const body = [
    "---",
    "owner: 测试",
    `status: ${status}`,
    "created: 20261201",
    "updated: 20261201",
    "completed: ''",
    "depends_on: []",
    "scope: cli",
    "---",
    "",
    `# ${key}`,
    "",
    "## 影响范围",
    "",
    `- 文件：${files.join("、")}`,
    "",
  ].join("\n")
  writeFileSync(join(tasksDir, "active", "202612", `${key}.md`), body)
}

// 写入一个归档块：块正文登记指定文件，模拟已完成任务冻结的影响范围
function writeArchive(tasksDir: string, files: string[]): void {
  const file = join(tasksDir, "archive", "202612", "20261201.md")
  mkdirSync(dirname(file), { recursive: true })
  const block = [
    "## 20261201-测试-历史任务",
    "",
    "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00",
    "",
    "## 影响范围",
    "",
    `- 文件：${files.join("、")}`,
    "",
  ].join("\n")
  writeFileSync(file, `# 20261201 归档\n\n${block}`, "utf8")
}

// 建立真实 git 仓库，登记文件先入库再改动，模拟「已开工但没转状态」
function makeRepo(): { dir: string; tasksDir: string } {
  const dir = tempDir("fxts-tk-start-")
  const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
  git(["init", "-q"])
  git(["config", "user.name", "测试"])
  git(["config", "user.email", "test@example.com"])
  writeFileSync(join(dir, "a.txt"), "base\n")
  git(["add", "."])
  git(["commit", "-q", "-m", "初始"])
  const tasksDir = join(dir, ".tasks")
  mkdirSync(join(tasksDir, "active", "202612"), { recursive: true })
  writeFileSync(join(dir, "a.txt"), "changed\n")
  return { dir, tasksDir }
}

describe("开工状态闸门", () => {
  it("待办任务登记文件有改动时阻断并给出处置命令", () => {
    const { dir, tasksDir } = makeRepo()
    const issue = startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "待办", paths: ["a.txt"] })
    expect(issue).toContain("进行中")
    expect(issue).toContain("task update")
    rmSync(dir, { recursive: true, force: true })
  })

  it("搁置任务同样阻断", () => {
    const { dir, tasksDir } = makeRepo()
    const issue = startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "搁置", paths: ["a.txt"] })
    expect(issue).toContain("task update")
    rmSync(dir, { recursive: true, force: true })
  })

  it("进行中任务放行", () => {
    const { dir, tasksDir } = makeRepo()
    expect(startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "进行中", paths: ["a.txt"] })).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })

  it("已归档（非 active 状态）跳过", () => {
    const { dir, tasksDir } = makeRepo()
    expect(startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "已完成", paths: ["a.txt"] })).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })

  it("登记文件无改动时放行", () => {
    const { dir, tasksDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "base\n")
    expect(startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "待办", paths: ["a.txt"] })).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })

  it("登记文件已被其它在途任务认领时不阻断", () => {
    const { dir, tasksDir } = makeRepo()
    writeTask(tasksDir, "20261201-测试-任务乙", "进行中", ["a.txt"])
    expect(startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "待办", paths: ["a.txt"] })).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })

  it("已完成未提交的任务也作为认领方，搁置任务不被误判", () => {
    const { dir, tasksDir } = makeRepo()
    writeTask(tasksDir, "20261201-测试-任务乙", "已完成", ["a.txt"])
    expect(startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "搁置", paths: ["a.txt"] })).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档块登记过的路径视为历史改动，不再阻断新任务", () => {
    const { dir, tasksDir } = makeRepo()
    writeArchive(tasksDir, ["a.txt"])
    expect(startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "待办", paths: ["a.txt"] })).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档只登记其它路径时仍按本任务先改后建档阻断", () => {
    const { dir, tasksDir } = makeRepo()
    writeArchive(tasksDir, ["b.txt"])
    expect(startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "待办", paths: ["a.txt"] })).toContain("task update")
    rmSync(dir, { recursive: true, force: true })
  })

  it("任务区在仓库外时跳过", () => {
    const { dir } = makeRepo()
    const outside = tempDir("fxts-tk-start-out-")
    expect(startStateIssue({ cwd: dir, tasksDir: outside, key: "20261201-测试-任务甲", status: "待办", paths: ["a.txt"] })).toBeNull()
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  })

  it("无 git 仓库时跳过", () => {
    const dir = tempDir("fxts-tk-start-nogit-")
    const tasksDir = join(dir, ".tasks")
    mkdirSync(join(tasksDir, "active", "202612"), { recursive: true })
    writeFileSync(join(dir, "a.txt"), "changed\n")
    expect(startStateIssue({ cwd: dir, tasksDir, key: "20261201-测试-任务甲", status: "待办", paths: ["a.txt"] })).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })
})
