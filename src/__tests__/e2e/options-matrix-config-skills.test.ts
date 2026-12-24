// 选项 × 子命令采纳矩阵（建议 ③）：逐条验证「显式传入的值要么被采纳、要么报错/告警」在总览与各子命令间口径一致
// ⚠️ cli.ts 顶层即执行主流程，无法被静态导入：每个用例重置模块注册表后动态 import ../cli 并 await 其导出的 cliReady
// 沙箱隔离：home 指向临时目录（skills 与配置），升级缓存经 mock 的 tmpdir 落沙箱，子进程派生注入 mock（不真跑进程）
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"

import { dirname, join } from "node:path"

import { JSON_ENVELOPE_VERSION } from "../../json-output"

import { PROJECT_SKILL_DIRS } from "../../skill/project-dirs"

import { createMatrixHarness, registerMatrixLifecycle } from "../support/options-matrix-fixtures"

// tmpdir 重定向到沙箱：升级缓存文件落沙箱内，用例可精确预置 / 清理
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>()
  const { matrixSandboxDir } = await import("../support/options-matrix-fixtures")
  return { ...actual, tmpdir: () => matrixSandboxDir() }
})

// 子进程派生注入：spawn 避免单测真的拉起升级检查 worker；spawnSync 避免 changelog 透传时真的调用 changesets 改仓库文件
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>()
  const { matrixChildProcessMock } = await import("../support/options-matrix-fixtures")
  return matrixChildProcessMock(actual)
})

// 交互确认直接返回 true、多选默认空选：只模拟按键结果，不开真实终端
vi.mock("@inquirer/prompts", async () => {
  const { matrixPromptsMock } = await import("../support/options-matrix-fixtures")
  return matrixPromptsMock()
})

const harness = createMatrixHarness()
const { sandbox, homeDir, missingTaskDir, cfgDir, cacheFile, childState, runCli } = harness
registerMatrixLifecycle(harness)

