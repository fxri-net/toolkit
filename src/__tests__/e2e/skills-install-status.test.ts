import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs"

import { join } from "node:path"

import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { AGENT_SKILL_DIRS, PROJECT_SOURCE_DIR, autoLinkSkills, buildSkillShell, installProjectSkills, installSkills, listPackageSkills, planProjectSkills, projectSkillsStatus, projectStateFile, readSkillDescription, readSkillShellVersion, readSkillsState, removeProjectSkills, removeSkills, resetSkillsRootCache, setPackageRootForTest, skillsLinkDir, skillPackageDir, skillSourceDir, skillStateFile, skillsStatus } from "../../skill"

import { tempDir } from "../helpers"

// 软链类型：Windows 必须用 junction（免管理员、免开发者模式）
const LINK_TYPE = process.platform === "win32" ? "junction" : "dir"

// 临时 home（本文件所有用例的注入点）
let home = ""

// 用例前的 CI 环境值：autoLink 在 CI 下跳过，需临时清空避免宿主环境影响断言
let savedCI: string | undefined

// 主目标目录 ~/.agents/skills
function primaryDir(): string {
  return join(home, ".agents", "skills")
}

// 内置快照表里某个 agent 的技能目录（相对 home 展开为绝对路径）
function agentDir(name: string): string {
  const entry = AGENT_SKILL_DIRS.find((a) => a.name === name)
  if (!entry) throw new Error(`内置快照表缺少 agent：${name}`)
  return join(home, entry.dir)
}

// 手工写状态文件：模拟上一次 install 的留痕，供 status / remove / autoLink 用例构造现场
function writeState(targets: Array<{ dir: string; links?: string[]; copies?: string[] }>): void {
  mkdirSync(join(home, ".agents"), { recursive: true })
  const now = new Date().toISOString()
  const data = { version: 1, updatedAt: now, targets: targets.map((t) => ({ dir: t.dir, updatedAt: now, links: t.links ?? [], copies: t.copies ?? [] })) }
  writeFileSync(skillStateFile(), `${JSON.stringify(data, null, 2)}\n`, "utf8")
}

// 取状态文件里某个目标目录的登记（新结构 sources → targets）
function stateTarget(dir: string) {
  const state = readSkillsState()
  for (const source of Object.values(state?.sources ?? {})) {
    const target = source.targets.find((entry) => entry.dir === dir)
    if (target) return target
  }
  return undefined
}

// 取状态文件里某个目标目录的条目名，可按产物形态过滤
function stateEntries(dir: string, mode?: "link" | "copy" | "shell"): string[] {
  return (stateTarget(dir)?.entries ?? []).filter((entry) => !mode || entry.mode === mode).map((entry) => entry.name)
}

// 判定 dest 是否为指向 source 的软链（junction 的 readlink 带尾分隔符，需剥掉再比较）
function isLinkTo(dest: string, source: string): boolean {
  if (!lstatSync(dest).isSymbolicLink()) return false
  const target = readlinkSync(dest).replace(/[\\/]+$/, "")
  return target === source.replace(/[\\/]+$/, "")
}

// 取某目标目录下单个技能的现场状态
function stateOf(dir: string, name: string): string | undefined {
  const target = skillsStatus().targets.find((t) => t.dir === dir)
  return target?.items.find((i) => i.name === name)?.state
}

// 取安装报告里某类目标的结果
function targetOf(report: ReturnType<typeof installSkills>, kind: "primary" | "agent" | "custom") {
  const found = report.targets.find((t) => t.kind === kind)
  if (!found) throw new Error(`安装报告缺少目标类型：${kind}`)
  return found
}

beforeEach(() => {
  home = tempDir("fxts-tk-skills-")
  setHomeDirForTest(home)
  resetToolkitConfigCache()
  resetSkillsRootCache()
  savedCI = process.env.CI
  delete process.env.CI
})

