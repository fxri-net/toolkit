// init 命令单测：骨架生成、重复执行幂等、.gitignore 追加与跳过、技能入口层、全局技能安装态
import { describe, it, expect, beforeEach, afterEach, afterAll } from "vitest"
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { execSync } from "node:child_process"
import { initWorkspace, assertWorkspaceInitDir } from "../tasks/init"
import { resolveTasksPath } from "../tasks/paths"
import { isIgnoredByRules } from "../git-ignore"
import { THIRD_PARTY_RUNTIME_NOTE } from "../ignore/fragments"
import { todayCompact } from "../date"
import { resetToolkitConfigCache, setHomeDirForTest } from "../config"
import { skillsStateFile } from "../skills"
import { CARRIER_MARKER, ENTRY_MARKER, ENTRY_VERSION, HISTORY_TABLE_HEADER, HISTORY_TITLE, INDEX_TABLE_LINES, entryVersionText } from "../conventions/format"
import { AGENTS_POINTER_END, AGENTS_POINTER_START, ENTRY_SHELL_NAME, FALLBACK_SKILL_DIR, PROJECT_SKILL_DIRS, SKILL_ENTRY, buildEntryShell } from "../conventions/entry"
import { tempDir } from "./helpers"

// 临时目录中执行 init 并清理
function runInDir(prefix = "fxts-tk-init-"): { cwd: string; gitignore: () => string } {
  const cwd = tempDir(prefix)
  return {
    cwd,
    gitignore: () => readFileSync(join(cwd, ".gitignore"), "utf8"),
  }
}

// 各用例独立建临时目录，结束后统一清理
const dirs: string[] = []
function track<T extends { cwd: string }>(result: T): T {
  dirs.push(result.cwd)
  return result
}

describe("initWorkspace 骨架生成", () => {
  it("项目级候选目录由注册表 projectDir 派生，覆盖原 19 条并含 workbuddy", () => {
    const legacy = [
      ".agents/skills", ".trae/skills", ".claude/skills", "agent/skills", ".augment/skills",
      ".codebuddy/skills", ".continue/skills", ".crush/skills", ".devin/skills", ".goose/skills",
      ".grok/skills", ".hermes/skills", ".iflow/skills", ".junie/skills", ".kiro/skills",
      ".openhands/skills", ".qwen/skills", ".roo/skills", ".windsurf/skills",
    ]
    for (const dir of legacy) expect(PROJECT_SKILL_DIRS).toContain(dir)
    expect(PROJECT_SKILL_DIRS).toContain(".workbuddy/skills")
    expect(new Set(PROJECT_SKILL_DIRS).size).toBe(PROJECT_SKILL_DIRS.length)
  })

  it("工作区批量初始化拒绝显式 --dir", () => {
    expect(() => assertWorkspaceInitDir("tasks")).toThrow("不接受 --dir")
    expect(() => assertWorkspaceInitDir(undefined)).not.toThrow()
  })

  it("空目录生成 active/{当月}/、archive/ 与 .gitignore 片段", () => {
    const { cwd } = track(runInDir("fxts-tk-init-empty-"))
    initWorkspace(".tasks", cwd)
    const month = todayCompact().slice(0, 6)
    expect(existsSync(join(cwd, ".tasks", "active", month))).toBe(true)
    expect(existsSync(join(cwd, ".tasks", "archive"))).toBe(true)
    expect(existsSync(join(cwd, ".gitignore"))).toBe(true)
    const ignore = readFileSync(join(cwd, ".gitignore"), "utf8")
    expect(ignore).toContain(".archive.lock")
    expect(ignore).toContain(".toolkit/trash/")
    expect(ignore).toContain(".toolkit/backup/")
    expect(ignore).toContain(".toolkit/cache/")
    expect(ignore).toContain(".toolkit/skills.lock")
    expect(ignore).toContain(".toolkit/*.bak")
  })

  it("重复执行幂等：目录与 .gitignore 内容不变", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-twice-"))
    initWorkspace(".tasks", cwd)
    const before = gitignore()
    initWorkspace(".tasks", cwd)
    expect(gitignore()).toBe(before)
    expect(gitignore().match(/\.archive\.lock/g)).toHaveLength(1)
  })

  it("自定义 --dir：在指定目录生成骨架", () => {
    const { cwd } = track(runInDir("fxts-tk-init-dir-"))
    const month = todayCompact().slice(0, 6)
    initWorkspace("work", cwd)
    expect(existsSync(join(cwd, "work", "active", month))).toBe(true)
    expect(existsSync(join(cwd, "work", "archive"))).toBe(true)
  })

  it("绝对路径 --dir：任务区生成到项目外指定目录", () => {
    const { cwd } = track(runInDir("fxts-tk-init-abs-"))
    const outer = tempDir("fxts-tk-init-outer-")
    track({ cwd: outer })
    const month = todayCompact().slice(0, 6)
    initWorkspace(outer, cwd)
    expect(existsSync(join(outer, "active", month))).toBe(true)
    expect(existsSync(join(outer, "archive"))).toBe(true)
    // .gitignore 片段仍写入项目内
    expect(existsSync(join(cwd, ".gitignore"))).toBe(true)
  })

  it("--dry-run 不写盘，动作清单与真实执行同构", () => {
    const { cwd } = track(runInDir("fxts-tk-init-dry-"))
    const preview = initWorkspace(".tasks", cwd, { dryRun: true })
    // 预演后现场不应出现任何产物
    expect(existsSync(join(cwd, ".tasks"))).toBe(false)
    expect(existsSync(join(cwd, ".gitignore"))).toBe(false)
    const real = initWorkspace(".tasks", cwd)
    expect(preview.products).toEqual(real.products)
  })
})

describe("initWorkspace 规范载体骨架", () => {
  it("空目录生成 index.md（三节，首行为 v3 标记，索引表为 v3 五列）与 history.md", () => {
    const { cwd } = track(runInDir("fxts-tk-init-conv-"))
    initWorkspace(".tasks", cwd)
    const index = readFileSync(join(cwd, ".tasks", "conventions", "index.md"), "utf8")
    expect(index.split(/\r?\n/, 1)[0]).toBe(CARRIER_MARKER)
    expect(index).toContain("## 一、端清单")
    expect(index).toContain("## 二、索引")
    expect(index).toContain("## 三、用法说明")
    expect(index).not.toContain("## 四、")
    // 索引表由列名常量单源派生，须为 v3 五列（防骨架回退成 v2 列结构）
    expect(index).toContain(INDEX_TABLE_LINES)
    const history = readFileSync(join(cwd, ".tasks", "conventions", "history.md"), "utf8")
    expect(history.split(/\r?\n/, 1)[0]).toBe(HISTORY_TITLE)
    expect(history).toContain(HISTORY_TABLE_HEADER)
  })

  it("重复执行与已有索引均不覆盖", () => {
    const { cwd } = track(runInDir("fxts-tk-init-conv-keep-"))
    const index = join(cwd, ".tasks", "conventions", "index.md")
    mkdirSync(join(cwd, ".tasks", "conventions"), { recursive: true })
    writeFileSync(index, "custom", "utf8")
    initWorkspace(".tasks", cwd)
    expect(readFileSync(index, "utf8")).toBe("custom")
  })

  it("旧单文件 conventions.md 存在时不建空骨架（迁移由迁移流程接管）", () => {
    const { cwd } = track(runInDir("fxts-tk-init-conv-legacy-"))
    mkdirSync(join(cwd, ".tasks"), { recursive: true })
    writeFileSync(join(cwd, ".tasks", "conventions.md"), "# 旧规范\n", "utf8")
    initWorkspace(".tasks", cwd)
    expect(existsSync(join(cwd, ".tasks", "conventions"))).toBe(false)
  })

  it("已有 v1 载体时保持不动并在报告里提示可升级", () => {
    const { cwd } = track(runInDir("fxts-tk-init-conv-v1-"))
    const dir = join(cwd, ".tasks", "conventions")
    mkdirSync(dir, { recursive: true })
    const v1 =
      "# 项目协作规范索引\n\n## 二、索引\n\n| # | 规则 | 当前语义 | 归属 | 状态 | 确立来源任务 | 单一事实源 |\n| --- | --- | --- | --- | --- | --- | --- |\n| 1 | 甲 | 乙 | common | 生效 | t | common.md |\n"
    writeFileSync(join(dir, "index.md"), v1, "utf8")

    const report = initWorkspace(".tasks", cwd)
    expect(readFileSync(join(dir, "index.md"), "utf8")).toBe(v1)
    const kept = report.products.find((p) => p.target.endsWith("conventions/index.md"))
    expect(kept?.action).toBe("kept")
    expect(kept?.hint).toContain("toolkit convention upgrade")
  })
})

