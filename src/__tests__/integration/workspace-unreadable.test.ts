// 工作区发现：不可读目录不能被静默跳过，清单与根路由壳都要告警
import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { findProjects, resolveProject, workspaceSkipLines, workspaceSkipNotice } from "../../scope/project-root"
import { inspectWorkspaceShell, planWorkspaceInit } from "../../workspace/shell"
import { tempDir } from "../helpers"

// 被模拟为不可读的目录：路径 → 系统错误码；用 hoisted 保证 vi.mock 提升后仍可访问
const blocked = vi.hoisted(() => new Map<string, string>())

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>()
  const readdirSync = ((...args: unknown[]) => {
    const code = blocked.get(String(args[0]))
    if (code) {
      const error = new Error(`${code}: mocked`) as NodeJS.ErrnoException
      error.code = code
      throw error
    }
    return (actual.readdirSync as (...inner: unknown[]) => unknown)(...args)
  }) as typeof actual.readdirSync
  return { ...actual, readdirSync }
})

let root = ""

beforeEach(() => {
  blocked.clear()
})

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true })
  root = ""
  blocked.clear()
})

// 空 .git 目录即项目标志：发现逻辑只做存在性判定
function makeProject(...segments: string[]): string {
  const dir = join(root, ...segments)
  mkdirSync(join(dir, ".git"), { recursive: true })
  return dir
}

describe("工作区不可读目录", () => {
  it("不可读容器被记录为 skipped，兄弟项目继续发现", () => {
    root = tempDir("fxts-tk-unread-")
    const ok = makeProject("ok")
    const blockedDir = join(root, "blocked")
    // 不可读目录内部即使藏着项目也无法发现，这正是必须告警的原因
    mkdirSync(join(blockedDir, "hidden", ".git"), { recursive: true })
    blocked.set(blockedDir, "EACCES")

    const found = findProjects(root)
    expect(found.projects.map((project) => project.dir)).toEqual([ok])
    expect(found.skipped).toEqual([{ dir: blockedDir, code: "EACCES" }])
  })

  it("ENOENT 属扫描途中被删的竞态，不记录也不告警", () => {
    root = tempDir("fxts-tk-unread-")
    const missing = join(root, "missing")
    blocked.set(missing, "ENOENT")

    expect(findProjects(missing).skipped).toEqual([])
  })

  it("resolveProject 在容器分支透传 workspaceSkipped", () => {
    root = tempDir("fxts-tk-unread-")
    makeProject("ok")
    const blockedDir = join(root, "blocked")
    mkdirSync(blockedDir, { recursive: true })
    blocked.set(blockedDir, "EPERM")

    const info = resolveProject(root)
    expect(info.source).toBe("workspace")
    expect(info.workspaceSkipped).toEqual([{ dir: blockedDir, code: "EPERM" }])
  })

  it("计划与体检都带出不可读目录，体检给 warn 级 issue", () => {
    root = tempDir("fxts-tk-unread-")
    makeProject("ok")
    const blockedDir = join(root, "blocked")
    mkdirSync(blockedDir, { recursive: true })
    blocked.set(blockedDir, "EACCES")

    expect(planWorkspaceInit(root, { agent: "generic" }).skipped).toEqual([{ dir: blockedDir, code: "EACCES" }])
    const inspection = inspectWorkspaceShell(root, { agent: "generic" })
    expect(inspection.skipped).toEqual([{ dir: blockedDir, code: "EACCES" }])
    const issue = inspection.issues.find((item) => item.code === "projects-unreadable")
    expect(issue?.level).toBe("warn")
    expect(issue?.message).toContain("项目清单可能不完整")

    // 文案：权限类错误给出中文原因，其余保留系统码；空清单不产生提示
    expect(workspaceSkipLines([{ dir: "x", code: "EACCES" }])).toEqual(["  - x（无读取权限）"])
    expect(workspaceSkipLines([{ dir: "y", code: "EPERM" }])).toEqual(["  - y（无读取权限）"])
    expect(workspaceSkipLines([{ dir: "z", code: "EBUSY" }])).toEqual(["  - z（目录被占用）"])
    expect(workspaceSkipLines([{ dir: "q", code: "EIO" }])).toEqual(["  - q（EIO）"])
    expect(workspaceSkipNotice([])).toBeNull()
    expect(workspaceSkipNotice([{ dir: "x", code: "EACCES" }])).toContain("项目清单可能不完整")
  })
})
