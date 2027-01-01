// 选项 × 子命令采纳矩阵（建议 ③）：逐条验证「显式传入的值要么被采纳、要么报错/告警」在总览与各子命令间口径一致
// ⚠️ cli.ts 顶层即执行主流程，无法被静态导入：每个用例重置模块注册表后动态 import ../cli 并 await 其导出的 cliReady
// 沙箱隔离：home 指向临时目录（skills 与配置），升级缓存经 mock 的 tmpdir 落沙箱，子进程派生注入 mock（不真跑进程）
import { describe, it, expect, vi, afterEach } from "vitest"
import { existsSync, lstatSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"

import { dirname, join } from "node:path"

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
const { sandbox, homeDir, missingTaskDir, cfgDir, originalCwd, runCli } = harness
registerMatrixLifecycle(harness)

describe("tasks 域 --status 取值采纳", () => {
  it("全部合法：采纳过滤，退出码 0 且无告警", async () => {
    const r = await runCli(["task", "--dir", missingTaskDir, "--status", "已完成,进行中"])
    expect(r.code).toBe(0)
    expect(r.err).toHaveLength(0)
    expect(r.warn.join("\n")).not.toContain("非法")
  })

  it("全部非法：报错退出且不产出结果", async () => {
    const r = await runCli(["task", "--dir", missingTaskDir, "--status", "bogus"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("全部取值非法")
    // 结果通道保持干净：报错后不再渲染总览
    expect(r.log).toHaveLength(0)
  })

  it("部分非法：告警剔除非法值后继续", async () => {
    const r = await runCli(["task", "--dir", missingTaskDir, "--status", "bogus,已完成"])
    expect(r.code).toBe(0)
    expect(r.warn.join("\n")).toContain("忽略非法状态值")
    expect(r.warn.join("\n")).toContain("bogus")
  })

  it("全部非法 + --format json：stdout 仍无结果输出", async () => {
    const r = await runCli(["task", "--dir", missingTaskDir, "--status", "bogus", "--format", "json"])
    expect(r.code).toBe(1)
    expect(r.log).toHaveLength(0)
  })

  it("stats 子命令与总览同口径：全部非法同样报错退出", async () => {
    const r = await runCli(["task", "stats", "--dir", missingTaskDir, "--status", "bogus"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("全部取值非法")
  })
})

describe("tasks check 装配位：变更集缺前缀并入软告警", () => {
  it("缺前缀条目随 warn 清单输出且不阻断；--no-warn 时不计不报（装配位被摘除即失败）", async () => {
    // 对扫描函数打桩而非写真 .changeset 探针文件：探针文件会与并行执行的 warn-threshold.test.ts 抢同一目录造成偶发失败
    // cwd 指到非仓库沙箱：本用例的 child_process 为桩，真实仓库形态会触发依赖 git 的忽略体检噪声
    vi.spyOn(process, "cwd").mockReturnValue(sandbox)
    vi.doMock("../../changelog/format", async (importOriginal) => {
      const actual = await importOriginal<typeof import("../../changelog/format")>()
      return { ...actual, findUntypedChangesetEntries: () => [{ file: ".changeset/probe.md", line: 1, count: 2 }] }
    })
    try {
      const on = await runCli(["task", "check", "--dir", missingTaskDir])
      expect(on.log.join("\n")).toContain("⚠️ 警告 1 项")
      expect(on.log.join("\n")).toContain(".changeset/probe.md:1: 变更集条目缺类型前缀（本文件 2 条）")
      expect(on.code).toBe(0)

      const off = await runCli(["task", "check", "--dir", missingTaskDir, "--no-warn"])
      expect(off.log.join("\n")).not.toContain("缺类型前缀")
      expect(off.log.join("\n")).toContain("（软告警已关闭，警告不展示）")
    } finally {
      vi.doUnmock("../../changelog/format")
    }
  })
})

describe("目标树补全与横切参数", () => {
  it("docs 默认与 docs check 等价：仓库现场退出 0", async () => {
    const bare = await runCli(["docs"])
    const explicit = await runCli(["docs", "check"])
    expect(bare.code).toBe(0)
    expect(explicit.code).toBe(0)
  })

  it("docs titles check --format json：统一信封且规则版本可读", async () => {
    const r = await runCli(["docs", "titles", "check", "--dir", join(originalCwd, "docs"), "--format", "json"])
    expect(r.code).toBe(0)
    const parsed = JSON.parse(r.log.join("\n")) as { command?: string; data?: { ruleVersion?: string; problems?: unknown[] } }
    expect(parsed.command).toBe("docs titles check")
    expect(parsed.data?.ruleVersion).toBe("1.0.2")
    expect(parsed.data?.problems).toEqual([])
  })

  it("docs titles check 在临时文档目录检出标题不一致并退出 1", async () => {
    const docsDir = join(sandbox, "titles-docs")
    mkdirSync(docsDir, { recursive: true })
    writeFileSync(join(docsDir, "a.md"), "---\ntitle: 甲页\n---\n\n# 乙页\n", "utf8")
    const r = await runCli(["docs", "titles", "check", "--dir", docsDir])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("title/h1-mismatch")
  })

  it("docs titles check 在文档目录缺失时跳过并退出 0", async () => {
    const r = await runCli(["docs", "titles", "check", "--dir", join(sandbox, "no-docs")])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("跳过")
  })

  it("docs nav init 未传 --dir 时遵循配置 docs.dir", async () => {
    const root = join(sandbox, "nav-init")
    const docsDir = join(root, "handbook")
    mkdirSync(join(docsDir, ".vitepress"), { recursive: true })
    writeFileSync(
      join(docsDir, ".vitepress", "config.mts"),
      "const config = { themeConfig: { nav: [{ text: '首页', link: '/' }], sidebar: [{ text: '开始', items: [] }] } }\nexport default config\n",
      "utf8",
    )
    writeFileSync(join(root, ".toolkitrc.json"), JSON.stringify({ docs: { dir: "handbook" } }), "utf8")
    // 配置读取以 process.cwd() 为起点：切到沙箱现场再跑，结束后还原
    const previous = process.cwd()
    process.chdir(root)
    try {
      const r = await runCli(["docs", "nav", "init"])
      expect(r.code).toBe(0)
      expect(r.log.join("\n")).toContain("handbook")
      expect(existsSync(join(docsDir, "site-nav.json"))).toBe(true)
    } finally {
      process.chdir(previous)
    }
  })

  it("skill bump --dry-run --sync-tables：预演不写盘并返回表格同步结果", async () => {
    const r = await runCli([
      "skill",
      "bump",
      "fxri-plan-task",
      "--dir",
      join(originalCwd, "skills"),
      "--dry-run",
      "--sync-tables",
      join(originalCwd, "skills/README.md"),
      join(originalCwd, "docs/guide/skills.md"),
      "--format",
      "json",
    ])
    expect(r.code, r.err.join("\n")).toBe(0)
    const parsed = JSON.parse(r.log.join("\n")) as { data?: { tables?: Array<{ file?: string; updated?: string[] }> } }
    expect(parsed.data?.tables?.length).toBe(2)
    expect(parsed.data?.tables?.every((table) => Array.isArray(table.updated))).toBe(true)
  })

  it("skill bump --all 后的首个位置参数按递增类型解析", async () => {
    const r = await runCli([
      "skill",
      "bump",
      "--all",
      "patch",
      "--dir",
      join(originalCwd, "skills"),
      "--dry-run",
      "--no-sync-tables",
      "--format",
      "json",
    ])
    expect(r.code, r.err.join("\n")).toBe(0)
    const parsed = JSON.parse(r.log.join("\n")) as { data?: { skills?: unknown[] } }
    expect(parsed.data?.skills?.length).toBeGreaterThan(0)
  })

  it("全局 --cwd：以指定目录为查找起点", async () => {
    const r = await runCli(["--cwd", cfgDir, "config", "status"])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("查找起点")
  })

  it("非法 --cwd 报错退出且不回落", async () => {
    const r = await runCli(["--cwd", join(sandbox, "no-such-cwd"), "config", "status"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("不存在或非目录")
  })
})

describe("skills 选择集失效告警（CLI 口径）", () => {
  const configFile = join(homeDir, ".toolkitrc.json")
  const sourceRoot = join(sandbox, "expired-source")

  // 写全局层配置：本块独立于其它 describe 的夹具
  function writeConfig(data: unknown): void {
    mkdirSync(dirname(configFile), { recursive: true })
    writeFileSync(configFile, `${JSON.stringify(data, null, 2)}\n`, "utf8")
  }

  // 最小外部来源：清单声明一个现用技能，用来对照「旧名全失效」的自愈结果
  function writeSource(): void {
    mkdirSync(join(sourceRoot, "skills", "fresh"), { recursive: true })
    writeFileSync(
      join(sourceRoot, "skills", "fresh", "SKILL.md"),
      '---\nname: fresh\ndescription: 失效告警用例\nmetadata:\n  version: "1.0.0"\n---\n\n# fresh\n',
      "utf8",
    )
    writeFileSync(join(sourceRoot, "skills.json"), `${JSON.stringify({ formatVersion: 1, name: "expired", skills: ["skills/fresh"] }, null, 2)}\n`, "utf8")
  }

  it("整份名单失效时 install 向 stderr 告警且退出码 0，status 只读不重复告警", async () => {
    rmSync(configFile, { force: true })
    rmSync(sourceRoot, { recursive: true, force: true })
    writeSource()
    writeConfig({
      skillsInstall: { sources: { expired: { root: sourceRoot } }, selection: { expired: ["old-a", "old-b"] } },
    })
    const install = await runCli(["skill", "install", "--yes"])
    expect(install.code).toBe(0)
    const warned = install.warn.join("\n")
    expect(warned).toContain("已失效")
    expect(warned).toContain("按默认口径重算")
    expect(warned).toContain("old-a")
    expect(warned).toContain("fresh")

    const status = await runCli(["skill", "status"])
    expect(status.code).toBe(0)
    expect(status.warn.join("\n")).not.toContain("已失效")
  })
})

describe("skills 安装预演标记", () => {
  const configFile = join(homeDir, ".toolkitrc.json")
  const sourceRoot = join(sandbox, "rename-source")

  it("预演的迁移行带 [预演] 前缀，实跑不带", async () => {
    rmSync(configFile, { force: true })
    rmSync(sourceRoot, { recursive: true, force: true })
    mkdirSync(join(sourceRoot, "skills", "new-name"), { recursive: true })
    writeFileSync(
      join(sourceRoot, "skills", "new-name", "SKILL.md"),
      '---\nname: new-name\ndescription: 改名迁移用例\nmetadata:\n  version: "1.0.0"\n---\n\n# new-name\n',
      "utf8",
    )
    writeFileSync(
      join(sourceRoot, "skills.json"),
      JSON.stringify({ formatVersion: 1, name: "rename", skills: [{ path: "skills/new-name", previousNames: ["old-name"] }] }),
      "utf8",
    )
    mkdirSync(dirname(configFile), { recursive: true })
    writeFileSync(configFile, JSON.stringify({ skillsInstall: { sources: { rename: { root: sourceRoot } } } }), "utf8")
    // 旧名悬空链接：预演应报告迁移计划但不删除
    const target = join(homeDir, ".agents", "skills")
    const gone = join(sandbox, "gone-src", "skills", "old-name")
    mkdirSync(target, { recursive: true })
    mkdirSync(gone, { recursive: true })
    symlinkSync(gone, join(target, "old-name"), process.platform === "win32" ? "junction" : "dir")
    rmSync(join(sandbox, "gone-src"), { recursive: true, force: true })

    const preview = await runCli(["skill", "install", "--yes", "--dry-run", "--skills", "new-name"])
    expect(preview.code).toBe(0)
    expect(preview.log.join("\n")).toContain("[预演] 已改名迁移：old-name → new-name")
    // 悬空链接：existsSync 为假，用 lstat 判存在
    expect(lstatSync(join(target, "old-name")).isSymbolicLink()).toBe(true)

    const real = await runCli(["skill", "install", "--yes", "--skills", "new-name"])
    expect(real.code).toBe(0)
    const out = real.log.join("\n")
    expect(out).toContain("已改名迁移：old-name → new-name")
    expect(out).not.toContain("[预演] 已改名迁移")
  })
})

// TTY 写确认：交互环境答完提示即写入，只有非交互环境才要求 --yes
describe("task 写确认的 TTY 判定", () => {
  it("TTY 下 task add 给齐参数无需 --yes", async () => {
    const dir = join(sandbox, "tty-task-a")
    setTty(true)
    try {
      const r = await runCli(["task", "add", "--dir", dir, "--title", "TTY 写入", "--owner", "冒烟", "--scope", "cli", "--plan-hash", "20261202-abcdef123456"])
      expect(r.code).toBe(0)
      expect(r.err.join("\n")).not.toContain("--yes")
      expect(existsSync(dir)).toBe(true)
    } finally {
      restoreTty()
    }
  })

  it("TTY 下 task update 无需 --yes", async () => {
    const dir = join(sandbox, "tty-task-b")
    setTty(true)
    try {
      const added = await runCli(["task", "add", "--dir", dir, "--title", "TTY 更新", "--owner", "冒烟", "--scope", "cli", "--plan-hash", "20261202-abcdef123456"])
      expect(added.code).toBe(0)
      const month = readdirSync(join(dir, "active"))[0]!
      const file = readdirSync(join(dir, "active", month)).find((name) => name.endsWith(".md"))!
      // 转进行中受写实门禁约束：先补齐四节，再验证 TTY 下的 update
      writeFileSync(
        join(dir, "active", month, file),
        [
          "---",
          "owner: 冒烟",
          "status: 待办",
          "created: 20261202",
          "updated: 20261202",
          "completed: ''",
          "depends_on: []",
          "scope: cli",
          "---",
          "",
          "# TTY 更新",
          "",
          "> 计划：20261202-abcdef123456",
          "",
          "## 背景",
          "",
          "背景",
          "",
          "## 实施方案",
          "",
          "1. 步骤",
          "",
          "## 影响范围",
          "",
          "- 文件：a",
          "",
          "## 验证方式",
          "",
          "- 无",
          "",
          "## 回滚",
          "",
          "单提交回退",
          "",
        ].join("\n"),
      )
      const r = await runCli(["task", "update", file.replace(/\.md$/, ""), "--dir", dir, "--status", "进行中", "--plan-hash", "20261202-abcdef123456", "--user-message", "执行", "--intent", "执行"])
      expect(r.code).toBe(0)
      expect(r.err.join("\n")).not.toContain("--yes")
      expect(r.log.join("\n")).not.toContain("重新打印")
      expect(r.log.join("\n")).toContain("计划表已确认展示")
    } finally {
      restoreTty()
    }
  })

  it("非 TTY 下仍要求 --yes", async () => {
    const dir = join(sandbox, "tty-task-c")
    const r = await runCli(["task", "add", "--dir", dir, "--title", "非 TTY 写入", "--plan-hash", "20261202-abcdef123456"])
    expect(r.code).toBe(2)
    expect(r.err.join("\n")).toContain("--yes")
  })

  it("非 TTY 下缺少 --plan-hash 被拒绝", async () => {
    const dir = join(sandbox, "tty-task-d")
    const r = await runCli(["task", "add", "--dir", dir, "--title", "无计划", "--yes"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("toolkit task plan")
  })
})

// upgrade 批量口径：--all 选择、--yes 确认；非 TTY 全量必须两者同时给出
describe("upgrade 批量参数", () => {
  // 每个用例独立工程：旧段名保证至少有一个可自动迁移项
  function makeUpgradeProject(name: string): string {
    const dir = join(sandbox, `upgrade-${name}`)
    mkdirSync(join(dir, ".tasks"), { recursive: true })
    writeFileSync(join(dir, ".toolkitrc.json"), JSON.stringify({ skillsInstall: { gate: { include: ["*"] } } }), "utf8")
    return dir
  }

  afterEach(() => {
    restoreTty()
  })

  it("非 TTY 只给 --yes 时报错退出 2，并提示补 --all", async () => {
    const dir = makeUpgradeProject("yes-only")
    const r = await runCli(["upgrade", "--cwd", dir, "--layers", "project", "--yes"])
    expect(r.code).toBe(2)
    expect(r.err.join("\n")).toContain("--all --yes")
  })

  it("非 TTY --all --yes 执行迁移", async () => {
    const dir = makeUpgradeProject("all-yes")
    const r = await runCli(["upgrade", "--cwd", dir, "--layers", "project", "--all", "--yes"])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("已迁移")
  })

  it("--all 与 --only 互斥", async () => {
    const dir = makeUpgradeProject("conflict")
    const r = await runCli(["upgrade", "--cwd", dir, "--layers", "project", "--all", "--only", "config:project"])
    expect(r.code).toBe(1)
    expect(r.err.join("\n")).toContain("不能同时使用")
  })

  it("TTY 裸命令多选默认不全选，空选择即取消", async () => {
    const dir = makeUpgradeProject("bare")
    setTty(true)
    const r = await runCli(["upgrade", "--cwd", dir, "--layers", "project"])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("未选择任何迁移项，已取消")
  })

  it("TTY --all 确认后全量执行", async () => {
    const dir = makeUpgradeProject("all-confirm")
    setTty(true)
    const r = await runCli(["upgrade", "--cwd", dir, "--layers", "project", "--all"])
    expect(r.code).toBe(0)
    expect(r.log.join("\n")).toContain("已迁移")
  })

  it("TTY --yes 缺 --all 时告警忽略，仍走多选", async () => {
    const dir = makeUpgradeProject("yes-ignored")
    setTty(true)
    const r = await runCli(["upgrade", "--cwd", dir, "--layers", "project", "--yes"])
    expect(r.warn.join("\n")).toContain("--yes 仅配合")
    expect(r.log.join("\n")).toContain("未选择任何迁移项，已取消")
  })
})
