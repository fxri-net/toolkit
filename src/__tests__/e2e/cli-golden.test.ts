// CLI 行为基线：以快照锁定重构前的输出，供后续结构化重构逐任务比对
// ⚠️ cli.ts 顶层即执行主流程，无法静态导入：每个用例重置模块注册表后动态 import 并 await cliReady
// 归一化只允许「沙箱 / home / 仓库根路径」「当天日期」「路径分隔符」三类易变值，其余逐字比对
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"

// 沙箱路径用 vi.hoisted 构造（mock 工厂早于模块顶层求值执行）
// ⚠️ 分隔符必须与平台一致：join() 产出的路径只在同种分隔符下才能被归一化命中
const sandbox = vi.hoisted(() => {
  const base = (process.env.TEMP || process.env.TMP || "/tmp").replace(/[\\/]+$/, "")
  const sep = base.includes("\\") ? "\\" : "/"
  return `${base}${sep}fxts-tk-golden-sandbox-${process.pid.toString(36)}`
})

// 临时目录重定向到沙箱：升级缓存等落沙箱内
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>()
  return { ...actual, tmpdir: () => sandbox }
})

// 子进程派生注入：不真拉起升级检查 worker，也不真调用 changesets
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>()
  return { ...actual, spawn: vi.fn(), spawnSync: vi.fn(() => ({ status: 0 })) }
})

// 交互确认直接返回 true、多选默认空选：不开真实终端
vi.mock("@inquirer/prompts", () => ({ confirm: vi.fn(async () => true), checkbox: vi.fn(async () => [] as string[]) }))

// 仓库根：归一化时把绝对路径折叠为占位符
const repoRoot = process.cwd()
// toolkit 自身版本：发版后输出里的版本号会变，快照只锁结构不锁版本
const toolkitVersion = (JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as { version: string }).version
// 时区固定为 UTC：本地日期 / 周期统计的输出不随运行机器时区漂移（结束后还原）
const originalTz = process.env.TZ
process.env.TZ = "UTC"
// 沙箱内三个固定目录：home 隔离配置与状态、workspace 承载读类夹具、initDir 承载写类产物
const homeDir = join(sandbox, "home")
const workspace = join(sandbox, "workspace")
const initDir = join(sandbox, "init-target")

// 冻结系统时间：命令输出里的「今天」与周期计算固定到同一时刻，快照不随运行日漂移
const FROZEN_NOW = new Date("2026-11-12T04:00:00Z")

// 真实 home：即便个别路径绕过注入，也不把本机目录写进快照
const realHomes = [process.env.USERPROFILE, process.env.HOME, process.env.HOMEPATH]
  .filter((value): value is string => Boolean(value))
  .map((value) => value.replace(/[\\/]+$/, ""))

// 输出归一化：路径折叠 + 版本折叠 + 行尾与分隔符统一
function normalize(text: string): string {
  let out = text.replace(/\r\n/g, "\n")
  const base: Array<[string, string]> = [
    [sandbox, "<SANDBOX>"],
    [repoRoot, "<REPO>"],
    ...realHomes.map((home): [string, string] => [home, "<HOME>"]),
  ]
  // macOS 的 /tmp、/var 是符号链接，真实路径带 /private 前缀：两种形态都要折叠
  const replacements = [...base.flatMap(([from, to]): Array<[string, string]> => [[`/private${from}`, to], [from, to]])]
  for (const [from, to] of replacements) {
    // JSON 输出会把反斜杠转义为双反斜杠，三种形态都要折叠，否则分隔符归一后会出现 <SANDBOX> 未命中的 // 片段
    out = out.split(from).join(to)
    out = out.split(from.replace(/\\/g, "/")).join(to)
    out = out.split(from.replace(/\\/g, "\\\\")).join(to)
  }
  // 仅折叠 toolkit 自身版本，技能版本号原样保留，保持对技能版本变化的检出
  out = out.split(toolkitVersion).join("<VERSION>")
  // 反斜杠统一后再折叠重复斜杠：Windows 的 JSON 转义会留下 //，POSIX 只有单斜杠；保留 :// 以不影响 URL
  return out.replace(/\\/g, "/").replace(/([^:])\/{2,}/g, "$1/")
}