describe("initWorkspace 技能入口层", () => {
  it("生成入口壳（无候选目录时回落 .agents/skills）并在显式开启时追加指针块", () => {
    const { cwd } = track(runInDir("fxts-tk-init-shell-"))
    writeFileSync(join(cwd, "AGENTS.md"), "# AGENTS\n", "utf8")

    const report = initWorkspace(".tasks", cwd, { agentsPointer: true })
    const shellFile = join(cwd, FALLBACK_SKILL_DIR, ENTRY_SHELL_NAME, SKILL_ENTRY)
    expect(existsSync(shellFile)).toBe(true)
    const shell = readFileSync(shellFile, "utf8")
    // frontmatter 置顶（Agent Skills 标准），形态标记退居其后
    expect(shell.split(/\r?\n/, 1)[0]).toBe("---")
    expect(shell).toContain(`name: ${ENTRY_SHELL_NAME}`)
    expect(shell).toContain(ENTRY_MARKER)
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf8")
    expect(agents).toContain(AGENTS_POINTER_START)
    expect(agents).toContain(AGENTS_POINTER_END)
    expect(report.products.some((p) => p.action === "appended" && p.target === "AGENTS.md")).toBe(true)
  })

  it("默认不改写 AGENTS.md，指针块只在显式开启时追加", () => {
    const { cwd } = track(runInDir("fxts-tk-init-agents-default-"))
    writeFileSync(join(cwd, "AGENTS.md"), "# AGENTS\n", "utf8")

    const report = initWorkspace(".tasks", cwd)
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe("# AGENTS\n")
    const product = report.products.find((p) => p.target === "AGENTS.md")
    expect(product?.action).toBe("skipped")
    expect(product?.detail).toContain("--agents-pointer")

    initWorkspace(".tasks", cwd, { agentsPointer: true })
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toContain(AGENTS_POINTER_START)
  })

  it("只落到已存在的候选目录，不另造 .agents/", () => {
    const { cwd } = track(runInDir("fxts-tk-init-shelldir-"))
    // 候选目录存在与否是假现场输入，落点路径按约定拼装；此处只存在非首个候选目录
    const skillDir = ".trae/skills"
    mkdirSync(join(cwd, skillDir), { recursive: true })

    const report = initWorkspace(".tasks", cwd)
    const rel = `${skillDir}/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`
    expect(existsSync(join(cwd, rel))).toBe(true)
    expect(existsSync(join(cwd, FALLBACK_SKILL_DIR))).toBe(false)
    expect(report.products.some((p) => p.target === rel && p.action === "created")).toBe(true)
  })

  // 同名文件占位时 mkdirSync 只抛 ENOENT，无从归因；须给出路径与可执行处置方式
  it("技能目录路径被文件占位时报出归因与处置方式", () => {
    const { cwd } = track(runInDir("fxts-tk-init-blocked-"))
    writeFileSync(join(cwd, ".agents"), "占位文件", "utf8")

    expect(() => initWorkspace(".tasks", cwd)).toThrow(/\.agents 是文件而非目录/)
    expect(() => initWorkspace(".tasks", cwd)).toThrow(/删除该文件/)
  })

  // 任务区与规范载体同样可能被同名文件占用，归因口径须与入口壳一致
  it("任务区与规范载体路径被文件占位时同样报出归因", () => {
    const blockedTasks = track(runInDir("fxts-tk-init-blocked-tasks-"))
    writeFileSync(join(blockedTasks.cwd, ".tasks"), "占位文件", "utf8")
    expect(() => initWorkspace(".tasks", blockedTasks.cwd)).toThrow(/任务区无法创建：\.tasks 是文件而非目录/)

    const blockedCarrier = track(runInDir("fxts-tk-init-blocked-carrier-"))
    mkdirSync(join(blockedCarrier.cwd, ".tasks"), { recursive: true })
    writeFileSync(join(blockedCarrier.cwd, ".tasks", "conventions"), "占位文件", "utf8")
    expect(() => initWorkspace(".tasks", blockedCarrier.cwd)).toThrow(/规范载体无法创建：\.tasks\/conventions 是文件而非目录/)
  })

  it("多个候选目录并存时各落一份入口壳，指针块去路径化覆盖全部落点", () => {
    const { cwd } = track(runInDir("fxts-tk-init-shellmulti-"))
    const skillDirs = [".agents/skills", ".trae/skills"]
    for (const rel of skillDirs) mkdirSync(join(cwd, rel), { recursive: true })
    writeFileSync(join(cwd, "AGENTS.md"), "# AGENTS\n", "utf8")

    const report = initWorkspace(".tasks", cwd, { agentsPointer: true })
    for (const rel of skillDirs) {
      const target = `${rel}/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`
      expect(existsSync(join(cwd, target))).toBe(true)
      expect(report.products.some((p) => p.target === target && p.action === "created")).toBe(true)
    }
    // 指针块只描述入口壳形态、不写死落点：写死首个会误导只读其他候选目录的 agent
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf8")
    expect(agents).toContain(`项目级技能目录下的 \`${ENTRY_SHELL_NAME}/${SKILL_ENTRY}\``)
    for (const rel of skillDirs) expect(agents).not.toContain(`${rel}/${ENTRY_SHELL_NAME}`)
  })

  it("重复执行幂等：入口壳与指针块均保持不动", () => {
    const { cwd } = track(runInDir("fxts-tk-init-shelltwice-"))
    writeFileSync(join(cwd, "AGENTS.md"), "# AGENTS\n", "utf8")
    initWorkspace(".tasks", cwd, { agentsPointer: true })
    const agents = readFileSync(join(cwd, "AGENTS.md"), "utf8")

    const second = initWorkspace(".tasks", cwd, { agentsPointer: true })
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe(agents)
    expect(second.products.filter((p) => p.action === "created")).toHaveLength(0)
  })

  it("入口壳按标记版本分流：落后或无标记就地更新，标记不旧于当前保持不动", () => {
    const { cwd } = track(runInDir("fxts-tk-init-shellver-"))
    const rel = `${FALLBACK_SKILL_DIR}/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`
    const shellFile = join(cwd, rel)
    mkdirSync(join(cwd, FALLBACK_SKILL_DIR, ENTRY_SHELL_NAME), { recursive: true })
    const writeShell = (body: string) => writeFileSync(shellFile, `---\nname: ${ENTRY_SHELL_NAME}\n---\n\n${body}\n`, "utf8")

    // 标记落后一版：就地更新为当前版本，并如实报「更新」而非「保持」——否则告警里的「重跑 init 可补齐」是空头承诺
    writeShell(`<!-- toolkit-conventions-entry: v1.0 -->\n人工补充的壳内容`)
    const stale = initWorkspace(".tasks", cwd).products.find((p) => p.target === rel)
    expect(stale?.action).toBe("updated")
    expect(stale?.detail).toContain(`已就地更新为 ${entryVersionText(ENTRY_VERSION)}`)
    expect(readFileSync(shellFile, "utf8")).toContain(ENTRY_MARKER)

    // 无标记壳（锚点改造前生成）：同样就地补上标记
    writeShell("无标记壳")
    const unmarked = initWorkspace(".tasks", cwd).products.find((p) => p.target === rel)
    expect(unmarked?.action).toBe("updated")
    expect(unmarked?.detail).toContain(`无标记，已就地更新为 ${entryVersionText(ENTRY_VERSION)}`)

    // 标记一致但正文被改过（文案漂移未抬版本）：仍就地重写为当前模板
    writeShell(`${ENTRY_MARKER}\n人工改过的旧文案`)
    const drifted = initWorkspace(".tasks", cwd).products.find((p) => p.target === rel)
    expect(drifted?.action).toBe("updated")
    expect(drifted?.detail).toContain("正文与模板不一致")
    expect(readFileSync(shellFile, "utf8")).toContain("由 toolkit task init 生成")

    // 标记超前（壳由更新版 toolkit 生成）：不降级覆盖，如实报告保持
    writeShell(`<!-- toolkit-conventions-entry: v9.9 -->\n更新版壳内容`)
    const ahead = initWorkspace(".tasks", cwd).products.find((p) => p.target === rel)
    expect(ahead?.action).toBe("kept")
    expect(ahead?.detail).toContain("不降级覆盖")
    expect(readFileSync(shellFile, "utf8")).toContain("v9.9")
  })

  it("入口壳正文同一性忽略行尾：CRLF 壳体判为一致，需重写时保持 CRLF", () => {
    const { cwd } = track(runInDir("fxts-tk-init-shelleol-"))
    const rel = `${FALLBACK_SKILL_DIR}/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`
    const shellFile = join(cwd, rel)
    mkdirSync(join(cwd, FALLBACK_SKILL_DIR, ENTRY_SHELL_NAME), { recursive: true })

    // Windows 检出形态：正文与模板逐字相同，仅行尾为 CRLF——不得判为正文漂移
    writeFileSync(shellFile, buildEntryShell().replace(/\n/g, "\r\n"), "utf8")
    const kept = initWorkspace(".tasks", cwd).products.find((p) => p.target === rel)
    expect(kept?.action).toBe("kept")
    expect(readFileSync(shellFile, "utf8")).toContain("\r\n")

    // 标记落后触发重写：写入沿用文件既有 CRLF，不许混入 LF 行
    writeFileSync(shellFile, `---\r\nname: ${ENTRY_SHELL_NAME}\r\n---\r\n\r\n<!-- toolkit-conventions-entry: v1.0 -->\r\n`, "utf8")
    const updated = initWorkspace(".tasks", cwd).products.find((p) => p.target === rel)
    expect(updated?.action).toBe("updated")
    const after = readFileSync(shellFile, "utf8")
    expect(after).toContain(ENTRY_MARKER)
    expect(/[^\r]\n/.test(after)).toBe(false)
  })

  it("AGENTS.md 不存在时不新建，指针块记为跳过并提示全局技能仍可触达", () => {
    const { cwd } = track(runInDir("fxts-tk-init-noagents-"))
    const report = initWorkspace(".tasks", cwd)
    expect(existsSync(join(cwd, "AGENTS.md"))).toBe(false)
    const skipped = report.products.find((p) => p.target === "AGENTS.md")
    expect(skipped?.action).toBe("skipped")
    expect(skipped?.hint).toContain("fxri-plan-task")
  })

  it("源仓库（package.json name 为 @fxri/toolkit）同样生成入口壳", () => {
    const { cwd } = track(runInDir("fxts-tk-init-src-"))
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "@fxri/toolkit", version: "0.0.0" }), "utf8")
    writeFileSync(join(cwd, "AGENTS.md"), "# AGENTS\n", "utf8")

    const report = initWorkspace(".tasks", cwd)
    const shell = join(cwd, FALLBACK_SKILL_DIR, ENTRY_SHELL_NAME, SKILL_ENTRY)
    expect(existsSync(shell)).toBe(true)
    expect(readFileSync(shell, "utf8")).toContain(`name: ${ENTRY_SHELL_NAME}`)
    // 指针块默认不写，团队治理文件保持原样
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toBe("# AGENTS\n")
    expect(report.products.some((p) => p.action === "created" && p.target === `${FALLBACK_SKILL_DIR}/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`)).toBe(true)
  })
})

