import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { tempDir } from "../helpers"

let home = ""
let ws = ""
const originalCwd = process.cwd()

// 建一个真仓库：dirty 决定是否留下未提交改动
function makeRepo(...segments: string[]): string {
  const dir = join(home, ...segments)
  mkdirSync(dir, { recursive: true })
  execFileSync("git", ["-C", dir, "init", "-q"], { stdio: "ignore" })
  return dir
}

// 走真实 CLI 入口：清模块缓存后注入隔离 home，再按参数执行
async function runCli(args: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
  vi.resetModules()
  const config = await import("../../config")
  config.setHomeDirForTest(home)
  config.resetToolkitConfigCache()
  const out: string[] = []
  const err: string[] = []
  vi.spyOn(console, "log").mockImplementation((...items: unknown[]) => {
    out.push(items.join(" "))
  })
  vi.spyOn(console, "error").mockImplementation((...items: unknown[]) => {
    err.push(items.join(" "))
  })
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    out.push(String(chunk))
    return true
  }) as unknown as typeof process.stdout.write)
  process.argv = ["node", "toolkit", ...args]
  process.exitCode = 0
  const cli = await import("../../cli")
  await cli.cliReady
  return { code: Number(process.exitCode ?? 0), out, err }
}

beforeEach(() => {
  home = tempDir("fxts-tk-wscli-")
  ws = join(home, "ws")
  mkdirSync(ws, { recursive: true })
})

afterEach(() => {
  process.chdir(originalCwd)
  vi.restoreAllMocks()
  if (home) rmSync(home, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  home = ""
})

describe("多层工作区选仓（CLI 契约）", () => {
  it("容器套容器时按唯一脏仓自动选中多层项目", { timeout: 30000 }, async () => {
    const leaf = makeRepo("ws", "cat", "leaf")
    makeRepo("ws", "other", "leaf2")
    writeFileSync(join(leaf, "a.txt"), "1\n")

    const { code, err } = await runCli(["task", "add", "--title", "选仓验证", "--dry-run", "--cwd", ws])
    const text = err.join("\n")
    expect(code).toBe(0)
    expect(text).toContain("已选定项目")
    expect(text).toContain("唯一有未提交改动的项目")
    expect(text).toContain("leaf")
  })

  it("候选无差别时写命令报错并给可复制的 --project 命令", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    makeRepo("ws", "b")

    const { code, err } = await runCli(["task", "add", "--title", "选仓验证", "--yes", "--cwd", ws])
    const text = err.join("\n")
    expect(code).toBe(1)
    expect(text).toContain("无法唯一确定项目")
    expect(text).toContain("未提交改动 0 项")
    expect(text).toContain("--project")
  })
})