afterEach(() => {
  if (savedCI === undefined) delete process.env.CI
  else process.env.CI = savedCI
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  resetSkillsRootCache()
  rmSync(home, { recursive: true, force: true })
})
describe("包根与技能真源定位", () => {
  it("包根指向本仓库，真源为包内 skills/", () => {
    const root = skillPackageDir()
    expect(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name).toBe("@fxri/toolkit")
    expect(skillSourceDir()).toBe(join(root, "skills"))
  })

  it("列出包内技能且按名称排序（只认含 SKILL.md 的目录）", () => {
    const names = listPackageSkills().map((s) => s.name)
    expect(names).toContain("fxri-plan-task")
    expect(names).toContain("fxri-plan-recap")
    expect(names).toContain("fxri-release-changelog")
    expect(names).toContain("fxri-base-encoding")
    expect(names).toEqual([...names].sort())
    for (const skill of listPackageSkills()) {
      expect(existsSync(join(skill.dir, "SKILL.md"))).toBe(true)
    }
  })

  it("每个技能带真源声明版本（frontmatter metadata.version）且为语义化版本", () => {
    const skills = listPackageSkills()
    expect(skills.length).toBeGreaterThan(0)
    for (const skill of skills) {
      // 版本随技能进 `skills install` / `skills status` 报告，供与会话上下文已加载内容比对
      expect(skill.version).toMatch(/^\d+\.\d+\.\d+$/)
    }
  })
})