describe("initWorkspace 全局技能安装态", () => {
  // home 注入独立临时目录：状态文件只读临时目录，不触碰真实用户全局技能目录
  let home = ""
  beforeEach(() => {
    home = tempDir("fxts-tk-init-home-")
    setHomeDirForTest(home)
    resetToolkitConfigCache()
  })
  afterEach(() => {
    setHomeDirForTest(undefined)
    resetToolkitConfigCache()
    rmSync(home, { recursive: true, force: true })
  })

  // 手工写状态文件：模拟上一次 skills install 的留痕
  function writeState(links: string[]): void {
    mkdirSync(join(home, ".agents"), { recursive: true })
    const now = new Date().toISOString()
    const state = { version: 1, updatedAt: now, targets: [{ dir: join(home, ".agents", "skills"), updatedAt: now, links, copies: [] }] }
    writeFileSync(skillsStateFile(), `${JSON.stringify(state, null, 2)}\n`, "utf8")
  }

  it("未装全局技能时 skillsInstalled 为假，CLI 据此补一行 skills install 指引", () => {
    const { cwd } = track(runInDir("fxts-tk-init-noskills-"))
    expect(initWorkspace(".tasks", cwd).skillsInstalled).toBe(false)
  })

  it("登记产物仍在磁盘时 skillsInstalled 为真，CLI 不再重复提示", () => {
    const installed = join(home, ".agents", "skills", "fxri-plan-task")
    mkdirSync(installed, { recursive: true })
    writeState(["fxri-plan-task"])
    const { cwd } = track(runInDir("fxts-tk-init-hasskills-"))
    expect(initWorkspace(".tasks", cwd).skillsInstalled).toBe(true)
    // 登记不等于现场：产物被删后回到未安装
    rmSync(installed, { recursive: true, force: true })
    expect(initWorkspace(".tasks", cwd).skillsInstalled).toBe(false)
  })
})

