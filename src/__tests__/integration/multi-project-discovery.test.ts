import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { PROJECT_SCAN_MAX_DEPTH, findProjects, resolveProject } from "../../scope/project-root"
// 说明：项目是叶子，发现不会进入项目内部（含 .git 仓库与显式项目标志，下面的用例覆盖该边界）
import { tempDir } from "../helpers"

let root = ""

// 用空 .git 目录充当仓库标记：发现逻辑只做存在性判定，无需起 git
function fakeRepo(...segments: string[]): string {
  const dir = join(root, ...segments)
  mkdirSync(join(dir, ".git"), { recursive: true })
  return dir
}

// 用项目配置文件充当无 git 项目的身份标志
function fakeMarked(...segments: string[]): string {
  const dir = join(root, ...segments)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, ".toolkitrc.json"), "{}", "utf8")
  return dir
}

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = ""
})

describe("多层工作区发现", () => {
  it("纯容器与项目混排时递归找到全部项目", () => {
    root = tempDir("fxts-tk-multi-")
    const leaf1 = fakeRepo("bigA", "leaf1")
    const leaf2 = fakeRepo("bigA", "leaf2")
    const leaf3 = fakeRepo("bigB", "sub", "leaf3")
    const found = findProjects(root)
    expect(found.projects.map((project) => project.dir).sort()).toEqual([leaf1, leaf2, leaf3].sort())
    expect(found.truncated).toBe(false)
    expect(resolveProject(root).source).toBe("workspace")
    expect(resolveProject(root).workspace).toHaveLength(3)
  })

  it("命中仓库后停止下钻，仓库内部的子仓库不进入候选", () => {
    root = tempDir("fxts-tk-multi-")
    const outer = fakeRepo("outer")
    fakeRepo("outer", "inner")
    fakeRepo("outer", "vendor", "lib")
    expect(findProjects(root).projects.map((project) => project.dir)).toEqual([outer])
    expect(findProjects(outer).projects).toEqual([])
  })

  it("无 git 的项目标志目录同样被识别为叶子，并在命中后停止下钻", () => {
    root = tempDir("fxts-tk-multi-")
    const marked = fakeMarked("container", "app")
    fakeRepo("container", "app", "inner")
    const gitLeaf = fakeRepo("container", "service")
    const found = findProjects(root)
    expect(found.projects.map((project) => project.dir).sort()).toEqual([marked, gitLeaf].sort())
    expect(findProjects(marked).projects).toEqual([])
  })

  it(".tasks 不构成项目身份，只有任务区的目录不会被当成项目", () => {
    root = tempDir("fxts-tk-multi-")
    mkdirSync(join(root, "tasks-only", ".tasks"), { recursive: true })
    expect(findProjects(root).projects).toEqual([])
  })

  it("跳过隐藏目录与 node_modules", () => {
    root = tempDir("fxts-tk-multi-")
    fakeRepo(".hidden", "x")
    fakeRepo("node_modules", "pkg")
    const real = fakeRepo("pkg")
    expect(findProjects(root).projects.map((project) => project.dir)).toEqual([real])
  })

  it("深度上限内的仓库按层级被找到", () => {
    root = tempDir("fxts-tk-multi-")
    const segments: string[] = []
    for (let depth = 1; depth < PROJECT_SCAN_MAX_DEPTH; depth += 1) segments.push(`d${depth}`)
    const leaf = fakeRepo(...segments, "leaf")
    const found = findProjects(root)
    expect(found.projects.map((project) => project.dir)).toEqual([leaf])
    expect(found.projects[0]!.depth).toBe(PROJECT_SCAN_MAX_DEPTH)
  })

  it("超过深度上限的仓库不记录", () => {
    root = tempDir("fxts-tk-multi-")
    const segments: string[] = []
    for (let depth = 1; depth <= PROJECT_SCAN_MAX_DEPTH + 1; depth += 1) segments.push(`d${depth}`)
    fakeRepo(...segments)
    expect(findProjects(root).projects).toEqual([])
  })
})