// 单次 CLI 运行的观测结果
interface CliRun {
  code: number
  stdout: string
  stderr: string
}

const originalArgv = process.argv
const originalCwd = process.cwd()

// 跑一次 CLI：重置模块注册表 → 注入 home / argv / cwd → 动态 import cli 并 await 主流程 → 收集输出
async function runCli(args: string[], cwd = workspace): Promise<CliRun> {
  vi.resetModules()
  // 与 cli 内部共享同一模块实例：resetModules 后先导入 config，cli 的 import 会复用该实例
  const config = await import("../../config")
  config.setHomeDirForTest(homeDir)
  config.resetToolkitConfigCache()
  const stdout: string[] = []
  const stderr: string[] = []
  // stdout / stderr 分别按调用顺序累积：console.* 与直接 write 的先后关系得以保留
  vi.spyOn(console, "log").mockImplementation((...items: unknown[]) => {
    stdout.push(items.join(" "))
  })
  vi.spyOn(console, "warn").mockImplementation((...items: unknown[]) => {
    stderr.push(items.join(" "))
  })
  vi.spyOn(console, "error").mockImplementation((...items: unknown[]) => {
    stderr.push(items.join(" "))
  })
  // commander 的帮助 / 版本输出走 process 写入，不经 console
  vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
    stdout.push(typeof chunk === "string" ? chunk : String(chunk))
    return true
  }) as unknown as typeof process.stdout.write)
  vi.spyOn(process.stderr, "write").mockImplementation(((chunk: unknown) => {
    stderr.push(typeof chunk === "string" ? chunk : String(chunk))
    return true
  }) as unknown as typeof process.stderr.write)
  process.argv = ["node", "toolkit", ...args]
  process.exitCode = 0
  process.chdir(cwd)
  try {
    const cli = await import("../../cli")
    await cli.cliReady
  } finally {
    process.chdir(originalCwd)
  }
  return { code: Number(process.exitCode ?? 0), stdout: normalize(stdout.join("\n")), stderr: normalize(stderr.join("\n")) }
}

// 渲染单次运行结果：退出码与两个通道一起纳入快照，避免只锁文案漏掉退出码变化
// 版本号属易变事实：快照前统一归一，避免技能递增产生快照噪音（版本一致性由 check-consistency 守）
function stabilizeVersions(text: string): string {
  return text.replace(/@\d+\.\d+\.\d+/g, "@<version>").replace(/\b([a-z][a-z0-9-]*) \d+\.\d+\.\d+\b/g, "$1 <version>")
}

function render(run: CliRun): string {
  return stabilizeVersions([`退出码：${run.code}`, "--- stdout ---", run.stdout, "--- stderr ---", run.stderr].join("\n"))
}

// 递归渲染目录产物：文件相对路径 + 归一化后的全文
function renderTree(root: string): string {
  const lines: string[] = []
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      lines.push(`### ${relative(root, full).replace(/\\/g, "/")}`, stabilizeVersions(normalize(readFileSync(full, "utf8"))), "")
    }
  }
  walk(root)
  return lines.join("\n")
}

// 写夹具文件：自动建父目录
function putFile(root: string, rel: string, content: string): void {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}

// 环境变量快照：清掉可能影响输出的外部变量（包管理器会把 npm_config_* 注入子进程），结束后还原
const environmentBackup = new Map<string, string | undefined>()
const ENV_TO_CLEAR = /^(CLAUDE|CODEX|COPILOT|CURSOR|DSH|TRAE|TOOLKIT|FX_|AGENTS|npm_|NPM_)/i

// 夹具任务文件：进行中
const ACTIVE_TASK = `---
owner: 唐启云
status: 进行中
created: 20261110
updated: 20261111
completed: ''
depends_on: []
scope: toolkit
---

# 基线示例进行中任务

> 计划位置：第 1 个（共 2 个）；前置：无；后继：无
> 计划：golden-plan

## 背景

基线夹具。

## 实施方案

1. 示例步骤。

## 影响范围

- 规范面：能力自身 已覆盖；文档 无触达；技能 无触达；变更集 不建（夹具示例）；规则锚点 无触达；概念 无触达；载体 无触达。

## 验证方式

- 无。
`