describe("工作区只读命令（CLI 契约）", () => {
  it("workspace context 在容器内逐项目输出上下文，JSON 可解析", { timeout: 30000 }, async () => {
    const a = makeRepo("ws", "a")
    makeRepo("ws", "b")
    writeFileSync(join(a, "AGENTS.md"), "# a\n")
    mkdirSync(join(a, ".toolkit", "charter"), { recursive: true })
    writeFileSync(join(a, ".toolkit", "charter", "index.md"), "# index\n")
    mkdirSync(join(a, ".agents", "skills"), { recursive: true })

    const { code, out } = await runCli(["workspace", "context", "--format", "json", "--cwd", ws])
    expect(code).toBe(0)
    const payload = JSON.parse(out.join("\n")) as {
      data: {
        projects: Array<{
          root: string
          rules: Array<{ path: string }>
          charter: { exists: boolean }
          skillDirs: string[]
          agentSkillCandidates: Array<{ dir: string; agents: string[]; exists: boolean }>
        }>
      }
    }
    expect(payload.data.projects).toHaveLength(2)
    const project = payload.data.projects.find((item) => item.root.endsWith("a"))!
    expect(project.rules.map((rule) => rule.path)).toContain("AGENTS.md")
    expect(project.charter.exists).toBe(true)
    expect(project.skillDirs).toContain(".agents/skills")
    // 未识别 agent 时仍列出全部已登记目录及其现场，供脚本判断候选
    expect(project.agentSkillCandidates.find((item) => item.dir === ".agents/skills")?.exists).toBe(true)
  })

  it("workspace context 未识别 agent 时不输出缺目录提示，只列项目面技能现场", { timeout: 30000 }, async () => {
    const repo = makeRepo("repo")
    // 清掉所有 agent 信号，模拟未配置的现场
    const keys = ["FX_TOOLKIT_AGENT", "FX_TOOLKIT_USAGE_AGENT", "TRAE_SESSION_ID", "CLAUDE_SESSION_ID", "CLAUDE_CONFIG_DIR"]
    const saved = new Map(keys.map((key) => [key, process.env[key]]))
    for (const key of keys) delete process.env[key]
    try {
      const { code, out } = await runCli(["workspace", "context", "--cwd", repo])
      expect(code).toBe(0)
      const text = out.join("\n")
      expect(text).toContain("项目面技能：无")
      expect(text).not.toContain("当前 agent")
      expect(text).not.toContain("缺失，可按需创建")
    } finally {
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
  })

  it("显式指定 agent 时不提示目录缺失，目录存在时列入项目面技能", { timeout: 30000 }, async () => {
    const repo = makeRepo("repo")
    const saved = process.env.FX_TOOLKIT_AGENT
    process.env.FX_TOOLKIT_AGENT = "workbuddy"
    try {
      const first = await runCli(["workspace", "context", "--cwd", repo])
      expect(first.code).toBe(0)
      const firstText = first.out.join("\n")
      expect(firstText).toContain("项目面技能：无")
      expect(firstText).not.toContain("当前 agent 技能目录")
      expect(firstText).not.toContain("缺失，可按需创建")

      mkdirSync(join(repo, ".workbuddy", "skills"), { recursive: true })
      const second = await runCli(["workspace", "context", "--cwd", repo])
      expect(second.code).toBe(0)
      const secondText = second.out.join("\n")
      expect(secondText).toContain("项目面技能：.workbuddy/skills")
      expect(secondText).not.toContain("当前 agent 技能目录")
    } finally {
      if (saved === undefined) delete process.env.FX_TOOLKIT_AGENT
      else process.env.FX_TOOLKIT_AGENT = saved
    }
  })

  it("--project 选中项目后读取该项目自己的 task.dir", { timeout: 30000 }, async () => {
    const a = makeRepo("ws", "a")
    makeRepo("ws", "b")
    writeFileSync(join(a, ".toolkitrc.json"), JSON.stringify({ task: { dir: "../.tasks/a" } }), "utf8")
    const active = join(ws, ".tasks", "a", "active", "202612")
    mkdirSync(active, { recursive: true })
    writeFileSync(
      join(active, "20261201-唐启云-共享任务.md"),
      "---\nowner: 唐启云\nstatus: 进行中\ncreated: 20261201\nupdated: 20261201\ncompleted: ''\ndepends_on: []\nscope: a\n---\n\n# 共享任务\n",
      "utf8",
    )

    const { code, out } = await runCli(["--project", a, "task", "--format", "json", "--cwd", ws])
    expect(code).toBe(0)
    const payload = JSON.parse(out.join("\n")) as { data: { items: Array<{ title: string }> } }
    expect(payload.data.items.map((item) => item.title)).toContain("共享任务")
  })

  it("工作区根执行 task 自动逐项目聚合", { timeout: 30000 }, async () => {
    const a = makeRepo("ws", "a")
    const b = makeRepo("ws", "b")
    for (const [repo, name] of [
      [a, "甲"],
      [b, "乙"],
    ] as const) {
      const active = join(repo, ".tasks", "active", "202612")
      mkdirSync(active, { recursive: true })
      writeFileSync(
        join(active, `20261201-唐启云-${name}.md`),
        `---\nowner: 唐启云\nstatus: 进行中\ncreated: 20261201\nupdated: 20261201\ncompleted: ''\ndepends_on: []\nscope: ${name}\n---\n\n# ${name}\n`,
        "utf8",
      )
    }

    const { code, out } = await runCli(["task", "--format", "json", "--cwd", ws])
    expect(code).toBe(0)
    const payload = JSON.parse(out.join("\n")) as {
      data: { projects: Array<{ project: string }>; items: Array<{ project: string; title: string }> }
    }
    expect(payload.data.projects).toHaveLength(2)
    expect(payload.data.items.map((item) => item.project).sort()).toEqual(["a", "b"])
  })

  it("工作区根执行 task check 自动逐仓校验", { timeout: 30000 }, async () => {
    const a = makeRepo("ws", "a")
    const b = makeRepo("ws", "b")

    const { code, out } = await runCli(["task", "check", "--cwd", ws])
    const text = out.join("\n")
    expect(code).toBe(0)
    expect(text).toContain(`${a}：`)
    expect(text).toContain(`${b}：`)
  })

  it("项目级命令在工作区歧义时先选仓，不按容器目录执行", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    makeRepo("ws", "b")

    const scan = await runCli(["privacy", "scan", "--cwd", ws])
    expect(scan.code).toBe(0)
    expect(scan.err.join("\n")).toContain("无法唯一确定项目")

    const status = await runCli(["release", "status", "--cwd", ws])
    expect(status.code).toBe(0)
    expect(status.err.join("\n")).toContain("无法唯一确定项目")

    const charter = await runCli(["charter", "status", "--cwd", ws])
    expect(charter.code).toBe(0)
    expect(charter.err.join("\n")).toContain("无法唯一确定项目")

    const bump = await runCli(["release", "bump", "--cwd", ws])
    expect(bump.code).toBe(1)
    expect(bump.err.join("\n")).toContain("无法唯一确定项目")
  })

  it("workspace open 输出项目根；容器多候选时列清单但不阻断", { timeout: 30000 }, async () => {
    const a = makeRepo("ws", "a")
    makeRepo("ws", "b")

    const opened = await runCli(["workspace", "open", a, "--format", "json", "--cwd", ws])
    expect(opened.code).toBe(0)
    const payload = JSON.parse(opened.out.join("\n")) as { data: { project: { root: string } } }
    expect(payload.data.project.root).toBe(a)

    const ambiguous = await runCli(["workspace", "open", "--cwd", ws])
    expect(ambiguous.code).toBe(0)
    expect(ambiguous.err.join("\n")).toContain("无法唯一确定项目")
  })
})