describe("链接锚点跨版本存活", () => {
  // 假技能名：与包内真实技能不重名，避免与真实真源混淆
  const FAKE_SKILL = "fxri-fake-skill"

  // pnpm 两种布局：moduleDir 为 .pnpm 所在层，entryDir 为稳定入口所在层
  // 项目内布局两者重合（.pnpm 就在 node_modules 下）；全局布局 .pnpm 在 <pnpm 全局>/<global 段>，入口在其 node_modules 下
  function globalLayout(): { moduleDir: string; entryDir: string } {
    const moduleDir = join(home, "pnpm", "global", "5")
    return { moduleDir, entryDir: join(moduleDir, "node_modules") }
  }

  function projectLayout(): { moduleDir: string; entryDir: string } {
    const moduleDir = join(home, "node_modules")
    return { moduleDir, entryDir: moduleDir }
  }

  // 在临时目录造一个 pnpm 布局的假包实体：<moduleDir>/.pnpm/<包目录>/node_modules/@fxri/toolkit/skills/<技能>/，返回其包根
  function layout(moduleDir: string, version: string): string {
    const pkgRoot = join(moduleDir, ".pnpm", `@fxri+toolkit@${version}`, "node_modules", "@fxri", "toolkit")
    const skillDir = join(pkgRoot, "skills", FAKE_SKILL)
    mkdirSync(skillDir, { recursive: true })
    writeFileSync(join(skillDir, "SKILL.md"), `---\nname: ${FAKE_SKILL}\nmetadata:\n  version: ${version}\n---\n\n# ${FAKE_SKILL} ${version}\n`, "utf8")
    return pkgRoot
  }

  // 把稳定入口重指到指定包实体（先摘旧链，模拟 pnpm 升级时对入口的改写）
  function pointEntry(entryDir: string, pkgRoot: string): void {
    const entry = join(entryDir, "@fxri", "toolkit")
    rmSync(entry, { recursive: true, force: true })
    mkdirSync(join(entryDir, "@fxri"), { recursive: true })
    symlinkSync(pkgRoot, entry, LINK_TYPE)
  }

  // 跑一遍「安装 → pnpm 升级换版本段 → 仅查询现场」全流程
  function runUpgrade(l: { moduleDir: string; entryDir: string }): void {
    const entry = join(l.entryDir, "@fxri", "toolkit")
    const v1Root = layout(l.moduleDir, "9.9.9")
    pointEntry(l.entryDir, v1Root)
    setPackageRootForTest(v1Root)

    // 安装：链接锚在稳定入口而非含版本段的包实体路径——后者会随 pnpm 剪除旧目录而失效
    installSkills()
    const dest = join(primaryDir(), FAKE_SKILL)
    expect(isLinkTo(dest, join(entry, "skills", FAKE_SKILL))).toBe(true)
    expect(readlinkSync(dest)).not.toContain("@fxri+toolkit@")
    expect(stateOf(primaryDir(), FAKE_SKILL)).toBe("link")

    // 模拟 pnpm 升级：新版本段落盘 → 稳定入口重指新版本 → 旧版本段被剪除
    const v2Root = layout(l.moduleDir, "10.0.0")
    pointEntry(l.entryDir, v2Root)
    rmSync(join(l.moduleDir, ".pnpm", "@fxri+toolkit@9.9.9"), { recursive: true, force: true })
    setPackageRootForTest(v2Root)

    expect(skillsLinkDir()).toBe(join(entry, "skills"))
    expect(stateOf(primaryDir(), FAKE_SKILL)).toBe("link")
    expect(readFileSync(join(dest, "SKILL.md"), "utf8")).toContain("10.0.0")
  }

  it("全局布局（.pnpm 与 node_modules 并列）：升级换版本段后链接不悬空，仅查询现场即报正常", () => {
    // 全局安装是本工具主用法，且此处 .pnpm 所在层目录名不是 node_modules，是稳定入口解析的易漏形态
    runUpgrade(globalLayout())
  })

  it("项目内布局（.pnpm 位于 node_modules 下）：升级换版本段后链接不悬空，仅查询现场即报正常", () => {
    runUpgrade(projectLayout())
  })

  it("存量旧指向（直指包实体）内容一致时不误报，也不破坏性重指", () => {
    const l = globalLayout()
    const pkgRoot = layout(l.moduleDir, "9.9.9")
    pointEntry(l.entryDir, pkgRoot)
    setPackageRootForTest(pkgRoot)
    // 造锚点改造前的现场：链接直指包实体路径，且已登记在本包状态文件
    mkdirSync(primaryDir(), { recursive: true })
    symlinkSync(join(pkgRoot, "skills", FAKE_SKILL), join(primaryDir(), FAKE_SKILL), LINK_TYPE)
    writeState([{ dir: primaryDir(), links: [FAKE_SKILL] }])
    // 内容与真源逐字一致即视为健康：既不误报，也不被自愈重指到当前运行源
    expect(stateOf(primaryDir(), FAKE_SKILL)).toBe("link")
    expect(autoLinkSkills()).toBe(0)
    expect(isLinkTo(join(primaryDir(), FAKE_SKILL), join(pkgRoot, "skills", FAKE_SKILL))).toBe(true)
  })

  it("异地软链内容不一致时仍判异常，由自愈重指回稳定入口", () => {
    const l = globalLayout()
    const pkgRoot = layout(l.moduleDir, "9.9.9")
    pointEntry(l.entryDir, pkgRoot)
    setPackageRootForTest(pkgRoot)
    // 另一处安装的同名技能（内容为旧版本）：路径不同且内容不一致，应判异常而非放行
    const other = join(home, "other-install", FAKE_SKILL)
    mkdirSync(other, { recursive: true })
    writeFileSync(join(other, "SKILL.md"), `---\nname: ${FAKE_SKILL}\nmetadata:\n  version: 0.0.1\n---\n\n# ${FAKE_SKILL} 0.0.1\n`, "utf8")
    mkdirSync(primaryDir(), { recursive: true })
    symlinkSync(other, join(primaryDir(), FAKE_SKILL), LINK_TYPE)
    writeState([{ dir: primaryDir(), links: [FAKE_SKILL] }])
    expect(stateOf(primaryDir(), FAKE_SKILL)).toBe("wrong")
    expect(autoLinkSkills()).toBe(1)
    expect(isLinkTo(join(primaryDir(), FAKE_SKILL), join(l.entryDir, "@fxri", "toolkit", "skills", FAKE_SKILL))).toBe(true)
  })
})

