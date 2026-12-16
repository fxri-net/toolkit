// 任务目录路径解析：~ 前缀一律拒绝，相对与绝对路径保持原行为
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { resetToolkitConfigCache, setHomeDirForTest } from "../config"
import { setProjectOverride } from "../scope/project-root"
import {
  legacyActiveTaskFiles,
  legacyTaskConflictHint,
  resetTasksDirProbeCache,
  resolveTasksDirInfo,
  resolveTasksPath,
  resolveTasksReadDirs,
} from "../tasks/paths"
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
  resetTasksDirProbeCache()
})

afterEach(() => {
  setProjectOverride(null)
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  resetTasksDirProbeCache()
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

describe("任务区默认地址与只读兼容", () => {
  it("未配置时默认 .toolkit/task；旧 .tasks 存在时读视图合并且写操作命中旧任务给出迁移提示", () => {
    mkdirSync(join(project, ".tasks", "active", "202612"), { recursive: true })
    writeFileSync(join(project, ".tasks", "active", "202612", "20261201-甲-旧任务.md"), "# 旧任务\n", "utf8")
    resetTasksDirProbeCache()
    const info = resolveTasksDirInfo(undefined, project)
    expect(info.dir).toBe(join(project, ".toolkit", "task"))
    expect(info.configured).toBe(false)
    expect(info.legacyExists).toBe(true)
    expect(resolveTasksReadDirs(undefined, project)).toEqual([join(project, ".toolkit", "task"), join(project, ".tasks")])
    expect(legacyActiveTaskFiles(project)).toHaveLength(1)
    expect(legacyTaskConflictHint(info.dir, "20261201-甲-旧任务", project)).toContain("toolkit upgrade")
  })

  it("显式 task.dir 不触发旧目录回落", () => {
    mkdirSync(join(project, ".tasks"), { recursive: true })
    writeFileSync(join(project, ".toolkitrc.json"), JSON.stringify({ task: { dir: ".tasks" } }), "utf8")
    resetToolkitConfigCache()
    const info = resolveTasksDirInfo(undefined, project)
    expect(info.configured).toBe(true)
    expect(info.legacyDir).toBeNull()
    expect(resolveTasksReadDirs(undefined, project)).toEqual([join(project, ".tasks")])
    expect(legacyTaskConflictHint(info.dir, "任意", project)).toBeNull()
  })

  it("显示主导目录优先已存在的新目录，否则回落旧目录", () => {
    mkdirSync(join(project, ".tasks"), { recursive: true })
    resetTasksDirProbeCache()
    const dirs = resolveTasksReadDirs(undefined, project)
    expect(dirs[0]).toBe(join(project, ".toolkit", "task"))
    expect(dirs[1]).toBe(join(project, ".tasks"))
  })

  it("未发布的 .toolkit/tasks 中间路径不参与默认解析与只读合并", () => {
    mkdirSync(join(project, ".toolkit", "tasks", "active", "202612"), { recursive: true })
    writeFileSync(join(project, ".toolkit", "tasks", "active", "202612", "20261201-甲-旧名.md"), "# 旧名\n", "utf8")
    resetTasksDirProbeCache()
    const info = resolveTasksDirInfo(undefined, project)
    expect(info.dir).toBe(join(project, ".toolkit", "task"))
    expect(info.legacyExists).toBe(false)
    expect(resolveTasksReadDirs(undefined, project)).toEqual([join(project, ".toolkit", "task")])
  })
})