describe("initWorkspace .gitignore 处理", () => {
  // 忽略行精确计数：区分 `.toolkitrc.local.json` 与 `.toolkitrc.local.json.bak`
  const countExact = (content: string, line: string) =>
    content.split(/\r?\n/).map((item) => item.trim()).filter((item) => item === line).length

  it("已有 .gitignore 且结尾无换行：追加片段并保留原内容", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-append-"))
    writeFileSync(join(cwd, ".gitignore"), "node_modules", "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content.startsWith("node_modules")).toBe(true)
    expect(content).toContain("# @fxri/toolkit")
    expect(content).toContain(".archive.lock")
    expect(content).toContain(".toolkitrc.local.json")
  })

  it("片段部分已存在（CRLF 风格）时只补缺失行并保留原内容", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-partial-"))
    writeFileSync(join(cwd, ".gitignore"), "node_modules\r\n.archive.lock\r\n", "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content.startsWith("node_modules\r\n.archive.lock\r\n")).toBe(true)
    expect(content).toContain(".toolkitrc.local.json")
    // 已覆盖的行不重复追加
    expect(content.match(/\.archive\.lock/g)).toHaveLength(1)
  })

  it("用户已手写等价忽略写法时视为已覆盖，不再追加对应行", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-equiv-"))
    writeFileSync(join(cwd, ".gitignore"), "node_modules\n*.local.json\n", "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    // *.local.json 已覆盖本地配置行；两份备份合并为 .toolkitrc.*.bak 写入
    expect(countExact(content, ".toolkitrc.local.json")).toBe(0)
    expect(countExact(content, ".toolkitrc.*.bak")).toBe(1)
    expect(countExact(content, ".toolkitrc.json.bak")).toBe(0)
    expect(content).toContain(".archive.lock")
  })

  it("旧注释文案陈旧时就地改写并补齐缺失行，不留双注释", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-stale-"))
    writeFileSync(join(cwd, ".gitignore"), "node_modules\n# @fxri/toolkit 归档排他锁（运行时文件，不入库）\n.archive.lock\n", "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content.match(/# @fxri\/toolkit/g)).toHaveLength(1)
    expect(content).toContain("忽略片段")
    expect(content).toContain(".toolkitrc.local.json")
    expect(content.match(/\.archive\.lock/g)).toHaveLength(1)
  })

  it(".tasks 已存在时保留现有内容不覆盖", () => {
    const { cwd } = track(runInDir("fxts-tk-init-keep-"))
    mkdirSync(join(cwd, ".tasks", "active"), { recursive: true })
    writeFileSync(join(cwd, ".tasks", "active", "keep.md"), "keep", "utf8")
    initWorkspace(".tasks", cwd)
    expect(readFileSync(join(cwd, ".tasks", "active", "keep.md"), "utf8")).toBe("keep")
  })

  it("报告 detail 同时点明 .archive.lock 与 .toolkitrc.local.json 两个文件名", () => {
    const { cwd } = track(runInDir("fxts-tk-init-detail-"))
    const report = initWorkspace(".tasks", cwd)
    const product = report.products.find((p) => p.target === ".gitignore")
    expect(product?.action).toBe("created")
    expect(product?.detail).toContain(".archive.lock")
    expect(product?.detail).toContain(".toolkitrc.local.json")
  })

  it("手删 .archive.lock 单行后重跑只补回该行，各忽略项各出现一次", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-readd-"))
    initWorkspace(".tasks", cwd)
    // 模拟用户手删排他锁行，保留其余忽略行
    const stripped = gitignore()
      .split(/\r?\n/)
      .filter((line) => line.trim() !== ".archive.lock")
      .join("\n")
    writeFileSync(join(cwd, ".gitignore"), stripped, "utf8")

    initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content.match(/\.archive\.lock/g)).toHaveLength(1)
    expect(countExact(content, ".toolkitrc.local.json")).toBe(1)
    expect(countExact(content, ".toolkitrc.*.bak")).toBe(1)
  })

  it("回收站、迁移备份与运行态文件写入忽略片段，手删后重跑只补回缺失组", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-runtime-"))
    const runtimeLines = [".toolkit/trash/", ".toolkit/backup/", ".toolkit/skills.lock", ".toolkit/*.bak"]
    initWorkspace(".tasks", cwd)
    for (const line of runtimeLines) expect(countExact(gitignore(), line)).toBe(1)

    // 手删目录组与备份组各一行，重跑后只补回缺失的两组，已有组不重复追加
    const stripped = gitignore()
      .split(/\r?\n/)
      .filter((line) => line.trim() !== ".toolkit/trash/" && line.trim() !== ".toolkit/*.bak")
      .join("\n")
    writeFileSync(join(cwd, ".gitignore"), stripped, "utf8")
    initWorkspace(".tasks", cwd)
    for (const line of runtimeLines) expect(countExact(gitignore(), line)).toBe(1)
  })

  it("用户以前导斜杠写法 /（.toolkitrc.local.json）时视为已覆盖，只补排他锁", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-slash-"))
    writeFileSync(join(cwd, ".gitignore"), "node_modules\n/.toolkitrc.local.json\n", "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content).toContain(".archive.lock")
    // 本地配置行只保留用户那一行，不重复追加
    expect(countExact(content, "/.toolkitrc.local.json")).toBe(1)
    expect(countExact(content, ".toolkitrc.local.json")).toBe(0)
  })

  it("用户以 .toolkitrc.* 通配写法时视为已覆盖，不再追加本地配置行", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-glob-"))
    writeFileSync(join(cwd, ".gitignore"), "node_modules\n.toolkitrc.*\n", "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content).toContain(".archive.lock")
    expect(content).not.toContain(".toolkitrc.local.json")
  })

  it("新建片段含 .git/info/exclude 出口指引，且认领注释行唯一", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-hint-"))
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    // 出口指引为独立注释行，且不以 marker 开头（避免被误认领为第二条认领行）
    expect(content).toContain(".git/info/exclude")
    expect(content.match(/# @fxri\/toolkit/g)).toHaveLength(1)
  })

  it("片段头缺出口指引时重跑就地补上，备份组收敛为单行通配", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-hint-add-"))
    // 旧式片段：有认领注释与全部忽略行（备份各占一行），但缺出口指引
    writeFileSync(
      join(cwd, ".gitignore"),
      "node_modules\n# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）\n.archive.lock\n.toolkitrc.local.json\n.toolkitrc.json.bak\n.toolkitrc.local.json.bak\n",
      "utf8",
    )
    const report = initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content).toContain(".git/info/exclude")
    expect(content.match(/# @fxri\/toolkit/g)).toHaveLength(1)
    expect(content.match(/\.archive\.lock/g)).toHaveLength(1)
    expect(countExact(content, ".toolkitrc.local.json")).toBe(1)
    // 两行备份改写为一条 .toolkitrc.*.bak，覆盖不变
    expect(countExact(content, ".toolkitrc.*.bak")).toBe(1)
    expect(countExact(content, ".toolkitrc.json.bak")).toBe(0)
    expect(countExact(content, ".toolkitrc.local.json.bak")).toBe(0)
    expect(report.products.find((p) => p.target === ".gitignore")?.action).toBe("updated")
  })

  it("片段内旧行随片段重建，不留游离在片段外的忽略行", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-fragment-"))
    // 旧片段含 .toolkitrc.local.json，但缺备份组（重建分支）
    writeFileSync(
      join(cwd, ".gitignore"),
      "node_modules\n.archive.lock\n\n# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）\n# 不想改团队 .gitignore 者，可把这些忽略行写进 .git/info/exclude（本地排除、不进版本控制）\n.toolkitrc.local.json\n",
      "utf8",
    )
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    const lines = content.split("\n")
    const head = lines.indexOf("# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）")
    // 片段单块连续：头两行之后紧跟 .toolkit 运行态组、片段内旧行与补齐的备份组
    expect(lines.slice(head, head + 9)).toEqual([
      "# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）",
      "# 不想改团队 .gitignore 者，可把这些忽略行写进 .git/info/exclude（本地排除、不进版本控制）",
      ".toolkit/trash/",
      ".toolkit/backup/",
      ".toolkit/cache/",
      ".toolkit/skills.lock",
      ".toolkit/*.bak",
      ".toolkitrc.local.json",
      ".toolkitrc.*.bak",
    ])
    // 旧行只出现在片段内，不再游离在片段头之前
    expect(countExact(content, ".toolkitrc.local.json")).toBe(1)
    expect(content.indexOf(".toolkitrc.local.json")).toBeGreaterThan(content.indexOf("# @fxri/toolkit"))
  })

  it("片段内用户等价写法保留原样，且二次重跑不再改动", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-fragment-keep-"))
    writeFileSync(
      join(cwd, ".gitignore"),
      "node_modules\n# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）\n# 不想改团队 .gitignore 者，可把这些忽略行写进 .git/info/exclude（本地排除、不进版本控制）\n/.toolkitrc.local.json\n",
      "utf8",
    )
    initWorkspace(".tasks", cwd)
    const once = gitignore()
    // 前导斜杠写法随片段保留，不被改写成 canonical 写法
    expect(countExact(once, "/.toolkitrc.local.json")).toBe(1)
    expect(countExact(once, ".toolkitrc.local.json")).toBe(0)
    initWorkspace(".tasks", cwd)
    expect(gitignore()).toBe(once)
  })

  it("非 git 目录下既有通配已覆盖全部忽略项时整文件保持不动", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-nongit-glob-"))
    const original = "node_modules\n*.lock\n*.local.json\n.toolkitrc.*.bak\n.toolkit/\n.workbuddy/\n.tmp-*\n"
    writeFileSync(join(cwd, ".gitignore"), original, "utf8")
    const report = initWorkspace(".tasks", cwd)
    // 通配写法按 gitignore 语义判定为已覆盖，不再追加任何行
    expect(gitignore()).toBe(original)
    expect(report.products.find((p) => p.target === ".gitignore")?.action).toBe("kept")
  })

  it("写入片段只用不牵连业务的通用形式，团队配置不被忽略", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-narrow-"))
    initWorkspace(".tasks", cwd)
    const lines = gitignore().split(/\r?\n/)
    const head = lines.findIndex((line) => line.startsWith("# @fxri/toolkit"))
    // 片段不含裸 *.lock / *.local.json / *.bak 这类会牵连业务文件的通配
    expect(lines.slice(head + 2).filter((line) => line.trim() !== "")).toEqual([
      ".archive.lock",
      ".toolkit/trash/",
      ".toolkit/backup/",
      ".toolkit/cache/",
      ".toolkit/skills.lock",
      ".toolkit/*.bak",
      ".toolkitrc.local.json",
      ".toolkitrc.*.bak",
      ".tmp-*",
      "# 第三方工具的本机运行态目录（缓存、记忆等，仅本机有效，不入库）",
      ".workbuddy/memory/",
    ])
    // 备份组通配只命中配置备份，团队配置本体与其变体不受牵连
    expect(isIgnoredByRules([".toolkitrc.*.bak"], ".toolkitrc.json")).toBe(false)
    expect(isIgnoredByRules([".toolkitrc.*.bak"], ".toolkitrc.staging.json")).toBe(false)
    expect(isIgnoredByRules([".toolkitrc.*.bak"], ".toolkitrc.json.bak")).toBe(true)
    expect(isIgnoredByRules([".toolkitrc.*.bak"], ".toolkitrc.local.json.bak")).toBe(true)
    // .bak 通配限定在工具自有目录内，业务侧备份不进命中集合
    expect(isIgnoredByRules([".toolkit/*.bak"], ".toolkit/state.json.bak")).toBe(true)
    expect(isIgnoredByRules([".toolkit/*.bak"], "data.bak")).toBe(false)
    expect(isIgnoredByRules([".toolkit/*.bak"], ".toolkit/state.json")).toBe(false)
  })

  it("宽泛通配不冒充目录覆盖：仅 *.tsbuildinfo 时仍写入 .toolkit/cache/", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-tsbuildinfo-"))
    writeFileSync(join(cwd, ".gitignore"), "*.tsbuildinfo\n", "utf8")
    const report = initWorkspace(".tasks", cwd)
    // 目录组按目录自身判定，样本文件被宽泛通配命中不再算已覆盖
    expect(gitignore().split(/\r?\n/)).toContain(".toolkit/cache/")
    expect(report.products.find((p) => p.target === ".gitignore")?.detail).toContain(".toolkit/cache/")
  })

  it("宽泛通配不冒充目录覆盖：仅 manifest.json 时仍写入两个备份目录行", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-manifest-"))
    writeFileSync(join(cwd, ".gitignore"), "manifest.json\n", "utf8")
    initWorkspace(".tasks", cwd)
    const lines = gitignore().split(/\r?\n/)
    expect(lines).toContain(".toolkit/trash/")
    expect(lines).toContain(".toolkit/backup/")
  })

  it("紧贴片段末尾的用户宽泛规则保持原位、不被并入片段", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-adjacent-"))
    writeFileSync(
      join(cwd, ".gitignore"),
      "# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）\n# 不想改团队 .gitignore 者，可把这些忽略行写进 .git/info/exclude（本地排除、不进版本控制）\n.archive.lock\n*.tsbuildinfo\n",
      "utf8",
    )
    initWorkspace(".tasks", cwd)
    const lines = gitignore().split(/\r?\n/)
    // 用户规则留在片段之外（片段之后），cache 行写入片段内
    expect(lines.indexOf(".toolkit/cache/")).toBeGreaterThan(-1)
    expect(lines.indexOf("*.tsbuildinfo")).toBeGreaterThan(lines.indexOf(".toolkit/cache/"))
    expect(lines.filter((line) => line === "*.tsbuildinfo")).toHaveLength(1)
  })

  it("第三方运行态说明行只写一次，手工删除后重跑补回且组行不重复", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-workbuddy-"))
    initWorkspace(".tasks", cwd)
    const once = gitignore()
    const note = THIRD_PARTY_RUNTIME_NOTE
    expect(once.split(/\r?\n/).filter((line) => line === note)).toHaveLength(1)
    expect(once.split(/\r?\n/)).toContain(".workbuddy/memory/")
    // 手工删掉说明行后重跑：注释补回，组行仍只有一条
    writeFileSync(join(cwd, ".gitignore"), once.replace(`${note}\n`, ""), "utf8")
    initWorkspace(".tasks", cwd)
    const twice = gitignore()
    expect(twice).toContain(note)
    expect(countExact(twice, ".workbuddy/memory/")).toBe(1)
    // 幂等重跑字节不变
    initWorkspace(".tasks", cwd)
    expect(gitignore()).toBe(twice)
  })

  it("显式否定第三方运行态目录时既不写组行也不写说明行", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-workbuddy-negate-"))
    writeFileSync(join(cwd, ".gitignore"), "!.workbuddy/memory/\n", "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    // 否定行本身保留（用户明确表态），片段内不再写该组行与其说明行
    expect(content.split(/\r?\n/)).not.toContain(".workbuddy/memory/")
    expect(content).not.toContain(THIRD_PARTY_RUNTIME_NOTE)
  })

  it("重建时片段保持原位，片段后的否定规则仍生效", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-order-"))
    writeFileSync(
      join(cwd, ".gitignore"),
      "node_modules\n\n# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）\n# 不想改团队 .gitignore 者，可把这些忽略行写进 .git/info/exclude（本地排除、不进版本控制）\n.toolkitrc.local.json\n\n!.toolkitrc.local.json\n",
      "utf8",
    )
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    const lines = content.split(/\r?\n/)
    // 否定行仍在片段之后，忽略判定按最后命中的规则走
    expect(lines.indexOf("!.toolkitrc.local.json")).toBeGreaterThan(lines.indexOf(".toolkitrc.*.bak"))
    expect(isIgnoredByRules(lines, ".toolkitrc.local.json")).toBe(false)
    // 二次重跑字节不变
    initWorkspace(".tasks", cwd)
    expect(gitignore()).toBe(content)
  })

  it("重建任务区片段时保留 docs 忽略片段及其注释", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-docs-ignore-"))
    const original = [
      "node_modules",
      "",
      "# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）",
      "# 不想改团队 .gitignore 者，可把这些忽略行写进 .git/info/exclude（本地排除、不进版本控制）",
      ".archive.lock",
      "",
      "# @fxri/toolkit docs 忽略片段（VitePress 运行态，不入库）",
      "docs/.vitepress/cache",
      "docs/.vitepress/dist",
      "docs/.vitepress/.temp",
      "",
    ].join("\n")
    writeFileSync(join(cwd, ".gitignore"), original, "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content).toContain("# @fxri/toolkit docs 忽略片段（VitePress 运行态，不入库）")
    expect(content).toContain("docs/.vitepress/cache")
  })

  it("片段内被用户否定的忽略行，重跑时移除", () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-negated-"))
    writeFileSync(
      join(cwd, ".gitignore"),
      "node_modules\n\n# @fxri/toolkit 忽略片段（运行时文件与个人本地配置，不入库）\n# 不想改团队 .gitignore 者，可把这些忽略行写进 .git/info/exclude（本地排除、不进版本控制）\n.toolkitrc.local.json\n\n!.toolkitrc.local.json\n",
      "utf8",
    )
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    const lines = content.split(/\r?\n/)
    // 用户明确不要忽略的行不再留在片段内，否定行仍在片段之后
    expect(lines).not.toContain(".toolkitrc.local.json")
    expect(lines.indexOf("!.toolkitrc.local.json")).toBeGreaterThan(lines.indexOf(".toolkitrc.*.bak"))
    expect(isIgnoredByRules(lines, ".toolkitrc.local.json")).toBe(false)
    // 二次重跑不再改动
    initWorkspace(".tasks", cwd)
    expect(gitignore()).toBe(content)
  })

  // 全量并行时 git 子进程启动开销可能超过默认 5 秒，单列超时避免高负载下误报
  it("git 仓库中通配写法已真实覆盖时整文件保持不动", { timeout: 15000 }, () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-repo-covered-"))
    execSync("git init -q", { cwd, stdio: "ignore" })
    // *.lock 命中 .archive.lock，`.toolkitrc.*` 命中本地配置与两份备份，`.toolkit/` 命中运行时目录，`.workbuddy/memory/` 命中第三方运行态目录，均由 git 真实判定
    writeFileSync(join(cwd, ".gitignore"), "node_modules\n*.lock\n.toolkitrc.*\n.toolkit/\n.workbuddy/memory/\n.tmp-*\n", "utf8")
    const report = initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content).toBe("node_modules\n*.lock\n.toolkitrc.*\n.toolkit/\n.workbuddy/memory/\n.tmp-*\n")
    expect(content).not.toContain(".archive.lock")
    expect(content).not.toContain("# @fxri/toolkit")
    expect(report.products.find((p) => p.target === ".gitignore")?.action).toBe("kept")
  })

  it("git 仓库中部分覆盖时只补缺失行", { timeout: 15000 }, () => {
    const { cwd, gitignore } = track(runInDir("fxts-tk-init-repo-partial-"))
    execSync("git init -q", { cwd, stdio: "ignore" })
    // *.lock 已覆盖 .archive.lock，本地配置行与备份组缺失，只应补后两者
    writeFileSync(join(cwd, ".gitignore"), "node_modules\n*.lock\n", "utf8")
    initWorkspace(".tasks", cwd)
    const content = gitignore()
    expect(content).not.toContain(".archive.lock")
    expect(countExact(content, ".toolkitrc.local.json")).toBe(1)
    expect(countExact(content, ".toolkitrc.*.bak")).toBe(1)
    expect(countExact(content, ".toolkitrc.json.bak")).toBe(0)
  })

  // 仓库根忽略是历史整理过程档不入库的最后一道防线：清理脚本误删该行会让整理痕迹被提交
  it("源仓库根 .gitignore 持续忽略 .toolkit/backup/ 及其下过程档", () => {
    const lines = readFileSync(join(process.cwd(), ".gitignore"), "utf8").split(/\r?\n/)
    expect(lines).toContain(".toolkit/backup/")
    expect(isIgnoredByRules(lines, ".toolkit/backup/history-redo-20261129-2207.md")).toBe(true)
  })
})

