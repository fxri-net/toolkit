import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { PROJECT_SCAN_MAX_DEPTH, findProjects, resolveProject } from "../scope/project-root"
import { tempDir } from "./helpers"

let root = ""

// 用空 .git 目录充当仓库标记：发现逻辑只做存在性判定，无需起 git
function fakeRepo(...segments: string[]): string {
  const dir = join(root, ...segments)
  mkdirSync(join(dir, ".git"), { recursive: true })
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

  it("项目内含项目时两者都被发现，起点自身不计入", () => {
    root = tempDir("fxts-tk-multi-")
    fakeRepo("outer")
    const inner = fakeRepo("outer", "inner")
    const found = findProjects(join(root, "outer"))
    expect(found.projects.map((project) => project.dir)).toEqual([inner])
  })

  it("跳过隐藏目录与 node_modules", () => {
    root = tempDir("fxts-tk-multi-")
    fakeRepo(".hidden", "x")
    fakeRepo("node_modules", "pkg")
    const real = fakeRepo("pkg")
    expect(findProjects(root).projects.map((project) => project.dir)).toEqual([real])
  })

  it("超过深度上限时不记录更深的项目并标记截断", () => {
    root = tempDir("fxts-tk-multi-")
    const segments: string[] = []
    for (let depth = 1; depth <= PROJECT_SCAN_MAX_DEPTH + 1; depth += 1) {
      segments.push(`d${depth}`)
      fakeRepo(...segments)
    }
    const found = findProjects(root)
    expect(found.projects).toHaveLength(PROJECT_SCAN_MAX_DEPTH)
    expect(found.truncated).toBe(false)
  })
})
