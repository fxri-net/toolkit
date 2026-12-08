// 任务目录路径解析：~ 前缀一律拒绝，相对与绝对路径保持原行为
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { resetToolkitConfigCache, setHomeDirForTest } from "../config"
import { setProjectOverride } from "../scope/project-root"
import { resolveTasksPath } from "../tasks/paths"
import { readGitRemote } from "../scope/paths"
import { tempDir } from "./helpers"

let workspace = ""
let home = ""
let project = ""

beforeEach(() => {
  workspace = tempDir("fxts-tk-task-paths-")
  home = join(workspace, "home")
  project = join(workspace, "project")
  mkdirSync(home, { recursive: true })
  mkdirSync(project, { recursive: true })
  setHomeDirForTest(home)
  resetToolkitConfigCache()
})

afterEach(() => {
  setProjectOverride(null)
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  rmSync(workspace, { recursive: true, force: true })
})

describe("任务目录拒绝波浪号路径", () => {
  it("CLI 直接传 ~ 前缀时拒绝", () => {
    expect(() => resolveTasksPath("~/.tasks", project)).toThrow(/不支持 ~ 展开/)
    expect(() => resolveTasksPath("~foo", project)).toThrow(/不支持 ~ 展开/)
  })

  it("配置 task.dir 写 ~ 前缀时同样拒绝", () => {
    writeFileSync(join(project, ".toolkitrc.json"), JSON.stringify({ task: { dir: "~/.tasks" } }), "utf8")
    resetToolkitConfigCache()
    expect(() => resolveTasksPath(undefined, project)).toThrow(/不支持 ~ 展开/)
  })

  it("相对路径与绝对路径行为不变", () => {
    expect(resolveTasksPath(".tasks", project)).toBe(join(project, ".tasks"))
    expect(resolveTasksPath("../shared/.tasks", project)).toBe(join(workspace, "shared", ".tasks"))
    const abs = join(workspace, "abs-tasks")
    expect(resolveTasksPath(abs, project)).toBe(abs)
  })

  it("无 git 远端时读取 origin 返回 null", () => {
    expect(readGitRemote(project)).toBeNull()
  })

  it("显式选中的项目按自身 task.dir 解析", () => {
    const selected = join(workspace, "selected")
    mkdirSync(selected, { recursive: true })
    writeFileSync(join(selected, ".toolkitrc.json"), JSON.stringify({ task: { dir: "../.tasks/selected" } }), "utf8")
    setProjectOverride(selected)
    resetToolkitConfigCache()
    expect(resolveTasksPath()).toBe(join(workspace, ".tasks", "selected"))
  })
})