describe("工作区任务概览（CLI 契约）", () => {
  // 写一个 active 任务档：不传 title 时正文无一级标题，用于验证标题回退到文件名
  function writeTask(repo: string, name: string, options: { status: string; title?: string; plan?: string }): void {
    const active = join(repo, ".tasks", "active", "202612")
    mkdirSync(active, { recursive: true })
    const title = options.title === undefined ? "" : `\n# ${options.title}\n`
    const plan = options.plan === undefined ? "" : `\n> 计划：${options.plan}\n`
    writeFileSync(
      join(active, `${name}.md`),
      `---\nowner: 唐启云\nstatus: ${options.status}\ncreated: 20261201\nupdated: 20261201\ncompleted: ''\ndepends_on: []\nscope: x\n---\n${title}${plan}`,
      "utf8",
    )
  }

  it("容器视图按项目列出进行中与阻塞任务，缺失计划写「无」", { timeout: 30000 }, async () => {
    const a = makeRepo("ws", "a")
    const b = makeRepo("ws", "b")
    writeTask(a, "20261201-唐启云-甲任务", { status: "进行中", title: "甲任务", plan: "20261201-abcdef123456" })
    writeTask(a, "20261203-唐启云-无标题任务", { status: "阻塞" })
    writeTask(b, "20261202-唐启云-乙任务", { status: "阻塞", title: "乙任务" })
    // 待办不属执行态，不应进入概览
    writeTask(b, "20261202-唐启云-丙任务", { status: "待办", title: "丙任务", plan: "20261202-abcdef123456" })

    const { code, out } = await runCli(["workspace", "--cwd", ws])
    const text = out.join("\n")
    expect(code).toBe(0)
    expect(text).toContain("任务概览：")
    expect(text).toContain("  a · 甲任务（进行中）· 20261201-abcdef123456")
    // 阻塞且未登记计划：计划标识写「无」；无一级标题时回退到文件名去扩展名
    expect(text).toContain("  a · 20261203-唐启云-无标题任务（阻塞）· 无")
    expect(text).toContain("  b · 乙任务（阻塞）· 无")
    expect(text).not.toContain("丙任务")
    // 只读：概览不得在项目目录下留下缓存或状态文件
    expect(existsSync(join(a, ".toolkit"))).toBe(false)
    expect(existsSync(join(b, ".toolkit"))).toBe(false)
  })

  it("单项目视图不输出任务概览", { timeout: 30000 }, async () => {
    const repo = makeRepo("repo")
    writeTask(repo, "20261201-唐启云-单仓任务", { status: "进行中", title: "单仓任务", plan: "20261201-abcdef123456" })

    const { code, out } = await runCli(["workspace", "--cwd", repo])
    expect(code).toBe(0)
    expect(out.join("\n")).not.toContain("任务概览")
  })

  it("容器内无执行态任务时只输出一行提示", { timeout: 30000 }, async () => {
    const a = makeRepo("ws", "a")
    const b = makeRepo("ws", "b")
    writeTask(b, "20261202-唐启云-丙任务", { status: "待办", title: "丙任务" })

    const { code, out } = await runCli(["workspace", "--cwd", ws])
    expect(code).toBe(0)
    expect(out.join("\n")).toContain("任务概览：无进行中或阻塞任务")
    expect(existsSync(join(a, ".toolkit"))).toBe(false)
    expect(existsSync(join(b, ".toolkit"))).toBe(false)
  })
})