describe("installSkills 安装", () => {
  it("--dry-run 只预演：报告将新建，但不落任何文件", () => {
    const report = installSkills({ dryRun: true })
    const primary = targetOf(report, "primary")
    expect(primary.created).toEqual(report.skills)
    expect(primary.links).toEqual(report.skills)
    expect(existsSync(primaryDir())).toBe(false)
    expect(existsSync(skillStateFile())).toBe(false)
  })

  it("默认软链到真源并写入状态文件", () => {
    const report = installSkills()
    const primary = targetOf(report, "primary")
    expect(primary.created).toEqual(report.skills)
    for (const name of report.skills) {
      expect(isLinkTo(join(primaryDir(), name), join(skillSourceDir(), name))).toBe(true)
    }
    const primaryState = readSkillsState()?.sources["toolkit"]?.targets[0]
    expect(primaryState?.dir).toBe(primaryDir())
    expect(stateEntries(primaryDir(), "link")).toEqual(report.skills)
    expect(stateEntries(primaryDir(), "copy")).toEqual([])
  })

  it("重复安装幂等：已就绪的链接整体跳过", () => {
    installSkills()
    const second = installSkills()
    const primary = targetOf(second, "primary")
    expect(primary.skipped).toEqual(second.skills)
    expect(primary.created).toHaveLength(0)
    expect(primary.updated).toHaveLength(0)
  })

  it("--copy 写副本，重复安装内容一致时跳过", () => {
    const report = installSkills({ copy: true })
    const primary = targetOf(report, "primary")
    expect(primary.copies).toEqual(report.skills)
    expect(lstatSync(join(primaryDir(), report.skills[0]!)).isSymbolicLink()).toBe(false)
    const second = installSkills({ copy: true })
    expect(targetOf(second, "primary").skipped).toEqual(second.skills)
  })

  it("副本内容漂移后重跑安装会重建为真源内容，预演只记更新不落盘", () => {
    const report = installSkills({ copy: true })
    const name = report.skills[0]!
    const dest = join(primaryDir(), name, "SKILL.md")
    writeFileSync(dest, "drifted", "utf8")
    const preview = installSkills({ copy: true, dryRun: true })
    expect(targetOf(preview, "primary").updated).toContain(name)
    expect(readFileSync(dest, "utf8")).toBe("drifted")
    const again = installSkills({ copy: true })
    expect(targetOf(again, "primary").updated).toContain(name)
    expect(readFileSync(dest, "utf8")).toBe(readFileSync(join(skillSourceDir(), name, "SKILL.md"), "utf8"))
  })

  it("同名普通文件视为冲突默认跳过，status 报冲突", () => {
    const name = listPackageSkills()[0]!.name
    mkdirSync(primaryDir(), { recursive: true })
    writeFileSync(join(primaryDir(), name), "not a skill", "utf8")
    expect(targetOf(installSkills(), "primary").conflicts).toContain(name)
    expect(readFileSync(join(primaryDir(), name), "utf8")).toBe("not a skill")
    expect(stateOf(primaryDir(), name)).toBe("conflict")
  })

  it("同名用户自装目录默认不覆盖，--force 才重建", () => {
    const name = listPackageSkills()[0]!.name
    const dest = join(primaryDir(), name)
    mkdirSync(dest, { recursive: true })
    writeFileSync(join(dest, "SKILL.md"), "user made", "utf8")
    expect(targetOf(installSkills(), "primary").conflicts).toContain(name)
    expect(readFileSync(join(dest, "SKILL.md"), "utf8")).toBe("user made")
    const forced = installSkills({ force: true })
    expect(targetOf(forced, "primary").updated).toContain(name)
    expect(isLinkTo(dest, join(skillSourceDir(), name))).toBe(true)
  })

  it("指向别处的链接在 status 报错并在下次安装重建", () => {
    const name = listPackageSkills()[0]!.name
    mkdirSync(primaryDir(), { recursive: true })
    const other = join(home, "other")
    mkdirSync(other, { recursive: true })
    symlinkSync(other, join(primaryDir(), name), LINK_TYPE)
    expect(stateOf(primaryDir(), name)).toBe("wrong")
    expect(targetOf(installSkills(), "primary").updated).toContain(name)
    expect(isLinkTo(join(primaryDir(), name), join(skillSourceDir(), name))).toBe(true)
  })

  it("悬空链接在 status 报悬空并在下次安装重建", () => {
    const ghost = "fxri-ghost"
    mkdirSync(primaryDir(), { recursive: true })
    // 真源缺失的链接：指向包内不存在的技能目录，且由状态文件记载使其纳入比对
    symlinkSync(join(skillSourceDir(), ghost), join(primaryDir(), ghost), LINK_TYPE)
    writeState([{ dir: primaryDir(), links: [ghost] }])
    expect(stateOf(primaryDir(), ghost)).toBe("dangling")
    const report = installSkills()
    expect(report.skills).not.toContain(ghost)
  })

  it("agent 配置目录存在时其技能目录一并安装，未安装的 agent 只报告不造目录", () => {
    mkdirSync(join(home, ".claude"), { recursive: true })
    const report = installSkills()
    const claude = report.targets.find((t) => t.dir === agentDir("claude-code"))
    expect(claude?.created).toEqual(report.skills)
    expect(existsSync(join(agentDir("claude-code"), report.skills[0]!, "SKILL.md"))).toBe(true)
    expect(report.skippedTargets.some((t) => t.dir === agentDir("cursor"))).toBe(true)
    expect(existsSync(join(home, ".codex"))).toBe(false)
  })

  it("--dir 兜底安装到未收录的目录，且后续安装不丢历史记录", () => {
    const extra = join(home, "custom-skills")
    const report = installSkills({ dirs: [extra] })
    expect(targetOf(report, "custom").created).toEqual(report.skills)
    expect(existsSync(join(extra, report.skills[0]!, "SKILL.md"))).toBe(true)
    installSkills()
    expect(stateTarget(extra)).toBeTruthy()
    removeSkills()
    expect(existsSync(join(extra, report.skills[0]!))).toBe(false)
  })

  it("自定义全局目标在 status 中给出回收风险提示，内置目标不提示", () => {
    const extra = join(home, "custom-skills")
    installSkills({ dirs: [extra] })
    const status = skillsStatus()
    expect(status.targetWarnings.some((item) => item.dir === extra && item.message.includes("可能回收"))).toBe(true)
    expect(status.targetWarnings.some((item) => item.dir === primaryDir())).toBe(false)
  })
})