// 夹具任务文件：已完成（带完成时间）
const DONE_TASK = `---
owner: 唐启云
status: 已完成
created: 20261109
updated: 20261111
completed: '2026-11-11 10:00:00'
depends_on: []
scope: toolkit
---

# 基线示例已完成任务

> 计划位置：第 2 个（共 2 个）；前置：基线示例进行中任务；后继：无
> 计划：golden-plan

## 背景

基线夹具。

## 实施方案

1. 示例步骤。

## 影响范围

- 规范面：能力自身 已覆盖；文档 无触达；技能 无触达；变更集 不建（夹具示例）；规则锚点 无触达；概念 无触达；载体 无触达。

## 验证方式

- 无。
`

// 夹具归档文件：一个合法任务块
const ARCHIVE_FILE = `# 20261030 归档

## 20261030-唐启云-基线示例归档任务

> 负责人：唐启云　状态：已完成　范围：toolkit　完成时间：2026-10-30 09:00:00

## 背景

基线夹具。
`

beforeAll(() => {
  // 记录并清空可能干扰输出的外部变量
  for (const key of Object.keys(process.env)) {
    if (!ENV_TO_CLEAR.test(key)) continue
    environmentBackup.set(key, process.env[key])
    delete process.env[key]
  }
  rmSync(sandbox, { recursive: true, force: true })
  mkdirSync(homeDir, { recursive: true })
  mkdirSync(workspace, { recursive: true })
  // workspace 夹具：包描述、配置、任务区、归档、变更集
  putFile(workspace, "package.json", `${JSON.stringify({ name: "golden-workspace", private: true }, null, 2)}\n`)
  putFile(workspace, ".toolkitrc.json", `${JSON.stringify({ task: { dir: ".tasks" } }, null, 2)}\n`)
  putFile(workspace, ".tasks/active/202611/20261110-唐启云-基线示例进行中任务.md", ACTIVE_TASK)
  putFile(workspace, ".tasks/active/202611/20261111-唐启云-基线示例已完成任务.md", DONE_TASK)
  putFile(workspace, ".tasks/archive/202610/20261030.md", ARCHIVE_FILE)
  // 干净任务区：tasks check 全部通过时的单行结论与「未发现问题」只出现一次
  putFile(join(sandbox, "clean-tasks"), ".tasks/active/202611/20261110-唐启云-基线示例进行中任务.md", ACTIVE_TASK)
  putFile(workspace, ".changeset/golden-change.md", '---\n"@fxri/toolkit": patch\n---\n\n- 优化：基线夹具示例条目\n')
  // CHANGELOG 夹具：让 changelog mirror --check 走「不一致」比对分支，避免 ENOENT 文案在 Windows / POSIX 写法不同
  putFile(workspace, "CHANGELOG.md", "# 方弦工具集\n\n## 1.0.0\n\n> 2026-11-12 发布\n\n### ✨ 新增功能\n\n- 示例条目\n")
  putFile(workspace, "docs/changelog.md", "# 更新日志\n")
})

beforeEach(() => {
  // 只伪造 Date：不动定时器，避免影响异步流程
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(FROZEN_NOW)
  // CI 标记跳过技能链接自愈；升级检查关闭，避免网络与随机提示
  process.env.CI = "1"
  process.env.FX_TOOLKIT_NO_UPDATE_CHECK = "1"
})

afterEach(() => {
  delete process.env.CI
  delete process.env.FX_TOOLKIT_NO_UPDATE_CHECK
  process.argv = originalArgv
  process.exitCode = 0
  vi.restoreAllMocks()
  vi.useRealTimers()
})

