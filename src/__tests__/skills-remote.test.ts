// 远程技能来源：地址解析、file:// 克隆与项目面状态不落本机缓存路径
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { resetToolkitConfigCache, setHomeDirForTest } from "../config"
import { installProjectSkills, parseRemoteSpec, resolveSource } from "../skills"
import { installTempDirCleanup } from "../skills/source/remote"
import { tempDir } from "./helpers"

let home = ""

// 临时目录名带空格：git 调用走参数数组直传，路径含空格时不得被 shell 拆成多个参数
beforeEach(() => {
  home = tempDir("fxts-tk-remote-home-")
  setHomeDirForTest(home)
  resetToolkitConfigCache()
})

afterEach(() => {
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  rmSync(home, { recursive: true, force: true })
})

// 建最小 git 仓库作为远程来源：skills.json + 单技能 + v1.0.0 标签
function makeRepo(): string {
  const dir = mkdtempSync(join(home, "fxts-tk-remote-repo-"))
  mkdirSync(join(dir, "skills", "demo"), { recursive: true })
  writeFileSync(
    join(dir, "skills", "demo", "SKILL.md"),
    "---\nname: demo\ndescription: demo\nmetadata:\n  version: \"0.1.0\"\n  tier: optional\n---\n\n# demo\n",
    "utf8",
  )
  writeFileSync(
    join(dir, "skills.json"),
    JSON.stringify({ formatVersion: 1, name: "remote-demo", version: "0.1.0", skills: [{ name: "demo", path: "skills/demo" }] }),
    "utf8",
  )
  const git = (args: string[]): void => {
    execFileSync("git", args, { cwd: dir, stdio: "ignore" })
  }
  git(["init", "-q"])
  git(["add", "."])
  git(["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "init"])
  git(["tag", "v1.0.0"])
  return dir
}

describe("parseRemoteSpec：远程地址解析", () => {
  it("github 简写展开并拆出 ref", () => {
    expect(parseRemoteSpec("github:fxri-net/playbook#v0.1.0")).toEqual({
      url: "https://github.com/fxri-net/playbook",
      ref: "v0.1.0",
    })
  })

  it("ref 拒绝选项注入与越界形态，但保留合法字符", () => {
    expect(() => parseRemoteSpec("github:fxri-net/playbook#--upload-pack=evil")).toThrow(/远程 ref 非法/)
    expect(() => parseRemoteSpec("https://github.com/fxri-net/playbook#v1..2")).toThrow(/远程 ref 非法/)
    expect(() => parseRemoteSpec("https://github.com/fxri-net/playbook#a@{b")).toThrow(/远程 ref 非法/)
    expect(parseRemoteSpec("https://github.com/fxri-net/playbook#v1.0.0+build").ref).toBe("v1.0.0+build")
    expect(parseRemoteSpec("https://github.com/fxri-net/playbook#release@2024").ref).toBe("release@2024")
  })

  it("去末尾斜杠与 .git 后缀", () => {
    expect(parseRemoteSpec("https://github.com/fxri-net/playbook.git/")).toEqual({
      url: "https://github.com/fxri-net/playbook",
      ref: undefined,
    })
  })
})

// 真克隆用例在高负载下会超过 vitest 默认 5s（要起 init / add / commit / tag 与 clone 多次 git 子进程）：
// 整组给 15s，全局 testTimeout 保持默认，免得掩盖纯解析用例的性能退化
describe("resolveSource：远程克隆与项目面状态", { timeout: 15000 }, () => {
  it("file:// 地址按 ref 克隆并解析技能", () => {
    const repo = makeRepo()
    const url = pathToFileURL(repo).href
    const source = resolveSource(`${url}#v1.0.0`, { name: "remote-demo", temporary: false })
    expect(source.name).toBe("remote-demo")
    expect(source.url).toBe(url)
    expect(source.ref).toBe("v1.0.0")
    expect(source.skills.map((skill) => skill.name)).toEqual(["demo"])
  })

  it("refresh: false 复用现有缓存，不发 fetch / checkout", () => {
    const repo = makeRepo()
    const url = pathToFileURL(repo).href
    // 先正常解析一次，把来源克隆进缓存
    resolveSource(`${url}#v1.0.0`, { name: "remote-demo", temporary: false })
    // 移走源仓库：默认刷新会因 fetch 失败而告警，跳过刷新则应直接复用缓存
    renameSync(repo, `${repo}-moved`)
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    try {
      const cached = resolveSource(`${url}#v1.0.0`, { name: "remote-demo", temporary: false, refresh: false })
      expect(cached.skills.map((skill) => skill.name)).toEqual(["demo"])
      expect(warn.mock.calls.flat().join("\n")).not.toContain("远程来源刷新失败")
      resolveSource(`${url}#v1.0.0`, { name: "remote-demo", temporary: false })
      expect(warn.mock.calls.flat().join("\n")).toContain("远程来源刷新失败")
    } finally {
      warn.mockRestore()
    }
  })

  it("项目面状态不写缓存绝对路径，只记地址与 ref", () => {
    const repo = makeRepo()
    const url = pathToFileURL(repo).href
    const project = join(home, "project")
    mkdirSync(project, { recursive: true })
    installProjectSkills({ cwd: project, externalSources: [{ path: `${url}#v1.0.0`, name: "remote-demo", temporary: false }], skills: ["demo"] })
    const state = JSON.parse(readFileSync(join(project, ".toolkit", "state.json"), "utf8")) as {
      sources: Record<string, { root: string; url?: string; ref?: string }>
    }
    expect(state.sources["remote-demo"]).toMatchObject({ root: "", url, ref: "v1.0.0" })
  })
})

describe("dry-run 临时目录清理", () => {
  it("SIGINT / SIGTERM 都删除目录并按惯例退出码结束", () => {
    const dir = tempDir("fxts-tk-cleanup-")
    const handlers = new Map<string, () => void>()
    const once = vi.spyOn(process, "once").mockImplementation(((event: string | symbol, listener: (...args: never[]) => void) => {
      handlers.set(String(event), listener as () => void)
      return process
    }) as typeof process.once)
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    try {
      installTempDirCleanup(dir)
      handlers.get("SIGINT")!()
      expect(existsSync(dir)).toBe(false)
      expect(exit).toHaveBeenCalledWith(130)
      mkdirSync(dir, { recursive: true })
      handlers.get("SIGTERM")!()
      expect(existsSync(dir)).toBe(false)
      expect(exit).toHaveBeenCalledWith(143)
    } finally {
      once.mockRestore()
      exit.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
