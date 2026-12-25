// 选项 × 子命令采纳矩阵（建议 ③）：逐条验证「显式传入的值要么被采纳、要么报错/告警」在总览与各子命令间口径一致
// ⚠️ cli.ts 顶层即执行主流程，无法被静态导入：每个用例重置模块注册表后动态 import ../cli 并 await 其导出的 cliReady
// 沙箱隔离：home 指向临时目录（skills 与配置），升级缓存经 mock 的 tmpdir 落沙箱，子进程派生注入 mock（不真跑进程）
import { describe, it, expect, vi } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"

import { dirname, join } from "node:path"

import { removeArtifact } from "../../skill/source/artifact"

import { JSON_ENVELOPE_VERSION } from "../../json-output"

import { createMatrixHarness, registerMatrixLifecycle, restoreTty, setTty } from "../support/options-matrix-fixtures"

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
const { sandbox, homeDir, missingTaskDir, initTaskDir, runCli } = { ...harness, initTaskDir: join(harness.sandbox, "init-tasks") }
registerMatrixLifecycle(harness)

describe("顶层命令与外部域", () => {
  it("--version：退出码 0 且输出版本号", async () => {
    const r = await runCli(["--version"])
    expect(r.code).toBe(0)
    expect(r.out.join("")).toMatch(/\d+\.\d+\.\d+/)
  })

  it("--help：退出码 0 且输出中文帮助，尾部先给本机入口再给可选在线链接", async () => {
    const r = await runCli(["--help"])
    expect(r.code).toBe(0)
    const text = r.out.join("")
    expect(text).toContain("显示帮助")
    expect(text).toContain("本机帮助")
    expect(text).toContain("toolkit <域> --help")
    expect(text).toContain("文档站（在线，可选）")
  })

  it("--help 不加载配置：旧段告警不出现", async () => {
    const file = join(homeDir, ".toolkitrc.json")
    writeFileSync(file, JSON.stringify({ skillsInstall: { mode: "skills" } }), "utf8")
    try {
      const r = await runCli(["--help"])
      expect(r.code).toBe(0)
      expect(`${r.err.join("\n")}${r.warn.join("\n")}`).not.toContain("skillsInstall")
    } finally {
      rmSync(file, { force: true })
    }
  })

  it("未知选项：退出码 1 且中文提示", async () => {
    const r = await runCli(["--bogus"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("未知选项")
  })

  it("未知命令：退出码 1 且中文提示", async () => {
    const r = await runCli(["boguscmd"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("未知命令")
  })

  it("skills status --path：输出存在的包根目录", async () => {
    const r = await runCli(["skill", "status", "--path"])
    expect(r.code).toBe(0)
    expect(existsSync(r.log.join(""))).toBe(true)
  })

  it("skills status --path --format json：统一信封且 data 带技能清单", async () => {
    const r = await runCli(["skill", "status", "--path", "--format", "json"])
    expect(r.code).toBe(0)
    const payload = JSON.parse(r.log.join("\n")) as { schemaVersion: string; command: string; code: number; data: { skills: string[] }; issues: unknown[] }
    expect(payload.schemaVersion).toBe(JSON_ENVELOPE_VERSION)
    expect(payload.command).toBe("skill status")
    expect(payload.code).toBe(200)
    expect(payload.issues).toEqual([])
    expect(Array.isArray(payload.data.skills)).toBe(true)
  })

  it("skills status：退出码 0", async () => {
    const r = await runCli(["skill", "status"])
    expect(r.code).toBe(0)
  })

  it("skills install --dry-run：退出码 0 且标注预演", async () => {
    const r = await runCli(["skill", "install", "--dry-run"])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("[预演]")
  })

  it("skills install --no-source-refresh：开关被接受，预演不报告来源刷新失败", async () => {
    const r = await runCli(["skill", "install", "--scope", "global", "--dry-run", "--yes", "--no-source-refresh"])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("[预演]")
    expect(`${r.warn.join("\n")}${r.err.join("\n")}`).not.toContain("远程来源刷新失败")
  })

  it("skills install --no-source-refresh 与本地外部来源并用：来源照常纳入预演", async () => {
    const sourceRoot = join(sandbox, "no-refresh-source")
    mkdirSync(join(sourceRoot, "skills", "ext-no-refresh"), { recursive: true })
    writeFileSync(join(sourceRoot, "skills", "ext-no-refresh", "SKILL.md"), "---\nname: ext-no-refresh\ndescription: 本地来源\n---\n", "utf8")
    const r = await runCli([
      "skill",
      "install",
      "--scope",
      "global",
      "--dry-run",
      "--yes",
      "--skills",
      "ext-no-refresh",
      "--source",
      sourceRoot,
      "--no-source-refresh",
    ])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("ext-no-refresh")
  })

  it("skills uninstall --dry-run：退出码 0", async () => {
    const r = await runCli(["skill", "uninstall", "--dry-run"])
    expect(r.code).toBe(0)
    expect(r.log.length).toBeGreaterThan(0)
  })

  it("skills uninstall 显式名字完全未命中：告警说明未删除", async () => {
    const stateFile = join(homeDir, ".agents", ".toolkit-skills.json")
    mkdirSync(dirname(stateFile), { recursive: true })
    writeFileSync(
      stateFile,
      JSON.stringify({
        format: "fxri.toolkit.skills-state",
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        sources: {
          toolkit: {
            kind: "builtin",
            version: "0.0.0",
            temporary: false,
            root: "",
            targets: [
              {
                id: "primary",
                dir: join(homeDir, ".agents", "skills"),
                label: "canonical",
                kind: "primary",
                entries: [{ name: "fxri-plan-review", version: "0.0.0", mode: "link" }],
              },
            ],
          },
        },
      }),
      "utf8",
    )
    try {
      const r = await runCli(["skill", "uninstall", "--scope", "global", "--skills", "ghost-skill", "--dry-run"])
      expect(r.code).toBe(0)
      expect(r.warn.join("\n")).toContain("未找到可清理的产物")
      expect(r.warn.join("\n")).toContain("ghost-skill")
    } finally {
      rmSync(stateFile, { force: true })
    }
  })

  it("skills status 疑似残留直接给出可复制的清理命令", async () => {
    const canonical = join(homeDir, ".agents", "skills")
    mkdirSync(canonical, { recursive: true })
    const cacheTarget = join(homeDir, ".toolkit", "cache", "skill-sources", "deadbeef", "skills", "ghost-old")
    mkdirSync(cacheTarget, { recursive: true })
    const stale = join(canonical, "ghost-old")
    symlinkSync(cacheTarget, stale, process.platform === "win32" ? "junction" : "dir")
    rmSync(join(homeDir, ".toolkit", "cache", "skill-sources", "deadbeef"), { recursive: true, force: true })
    try {
      const r = await runCli(["skill", "status"])
      const text = r.log.join("\n")
      expect(r.warn.join("\n")).toContain("疑似残留")
      expect(text).toContain("--skills ghost-old")
      expect(text).toContain("--dry-run")
    } finally {
      removeArtifact(stale, dirname(stale))
    }
  })

  // 造一份全局状态：entries 为登记的技能名；不落实际产物，卸载时按「已不存在」处理
  function writeGlobalState(entries: string[]): string {
    const canonical = join(homeDir, ".agents", "skills")
    const stateFile = join(homeDir, ".agents", ".toolkit-skills.json")
    mkdirSync(canonical, { recursive: true })
    writeFileSync(
      stateFile,
      JSON.stringify({
        format: "fxri.toolkit.skills-state",
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        sources: {
          toolkit: {
            kind: "builtin",
            version: "0.0.0",
            temporary: false,
            root: "",
            targets: [
              {
                id: "primary",
                dir: canonical,
                label: "canonical",
                kind: "primary",
                entries: entries.map((name) => ({ name, version: "0.0.0", mode: "link" })),
              },
            ],
          },
        },
      }),
      "utf8",
    )
    return stateFile
  }

  it("skills uninstall 无参多选只卸载所选（含疑似残留）", async () => {
    const stateFile = writeGlobalState(["fxri-plan-review", "fxri-plan-task"])
    const canonical = join(homeDir, ".agents", "skills")
    const cacheTarget = join(homeDir, ".toolkit", "cache", "skill-sources", "deadbeef", "skills", "ghost-old")
    mkdirSync(cacheTarget, { recursive: true })
    const stale = join(canonical, "ghost-old")
    symlinkSync(cacheTarget, stale, process.platform === "win32" ? "junction" : "dir")
    rmSync(join(homeDir, ".toolkit", "cache", "skill-sources", "deadbeef"), { recursive: true, force: true })
    setTty(true)
    try {
      const prompts = await import("@inquirer/prompts")
      const checkbox = prompts.checkbox as unknown as { mockResolvedValueOnce: (value: string[]) => void }
      checkbox.mockResolvedValueOnce(["s:ghost-old"])
      const r = await runCli(["skill", "uninstall", "--scope", "global"])
      expect(r.code).toBe(0)
      expect(existsSync(stale)).toBe(false)
      // 未选中的已登记技能保留在状态里
      expect(existsSync(stateFile)).toBe(true)
      expect(readFileSync(stateFile, "utf8")).toContain("fxri-plan-review")
    } finally {
      restoreTty()
      removeArtifact(stale, dirname(stale))
      rmSync(stateFile, { force: true })
    }
  })

  it("skills uninstall 无参非交互直接报错给用法", async () => {
    const r = await runCli(["skill", "uninstall", "--scope", "global"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("未指定要卸载的技能")
  })

  it("skills uninstall --all 非交互未加 --yes 时报错", async () => {
    const stateFile = writeGlobalState(["fxri-plan-review"])
    try {
      const r = await runCli(["skill", "uninstall", "--scope", "global", "--all"])
      expect(r.code).toBe(1)
      expect(r.err.join("\n")).toContain("--yes")
      expect(existsSync(stateFile)).toBe(true)
    } finally {
      rmSync(stateFile, { force: true })
    }
  })

  it("skills uninstall --all --yes 全量卸载并删除状态", async () => {
    const stateFile = writeGlobalState(["fxri-plan-review"])
    try {
      const r = await runCli(["skill", "uninstall", "--scope", "global", "--all", "--yes"])
      expect(r.code).toBe(0)
      expect(existsSync(stateFile)).toBe(false)
    } finally {
      rmSync(stateFile, { force: true })
    }
  })

  it("skills uninstall 的 --skills 与 --all 互斥", async () => {
    const r = await runCli(["skill", "uninstall", "--scope", "global", "--skills", "fxri-plan-review", "--all"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("互斥")
  })

  it("skills install --all 非交互未加 --yes 时报错", async () => {
    const r = await runCli(["skill", "install", "--scope", "global", "--all"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("--yes")
  })

  it("skills install --mode 非法取值统一报「未执行安装」", async () => {
    const r = await runCli(["skill", "install", "--scope", "global", "--mode", "bogus", "--yes"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("未执行安装")
  })

  it("skills bump --all 非交互需显式 --yes", async () => {
    const r = await runCli(["skill", "bump", "--all"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("--yes")
  })

  it("skills gate 旧写法重写到 config：查询与非法取值", async () => {
    const query = await runCli(["skills", "gate", "--format", "json"])
    expect(query.code).toBe(0)
    const payload = JSON.parse(query.log.join("\n")) as { command: string; code: number; data: { key: string } }
    expect(payload.command).toBe("config get")
    expect(payload.code).toBe(200)
    expect(payload.data.key).toBe("skill.delivery.default")
    // 旧命令提示只走 stderr，stdout 保持机器可读
    expect(query.err.join("\n")).toContain("已弃用")

    const bad = await runCli(["skills", "gate", "bogus"])
    expect(bad.code).toBe(1)
    expect(bad.err.join("\n")).toContain("full / gated / off")

    // 无效占位 --all 已移除：按未知参数失败
    const removed = await runCli(["skills", "gate", "on", "--all"])
    expect(removed.code).toBe(1)
  })

  it("skills mount 非交互提示无法交互", async () => {
    const r = await runCli(["skill", "mount", "--dry-run"])
    expect(r.code).toBe(2)
    expect(r.err.join("\n")).toContain("不支持交互")
  })

  it("source notify 的 --layer 与 --scope 冲突时报错", async () => {
    const r = await runCli(["skill", "source", "notify", "play", "--frequency", "daily", "--scope", "global", "--layer", "project"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("冲突")
  })

  it("skills status 旧名残留汇总给出可复制的清理命令", async () => {
    const canonical = join(homeDir, ".agents", "skills")
    const stateFile = join(homeDir, ".agents", ".toolkit-skills.json")
    mkdirSync(canonical, { recursive: true })
    writeFileSync(
      stateFile,
      JSON.stringify({
        format: "fxri.toolkit.skills-state",
        schemaVersion: 1,
        updatedAt: new Date().toISOString(),
        sources: {
          toolkit: {
            kind: "builtin",
            version: "0.0.0",
            temporary: false,
            root: "",
            targets: [
              {
                id: "primary",
                dir: canonical,
                label: "canonical",
                kind: "primary",
                entries: [{ name: "legacy-gone", version: "0.0.0", mode: "link" }],
              },
            ],
          },
        },
      }),
      "utf8",
    )
    const cacheTarget = join(homeDir, ".toolkit", "cache", "skill-sources", "deadbeef", "skills", "legacy-gone")
    mkdirSync(cacheTarget, { recursive: true })
    const stale = join(canonical, "legacy-gone")
    symlinkSync(cacheTarget, stale, process.platform === "win32" ? "junction" : "dir")
    rmSync(join(homeDir, ".toolkit", "cache", "skill-sources", "deadbeef"), { recursive: true, force: true })
    try {
      const r = await runCli(["skill", "status"])
      const text = r.log.join("\n")
      expect(text).toContain("旧名残留")
      expect(text).toContain("--scope global --skills legacy-gone")
    } finally {
      removeArtifact(stale, dirname(stale))
      rmSync(stateFile, { force: true })
    }
  })

  // 矩阵联动只在项目面评估：独立项目目录写入矩阵策略后 chdir 运行，避免读到仓库自身配置
  describe("skills status 矩阵联动口径", () => {
    const matrixProject = join(sandbox, "matrix-project")

    function writeMatrixProject(): void {
      mkdirSync(join(matrixProject, ".tasks"), { recursive: true })
      writeFileSync(
        join(matrixProject, ".toolkitrc.json"),
        JSON.stringify({ policies: [{ id: "matrix", effect: "allow", skills: { mode: "allowlist", allow: ["fxri-plan-review"] } }] }),
        "utf8",
      )
    }

    async function inMatrixProject(run: () => Promise<void>): Promise<void> {
      const cwd = process.cwd()
      process.chdir(matrixProject)
      try {
        await run()
      } finally {
        process.chdir(cwd)
      }
    }

    it("项目面输出联动提示，全局面跳过并说明未评估", async () => {
      writeMatrixProject()
      await inMatrixProject(async () => {
        const project = await runCli(["skill", "status", "--scope", "project"])
        expect(project.code).toBe(0)
        expect(project.log.join("\n")).toContain("技能矩阵联动")
        // 矩阵限制的技能已按策略推导进入入口壳，不再提示「正文仍全量加载」
        expect(project.log.join("\n")).not.toContain("矩阵已配置，但正文仍全量加载")
        const global = await runCli(["skill", "status", "--scope", "global"])
        expect(global.code).toBe(0)
        expect(global.log.join("\n")).toContain("全局面未评估技能矩阵联动")
        expect(global.log.join("\n")).not.toContain("矩阵已配置，但正文仍全量加载")
      })
    })

    it("JSON 的 linkage 与 scope 对应：项目面为对象，全局面为 null", async () => {
      writeMatrixProject()
      await inMatrixProject(async () => {
        const project = await runCli(["skill", "status", "--scope", "project", "--format", "json"])
        const projectPayload = JSON.parse(project.log.join("\n")) as { data: { linkage: { matrixConfigured: boolean } | null } }
        expect(projectPayload.data.linkage?.matrixConfigured).toBe(true)
        const global = await runCli(["skill", "status", "--scope", "global", "--format", "json"])
        const globalPayload = JSON.parse(global.log.join("\n")) as { data: { linkage: unknown } }
        expect(globalPayload.data.linkage).toBeNull()
      })
    })
  })

  it("charter status：只读体检退出码 0", async () => {
    const r = await runCli(["charter", "status", "--path", missingTaskDir])
    expect(r.code).toBe(0)
  })

  describe("charter sync 只读兜底指针", () => {
    function makeCharterProject(name: string): string {
      const dir = join(sandbox, `charter-pointer-${name}`)
      rmSync(dir, { recursive: true, force: true })
      mkdirSync(join(dir, ".toolkit", "charter"), { recursive: true })
      writeFileSync(join(dir, ".toolkit", "charter", "index.md"), "<!-- toolkit-charter: v1.0 -->\n\n# 项目协作规范索引\n", "utf8")
      return dir
    }

    it("非交互无参数：报错给用法与可用 agent，退出码 2，不写文件", async () => {
      const dir = makeCharterProject("no-args")
      const r = await runCli(["charter", "sync", "--path", dir])
      expect(r.code).toBe(2)
      expect(r.err.join("\n")).toContain("非交互环境需要显式指定 agent")
      expect(r.err.join("\n")).toContain("claude-code")
      expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false)
    })

    it("显式 agent 写入：只写指定入口，JSON 输出稳定字段", async () => {
      const dir = makeCharterProject("write")
      const r = await runCli(["charter", "sync", "--path", dir, "--agent", "claude-code", "--yes", "--format", "json"])
      expect(r.code).toBe(0)
      const payload = JSON.parse(r.log.join("\n")) as { command: string; data: { mode: string; written: number; items: Array<{ agent: string; action: string }> } }
      expect(payload.command).toBe("charter sync")
      expect(payload.data.mode).toBe("sync")
      expect(payload.data.written).toBe(1)
      expect(payload.data.items[0]).toMatchObject({ agent: "claude-code", action: "create" })
      expect(existsSync(join(dir, "CLAUDE.md"))).toBe(true)
      expect(existsSync(join(dir, "GEMINI.md"))).toBe(false)
    })

    it("非交互写入缺 --yes：退出码 2，不写文件", async () => {
      const dir = makeCharterProject("no-yes")
      const r = await runCli(["charter", "sync", "--path", dir, "--agent", "claude-code"])
      expect(r.code).toBe(2)
      expect(r.err.join("\n")).toContain("--yes")
      expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false)
    })

    it("预演不写盘；未知 agent 报错；manual agent 提示手动读取", async () => {
      const dir = makeCharterProject("dry")
      const dry = await runCli(["charter", "sync", "--path", dir, "--agent", "claude-code", "--dry-run"])
      expect(dry.code).toBe(0)
      expect(dry.log.join("\n")).toContain("[预演]")
      expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false)

      const unknown = await runCli(["charter", "sync", "--path", dir, "--agent", "unknown", "--yes"])
      expect(unknown.code).toBe(1)
      expect(unknown.err.join("\n")).toContain("未知 agent")

      const manual = await runCli(["charter", "sync", "--path", dir, "--agent", "workbuddy", "--yes"])
      expect(manual.code).toBe(0)
      expect(manual.log.join("\n")).toContain("手动读取")
    })

    it("--check：未启用退出 0；已同步退出 0；漂移退出 1", async () => {
      const dir = makeCharterProject("check")
      const none = await runCli(["charter", "sync", "--path", dir, "--check"])
      expect(none.code).toBe(0)
      expect(none.log.join("\n")).toContain("未启用项目公约兜底指针")

      await runCli(["charter", "sync", "--path", dir, "--agent", "claude-code", "--yes"])
      const synced = await runCli(["charter", "sync", "--path", dir, "--check"])
      expect(synced.code).toBe(0)
      expect(synced.log.join("\n")).toContain("已同步")

      const file = join(dir, "CLAUDE.md")
      writeFileSync(file, readFileSync(file, "utf8").replace("项目公约读取（兜底）", "被手改"), "utf8")
      const drifted = await runCli(["charter", "sync", "--path", dir, "--check"])
      expect(drifted.code).toBe(1)
      expect(drifted.log.join("\n")).toContain("待同步")
    })

    it("TTY 交互多选默认不选，选中后确认写入", async () => {
      const dir = makeCharterProject("tty")
      setTty(true)
      try {
        const prompts = await import("@inquirer/prompts")
        const checkbox = prompts.checkbox as unknown as { mockResolvedValueOnce: (value: string[]) => void }
        checkbox.mockResolvedValueOnce(["claude-code"])
        const r = await runCli(["charter", "sync", "--path", dir])
        expect(r.code).toBe(0)
        expect(existsSync(join(dir, "CLAUDE.md"))).toBe(true)
      } finally {
        restoreTty()
      }
    })

    it("charter status 显示指针状态；JSON 带 pointer 字段", async () => {
      const dir = makeCharterProject("status")
      const before = await runCli(["charter", "status", "--path", dir])
      expect(before.code).toBe(0)
      expect(before.log.join("\n")).toContain("指针：未启用（可选）")

      await runCli(["charter", "sync", "--path", dir, "--agent", "claude-code", "--yes"])
      const after = await runCli(["charter", "status", "--path", dir])
      expect(after.code).toBe(0)
      expect(after.log.join("\n")).toContain("指针：已启用（兜底）")

      const json = await runCli(["charter", "status", "--path", dir, "--format", "json"])
      const payload = JSON.parse(json.log.join("\n")) as { data: { pointer: { enabled: boolean; drift: unknown[] } } }
      expect(payload.data.pointer.enabled).toBe(true)
      expect(payload.data.pointer.drift).toEqual([])
    })
  })

  it("旧命令 convention：命中移除提示并以非 0 退出，不执行旧逻辑", async () => {
    const r = await runCli(["convention", "status"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("toolkit charter")
  })

  it("tasks list 等价于裸 tasks 看板", async () => {
    const board = await runCli(["task", "--dir", missingTaskDir])
    const list = await runCli(["task", "list", "--dir", missingTaskDir])
    expect(list.code).toBe(0)
    expect(list.log).toEqual(board.log)
  })

  it("charter init 未传 --dir：报错并以非 0 退出码终止", async () => {
    const r = await runCli(["charter", "init"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("--dir")
  })

  it("charter format：预演不写盘 → 写盘归一 → 复跑返回 already-compact", async () => {
    const dir = join(sandbox, "fmt-charter")
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, ".toolkit", "charter"), { recursive: true })
    const file = join(dir, ".toolkit", "charter", "index.md")
    writeFileSync(file, "<!-- toolkit-charter: v1.0 -->\n\n| ID | 规则 | 当前语义 | 归属 | 单一事实源 |\n| --- | --- | --- | --- | --- |\n|  C-1  |  规则  |  语义  |  common  |  -  |\n", "utf8")

    // 预演：报告需归一但文件保持填充态
    const dry = await runCli(["charter", "format", "--path", dir, "--dry-run"])
    expect(dry.code).toBe(0)
    expect(dry.log.join("\n")).toContain("需归一")
    expect(readFileSync(file, "utf8")).toContain("|  C-1  |")

    // 写盘：填充收敛为紧凑形态
    const run = await runCli(["charter", "format", "--path", dir])
    expect(run.code).toBe(0)
    expect(readFileSync(file, "utf8")).toContain("| C-1 |")

    // 复跑幂等：--format json 报告 already-compact
    const again = await runCli(["charter", "format", "--path", dir, "--format", "json"])
    expect(again.code).toBe(0)
    const payload = JSON.parse(again.log.join("\n")) as { data: { status: string; changedFiles: number } }
    expect(payload.data.status).toBe("already-compact")
    expect(payload.data.changedFiles).toBe(0)

    rmSync(dir, { recursive: true, force: true })
  })

  it("tasks normalize --help：--fix / --check 互斥说明可见", async () => {
    const group = await runCli(["task", "--help"])
    expect(group.code).toBe(0)
    // commander 按宽度折行，去掉全部空白后比对以规避换行差异
    expect(group.out.join("").replace(/\s+/g, "")).toContain("normalize[options]")

    const r = await runCli(["task", "normalize", "--help"])
    expect(r.code).toBe(0)
    const help = r.out.join("").replace(/\s+/g, "")
    expect(help).toContain("--fix")
    expect(help).toContain("只读检查（默认行为，与--fix互斥）")
  })

  it("changelog mirror --lang 未知取值：告警回落默认语言，命令继续（F8）", async () => {
    const r = await runCli(["release", "mirror", "--check", "--lang", "bogus"])
    expect(r.code).toBe(0)
    expect(r.warn.join("\n")).toContain("未知语言")
    expect(r.warn.join("\n")).toContain("bogus")
  })

  it("task init：建出任务区骨架，且未安装全局技能时提示 toolkit skill install（N9）", async () => {
    // cwd 指到沙箱：init 以 process.cwd() 为 .gitignore 写入落点，不隔离会把忽略片段写进本仓库根
    vi.spyOn(process, "cwd").mockReturnValue(sandbox)
    const r = await runCli(["task", "init", "--dir", initTaskDir])
    expect(r.code).toBe(0)
    expect(existsSync(join(initTaskDir, "active"))).toBe(true)
    expect(existsSync(join(initTaskDir, "archive"))).toBe(true)
    const text = r.log.join("\n")
    expect(text).toContain("toolkit skill install")
    // 首次提示先给本机入口，在线链接标注可选，离线环境也能自助
    expect(text).toContain("本机一览：toolkit status")
    expect(text).toContain("（在线，可选）")
  })

  // ⚠️ 顺序约束：本例真实写入状态文件，须置于依赖「未安装」态的 init 用例之后
  it("skills install → status：健康目标折叠为「项正常」并点明「软链落点」（O7/F5）", async () => {
    const install = await runCli(["skill", "install"])
    expect(install.code).toBe(0)
    const status = await runCli(["skill", "status"])
    expect(status.code).toBe(0)
    const text = status.log.join("\n")
    expect(text).toContain("项正常")
    expect(text).toContain("软链落点")
  })
})

// release publish 优先执行项目声明的发布脚本：经 shell 调用本机包管理器，避免 Windows 下直接 spawn 裸 pnpm 失败
describe("release publish 项目声明入口", () => {
  const publishProject = join(sandbox, "publish-project")

  async function inProject<T>(run: () => Promise<T>): Promise<T> {
    const cwd = process.cwd()
    process.chdir(publishProject)
    try {
      return await run()
    } finally {
      process.chdir(cwd)
    }
  }

  it("声明 release 脚本时经 shell 执行并透传参数", async () => {
    rmSync(publishProject, { recursive: true, force: true })
    mkdirSync(publishProject, { recursive: true })
    writeFileSync(
      join(publishProject, "package.json"),
      JSON.stringify({ packageManager: "pnpm@10.34.4", scripts: { release: "pnpm build && pnpm publish" } }),
      "utf8",
    )
    const { spawnSync } = await import("node:child_process")
    const mocked = vi.mocked(spawnSync)
    mocked.mockClear()
    await inProject(async () => {
      await runCli(["release", "publish", "--dry-run"])
    })
    expect(mocked).toHaveBeenCalledWith("pnpm run release -- --dry-run", expect.objectContaining({ shell: true, stdio: "inherit" }))
  })

  it("配置声明发布命令时优先执行，非 Node 项目无需 package.json", async () => {
    rmSync(publishProject, { recursive: true, force: true })
    mkdirSync(publishProject, { recursive: true })
    writeFileSync(join(publishProject, ".toolkitrc.json"), JSON.stringify({ release: { publish: "make publish" } }), "utf8")
    const { spawnSync } = await import("node:child_process")
    const { resetToolkitConfigCache } = await import("../../config")
    const { shellQuoteArg } = await import("../../commands/release")
    const mocked = vi.mocked(spawnSync)
    mocked.mockClear()
    resetToolkitConfigCache()
    await inProject(async () => {
      await runCli(["release", "publish", "--tag", "a b"])
    })
    expect(mocked).toHaveBeenCalledWith(`make publish --tag ${shellQuoteArg("a b")}`, expect.objectContaining({ shell: true, stdio: "inherit" }))
    resetToolkitConfigCache()
  })

  it("未声明配置与脚本且无 .changeset 时以 1 退出并给声明指引", async () => {
    rmSync(publishProject, { recursive: true, force: true })
    mkdirSync(publishProject, { recursive: true })
    writeFileSync(join(publishProject, ".toolkitrc.json"), JSON.stringify({}), "utf8")
    const { resetToolkitConfigCache } = await import("../../config")
    resetToolkitConfigCache()
    const r = await inProject(async () => {
      const result = await runCli(["release", "publish"])
      return result
    })
    expect(r.code).toBe(1)
    expect([...r.log, ...r.err].join("\n")).toContain("release.publish")
    resetToolkitConfigCache()
  })

  it("已发布标签格式：缺占位符或非字符串时告警并回落默认", async () => {
    const { resolveTagFormat } = await import("../../commands/release")
    expect(resolveTagFormat(undefined)).toBe("v{version}")
    expect(resolveTagFormat("{version}")).toBe("{version}")
    expect(resolveTagFormat("release-{version}")).toBe("release-{version}")
    expect(resolveTagFormat("v1.0.0")).toBe("v{version}")
    expect(resolveTagFormat("")).toBe("v{version}")
    expect(resolveTagFormat(42)).toBe("v{version}")
  })

  it("bump 缺 .changeset 时前置报错并提示依赖 changesets", async () => {
    rmSync(publishProject, { recursive: true, force: true })
    mkdirSync(publishProject, { recursive: true })
    writeFileSync(join(publishProject, ".toolkitrc.json"), JSON.stringify({}), "utf8")
    const { resetToolkitConfigCache } = await import("../../config")
    resetToolkitConfigCache()
    const r = await inProject(async () => runCli(["release", "bump"]))
    expect(r.code).toBe(1)
    expect([...r.log, ...r.err].join("\n")).toContain(".changeset")
    resetToolkitConfigCache()
  })

  it("发版配置按项目根读取，自定义标签格式在 changeset tag 前告警", async () => {
    const { resolveReleaseConfig } = await import("../../commands/release")
    rmSync(publishProject, { recursive: true, force: true })
    mkdirSync(join(publishProject, "sub"), { recursive: true })
    writeFileSync(
      join(publishProject, ".toolkitrc.json"),
      JSON.stringify({ release: { publish: "make publish", tagFormat: "release-{version}" } }),
      "utf8",
    )
    const config = resolveReleaseConfig(publishProject)
    expect(config.release.publish).toBe("make publish")
    expect(config.release.tagFormat).toBe("release-{version}")
    const { spawnSync } = await import("node:child_process")
    vi.mocked(spawnSync).mockClear()
    const r = await inProject(async () => runCli(["release", "changeset", "tag"]))
    expect(r.warn.join("\n")).toContain("release.tagFormat")
  })

  it("未声明发布脚本时回退透传 changesets publish", async () => {
    rmSync(publishProject, { recursive: true, force: true })
    mkdirSync(join(publishProject, ".changeset"), { recursive: true })
    writeFileSync(join(publishProject, "package.json"), JSON.stringify({ name: "no-publish-script" }), "utf8")
    writeFileSync(join(publishProject, ".toolkitrc.json"), JSON.stringify({}), "utf8")
    const { resetToolkitConfigCache } = await import("../../config")
    resetToolkitConfigCache()
    const { spawnSync } = await import("node:child_process")
    const mocked = vi.mocked(spawnSync)
    mocked.mockClear()
    await inProject(async () => {
      await runCli(["release", "publish"])
    })
    const call = mocked.mock.calls.at(-1)
    expect(call?.[0]).toBe(process.execPath)
    expect(call?.[1]).toContain("publish")
    resetToolkitConfigCache()
  })

  it("声明脚本退出码与信号退出原样透传", async () => {
    rmSync(publishProject, { recursive: true, force: true })
    mkdirSync(publishProject, { recursive: true })
    writeFileSync(join(publishProject, "package.json"), JSON.stringify({ scripts: { release: "x" } }), "utf8")
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    harness.childState.spawnSync = { status: 7, signal: null }
    await inProject(async () => {
      await runCli(["release", "publish"])
    })
    expect(exit).toHaveBeenCalledWith(7)
    exit.mockClear()
    harness.childState.spawnSync = { status: null, signal: "SIGTERM" }
    await inProject(async () => {
      await runCli(["release", "publish"])
    })
    expect(exit).toHaveBeenCalledWith(143)
  })
})

describe("release check --notes 发布说明载体校验", () => {
  const notesProject = join(sandbox, "notes-project")

  async function inNotesProject<T>(run: () => Promise<T>): Promise<T> {
    const cwd = process.cwd()
    process.chdir(notesProject)
    try {
      return await run()
    } finally {
      process.chdir(cwd)
    }
  }

  function writeNotes(content: string) {
    rmSync(notesProject, { recursive: true, force: true })
    mkdirSync(join(notesProject, ".toolkit", "cache", "release"), { recursive: true })
    writeFileSync(join(notesProject, ".toolkitrc.json"), "{}", "utf8")
    writeFileSync(join(notesProject, ".toolkit", "cache", "release", "release-notes.md"), content, "utf8")
  }

  const validNotes = `本次发布：新增发布说明载体校验。\n\n### ✨ 本次亮点\n\n- 能力甲：说明\n- 能力乙：说明\n- 能力丙：说明\n`

  it("合规载体通过，不要求 CHANGELOG 存在", async () => {
    writeNotes(validNotes)
    const r = await inNotesProject(() => runCli(["release", "check", "--notes"]))
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("发布说明载体检查通过")
  })

  it("载体缺失以 1 退出并提示路径", async () => {
    writeNotes(validNotes)
    rmSync(join(notesProject, ".toolkit", "cache", "release", "release-notes.md"))
    const r = await inNotesProject(() => runCli(["release", "check", "--notes"]))
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("未找到发布说明")
  })

  it("结构违规与严格策略下的内容违规均以 1 退出", async () => {
    writeNotes(`本次发布：缺主题冒号。\n\n### ✨ 本次亮点\n\n- 无冒号主题\n`)
    const bad = await inNotesProject(() => runCli(["release", "check", "--notes"]))
    expect(bad.code).toBe(1)
    expect(bad.log.join("\n")).toContain("发布说明载体检查未通过")

    writeNotes(validNotes)
    writeFileSync(join(notesProject, ".toolkitrc.json"), JSON.stringify({ changelog: { lint: { "process-record": "error" } } }), "utf8")
    writeFileSync(
      join(notesProject, ".toolkit", "cache", "release", "release-notes.md"),
      "本次发布：含过程记录。\n\n### ✨ 本次亮点\n\n- 能力甲：调整 `fxri-plan-task` 升至 1.14.179\n- 能力乙：说明\n- 能力丙：说明\n",
      "utf8",
    )
    const strict = await inNotesProject(() => runCli(["release", "check", "--notes"]))
    expect(strict.code).toBe(1)
    expect(strict.log.join("\n")).toContain("过程性内容")
  })

  it("--all 与 --notes 互斥", async () => {
    writeNotes(validNotes)
    const r = await inNotesProject(() => runCli(["release", "check", "--all", "--notes"]))
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("--all 与 --notes 不能同时使用")
  })
})
