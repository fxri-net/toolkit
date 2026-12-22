import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { setHomeDirForTest } from "../../config"
import { assertConfigLayerWritable, configFileForLayer } from "../../config-edit"
import { canonicalPath } from "../../git-ignore"
import { projectOverrideError, setProjectOverride } from "../../scope/project-root"
import { resolveProjectTargets } from "../../skill/source/targets"
import { tempDir } from "../helpers"

let home = ""
let repo = ""

function initRepo(dir: string, options: { dirty?: boolean } = {}): void {
  mkdirSync(dir, { recursive: true })
  execFileSync("git", ["-C", dir, "init", "-q"], { stdio: "ignore" })
  if (options.dirty) writeFileSync(join(dir, "a.txt"), "1\n")
}

beforeEach(() => {
  home = tempDir("fxts-tk-landing-")
  repo = join(home, "repo")
  initRepo(repo)
  setHomeDirForTest(home)
})

afterEach(() => {
  setProjectOverride(null)
  setHomeDirForTest(undefined)
  if (home) rmSync(home, { recursive: true, force: true })
  home = ""
})

describe("项目面落点", () => {
  it("子目录执行时项目面目标取仓库根", () => {
    const sub = join(repo, "src", "deep")
    mkdirSync(sub, { recursive: true })
    expect(resolveProjectTargets(sub).root).toBe(canonicalPath(repo))
  })

  it("工作区无法唯一推断时拒绝写项目层配置", () => {
    const root = join(home, "ws")
    initRepo(join(root, "a"))
    initRepo(join(root, "b"))
    expect(() => assertConfigLayerWritable("project", root)).toThrow(/多仓工作区/)
  })

  it("显式项目根入参：存在的目录通过，缺失路径报不存在", () => {
    expect(projectOverrideError(repo)).toBeNull()
    expect(projectOverrideError(join(home, "missing"))).toContain("不存在")
  })

  it("工作区唯一脏仓时项目层配置落到该仓", () => {
    const root = join(home, "ws2")
    const dirty = join(root, "a")
    initRepo(dirty, { dirty: true })
    initRepo(join(root, "b"))
    assertConfigLayerWritable("project", root)
    expect(configFileForLayer("project", root)).toContain(join("ws2", "a"))
  })
})