describe("autoLinkSkills 实体产物开关", () => {
  // 关闭替换：写入旧段名 skills.autoLinkReplaceForeign=false（段级迁移为 skill 后生效）并清缓存
  function disableReplaceForeign(): void {
    writeFileSync(join(home, ".toolkitrc.json"), JSON.stringify({ skills: { autoLinkReplaceForeign: false } }), "utf8")
    resetToolkitConfigCache()
  }

  // 把某技能的链接换成同名的实体目录（模拟用户自装技能占用同名路径）
  function replaceWithDir(name: string, content = "user made"): string {
    const dest = join(primaryDir(), name)
    rmSync(dest, { recursive: true, force: true })
    mkdirSync(dest, { recursive: true })
    writeFileSync(join(dest, "SKILL.md"), content, "utf8")
    return dest
  }

  it("开关关闭时实体目录一律不动，记录照留", () => {
    const installed = installSkills()
    const dest = replaceWithDir(installed.skills[0]!, "user dir")
    disableReplaceForeign()
    expect(autoLinkSkills()).toBe(0)
    expect(lstatSync(dest).isSymbolicLink()).toBe(false)
    expect(readFileSync(join(dest, "SKILL.md"), "utf8")).toBe("user dir")
    expect(stateEntries(primaryDir(), "link")).toContain(installed.skills[0])
  })

  it("开关关闭时普通文件一律不动", () => {
    const installed = installSkills()
    const dest = join(primaryDir(), installed.skills[0]!)
    rmSync(dest, { recursive: true, force: true })
    writeFileSync(dest, "plain file", "utf8")
    disableReplaceForeign()
    expect(autoLinkSkills()).toBe(0)
    expect(lstatSync(dest).isSymbolicLink()).toBe(false)
    expect(readFileSync(dest, "utf8")).toBe("plain file")
    expect(stateEntries(primaryDir(), "link")).toContain(installed.skills[0])
  })

  it("开关关闭只豁免实体产物：悬空与指向错误仍重建，实体记录随写盘保留", () => {
    const installed = installSkills()
    const dirName = installed.skills[0]!
    const goneName = installed.skills[1]!
    const wrongName = installed.skills[2]!
    const foreign = replaceWithDir(dirName, "user dir")
    rmSync(join(primaryDir(), goneName), { recursive: true, force: true })
    rmSync(join(primaryDir(), wrongName), { recursive: true, force: true })
    const other = join(home, "other")
    mkdirSync(other, { recursive: true })
    symlinkSync(other, join(primaryDir(), wrongName), LINK_TYPE)
    disableReplaceForeign()
    expect(autoLinkSkills()).toBe(2)
    // 同轮有修复落盘时，被豁免的实体目录记录不能被写掉
    const links = stateEntries(primaryDir(), "link")
    expect(links).toContain(dirName)
    expect(links).toContain(goneName)
    expect(links).toContain(wrongName)
    expect(lstatSync(foreign).isSymbolicLink()).toBe(false)
    expect(readFileSync(join(foreign, "SKILL.md"), "utf8")).toBe("user dir")
    expect(isLinkTo(join(primaryDir(), goneName), join(skillSourceDir(), goneName))).toBe(true)
    expect(isLinkTo(join(primaryDir(), wrongName), join(skillSourceDir(), wrongName))).toBe(true)
  })

  it("未配置开关时实体目录默认不动，并上报非本包条目", () => {
    const installed = installSkills()
    const dest = replaceWithDir(installed.skills[0]!, "user dir")
    const foreign: string[] = []
    expect(autoLinkSkills({ onForeignEntry: (name) => foreign.push(name) })).toBe(0)
    expect(lstatSync(dest).isSymbolicLink()).toBe(false)
    expect(readFileSync(join(dest, "SKILL.md"), "utf8")).toBe("user dir")
    expect(foreign).toEqual([installed.skills[0]])
  })

  it("显式开启替换时实体目录被清理重建（旧行为可恢复）", () => {
    const installed = installSkills()
    const dest = replaceWithDir(installed.skills[0]!, "user dir")
    writeFileSync(join(home, ".toolkitrc.json"), JSON.stringify({ skills: { autoLinkReplaceForeign: true } }), "utf8")
    resetToolkitConfigCache()
    expect(autoLinkSkills()).toBe(1)
    expect(isLinkTo(dest, join(skillSourceDir(), installed.skills[0]!))).toBe(true)
  })
})