describe("initWorkspace .prettierignore 托管", () => {
  it("宿主已用 prettier 时创建 .prettierignore 并写入任务区排除行", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-created-"))
    writeFileSync(join(cwd, ".prettierrc"), "{}", "utf8")
    const report = initWorkspace(".tasks", cwd)
    const content = readFileSync(join(cwd, ".prettierignore"), "utf8")
    expect(content).toContain(".tasks/")
    expect(content).toContain("# @fxri/toolkit")
    expect(report.products.find((p) => p.target === ".prettierignore")?.action).toBe("created")
  })

  it("重复执行幂等：.prettierignore 内容不变", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-twice-"))
    writeFileSync(join(cwd, ".prettierrc"), "{}", "utf8")
    initWorkspace(".tasks", cwd)
    const before = readFileSync(join(cwd, ".prettierignore"), "utf8")
    initWorkspace(".tasks", cwd)
    expect(readFileSync(join(cwd, ".prettierignore"), "utf8")).toBe(before)
    expect(before.match(/\.tasks\//g)).toHaveLength(1)
  })

  it("package.json 声明 prettier 依赖时视作启用，写入排除行", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-dep-"))
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "host", devDependencies: { prettier: "^3.0.0" } }), "utf8")
    initWorkspace(".tasks", cwd)
    expect(readFileSync(join(cwd, ".prettierignore"), "utf8")).toContain(".tasks/")
  })

  it("未见 prettier 迹象时不写入 .prettierignore", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-nosign-"))
    const report = initWorkspace(".tasks", cwd)
    expect(existsSync(join(cwd, ".prettierignore"))).toBe(false)
    const product = report.products.find((p) => p.target === ".prettierignore")
    expect(product?.action).toBe("skipped")
    expect(product?.hint).toContain("重跑 toolkit task init")
  })

  it("已有 .prettierignore 时追加排除行并保留原内容", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-append-"))
    writeFileSync(join(cwd, ".prettierrc"), "{}", "utf8")
    writeFileSync(join(cwd, ".prettierignore"), "dist\n", "utf8")
    const report = initWorkspace(".tasks", cwd)
    const content = readFileSync(join(cwd, ".prettierignore"), "utf8")
    expect(content.startsWith("dist\n")).toBe(true)
    expect(content).toContain(".tasks/")
    expect(report.products.find((p) => p.target === ".prettierignore")?.action).toBe("appended")
  })

  it("已有等价排除写法（前导斜杠）时视为已覆盖，保持不动", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-equiv-"))
    writeFileSync(join(cwd, ".prettierrc"), "{}", "utf8")
    writeFileSync(join(cwd, ".prettierignore"), "/.tasks\n", "utf8")
    const report = initWorkspace(".tasks", cwd)
    expect(readFileSync(join(cwd, ".prettierignore"), "utf8")).toBe("/.tasks\n")
    expect(report.products.find((p) => p.target === ".prettierignore")?.action).toBe("kept")
  })

  it("任务区落在仓库外（绝对路径）时不写入排除行", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-outer-"))
    const outer = tempDir("fxts-tk-init-pre-outer-tasks-")
    track({ cwd: outer })
    writeFileSync(join(cwd, ".prettierrc"), "{}", "utf8")
    const report = initWorkspace(outer, cwd)
    expect(existsSync(join(cwd, ".prettierignore"))).toBe(false)
    expect(report.products.find((p) => p.target === ".prettierignore")?.action).toBe("skipped")
  })

  it("源仓库现场不写入 .prettierignore 托管", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-src-"))
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "@fxri/toolkit", version: "0.0.0" }), "utf8")
    writeFileSync(join(cwd, ".prettierrc"), "{}", "utf8")
    const report = initWorkspace(".tasks", cwd)
    expect(existsSync(join(cwd, ".prettierignore"))).toBe(false)
    expect(report.products.find((p) => p.target === ".prettierignore")?.action).toBe("skipped")
  })

  it("自定义 --dir 时排除行取实际任务目录名", () => {
    const { cwd } = track(runInDir("fxts-tk-init-pre-dir-"))
    writeFileSync(join(cwd, ".prettierrc"), "{}", "utf8")
    initWorkspace("work", cwd)
    expect(readFileSync(join(cwd, ".prettierignore"), "utf8")).toContain("work/")
  })
})