describe("tasks 域其余选项与互斥", () => {
  it("--view 非法：总览与 stats 均报错退出", async () => {
    const overview = await runCli(["task", "--dir", missingTaskDir, "--view", "bogus"])
    expect(overview.code).toBe(1)
    expect(overview.err.join("\n")).toContain("非法视图")
    const stats = await runCli(["task", "stats", "--dir", missingTaskDir, "--view", "bogus"])
    expect(stats.code).toBe(1)
    expect(stats.err.join("\n")).toContain("非法视图")
  })

  it("--date 与 --since 互斥：报错退出", async () => {
    const r = await runCli(["task", "--dir", missingTaskDir, "--date", "2026-01-01", "--since", "2026-01-01"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("不能与")
  })

  it("tasks export：写出文件并退出 0", async () => {
    const out = join(sandbox, "tasks-export.csv")
    const r = await runCli(["task", "export", out, "--dir", missingTaskDir])
    expect(r.code).toBe(0)
    expect(existsSync(out)).toBe(true)
  })

  it("--format 非 json：报错退出", async () => {
    const r = await runCli(["task", "--dir", missingTaskDir, "--format", "yaml"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("仅支持 json")
  })

  it("未知子命令：报错退出且不静默回落总览", async () => {
    const r = await runCli(["task", "bogus", "--dir", missingTaskDir])
    expect(r.code).toBe(1)
    expect(r.log).toHaveLength(0)
  })

  it("--strict 目录不存在报错退出；默认容错为空结果", async () => {
    const strict = await runCli(["task", "--dir", missingTaskDir, "--strict"])
    expect(strict.code).toBe(1)
    expect(strict.err.join("\n")).toContain("任务目录不存在")
    const lenient = await runCli(["task", "--dir", missingTaskDir])
    expect(lenient.code).toBe(0)
  })

  it("tasks import 非法目标：报错退出", async () => {
    const r = await runCli(["task", "import", join(sandbox, "a.csv"), "--dir", missingTaskDir, "--target", "bogus"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("非法导入目标")
  })

  it("tasks import 源文件不存在：报错退出", async () => {
    const r = await runCli(["task", "import", join(sandbox, "nope.csv"), "--dir", missingTaskDir])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("导入失败")
  })
})

describe("升级检查提示收口（成功才提示，帮助 / 失败静默）", () => {
  beforeEach(() => {
    // 打开升级检查并清掉 CI / npm script 闸门：只验证命令路径规则
    delete process.env.FX_TOOLKIT_NO_UPDATE_CHECK
    delete process.env.CI
    delete process.env.npm_lifecycle_event
    delete process.env.npm_config_registry
    mkdirSync(dirname(cacheFile), { recursive: true })
    writeFileSync(cacheFile, JSON.stringify({ latest: "99.0.0", lastCheckedAt: Date.now(), notifiedAt: {} }), "utf8")
  })

  it("成功命令提示；帮助、业务失败、解析失败均不提示", async () => {
    const ok = await runCli(["task", "--dir", missingTaskDir])
    expect(ok.code).toBe(0)
    expect(ok.log.join("\n")).toContain("99.0.0")

    const helper = await runCli(["--help"])
    expect(helper.code).toBe(0)
    expect(helper.err.join("\n")).not.toContain("99.0.0")

    const bizFail = await runCli(["task", "--dir", missingTaskDir, "--status", "bogus"])
    expect(bizFail.code).toBe(1)
    expect(bizFail.err.join("\n")).not.toContain("99.0.0")

    const parseFail = await runCli(["task", "--dir", missingTaskDir, "--view", "bogus"])
    expect(parseFail.code).toBe(1)
    expect(parseFail.err.join("\n")).not.toContain("99.0.0")
  })

  it("--version 的 stdout 保持纯净，提示只走 stderr", async () => {
    const r = await runCli(["--version"])
    expect(r.code).toBe(0)
    expect(r.out.join("")).not.toContain("99.0.0")
    expect(r.err.join("\n")).toContain("99.0.0")
  })
})

describe("config 域只读体检", () => {
  it("config status --cwd：退出码 0 且文本含「查找起点」", async () => {
    const r = await runCli(["config", "status", "--cwd", cfgDir])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("查找起点")
  })

  it("config status --format json：统一信封，data 带公共字段", async () => {
    const r = await runCli(["config", "status", "--cwd", cfgDir, "--format", "json"])
    expect(r.code).toBe(0)
    const parsed = JSON.parse(r.log.join("\n")) as {
      schemaVersion: string
      command: string
      code: number
      data: { warnings: number; levels: unknown[] }
      issues: unknown[]
    }
    expect(parsed.schemaVersion).toBe(JSON_ENVELOPE_VERSION)
    expect(parsed.command).toBe("config status")
    expect(parsed.code).toBe(200)
    expect(typeof parsed.data.warnings).toBe("number")
    expect(Array.isArray(parsed.data.levels)).toBe(true)
    // 顶层字段集合锁定：schemaVersion + 七个信封字段
    expect(Object.keys(JSON.parse(r.log.join("\n")))).toHaveLength(8)
  })

  it("--cwd 指向不存在路径：报错退出且不回落 process.cwd()", async () => {
    const r = await runCli(["config", "status", "--cwd", join(sandbox, "no-such-dir")])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("不存在或非目录")
    expect(r.log).toHaveLength(0)
  })

  it("--format 非 json：报错退出（复用 assertJsonFormat）", async () => {
    const r = await runCli(["config", "status", "--cwd", cfgDir, "--format", "yaml"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("仅支持 json")
  })

  it("裸 config：打印本域帮助并列出 status 子命令", async () => {
    const r = await runCli(["config"])
    expect(r.code).toBe(0)
    expect(r.out.join("")).toContain("status")
  })
})

describe("skills source 外部来源口径", () => {
  const stateFile = join(homeDir, ".agents", ".toolkit-skills.json")
  const configFile = join(homeDir, ".toolkitrc.json")
  const localSource = join(sandbox, "local-source")

  // 写沙箱内的状态 / 配置文件（父目录按需创建）
  function writeFixture(file: string, data: unknown): void {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(data), "utf8")
  }

  // 最小状态来源：一个目标、若干净名条目，版本按参数写入
  function sourceFixture(version: string, skillNames: string[]) {
    return {
      kind: "local",
      version,
      temporary: false,
      root: localSource,
      targets: [
        {
          id: "primary",
          dir: join(homeDir, ".agents", "skills"),
          label: "canonical",
          kind: "primary",
          entries: skillNames.map((name) => ({ name, version, mode: "link" })),
        },
      ],
    }
  }

  afterEach(() => {
    rmSync(stateFile, { force: true })
    rmSync(configFile, { force: true })
    rmSync(localSource, { recursive: true, force: true })
  })

  it("列表与 JSON 都不含内置源 toolkit", async () => {
    writeFixture(stateFile, {
      format: "fxri.toolkit.skills-state",
      schemaVersion: 1,
      updatedAt: "",
      sources: { toolkit: sourceFixture("", ["fxri-plan-task"]), play: sourceFixture("1.2.3", ["ext-alpha"]) },
    })
    const json = await runCli(["skill", "source", "--format", "json"])
    const payload = JSON.parse(json.log.join("\n")) as { data: { sources: Array<{ name: string }> } }
    expect(payload.data.sources.map((item) => item.name)).toEqual(["play"])
    const text = await runCli(["skill", "source"])
    expect(text.log.join("\n")).not.toContain("toolkit（")
  })

  it("技能清单标注失效旧名，JSON 输出保持原样", async () => {
    mkdirSync(join(localSource, "skills", "ext-alpha"), { recursive: true })
    writeFileSync(join(localSource, "skills", "ext-alpha", "SKILL.md"), "---\nname: ext-alpha\ndescription: 现用技能\n---\n", "utf8")
    writeFixture(configFile, { skillsInstall: { sources: { play: { root: localSource } } } })
    writeFixture(stateFile, {
      format: "fxri.toolkit.skills-state",
      schemaVersion: 1,
      updatedAt: "",
      sources: { play: sourceFixture("1.2.3", ["ext-alpha", "ext-gone"]) },
    })
    const text = await runCli(["skill", "source"])
    expect(text.log.join("\n")).toContain("ext-gone（已失效）")
    expect(text.log.join("\n")).toContain("ext-alpha")
    const json = await runCli(["skill", "source", "--format", "json"])
    const payload = JSON.parse(json.log.join("\n")) as { data: { sources: Array<{ skills: string[] }> } }
    expect(payload.data.sources[0]!.skills).toEqual(["ext-alpha", "ext-gone"])
  })

  it("refresh --dry-run 显示当前版本，未知版本显示未知 / null", async () => {
    writeFixture(configFile, { skillsInstall: { sources: { play: { root: join(sandbox, "play-src") } } } })
    writeFixture(stateFile, {
      format: "fxri.toolkit.skills-state",
      schemaVersion: 1,
      updatedAt: "",
      sources: { play: sourceFixture("1.2.3", ["ext-alpha"]) },
    })
    const json = await runCli(["skill", "source", "refresh", "--dry-run", "--format", "json"])
    const payload = JSON.parse(json.log.join("\n")) as { data: { sources: Array<{ status: string; version: string | null }> } }
    expect(payload.data.sources[0]).toMatchObject({ status: "planned", version: "1.2.3" })
    const text = await runCli(["skill", "source", "refresh", "--dry-run"])
    expect(text.log.join("\n")).toContain("当前版本：1.2.3")

    writeFixture(stateFile, {
      format: "fxri.toolkit.skills-state",
      schemaVersion: 1,
      updatedAt: "",
      sources: { play: sourceFixture("", ["ext-alpha"]) },
    })
    const unknown = await runCli(["skill", "source", "refresh", "--dry-run", "--format", "json"])
    const unknownPayload = JSON.parse(unknown.log.join("\n")) as { data: { sources: Array<{ version: string | null }> } }
    expect(unknownPayload.data.sources[0]!.version).toBeNull()
  })

  it("本地来源无版本时刷新结果为 refreshed + version: null", async () => {
    mkdirSync(join(localSource, "skills", "ext-alpha"), { recursive: true })
    writeFileSync(join(localSource, "skills", "ext-alpha", "SKILL.md"), "---\nname: ext-alpha\ndescription: 本地无版本技能\n---\n", "utf8")
    writeFixture(configFile, { skillsInstall: { sources: { play: { root: localSource } } } })
    writeFixture(stateFile, {
      format: "fxri.toolkit.skills-state",
      schemaVersion: 1,
      updatedAt: "",
      sources: { play: sourceFixture("", ["ext-alpha"]) },
    })
    const json = await runCli(["skill", "source", "refresh", "--format", "json"])
    const payload = JSON.parse(json.log.join("\n")) as { data: { sources: Array<{ status: string; version: string | null }> } }
    expect(payload.data.sources[0]).toMatchObject({ status: "refreshed", version: null })
  })
})

describe("rules 命令参数边界", () => {
  it("--out 也写组合缓存，裸 compose 按本次选择", async () => {
    const cache = join(homeDir, ".toolkit", "cache", "rules-selection.json")
    rmSync(cache, { force: true })
    const out = join(sandbox, "rules-remember.md")
    const exportRun = await runCli(["rule", "compose", "--preset", "minimal", "--out", out])
    expect(exportRun.code).toBe(0)
    expect(exportRun.err.join("\n")).toContain("已记住本次组合")
    expect(existsSync(cache)).toBe(true)
    // 裸 compose 按本次导出写入的 minimal（工作流 + 可裁剪偏好）输出，证明导出已改默认组合
    const bare = await runCli(["rule", "compose", "--no-anchor"])
    expect(bare.log.join("\n")).toContain("## 工作流")
    expect(bare.log.join("\n")).toContain("## 可裁剪偏好")
    expect(bare.log.join("\n")).not.toContain("## 输出要求")
    rmSync(cache, { force: true })
  })

  it("list 标注上次预设，自定义组合不残留预设", async () => {
    const cache = join(homeDir, ".toolkit", "cache", "rules-selection.json")
    rmSync(cache, { force: true })
    expect((await runCli(["rule", "compose", "--preset", "minimal"])).code).toBe(0)
    const text = await runCli(["rule", "list"])
    expect(text.log.join("\n")).toContain("当前缓存：预设 minimal（workflow → preferences）")
    const payload = JSON.parse((await runCli(["rule", "list", "--format", "json"])).log.join("\n")) as {
      data: { selection: string[]; selectionPreset: string | null }
    }
    expect(payload.data.selection).toEqual(["workflow", "preferences"])
    expect(payload.data.selectionPreset).toBe("minimal")
    // 自定义组合：不再保留预设标记
    expect((await runCli(["rule", "compose", "--module", "core"])).code).toBe(0)
    expect((await runCli(["rule", "list"])).log.join("\n")).toContain("当前缓存：自定义（core）")
    const custom = JSON.parse((await runCli(["rule", "list", "--format", "json"])).log.join("\n")) as {
      data: { selectionPreset: string | null }
    }
    expect(custom.data.selectionPreset).toBeNull()
    rmSync(cache, { force: true })
  })

  it("--copy 与 --out 互斥，不生成文件", async () => {
    const out = join(sandbox, "rules-copy.md")
    const result = await runCli(["rule", "compose", "--copy", "--out", out])
    expect(result.code).toBe(1)
    expect(result.err.join("\n")).toContain("--copy 与 --out")
    expect(existsSync(out)).toBe(false)
  })

  it("--module 为空时报错", async () => {
    const result = await runCli(["rule", "compose", "--module", "", "--no-cache"])
    expect(result.code).toBe(1)
    expect(result.err.join("\n") + result.warn.join("\n")).toContain("--module")
  })

  it("--out 自动创建父目录", async () => {
    const out = join(sandbox, "rules-out", "nested", "rules.md")
    const result = await runCli(["rule", "compose", "--preset", "minimal", "--out", out, "--no-cache"])
    expect(result.code).toBe(0)
    expect(existsSync(out)).toBe(true)
    expect(readFileSync(out, "utf8")).toContain("## 工作流")
  })
})

// 来源注销的预演与实跑同口径：未登记来源不能被预览成「将注销」
describe("skill source remove 预演校验", () => {
  it("未登记来源的 dry-run 与实跑一致：退出 1", async () => {
    const r = await runCli(["skill", "source", "remove", "fxri-not-exists", "--dry-run"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("未找到已登记来源")
  })
})

// 透传给 changesets 的子命令：退出码原样返回，被信号终止按 128 + 信号编号，不包装成 1
describe("release 透传子进程退出码", () => {
  it("子进程成功时不退出进程", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    await runCli(["release", "changeset", "status"])
    expect(exit).not.toHaveBeenCalled()
  })

  it("子进程失败时原样返回其退出码", async () => {
    childState.spawnSync = { status: 7, signal: null }
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    await runCli(["release", "changeset", "status"])
    expect(exit).toHaveBeenCalledWith(7)
  })

  it("子进程被信号终止时按 128 + 信号编号退出", async () => {
    childState.spawnSync = { status: null, signal: "SIGTERM" }
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    await runCli(["release", "changeset", "status"])
    expect(exit).toHaveBeenCalledWith(143)
  })
})

describe("workspace init 选项采纳", () => {
  it("--agent 非法、--format 非法与非 TTY 缺 --yes 均拒绝", async () => {
    const container = join(sandbox, "ws-matrix")
    // 隔离前序用例可能落在沙箱根的项目标记，避免把容器祖先误判为项目根
    rmSync(join(sandbox, ".toolkit"), { recursive: true, force: true })
    rmSync(join(sandbox, ".toolkitrc.json"), { force: true })
    rmSync(join(sandbox, ".toolkitrc.local.json"), { force: true })
    for (const dir of PROJECT_SKILL_DIRS) rmSync(join(sandbox, dir), { recursive: true, force: true })
    rmSync(container, { recursive: true, force: true })
    mkdirSync(join(container, "a", ".git"), { recursive: true })

    const badAgent = await runCli(["workspace", "init", "--agent", "bogus", "--cwd", container])
    expect(badAgent.code).toBe(1)
    expect(badAgent.err.join("\n")).toContain("不支持的 agent")

    const badFormat = await runCli(["workspace", "init", "--format", "yaml", "--cwd", container])
    expect(badFormat.code).toBe(1)
    expect(badFormat.err.join("\n")).toContain("仅支持 json")

    const noYes = await runCli(["workspace", "init", "--agent", "generic", "--cwd", container])
    expect(noYes.code).toBe(2)
    expect(noYes.err.join("\n")).toContain("非交互环境")
  })

  it("--check 只读且不要求 --yes", async () => {
    const r = await runCli(["workspace", "init", "--check", "--cwd", cfgDir])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("不适用")
  })
})