afterAll(() => {
  process.chdir(originalCwd)
  rmSync(sandbox, { recursive: true, force: true })
  if (originalTz === undefined) delete process.env.TZ
  else process.env.TZ = originalTz
  for (const [key, value] of environmentBackup) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

describe("帮助与版本口径", () => {
  const cases: Array<[string, string[]]> = [
    ["根帮助", ["--help"]],
    ["无参默认帮助", []],
    ["版本号", ["--version"]],
    ["help 子命令", ["help"]],
    ["help tasks", ["help", "tasks"]],
    ["tasks 帮助", ["task", "--help"]],
    ["skills 帮助", ["skill", "--help"]],
    ["skills install 帮助", ["skill", "install", "--help"]],
    ["skills bump 帮助", ["skill", "bump", "--help"]],
    ["changelog 帮助", ["release", "--help"]],
    ["changelog bump 帮助", ["release", "bump", "--help"]],
    ["conventions 帮助", ["convention", "--help"]],
    ["conventions format 帮助", ["convention", "format", "--help"]],
    ["config 帮助", ["config", "--help"]],
    ["rules 帮助", ["rule", "--help"]],
    ["rules compose 帮助", ["rule", "compose", "--help"]],
    ["usage 帮助", ["usage", "--help"]],
    ["usage show stats 帮助", ["usage", "show", "stats", "--help"]],
    ["docs 帮助", ["docs", "--help"]],
    ["docs theme 帮助", ["docs", "theme", "--help"]],
    ["docs nav 帮助", ["docs", "nav", "--help"]],
    ["setup 帮助", ["setup", "--help"]],
  ]
  for (const [name, args] of cases) {
    it(name, async () => {
      expect(render(await runCli(args))).toMatchSnapshot()
    })
  }
})

describe("各域行为与错误路径", () => {
  const cases: Array<[string, string[]]> = [
    ["tasks 总览", ["task"]],
    ["tasks 总览 JSON", ["task", "--format", "json"]],
    ["skills 裸命令", ["skill"]],
    ["rules 裸命令", ["rule"]],
    ["config 裸命令", ["config"]],
    ["conventions 裸命令", ["convention"]],
    ["docs 裸命令", ["docs"]],
    ["changelog 裸命令", ["release"]],
    ["tasks 状态过滤全部非法", ["task", "--status", "bogus"]],
    ["tasks 状态过滤部分非法", ["task", "--status", "bogus,已完成"]],
    ["tasks 未知选项", ["task", "--bogus"]],
    ["tasks check", ["task", "check"]],
    ["tasks check 全部通过", ["task", "check", "--dir", join(sandbox, "clean-tasks")]],
    ["tasks normalize", ["task", "normalize"]],
    ["tasks stats", ["task", "stats"]],
    ["tasks 导出到标准输出", ["task", "export"]],
    ["changelog audit", ["release", "audit"]],
    ["changelog mirror 校验", ["release", "mirror", "--check"]],
    ["conventions status", ["convention", "status"]],
    ["conventions status JSON", ["convention", "status", "--format", "json"]],
    ["conventions format 预演", ["convention", "format", "--dry-run"]],
    ["conventions upgrade 预演", ["convention", "upgrade", "--dry-run"]],
    ["config status", ["config", "status"]],
    ["config status JSON", ["config", "status", "--format", "json"]],
    ["rules list", ["rule", "list"]],
    ["rules list JSON", ["rule", "list", "--format", "json"]],
    ["rules compose 单模块", ["rule", "compose", "--module", "common", "--no-cache"]],
    ["rules compose 未知预设", ["rule", "compose", "--preset", "bogus", "--no-cache"]],
    ["rules reset", ["rule", "reset"]],
    ["rules list 非法格式", ["rule", "list", "--format", "xml"]],
    ["scope status 非法格式", ["scope", "status", "--format", "xml"]],
    ["scope 裸命令", ["scope"]],
    ["scope --interactive 非交互", ["scope", "--interactive"]],
    ["scope status --lists", ["scope", "status", "--lists"]],
    ["scope status --policies", ["scope", "status", "--policies"]],
    ["scope status --policies JSON", ["scope", "status", "--policies", "--format", "json"]],
    ["scope allow 缺参数", ["scope", "allow"]],
    ["scope allow 名单预演", ["scope", "allow", "work", "--dry-run", "--no-link"]],
    ["scope deny 名单预演", ["scope", "deny", "work", "--dry-run"]],
    ["scope allow 策略预演", ["scope", "allow", "work", "--skill", "fxri-plan-task", "--id", "golden-allow", "--dry-run", "--no-link"]],
    ["scope deny 策略预演", ["scope", "deny", "work", "--skill", "fxri-plan-task", "--id", "golden-deny", "--dry-run"]],
    ["scope deny 策略缺确认", ["scope", "deny", "--markers", "package.json", "--id", "golden-deny-all", "--dry-run"]],
    ["scope remove 缺参数", ["scope", "remove"]],
    ["scope remove 互转预演", ["scope", "remove", "work", "--from", "include", "--to", "exclude", "--dry-run"]],
    ["scope remove 非法 from", ["scope", "remove", "work", "--from", "bad"]],
    ["scope reset 预演", ["scope", "reset", "--dry-run"]],
    ["scope reset 非法 what", ["scope", "reset", "--what", "bad"]],
    ["scope profile 列表", ["scope", "profile"]],
    ["scope default 查看", ["scope", "default"]],
    ["skills status", ["skill", "status", "--scope", "global"]],
    ["skills status --path", ["skill", "status", "--path"]],
    ["docs theme 校验", ["docs", "theme", "check"]],
    ["capability 简报", ["capability", "--brief"]],
    ["usage show", ["usage", "show"]],
    ["usage show stats", ["usage", "show", "stats"]],
    ["usage data doctor", ["usage", "data", "doctor"]],
    ["usage rule", ["usage", "rule"]],
    ["config list", ["config", "list"]],
    ["config list 按层过滤", ["config", "list", "--layer", "project"]],
    ["config list 未知起点", ["config", "list", "--cwd", "no-such-dir"]],
    ["config list JSON", ["config", "list", "--format", "json"]],
    ["config get", ["config", "get", "task.dir"]],
    ["config get explain", ["config", "get", "task.dir", "--explain"]],
    ["config get 未知键", ["config", "get", "task.dri"]],
    ["config get 敏感键 JSON", ["config", "get", "usage.upload.endpoint", "--format", "json"]],
    ["config set 预演", ["config", "set", "task.checkWarnings", "false", "--dry-run"]],
    ["config set 非交互缺 yes", ["config", "set", "task.checkWarnings", "false"]],
    ["config set 不可写层", ["config", "set", "usage.enabled", "true", "--layer", "project"]],
    ["config set 非法取值", ["config", "set", "task.checkWarnings", "maybe", "--yes"]],
    ["config unset 预演", ["config", "unset", "task.dir", "--dry-run"]],
    ["usage data 导出空数据", ["usage", "data", "export"]],
    ["usage 补录预演", ["usage", "log", "--skill", "fxri-plan-task", "--session", "golden", "--dry-run"]],
    ["usage data 去重", ["usage", "data", "dedupe"]],
    ["usage data 清理预演", ["usage", "data", "purge", "--dry-run"]],
    ["usage data 重建索引", ["usage", "data", "rebuild"]],
    ["tasks 导出 JSON", ["task", "export", "out/tasks.json", "--format", "json"]],
    ["usage config 通道", ["usage", "config", "channel"]],
    ["usage config 来源", ["usage", "config", "origins"]],
    ["usage config 来源 JSON", ["usage", "config", "origins", "--format", "json"]],
    ["usage config 范围", ["usage", "config", "scope"]],
    ["usage config 字段", ["usage", "config", "capture"]],
    ["usage config 存储", ["usage", "config", "storage"]],
    ["usage 开启（config set）", ["config", "set", "usage.enabled", "true", "--yes"]],
    ["usage 开启 JSON（config set）", ["config", "set", "usage.enabled", "true", "--yes", "--format", "json"]],
    ["usage 关闭（config set）", ["config", "set", "usage.enabled", "false", "--yes"]],
    ["usage 裸命令", ["usage"]],
    ["usage setup 非交互", ["usage", "setup"]],
    ["usage setup --interactive 非交互", ["usage", "setup", "--interactive"]],
    ["usage setup hooks 卸载非交互", ["usage", "setup", "hooks", "remove", "--agent", "trae"]],
    ["rules compose 预设", ["rule", "compose", "--preset", "recommended", "--no-cache"]],
    ["tasks stats JSON", ["task", "stats", "--format", "json"]],
    ["tasks normalize 修复", ["task", "normalize", "--fix"]],
    ["config status 非法格式", ["config", "status", "--format", "xml"]],
    ["conventions format", ["convention", "format"]],
    ["conventions upgrade", ["convention", "upgrade"]],
    ["docs theme 写入", ["docs", "theme", "write"]],
    ["skills install 预演", ["skill", "install", "--scope", "global", "--dry-run", "--yes", "--all"]],
    ["skills 来源列表", ["skill", "source"]],
    ["skills 项目面状态", ["skill", "status", "--scope", "project"]],
    ["skills 项目面预演", ["skill", "install", "--scope", "project", "--dry-run", "--yes", "--all"]],
    ["skills 全局卸载预演", ["skill", "uninstall", "--scope", "global", "--dry-run", "--yes"]],
    ["docs 导航校验", ["docs", "nav", "check"]],
    ["docs 产物校验", ["docs", "dist", "check"]],
    ["changelog bump", ["release", "bump"]],
    ["changelog changelog", ["release", "changelog"]],
  ]
  for (const [name, args] of cases) {
    it(name, async () => {
      expect(render(await runCli(args))).toMatchSnapshot()
    })
  }
})

describe("写盘产物", () => {
  it("rules compose --dry-run 只预览，不写缓存", async () => {
    const run = await runCli(["rule", "compose", "--module", "core", "--dry-run"])
    expect(render(run)).toMatchSnapshot()
    expect(existsSync(join(homeDir, ".toolkit/cache/rules-selection.json"))).toBe(false)
  })

  it("setup 在非 TTY 无 --yes 时不写盘", async () => {
    rmSync(initDir, { recursive: true, force: true })
    mkdirSync(initDir, { recursive: true })
    putFile(initDir, "package.json", `${JSON.stringify({ name: "init-target", private: true }, null, 2)}\n`)
    const run = await runCli(["setup"], initDir)
    expect(render(run)).toMatchSnapshot()
    expect(renderTree(initDir)).toMatchSnapshot()
  })

  it("task plan 文本只输出表格，标识保留在 JSON", async () => {
    const row = "R1|基线任务示例|原句|任务|待授权|待执行"
    const text = await runCli(["task", "plan", "--row", row])
    expect(text.code).toBe(0)
    expect(text.stdout).toContain("| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |")
    expect(text.stdout).not.toContain("计划表哈希：")
    expect(text.stdout).not.toContain("计划表标识：")
    const json = await runCli(["task", "plan", "--row", row, "--format", "json"])
    const data = JSON.parse(json.stdout).data as { id?: string; hash?: string }
    expect(data.id).toMatch(/^\d{8}-[0-9a-f]{12}$/)
    expect(data.hash).toMatch(/^[0-9a-f]{12}$/)
  })

  it("task plan --revise --row-status 只推进非任务行状态", async () => {
    const dir = join(sandbox, "plan-row-status")
    putFile(dir, "package.json", "{}\n")
    const planned = await runCli(["task", "plan", "--row", "R1|只读分析|原句|分析|待授权|待执行", "--row", "R2|任务甲|原句|任务|待授权|待执行", "--format", "json"], dir)
    const data = JSON.parse(planned.stdout).data as { id: string; hash: string }
    const cacheFile = join(dir, ".toolkit", "cache", "plan", `${data.id}.md`)
    const shown = await runCli(["task", "plan", "--shown", data.id, "--pasted", readFileSync(cacheFile, "utf8").trim()], dir)
    expect(shown.code, shown.stderr).toBe(0)
    const revised = await runCli(["task", "plan", "--revise", data.id, "--row-status", "R1=已完成"], dir)
    expect(revised.code).toBe(0)
    expect(revised.stdout).toContain("仅状态列变化")
    expect(revised.stdout).not.toContain("| 顺序 |")
    expect(readFileSync(cacheFile, "utf8")).toContain("| 1 | R1 | 只读分析 | 原句 | 分析 | 待授权 | 已完成 |")
    expect(existsSync(join(dir, ".toolkit", "cache", "plan", `${data.id}.shown`))).toBe(true)
    const rejected = await runCli(["task", "plan", "--revise", data.id, "--row-status", "R2=已完成"], dir)
    expect(rejected.code).toBe(1)
    expect(rejected.stderr).toContain("task update")
  })

  it("task plan --revise 省略 --row 只刷新状态列并保留展示确认", async () => {
    const dir = join(sandbox, "plan-status-refresh")
    putFile(dir, "package.json", "{}\n")
    const planned = await runCli(["task", "plan", "--row", "R1|刷新任务|原句|任务|待授权|待执行", "--format", "json"], dir)
    const data = JSON.parse(planned.stdout).data as { id: string; table: string; hash: string }
    const cacheFile = join(dir, ".toolkit", "cache", "plan", `${data.id}.md`)
    const shown = await runCli(["task", "plan", "--shown", data.id, "--pasted", readFileSync(cacheFile, "utf8").trim()], dir)
    expect(shown.code, shown.stderr).toBe(0)
    const taskFile = join(dir, ".toolkit", "task", "active", "202611", "20261112-测试-刷新任务.md")
    mkdirSync(dirname(taskFile), { recursive: true })
    writeFileSync(
      taskFile,
      ["---", "owner: 测试", "status: 已完成", "created: 20261112", "updated: 20261112", "completed: 2026-11-12 04:00:00", "depends_on: []", "scope: cli", "---", "", "# 刷新任务", "", `> 计划：${data.id}`, ""].join("\n"),
    )
    const revised = await runCli(["task", "plan", "--revise", data.id], dir)
    expect(revised.code).toBe(0)
    expect(revised.stdout).toContain("仅状态列变化")
    expect(revised.stdout).not.toContain("| 顺序 |")
    expect(readFileSync(join(dir, ".toolkit", "cache", "plan", `${data.id}.md`), "utf8")).toContain("| 1 | R1 | 刷新任务 | 原句 | 任务 | 待授权 | 已完成 |")
    expect(existsSync(join(dir, ".toolkit", "cache", "plan", `${data.id}.shown`))).toBe(true)
  })

  it("task plan 组合 --grant 一次输出已授权表，授权态变化后旧确认失效", async () => {
    const dir = join(sandbox, "plan-grant-once")
    putFile(dir, "package.json", "{}\n")
    // 已知授权：--row 与 --grant 组合，内部先待授权再授权，对外只输出已授权表
    const granted = await runCli(
      ["task", "plan", "--row", "R1|授权任务|原句|任务|待授权|待执行", "--grant", "R1", "--user-message", "执行", "--format", "json"],
      dir,
    )
    expect(granted.code, granted.stderr).toBe(0)
    const data = JSON.parse(granted.stdout).data as { id: string; table: string; display: { needsDisplay: boolean } }
    expect(data.table).toContain("| 1 | R1 | 授权任务 | 原句 | 任务 | 已授权 | 待执行 |")
    expect(data.display.needsDisplay).toBe(true)
    const cacheFile = join(dir, ".toolkit", "cache", "plan", `${data.id}.md`)
    expect(readFileSync(cacheFile, "utf8")).toContain("| 已授权 |")
    expect(existsSync(join(dir, ".toolkit", "cache", "plan", `${data.id}.grants.json`))).toBe(true)
    const shown = await runCli(["task", "plan", "--shown", data.id, "--pasted", readFileSync(cacheFile, "utf8").trim()], dir)
    expect(shown.code, shown.stderr).toBe(0)
    // 授权列变化即新版本：再记录一次授权即作废旧确认，必须重贴
    const again = await runCli(
      ["task", "plan", "--revise", data.id, "--grant", "R1", "--user-message", "继续", "--format", "json"],
      dir,
    )
    expect(again.code, again.stderr).toBe(0)
    expect((JSON.parse(again.stdout).data as { display: { needsDisplay: boolean } }).display.needsDisplay).toBe(true)
  })

  it("task plan 未确认展示的待授权版拒绝授权，确认后放行且重印过期仍放行", async () => {
    const dir = join(sandbox, "plan-grant-needs-shown")
    putFile(dir, "package.json", "{}\n")
    const planned = await runCli(["task", "plan", "--row", "R1|授权任务|原句|任务|待授权|待执行", "--format", "json"], dir)
    const data = JSON.parse(planned.stdout).data as { id: string }
    const cacheFile = join(dir, ".toolkit", "cache", "plan", `${data.id}.md`)
    const pasted = () => readFileSync(cacheFile, "utf8").trim()
    // 未贴出确认就授权：拒绝，并分别指向「先 --shown 停轮」与「已授权用 --grant --row」
    const rejected = await runCli(["task", "plan", "--revise", data.id, "--grant", "R1", "--user-message", "执行"], dir)
    expect(rejected.code).not.toBe(0)
    expect(rejected.stderr).toContain("尚未确认展示")
    expect(rejected.stderr).toContain("--row")
    // 贴出并确认后授权放行
    expect((await runCli(["task", "plan", "--shown", data.id, "--pasted", pasted()], dir)).code).toBe(0)
    const granted = await runCli(["task", "plan", "--revise", data.id, "--grant", "R1", "--user-message", "执行", "--format", "json"], dir)
    expect(granted.code, granted.stderr).toBe(0)
    // 重印使确认过期（stale）：仍属确认过，再次授权不得被拒
    expect((await runCli(["task", "plan", "--shown", data.id, "--pasted", pasted()], dir)).code).toBe(0)
    expect((await runCli(["task", "plan", "--show", data.id, "--format", "json"], dir)).code).toBe(0)
    const again = await runCli(["task", "plan", "--revise", data.id, "--grant", "R1", "--user-message", "继续", "--format", "json"], dir)
    expect(again.code, again.stderr).toBe(0)
  })

  it("task plan --show 重印作废旧确认，贴表并 --shown 后恢复", async () => {
    const dir = join(sandbox, "plan-reprint")
    putFile(dir, "package.json", "{}\n")
    const planned = await runCli(["task", "plan", "--row", "R1|重印任务|原句|任务|待授权|待执行", "--format", "json"], dir)
    const data = JSON.parse(planned.stdout).data as { id: string; table: string }
    const cacheFile = join(dir, ".toolkit", "cache", "plan", `${data.id}.md`)
    expect((await runCli(["task", "plan", "--shown", data.id, "--pasted", readFileSync(cacheFile, "utf8").trim()], dir)).code).toBe(0)
    const reprint = await runCli(["task", "plan", "--show", data.id, "--format", "json"], dir)
    expect(reprint.code, reprint.stderr).toBe(0)
    const reprinted = JSON.parse(reprint.stdout).data as { table: string; display: { needsDisplay: boolean } }
    expect(reprinted.display.needsDisplay).toBe(true)
    // 贴出正文取缓存原文：JSON 输出经路径归一后换行转义会被折叠，不能直接回传
    const reShown = await runCli(["task", "plan", "--shown", data.id, "--pasted", readFileSync(cacheFile, "utf8").trim()], dir)
    expect(reShown.code, reShown.stderr).toBe(0)
    // 仅状态列刷新不构成新版本：确认保留
    const after = await runCli(["task", "plan", "--revise", data.id, "--format", "json"], dir)
    expect((JSON.parse(after.stdout).data as { display: { confirmed: boolean } }).display.confirmed).toBe(true)
  })

  it("task resume 重印作废旧确认，贴表并 --shown 后恢复", async () => {
    const dir = join(sandbox, "plan-resume")
    putFile(dir, "package.json", "{}\n")
    const planned = await runCli(["task", "plan", "--row", "R1|恢复任务|原句|任务|待授权|待执行", "--format", "json"], dir)
    const data = JSON.parse(planned.stdout).data as { id: string; table: string }
    const cacheFile = join(dir, ".toolkit", "cache", "plan", `${data.id}.md`)
    const taskBody = [
      "---",
      "owner: 测试",
      "status: 待办",
      "created: 20261112",
      "updated: 20261112",
      "completed: ''",
      "depends_on: []",
      "scope: cli",
      "---",
      "",
      "# 恢复任务",
      "",
      `> 计划：${data.id}`,
    ].join("\n")
    putFile(dir, ".toolkit/task/active/202611/20261112-测试-恢复任务.md", `${taskBody}\n`)
    expect((await runCli(["task", "plan", "--shown", data.id, "--pasted", readFileSync(cacheFile, "utf8").trim()], dir)).code).toBe(0)
    const resumed = await runCli(["task", "resume", "20261112-测试-恢复任务", "--format", "json"], dir)
    expect(resumed.code, resumed.stderr).toBe(0)
    const payload = JSON.parse(resumed.stdout).data as { table: string; display: { needsDisplay: boolean } }
    expect(payload.display.needsDisplay).toBe(true)
    const reShown = await runCli(["task", "plan", "--shown", data.id, "--pasted", readFileSync(cacheFile, "utf8").trim()], dir)
    expect(reShown.code, reShown.stderr).toBe(0)
  })
})
