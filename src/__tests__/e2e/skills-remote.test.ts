// 远程技能来源：地址解析、file:// 克隆与项目面状态不落本机缓存路径
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { installProjectSkills, parseRemoteSpec, resolveSource } from "../../skill"
import { installTempDirCleanup, hasSshInPath, remoteGitEnv, remoteGitOptions } from "../../skill/source/remote"
import { tempDir } from "../helpers"

// 子进程注入：默认走真实 spawnSync，个别用例替换返回值以覆盖不可用 / 检出失败分支
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>()
  return { ...actual, spawnSync: vi.fn((...args: Parameters<typeof actual.spawnSync>) => actual.spawnSync(...args)) }
})

const mockedSpawnSync = vi.mocked(spawnSync)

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

describe("远程 git 非交互选项", () => {
  it("非交互时禁用终端凭据提示与 GUI 凭据助手交互，不设置 askpass", () => {
    const env = remoteGitEnv({}, false)
    expect(env.GIT_TERMINAL_PROMPT).toBe("0")
    expect(env.GCM_INTERACTIVE).toBe("never")
    expect(env.GIT_ASKPASS).toBeUndefined()
    expect(env.SSH_ASKPASS).toBeUndefined()
    expect(env.GIT_SSH_COMMAND).toBeUndefined()
  })

  it("交互时保留用户凭据提示与 GCM 登录", () => {
    const env = remoteGitEnv({}, true)
    expect(env.GIT_TERMINAL_PROMPT).toBeUndefined()
    expect(env.GCM_INTERACTIVE).toBeUndefined()
    expect(env.GIT_ASKPASS).toBeUndefined()
    expect(env.SSH_ASKPASS).toBeUndefined()
  })

  it("PATH 有 ssh 时才设置 GIT_SSH_COMMAND，无 ssh 时不覆盖 Git 自带 ssh", () => {
    const withSsh = mkdtempSync(join(home, "fxts-tk-ssh-bin-"))
    const withoutSsh = mkdtempSync(join(home, "fxts-tk-no-ssh-bin-"))
    try {
      writeFileSync(join(withSsh, "ssh"), "", "utf8")
      writeFileSync(join(withSsh, "ssh.exe"), "", "utf8")
      expect(hasSshInPath({ PATH: withSsh })).toBe(true)
      expect(hasSshInPath({ PATH: withoutSsh })).toBe(false)
      expect(remoteGitEnv({ PATH: withSsh }, false).GIT_SSH_COMMAND).toBe("ssh -o BatchMode=yes")
      expect(remoteGitEnv({ PATH: withoutSsh }, false).GIT_SSH_COMMAND).toBeUndefined()
    } finally {
      rmSync(withSsh, { recursive: true, force: true })
      rmSync(withoutSsh, { recursive: true, force: true })
    }
  })

  it("尊重用户已配置的 askpass、ssh 命令与 GCM 交互设置", () => {
    const env = remoteGitEnv({ GIT_ASKPASS: "custom-askpass", SSH_ASKPASS: "custom-ssh-askpass", GIT_SSH_COMMAND: "ssh -i key", GCM_INTERACTIVE: "always" }, false)
    expect(env.GIT_ASKPASS).toBe("custom-askpass")
    expect(env.SSH_ASKPASS).toBe("custom-ssh-askpass")
    expect(env.GIT_SSH_COMMAND).toBe("ssh -i key")
    expect(env.GCM_INTERACTIVE).toBe("always")
    const withSsh = remoteGitEnv({ GIT_SSH: "/usr/bin/ssh" }, false)
    expect(withSsh.GIT_SSH_COMMAND).toBeUndefined()
  })

  it("调用选项统一带管道隔离与非交互环境", () => {
    const options = remoteGitOptions()
    expect(options.stdio).toEqual(["ignore", "pipe", "pipe"])
    expect(options.env.GIT_TERMINAL_PROMPT).toBe("0")
  })
})

describe("远程 git 失败归因", () => {
  it("git 不可用时明确报错", () => {
    mockedSpawnSync.mockReturnValueOnce({ error: new Error("spawn git ENOENT"), status: null, stdout: "", stderr: "", pid: 0, output: [] } as never)
    expect(() => resolveSource("file:///nonexistent-repo#v1.0.0", { name: "remote-demo", temporary: false })).toThrow(/git 不可用/)
  })

  it("刷新时 fetch 成功但 checkout 失败会告警并保留缓存", () => {
    const repo = makeRepo()
    const url = pathToFileURL(repo).href
    resolveSource(`${url}#v1.0.0`, { name: "remote-demo", temporary: false })
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    try {
      mockedSpawnSync.mockReturnValueOnce({ status: 0, stdout: "", stderr: "" } as never)
      mockedSpawnSync.mockReturnValueOnce({ status: 1, stdout: "", stderr: "checkout failed" } as never)
      const cached = resolveSource(`${url}#v1.0.0`, { name: "remote-demo", temporary: false })
      expect(cached.skills.map((skill) => skill.name)).toEqual(["demo"])
      expect(warn.mock.calls.flat().join("\n")).toContain("远程来源检出失败")
    } finally {
      warn.mockRestore()
    }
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