describe("工作区根路由壳（CLI 契约）", () => {
  it("--dry-run 输出计划但不写文件", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    const result = await runCli(["workspace", "init", "--dry-run", "--agent", "trae", "--format", "json", "--cwd", ws])
    expect(result.code).toBe(0)
    const payload = JSON.parse(result.out.join("\n")) as {
      data: { agent: string; files: Array<{ path: string; action: string }> }
    }
    expect(payload.data.agent).toBe("trae")
    expect(payload.data.files.some((file) => file.path === "AGENTS.md" && file.action === "create")).toBe(true)
    expect(existsSync(join(ws, "AGENTS.md"))).toBe(false)
    expect(existsSync(join(ws, ".trae", "rules", "toolkit-workspace.md"))).toBe(false)
  })

  it("generic 只写 AGENTS.md，trae 额外生成前缀指针", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    const generic = await runCli(["workspace", "init", "--agent", "generic", "--yes", "--cwd", ws])
    expect(generic.code).toBe(0)
    expect(existsSync(join(ws, "AGENTS.md"))).toBe(true)
    expect(existsSync(join(ws, "CLAUDE.md"))).toBe(false)

    const trae = await runCli(["workspace", "init", "--agent", "trae", "--yes", "--cwd", ws])
    expect(trae.code).toBe(0)
    expect(existsSync(join(ws, ".trae", "rules", "toolkit-workspace.md"))).toBe(true)
  })

  it("非 TTY 无 --yes 时拒绝写入", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    const result = await runCli(["workspace", "init", "--agent", "generic", "--cwd", ws])
    expect(result.code).toBe(2)
    expect(result.err.join("\n")).toContain("非交互环境")
    expect(existsSync(join(ws, "AGENTS.md"))).toBe(false)
  })

  it("根目录是项目或空目录时拒绝生成", { timeout: 30000 }, async () => {
    const repo = makeRepo("repo")
    const root = await runCli(["workspace", "init", "--agent", "generic", "--yes", "--cwd", repo])
    expect(root.code).toBe(1)
    expect(root.err.join("\n")).toContain("不是多仓工作区容器")

    const empty = join(home, "empty")
    mkdirSync(empty, { recursive: true })
    const none = await runCli(["workspace", "init", "--agent", "generic", "--yes", "--cwd", empty])
    expect(none.code).toBe(1)
    expect(none.err.join("\n")).toContain("不是多仓工作区容器")
  })

  it("--check 只读检测漂移，项目变化后退出 1", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    await runCli(["workspace", "init", "--agent", "generic", "--yes", "--cwd", ws])
    const synced = await runCli(["workspace", "init", "--check", "--agent", "generic", "--format", "json", "--cwd", ws])
    expect(synced.code).toBe(0)
    const syncedPayload = JSON.parse(synced.out.join("\n")) as { data: { state: string } }
    expect(syncedPayload.data.state).toBe("up-to-date")

    mkdirSync(join(ws, "b", ".git"), { recursive: true })
    const drift = await runCli(["workspace", "init", "--check", "--agent", "generic", "--cwd", ws])
    expect(drift.code).toBe(1)
    expect(drift.out.join("\n") + drift.err.join("\n")).toContain("项目清单已变化")
  })

  it("status 在容器现场显示根路由壳状态", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    await runCli(["workspace", "init", "--agent", "generic", "--yes", "--cwd", ws])
    const text = await runCli(["status", "--cwd", ws])
    expect(text.code).toBe(0)
    expect(text.out.join("\n")).toContain("根路由壳：已同步")

    const json = await runCli(["status", "--format", "json", "--cwd", ws])
    const payload = JSON.parse(json.out.join("\n")) as { data: { workspaceShell: { state: string } } }
    expect(payload.data.workspaceShell.state).toBe("up-to-date")
  })

  it("--adopt 把带 .git 的根声明为容器并发现下级项目", { timeout: 30000 }, async () => {
    const repo = makeRepo("repo")
    const child = makeRepo("repo", "child")

    const dry = await runCli(["workspace", "init", "--adopt", "--dry-run", "--format", "json", "--cwd", repo])
    expect(dry.code).toBe(0)
    const dryPayload = JSON.parse(dry.out.join("\n")) as { data: { adopt: boolean; written: boolean } }
    expect(dryPayload.data.adopt).toBe(true)
    expect(dryPayload.data.written).toBe(false)
    expect(existsSync(join(repo, ".toolkit-workspace.json"))).toBe(false)

    const adopt = await runCli(["workspace", "init", "--adopt", "--yes", "--cwd", repo])
    expect(adopt.code).toBe(0)
    expect(existsSync(join(repo, ".toolkit-workspace.json"))).toBe(true)

    const context = await runCli(["workspace", "context", "--format", "json", "--cwd", repo])
    const payload = JSON.parse(context.out.join("\n")) as { data: { projects: Array<{ root: string }> } }
    expect(payload.data.projects.map((item) => item.root)).toContain(child)

    const init = await runCli(["workspace", "init", "--agent", "generic", "--yes", "--cwd", repo])
    expect(init.code).toBe(0)
    expect(existsSync(join(repo, "AGENTS.md"))).toBe(true)

    const tasks = await runCli(["task", "init", "--dry-run", "--cwd", repo])
    expect(tasks.code).toBe(0)
  })

  it("--adopt 在无下级项目时拒绝，非 TTY 无 --yes 不写", { timeout: 30000 }, async () => {
    const lonely = makeRepo("lonely")
    const none = await runCli(["workspace", "init", "--adopt", "--yes", "--cwd", lonely])
    expect(none.code).toBe(1)
    expect(none.err.join("\n")).toContain("没有可识别的项目")

    const repo = makeRepo("repo2")
    makeRepo("repo2", "child")
    const noYes = await runCli(["workspace", "init", "--adopt", "--cwd", repo])
    expect(noYes.code).toBe(2)
    expect(noYes.err.join("\n")).toContain("非交互环境")
    expect(existsSync(join(repo, ".toolkit-workspace.json"))).toBe(false)
  })

  it("工作区根执行 task init 自动批量并生成根路由壳", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    makeRepo("ws", "b")

    const dry = await runCli(["task", "init", "--dry-run", "--cwd", ws])
    expect(dry.code).toBe(0)
    expect(dry.out.join("\n")).toContain("根路由壳")
    expect(existsSync(join(ws, "AGENTS.md"))).toBe(false)

    const real = await runCli(["task", "init", "--cwd", ws])
    expect(real.code).toBe(0)
    expect(existsSync(join(ws, "AGENTS.md"))).toBe(true)
  })

  it("workspace init 显式 agent 写入 workspace.agent", { timeout: 30000 }, async () => {
    makeRepo("ws", "a")
    const result = await runCli(["workspace", "init", "--agent", "trae", "--yes", "--cwd", ws])
    expect(result.code).toBe(0)
    const config = JSON.parse(readFileSync(join(home, ".toolkitrc.json"), "utf8")) as { workspace: { agent: string } }
    expect(config.workspace.agent).toBe("trae")
  })
})
