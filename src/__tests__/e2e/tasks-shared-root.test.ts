// 共享任务根：各项目按自己的配置解析任务区，列表与归档互不串；外置任务区在隐私扫描与暂存检查中的行为
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { execSync } from "node:child_process"
import { join } from "node:path"
import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { writeConfigKey } from "../../config-edit"
import { resolveTaskPath } from "../../task/paths"
import { initWorkspace, taskDirConfigValue } from "../../task/init"
import { listTasks } from "../../task/list"
import { archiveTasks } from "../../task/archive"
import { stampVerified } from "../../task/verify-stamp"
import { scanPrivacy, fixPrivacyPaths } from "../../privacy/scan"
import { stagedTaskDirOutsideRepo } from "../../task/staged"
import { externalTaskDirNotice } from "../../task/external-dir"
import { tempDir, writeActiveTask } from "../helpers"

let workspace = ""
let home = ""
let web = ""
let api = ""

function writeProject(dir: string, taskDir: string, extra: Record<string, unknown> = {}): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, ".toolkitrc.json"), JSON.stringify({ task: { dir: taskDir }, ...extra }, null, 2), "utf8")
}

beforeEach(() => {
  workspace = tempDir("fxts-tk-shared-root-")
  home = join(workspace, "home")
  mkdirSync(home, { recursive: true })
  setHomeDirForTest(home)
  web = join(workspace, "web")
  api = join(workspace, "api")
  writeProject(web, "../.tasks/web")
  writeProject(api, "../.tasks/api")
  // 执行目录另有配置：逐仓解析不应回落到它
  writeProject(workspace, "./wrong-tasks")
  resetToolkitConfigCache()
})

afterEach(() => {
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  rmSync(workspace, { recursive: true, force: true })
})

describe("共享任务根按项目隔离", () => {
  it("按起点读取各仓自己的 task.dir，不沿用执行目录配置", () => {
    expect(resolveTaskPath(undefined, web)).toBe(join(workspace, ".tasks", "web"))
    expect(resolveTaskPath(undefined, api)).toBe(join(workspace, ".tasks", "api"))
  })

  it("列表与归档只看本项目子目录", () => {
    const webTasks = resolveTaskPath(undefined, web)
    const apiTasks = resolveTaskPath(undefined, api)
    initWorkspace(webTasks, web, { hooks: false })
    initWorkspace(apiTasks, api, { hooks: false })

    const webKey = "20261201-唐启云-前端任务"
    const apiKey = "20261201-唐启云-后端任务"
    writeActiveTask(webTasks, `${webKey}.md`, {
      created: "20261201",
      status: "已完成",
      completed: "2026-12-01 18:00:00",
      title: "前端任务",
      body: "> 用户原话：执行\n> 意图判定：执行",
    })
    writeActiveTask(apiTasks, `${apiKey}.md`, { created: "20261201", title: "后端任务" })

    expect(listTasks(webTasks).map((task) => task.title)).toEqual(["前端任务"])
    expect(listTasks(apiTasks).map((task) => task.title)).toEqual(["后端任务"])

    // 归档契约：归档前须持有验收戳；本用例只关心共享根隔离，按无交付物盖戳
    stampVerified(webTasks, webKey, [], webTasks)
    archiveTasks(webTasks, false, { cwd: webTasks })
    expect(listTasks(webTasks)).toHaveLength(0)
    expect(listTasks(apiTasks).map((task) => task.title)).toEqual(["后端任务"])
    expect(existsSync(join(webTasks, "archive", "202612", "20261201.md"))).toBe(true)
    expect(existsSync(join(apiTasks, "archive", "202612", "20261201.md"))).toBe(false)
  })
})

describe("外置任务区", () => {
  it("隐私扫描与归一只作用于配置的任务区", () => {
    const shared = join(workspace, "shared-tasks")
    mkdirSync(join(shared, "archive", "202612"), { recursive: true })
    const file = join(shared, "archive", "202612", "20261201.md")
    writeFileSync(file, "证据在 D:\\Work\\demo\\shared-test\n", "utf8")
    writeProject(web, "../shared-tasks")

    const taskDir = resolveTaskPath(undefined, web)
    const report = scanPrivacy(web, { taskDir })
    expect(report.errors).toBe(1)
    expect(report.hits[0]?.text).toContain("shared-test")

    const fixed = fixPrivacyPaths(web, { taskDir })
    expect(fixed.normalized).toBe(1)
    expect(readFileSync(file, "utf8")).toContain("<本机>/…/shared-test")
  })

  it("任务区在仓库外时暂存检查给出边界提示，仓库内不提示", () => {
    const repo = join(workspace, "gitrepo")
    mkdirSync(repo, { recursive: true })
    execSync("git init", { cwd: repo, stdio: "ignore" })
    expect(stagedTaskDirOutsideRepo({ taskDir: join(workspace, ".tasks", "web"), cwd: repo })).toContain("不在当前 git 仓库内")
    expect(stagedTaskDirOutsideRepo({ taskDir: join(repo, ".tasks"), cwd: repo })).toBeNull()
  })
})

describe("init 目录配置值", () => {
  it("外置任务区提示只在未分区时出现", () => {
    const only = join(workspace, ".tasks", "web")
    mkdirSync(join(only, "active"), { recursive: true })
    expect(externalTaskDirNotice(only, web)).toContain("任务区在项目根之外")

    mkdirSync(join(workspace, ".tasks", "api", "active"), { recursive: true })
    expect(externalTaskDirNotice(only, web)).toBeNull()
  })

  it("相对路径按项目根保存，项目内路径归一为仓库相对形式", () => {
    expect(taskDirConfigValue(web, "../.tasks/web")).toBe("../.tasks/web")
    expect(taskDirConfigValue(web, join(web, "tasks"))).toBe("tasks")
    expect(taskDirConfigValue(web, ".tasks")).toBe(".tasks")
  })

  it("写入项目层后，后续命令按新目录解析", () => {
    writeConfigKey("project", "task.dir", taskDirConfigValue(web, "../.tasks/web2"), web)
    resetToolkitConfigCache()
    expect(resolveTaskPath(undefined, web)).toBe(join(workspace, ".tasks", "web2"))
    expect(resolveTaskPath(undefined, api)).toBe(join(workspace, ".tasks", "api"))
  })
})