// 项目侧分发：真源恒为 <repo>/.agents/skills 唯一一份副本，其余已存在候选目录只落薄壳
describe("项目侧技能分发（真源副本 + 薄壳）", () => {
  // 各用例独立建临时项目目录，避免默认 cwd（真实仓库根）被写入
  let project = ""
  const projects: string[] = []

  // 真源副本里某技能的 SKILL.md 绝对路径
  function sourceSkillFile(root: string, name: string): string {
    return join(root, PROJECT_SOURCE_DIR, name, "SKILL.md")
  }

  // 薄壳目录里某技能的 SKILL.md 绝对路径
  function shellSkillFile(root: string, dir: string, name: string): string {
    return join(root, dir, name, "SKILL.md")
  }

  // 按真源派生的期望薄壳内容（复用真实实现，不在测试内重写转换逻辑）
  function expectedShell(skill: { name: string; dir: string }): string {
    return buildSkillShell(skill.name, PROJECT_SOURCE_DIR, readSkillDescription(skill.dir))
  }

  // 取体检报告里某目录下某技能的状态
  function stateIn(report: ReturnType<typeof projectSkillsStatus>, dir: string, name: string): string | undefined {
    return report.dirs.find((d) => d.dir === dir)?.items.find((i) => i.name === name)?.state
  }

  beforeEach(() => {
    project = mkdtempSync(join(home, "fxts-tk-proj-"))
    projects.push(project)
  })

  afterEach(() => {
    while (projects.length) rmSync(projects.pop()!, { recursive: true, force: true })
  })

  it("源仓库拒绝项目面安装、预演与卸载", () => {
    // 源仓库的 .agents/skills 是同名自举壳，复制副本会覆盖它并制造第二真源
    const repo = tempDir("fxts-tk-src-repo-")
    writeFileSync(join(repo, "package.json"), JSON.stringify({ name: "@fxri/toolkit" }), "utf8")
    mkdirSync(join(repo, ".agents", "skills"), { recursive: true })
    expect(() => installProjectSkills({ cwd: repo })).toThrow(/源仓库/)
    expect(() => planProjectSkills({ cwd: repo })).toThrow(/源仓库/)
    expect(() => removeProjectSkills({ cwd: repo })).toThrow(/源仓库/)
  })

  it("把包内技能写入仓库唯一真源，并在其余已存在候选目录落薄壳", () => {
    mkdirSync(join(project, ".windsurf", "skills"), { recursive: true })
    const skills = listPackageSkills()

    const report = installProjectSkills({ cwd: project })
    expect(report.source.dir).toBe(PROJECT_SOURCE_DIR)
    expect(report.source.created).toEqual(skills.map((s) => s.name))
    // 真源内容与包内真源逐字一致
    for (const s of skills) {
      expect(readFileSync(sourceSkillFile(project, s.name), "utf8")).toBe(readFileSync(join(s.dir, "SKILL.md"), "utf8"))
    }
    // 薄壳只落在已存在候选目录，内容由真源派生
    expect(report.shells.map((r) => r.dir)).toEqual([".windsurf/skills"])
    for (const s of skills) {
      expect(readFileSync(shellSkillFile(project, ".windsurf/skills", s.name), "utf8")).toBe(expectedShell(s))
    }
    // 未命中的候选目录如实报告，供按需补齐
    expect(report.missingDirs).toContain(".trae/skills")
    expect(report.missingDirs).not.toContain(PROJECT_SOURCE_DIR)
  })

  it("eve 的项目级目录 agent/skills 已存在时落薄壳", () => {
    mkdirSync(join(project, "agent", "skills"), { recursive: true })
    const report = installProjectSkills({ cwd: project })
    expect(report.shells.map((r) => r.dir)).toEqual(["agent/skills"])
    expect(report.missingDirs).not.toContain("agent/skills")
  })

  it("全局目录 .cursor/skills 与 .trae-cn/skills 不是项目级候选，已存在也不落薄壳", () => {
    mkdirSync(join(project, ".cursor", "skills"), { recursive: true })
    mkdirSync(join(project, ".trae-cn", "skills"), { recursive: true })
    const report = installProjectSkills({ cwd: project })
    expect(report.shells).toEqual([])
    expect(report.missingDirs).not.toContain(".cursor/skills")
    expect(report.missingDirs).not.toContain(".trae-cn/skills")
  })

  it("重复安装幂等：真源与薄壳均跳过，且不改写归属账", () => {
    mkdirSync(join(project, ".windsurf", "skills"), { recursive: true })
    installProjectSkills({ cwd: project })
    // 人为回拨 updatedAt：幂等安装若重写文件会覆盖该值
    const stateFile = projectStateFile(project)
    const state = JSON.parse(readFileSync(stateFile, "utf8"))
    state.updatedAt = "2000-01-01T00:00:00.000Z"
    writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`, "utf8")

    const names = listPackageSkills().map((s) => s.name)
    const again = installProjectSkills({ cwd: project })
    expect(again.source.skipped).toEqual(names)
    expect(again.shells[0]!.skipped).toEqual(names)
    // 账体无变化 → 不落盘，updatedAt 保持回拨值
    expect(JSON.parse(readFileSync(stateFile, "utf8")).updatedAt).toBe("2000-01-01T00:00:00.000Z")
  })

  it("薄壳按标记版本分流：同版或超前保持、漂移重写、无标记交人工", () => {
    mkdirSync(join(project, ".windsurf", "skills"), { recursive: true })
    installProjectSkills({ cwd: project })
    const skill = listPackageSkills()[0]!
    const file = shellSkillFile(project, ".windsurf/skills", skill.name)
    const expected = readFileSync(file, "utf8")
    const version = readSkillShellVersion(expected)!
    const install = () => installProjectSkills({ cwd: project })

    // 同版且内容一致 → 跳过
    expect(install().shells[0]!.skipped).toContain(skill.name)

    // 标记超前（壳由更新版 toolkit 生成）→ 不降级覆盖
    const ahead = expected.replace(`v${version} -->`, "v9.9 -->")
    writeFileSync(file, ahead, "utf8")
    expect(install().shells[0]!.skipped).toContain(skill.name)
    expect(readFileSync(file, "utf8")).toBe(ahead)

    // 同标记但内容漂移 → 就地重写回期望内容
    writeFileSync(file, `${expected}被人改动的尾巴\n`, "utf8")
    expect(install().shells[0]!.updated).toContain(skill.name)
    expect(readFileSync(file, "utf8")).toBe(expected)

    // 无标记（他人同名产物）→ 默认冲突不改写，--force 时重写
    writeFileSync(file, "---\nname: x\ndescription: 外来的\n---\n\n外来的壳\n", "utf8")
    expect(install().shells[0]!.conflicts).toContain(skill.name)
    expect(readFileSync(file, "utf8")).not.toBe(expected)
    expect(installProjectSkills({ cwd: project, force: true }).shells[0]!.updated).toContain(skill.name)
    expect(readFileSync(file, "utf8")).toBe(expected)
  })

  it("--dir 只接受仓库内取值，库外取值剔除并回报（降级不静默）", () => {
    const skill = listPackageSkills()[0]!
    const report = installProjectSkills({ cwd: project, dirs: ["../outside-skills", ".trae/skills"] })
    expect(report.ignoredDirs).toEqual(["../outside-skills"])
    expect(report.shells.map((r) => r.dir)).toContain(".trae/skills")
    expect(existsSync(shellSkillFile(project, ".trae/skills", skill.name))).toBe(true)
  })

  it("体检如实分辨真源与薄壳的 ready / drift / conflict / missing", () => {
    mkdirSync(join(project, ".windsurf", "skills"), { recursive: true })
    installProjectSkills({ cwd: project })
    const first = listPackageSkills()[0]!
    const second = listPackageSkills()[1]!

    const initial = projectSkillsStatus(project)
    expect(stateIn(initial, PROJECT_SOURCE_DIR, first.name)).toBe("ready")
    expect(stateIn(initial, ".windsurf/skills", first.name)).toBe("ready")

    // 真源被改动（有归属记录）→ drift
    writeFileSync(sourceSkillFile(project, first.name), "改动过的真源\n", "utf8")
    expect(stateIn(projectSkillsStatus(project), PROJECT_SOURCE_DIR, first.name)).toBe("drift")

    // 薄壳被改动（保留标记）→ drift
    writeFileSync(shellSkillFile(project, ".windsurf/skills", first.name), `${expectedShell(first)}尾巴\n`, "utf8")
    expect(stateIn(projectSkillsStatus(project), ".windsurf/skills", first.name)).toBe("drift")

    // 未登记的候选目录里无标记同名产物 → conflict
    mkdirSync(join(project, ".trae", "skills", second.name), { recursive: true })
    writeFileSync(shellSkillFile(project, ".trae/skills", second.name), "# 外来技能\n", "utf8")
    expect(stateIn(projectSkillsStatus(project), ".trae/skills", second.name)).toBe("conflict")

    // 真源条目缺失 → missing
    rmSync(join(project, PROJECT_SOURCE_DIR, second.name), { recursive: true, force: true })
    expect(stateIn(projectSkillsStatus(project), PROJECT_SOURCE_DIR, second.name)).toBe("missing")
  })

  it("卸载只清账内产物，回收空目录并删除归属账；二次调用报未安装", () => {
    mkdirSync(join(project, ".windsurf", "skills"), { recursive: true })
    installProjectSkills({ cwd: project })
    const names = listPackageSkills().map((s) => s.name)

    const report = removeProjectSkills({ cwd: project })
    expect(report.dirs.find((d) => d.kind === "source")!.removed).toEqual(names)
    expect(report.dirs.find((d) => d.kind === "shell")!.removed).toEqual(names)
    expect(report.reclaimed).toEqual(expect.arrayContaining([PROJECT_SOURCE_DIR, ".windsurf/skills"]))
    expect(report.stateRemoved).toBe(true)
    expect(existsSync(projectStateFile(project))).toBe(false)
    expect(existsSync(join(project, PROJECT_SOURCE_DIR))).toBe(false)

    expect(removeProjectSkills({ cwd: project }).stateExists).toBe(false)
  })

  it("卸载遇内容被改动的真源条目时跳过，交人工确认并保留归属账", () => {
    installProjectSkills({ cwd: project })
    const skill = listPackageSkills()[0]!
    writeFileSync(sourceSkillFile(project, skill.name), "被我改过\n", "utf8")

    const report = removeProjectSkills({ cwd: project })
    expect(report.dirs.find((d) => d.kind === "source")!.skippedForeign).toContain(skill.name)
    expect(existsSync(join(project, PROJECT_SOURCE_DIR, skill.name))).toBe(true)
    expect(report.stateRemoved).toBe(false)
    expect(existsSync(projectStateFile(project))).toBe(true)
  })
})
