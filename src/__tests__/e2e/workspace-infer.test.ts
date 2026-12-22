import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { inferWorkspaceProject, repoChangeCount, resolveProject, setProjectOverride, workspaceRepoLines } from "../../scope/project-root"
import { tempDir } from "../helpers"

let root = ""

// 建一个带 git 的仓库：initWork 决定是否留下未提交改动，initTasks 决定是否放任务区标记
function makeRepo(name: string, options: { dirty?: boolean; tasks?: boolean } = {}): string {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  execFileSync("git", ["-C", dir, "init", "-q"], { stdio: "ignore" })
  if (options.dirty) writeFileSync(join(dir, "a.txt"), "1\n")
  if (options.tasks) mkdirSync(join(dir, ".tasks"), { recursive: true })
  return dir
}

function infoFor(): ReturnType<typeof resolveProject> {
  return resolveProject(root)
}

afterEach(() => {
  setProjectOverride(null)
  if (root) rmSync(root, { recursive: true, force: true })
  root = ""
})

describe("工作区推断", () => {
  it("只有一个子仓库时按唯一项目命中", () => {
    root = tempDir("fxts-tk-infer-")
    const only = makeRepo("a")
    expect(inferWorkspaceProject(infoFor())).toEqual({ root: only, basis: "sole" })
  })

  it("多个子仓库中只有一个有未提交改动时按改动命中", () => {
    root = tempDir("fxts-tk-infer-")
    const dirty = makeRepo("a", { dirty: true })
    makeRepo("b")
    expect(repoChangeCount(dirty)).toBeGreaterThan(0)
    expect(inferWorkspaceProject(infoFor())).toEqual({ root: dirty, basis: "dirty" })
  })

  it("均无改动且只有一个已初始化时按已初始化命中", () => {
    root = tempDir("fxts-tk-infer-")
    const ready = makeRepo("a", { tasks: true })
    makeRepo("b")
    expect(inferWorkspaceProject(infoFor())).toEqual({ root: ready, basis: "initialized" })
  })

  it("两个仓库都有改动时不猜", () => {
    root = tempDir("fxts-tk-infer-")
    makeRepo("a", { dirty: true })
    makeRepo("b", { dirty: true })
    expect(inferWorkspaceProject(infoFor())).toBeNull()
  })

  it("改动与已初始化指向不同仓库时不猜", () => {
    root = tempDir("fxts-tk-infer-")
    makeRepo("a", { dirty: true })
    makeRepo("b", { tasks: true })
    expect(inferWorkspaceProject(infoFor())).toBeNull()
  })

  it("候选详情列出改动数与初始化状态", () => {
    root = tempDir("fxts-tk-infer-")
    makeRepo("a", { dirty: true })
    makeRepo("b", { tasks: true })
    const lines = workspaceRepoLines(infoFor().workspace ?? [], true)
    expect(lines.some((text) => text.includes("a") && text.includes("未提交改动 1 项"))).toBe(true)
    expect(lines.some((text) => text.includes("b") && text.includes("已初始化"))).toBe(true)
  })
})