describe("initWorkspace prepare 刷新钩子", () => {
  const PREPARE = "toolkit skill install --scope project --refresh"
  const pkgPath = (cwd: string): string => join(cwd, "package.json")
  const writePkg = (cwd: string, pkg: unknown): void => writeFileSync(pkgPath(cwd), `${JSON.stringify(pkg, null, 2)}\n`, "utf8")
  const pkgProduct = (report: ReturnType<typeof initWorkspace>) => report.products.find((p) => p.target === "package.json")

  it("本地依赖存在且无 scripts 字段：补建 scripts.prepare，报告为更新", () => {
    const { cwd } = track(runInDir("fxts-tk-init-prep-none-"))
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const report = initWorkspace(".tasks", cwd)
    expect(pkgProduct(report)?.action).toBe("updated")
    const pkg = JSON.parse(readFileSync(pkgPath(cwd), "utf8")) as { scripts: Record<string, string> }
    expect(pkg.scripts.prepare).toBe(PREPARE)
  })

  it("已有 scripts：最小插入 prepare，保留其余脚本与字段", () => {
    const { cwd } = track(runInDir("fxts-tk-init-prep-merge-"))
    writePkg(cwd, { name: "demo", scripts: { build: "tsc" }, devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const report = initWorkspace(".tasks", cwd)
    expect(pkgProduct(report)?.action).toBe("updated")
    const pkg = JSON.parse(readFileSync(pkgPath(cwd), "utf8")) as { scripts: Record<string, string> }
    expect(pkg.scripts.build).toBe("tsc")
    expect(pkg.scripts.prepare).toBe(PREPARE)
  })

  it("已有等价 prepare 钩子：保持不动", () => {
    const { cwd } = track(runInDir("fxts-tk-init-prep-kept-"))
    writePkg(cwd, { name: "demo", scripts: { prepare: "toolkit skill install --refresh" }, devDependencies: { "@fxri/toolkit": "^1.0.0" } })
    const before = readFileSync(pkgPath(cwd), "utf8")

    const report = initWorkspace(".tasks", cwd)
    expect(pkgProduct(report)?.action).toBe("kept")
    expect(readFileSync(pkgPath(cwd), "utf8")).toBe(before)
  })

  it("旧版 prepare 钩子：原地升级为只刷新已有产物", () => {
    const { cwd } = track(runInDir("fxts-tk-init-prep-legacy-"))
    writePkg(cwd, { name: "demo", scripts: { prepare: "toolkit skills install --scope project" }, devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const report = initWorkspace(".tasks", cwd)
    expect(pkgProduct(report)?.action).toBe("updated")
    const pkg = JSON.parse(readFileSync(pkgPath(cwd), "utf8")) as { scripts: Record<string, string> }
    expect(pkg.scripts.prepare).toBe(PREPARE)
  })

  it("已有非等价 prepare 钩子：跳过并提示，不改写", () => {
    const { cwd } = track(runInDir("fxts-tk-init-prep-foreign-"))
    writePkg(cwd, { name: "demo", scripts: { prepare: "husky install" }, devDependencies: { "@fxri/toolkit": "^1.0.0" } })
    const before = readFileSync(pkgPath(cwd), "utf8")

    const report = initWorkspace(".tasks", cwd)
    const product = pkgProduct(report)
    expect(product?.action).toBe("skipped")
    expect(product?.hint).toContain(PREPARE)
    expect(readFileSync(pkgPath(cwd), "utf8")).toBe(before)
  })

  it("--no-hooks：跳过写入且不改动文件", () => {
    const { cwd } = track(runInDir("fxts-tk-init-prep-nohooks-"))
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })
    const before = readFileSync(pkgPath(cwd), "utf8")

    const report = initWorkspace(".tasks", cwd, { hooks: false })
    const product = pkgProduct(report)
    expect(product?.action).toBe("skipped")
    expect(product?.detail).toContain("--no-hooks")
    expect(readFileSync(pkgPath(cwd), "utf8")).toBe(before)
  })

  it("未声明本地依赖：跳过并提示手工写法", () => {
    const { cwd } = track(runInDir("fxts-tk-init-prep-nodep-"))
    writePkg(cwd, { name: "demo", scripts: { build: "tsc" } })

    const report = initWorkspace(".tasks", cwd)
    const product = pkgProduct(report)
    expect(product?.action).toBe("skipped")
    expect(product?.hint).toContain(PREPARE)
    const pkg = JSON.parse(readFileSync(pkgPath(cwd), "utf8")) as { scripts: Record<string, string> }
    expect(pkg.scripts.prepare).toBeUndefined()
  })

  it("package.json 不存在或解析失败：跳过并说明原因", () => {
    const noFile = track(runInDir("fxts-tk-init-prep-nofile-"))
    expect(pkgProduct(initWorkspace(".tasks", noFile.cwd))?.detail).toContain("不存在")

    const broken = track(runInDir("fxts-tk-init-prep-badjson-"))
    writeFileSync(pkgPath(broken.cwd), "{ not json", "utf8")
    expect(pkgProduct(initWorkspace(".tasks", broken.cwd))?.detail).toContain("解析失败")
  })

  it("源仓库（package.json name 为 @fxri/toolkit）：跳过写入", () => {
    const { cwd } = track(runInDir("fxts-tk-init-prep-src-"))
    writePkg(cwd, { name: "@fxri/toolkit", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const report = initWorkspace(".tasks", cwd)
    const product = pkgProduct(report)
    expect(product?.action).toBe("skipped")
    expect(product?.detail).toContain("源仓库")
  })
})

describe("initWorkspace 发布型包误打包提醒", () => {
  const pkgPath = (cwd: string): string => join(cwd, "package.json")
  const writePkg = (cwd: string, pkg: unknown): void => writeFileSync(pkgPath(cwd), `${JSON.stringify(pkg, null, 2)}\n`, "utf8")
  const writePkgRaw = (cwd: string, raw: string): void => writeFileSync(pkgPath(cwd), raw, "utf8")

  it("未标 private 且无 files：提示发布型包误打包风险，清单含内置任务区", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-open-"))
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const report = initWorkspace(".tasks", cwd)
    expect(report.publishRiskHint).toContain("npm pack")
    expect(report.publishRiskHint).toContain(".tasks/")
  })

  it("--no-hooks：判据与钩子写入无关，同样提示", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-nohooks-"))
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const report = initWorkspace(".tasks", cwd, { hooks: false })
    expect(report.products.find((p) => p.target === "package.json")?.action).toBe("skipped")
    expect(report.publishRiskHint).toContain("npm pack")
  })

  it("未声明本地依赖（钩子 skipped）：同样提示", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-nodep-"))
    writePkg(cwd, { name: "demo", scripts: { build: "tsc" } })

    const report = initWorkspace(".tasks", cwd)
    expect(report.products.find((p) => p.target === "package.json")?.action).toBe("skipped")
    expect(report.publishRiskHint).toContain("npm pack")
  })

  it("非等价 prepare（skipped）：同样提示", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-customhook-"))
    writePkg(cwd, { name: "demo", scripts: { prepare: "husky install" }, devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const report = initWorkspace(".tasks", cwd)
    expect(report.products.find((p) => p.target === "package.json")?.action).toBe("skipped")
    expect(report.publishRiskHint).toContain("npm pack")
  })

  it("已标 private：不提示", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-private-"))
    writePkg(cwd, { name: "demo", private: true, devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    expect(initWorkspace(".tasks", cwd).publishRiskHint).toBeUndefined()
  })

  it("有 files 白名单：不提示", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-files-"))
    writePkg(cwd, { name: "demo", files: ["dist"], devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    expect(initWorkspace(".tasks", cwd).publishRiskHint).toBeUndefined()
  })

  it("package.json 不存在：不提示", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-nopkg-"))
    expect(initWorkspace(".tasks", cwd).publishRiskHint).toBeUndefined()
  })

  it("package.json 解析失败：不提示", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-badjson-"))
    writePkgRaw(cwd, "{ not valid json")
    expect(initWorkspace(".tasks", cwd).publishRiskHint).toBeUndefined()
  })

  it("任务区外置（相对路径）：清单不含任务目录、仍列另两项", () => {
    const parent = tempDir("fxts-tk-init-risk-ext-")
    dirs.push(parent)
    const cwd = join(parent, "proj")
    mkdirSync(cwd)
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const hint = initWorkspace("../tasks-ext", cwd).publishRiskHint
    expect(hint).toContain(".agents/skills/")
    expect(hint).toContain(".toolkit/")
    expect(hint).not.toContain("tasks-ext")
  })

  it("任务区外置（绝对路径）：清单不含任务目录", () => {
    const parent = tempDir("fxts-tk-init-risk-abs-")
    dirs.push(parent)
    const cwd = join(parent, "proj")
    mkdirSync(cwd)
    const ext = join(parent, "tasks-abs")
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const hint = initWorkspace(ext, cwd).publishRiskHint
    expect(hint).toContain(".agents/skills/")
    expect(hint).not.toContain("tasks-abs")
  })

  it("现有候选技能目录：清单逐项列出该目录（入口薄壳落点）", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-candir-"))
    mkdirSync(join(cwd, ".claude", "skills"), { recursive: true })
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const hint = initWorkspace(".tasks", cwd).publishRiskHint ?? ""
    expect(hint).toContain(".claude/skills/")
    expect(hint).toContain(".agents/skills/")
    expect(hint).toContain(".toolkit/")
  })

  it("多候选技能目录并存：清单全部列出", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-multidir-"))
    mkdirSync(join(cwd, ".windsurf", "skills"), { recursive: true })
    mkdirSync(join(cwd, ".trae", "skills"), { recursive: true })
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const hint = initWorkspace(".tasks", cwd).publishRiskHint ?? ""
    expect(hint).toContain(".windsurf/skills/")
    expect(hint).toContain(".trae/skills/")
  })

  it(".agents/skills 同为真源与候选：清单只出现一次（去重）", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-dedup-"))
    mkdirSync(join(cwd, ".agents", "skills"), { recursive: true })
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const hint = initWorkspace(".tasks", cwd).publishRiskHint ?? ""
    expect(hint.split(".agents/skills/").length - 1).toBe(1)
  })

  it("提醒独立于产物列表：不出现在任何 product 的 hint 中", () => {
    const { cwd } = track(runInDir("fxts-tk-init-risk-detached-"))
    writePkg(cwd, { name: "demo", devDependencies: { "@fxri/toolkit": "^1.0.0" } })

    const report = initWorkspace(".tasks", cwd)
    expect(report.publishRiskHint).toBeTruthy()
    for (const p of report.products) expect(p.hint ?? "").not.toContain("npm pack")
  })
})

// 清理全部临时目录
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe("任务目录基准", () => {
  it("CLI 相对路径以项目根为基准解析", () => {
    const root = tempDir("fxts-tk-taskspath-")
    const sub = join(root, "packages", "app")
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(root, ".toolkitrc.json"), "{}\n", "utf8")
    track({ cwd: root })
    // 子目录执行时仍回到项目根解析，避免同一项目另起一套任务区
    expect(resolveTasksPath("work", sub)).toBe(join(root, "work"))
  })

  it("绝对路径原样使用", () => {
    const root = tempDir("fxts-tk-taskspath-abs-")
    const sub = join(root, "packages", "app")
    const abs = join(root, "elsewhere", "tasks")
    mkdirSync(sub, { recursive: true })
    track({ cwd: root })
    expect(resolveTasksPath(abs, sub)).toBe(abs)
  })
})
