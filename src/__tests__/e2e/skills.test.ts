// skills 包内分发：目标解析、安装（软链 / 副本 / 幂等 / 冲突）、现场状态、卸载与链接自愈
// 用例统一把 home 注入独立临时目录，产物只落在临时目录，绝不触碰真实用户全局技能目录
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

import { execFileSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"

import { join } from "node:path"

import { pathToFileURL } from "node:url"

import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { AGENT_SKILL_DIRS, autoLinkSkills, findSkillVersionMismatches, hasGlobalSkillsInstalled, installProjectSkills, installSkills, listPackageSkills, planProjectSkills, planSkills, pnpmStableEntry, readSkillBodyVersion, readSkillVersion, readSkillsState, removeSkills, resetSkillsRootCache, resolveCanonicalReaders, resolveSkillTargets, resolveSource, skillsLinkDir, skillPackageDir, skillSourceDir, skillStateFile, skillsStatus, skillTargetLabel, writeSkillsInstallConfig } from "../../skill"

import { tempDir } from "../helpers"

import { isSameDir } from "../../skill/source/paths"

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

// 内置快照表里某个 agent 的显示名
function agentLabel(name: string): string {
  const entry = AGENT_SKILL_DIRS.find((a) => a.name === name)
  if (!entry) throw new Error(`内置快照表缺少 agent：${name}`)
  return entry.label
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
// 目录内容比对：文本按同一性、二进制按字节；用于技能副本的幂等判断
describe("目录内容比对", () => {
  it("文本仅行尾不同视为一致，正文改动与二进制差异仍判不一致", () => {
    const a = tempDir("fxts-tk-samedir-a-")
    const b = tempDir("fxts-tk-samedir-b-")
    writeFileSync(join(a, "SKILL.md"), "# 标题\n正文\n", "utf8")
    writeFileSync(join(b, "SKILL.md"), "# 标题\r\n正文\r\n", "utf8")
    expect(isSameDir(a, b)).toBe(true)

    // 正文真改动不得被行尾归一吞掉
    writeFileSync(join(b, "SKILL.md"), "# 标题\r\n改过的正文\r\n", "utf8")
    expect(isSameDir(a, b)).toBe(false)

    // 二进制哪怕只差一字节也必须判不一致（含 NUL 即按字节比较）
    writeFileSync(join(b, "SKILL.md"), "# 标题\n正文\n", "utf8")
    writeFileSync(join(a, "logo.bin"), Buffer.from([0, 1, 2]))
    writeFileSync(join(b, "logo.bin"), Buffer.from([0, 1, 3]))
    expect(isSameDir(a, b)).toBe(false)
  })
})

describe("pnpmStableEntry 稳定入口解析", () => {
  it("项目内布局（.pnpm 位于 node_modules 下）推出不含版本段的入口目录", () => {
    const pkgRoot = join(home, "node_modules", ".pnpm", "@fxri+toolkit@1.10.3", "node_modules", "@fxri", "toolkit")
    mkdirSync(pkgRoot, { recursive: true })
    expect(pnpmStableEntry(pkgRoot)).toBe(join(home, "node_modules", "@fxri", "toolkit"))
  })

  it("全局布局（.pnpm 与 node_modules 并列）推出不含版本段的入口目录", () => {
    // 全局安装下 .pnpm 所在层是 <pnpm 全局>/<global 段>（目录名不是 node_modules），入口在其 node_modules 下
    const moduleDir = join(home, "pnpm", "global", "5")
    const pkgRoot = join(moduleDir, ".pnpm", "@fxri+toolkit@1.10.4", "node_modules", "@fxri", "toolkit")
    mkdirSync(pkgRoot, { recursive: true })
    expect(pnpmStableEntry(pkgRoot)).toBe(join(moduleDir, "node_modules", "@fxri", "toolkit"))
  })

  it("非 pnpm 布局（包实体即真实目录）返回空串", () => {
    const pkgRoot = join(home, "node_modules", "@fxri", "toolkit")
    mkdirSync(pkgRoot, { recursive: true })
    expect(pnpmStableEntry(pkgRoot)).toBe("")
  })

  it("本仓库根不在 node_modules/.pnpm 之下，锚点回落真源（两者等价）", () => {
    const pkgRoot = skillPackageDir()
    expect(pnpmStableEntry(pkgRoot)).toBe("")
    expect(skillsLinkDir()).toBe(skillSourceDir())
  })
})

describe("readSkillVersion 版本解析", () => {
  // 造一个只含 SKILL.md 的技能目录，返回其路径
  function skillDir(name: string, content: string): string {
    const dir = join(home, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "SKILL.md"), content, "utf8")
    return dir
  }

  it("取 frontmatter metadata.version（带或不带引号均可）", () => {
    expect(readSkillVersion(skillDir("quoted", '---\nname: quoted\nmetadata:\n  version: "1.2.3"\n  author: fxri\n---\n\n# quoted\n'))).toBe("1.2.3")
    expect(readSkillVersion(skillDir("plain", "---\nname: plain\nmetadata:\n  version: 2.0.0\n---\n"))).toBe("2.0.0")
  })

  it("容忍 UTF-8 BOM", () => {
    expect(readSkillVersion(skillDir("bom", "\uFEFF---\nname: bom\nmetadata:\n  version: 3.1.4\n---\n"))).toBe("3.1.4")
  })

  it("无 frontmatter / 未声明 metadata.version / 文件缺失时返回空串，不抛错", () => {
    expect(readSkillVersion(skillDir("no-fm", "# 无 frontmatter\n"))).toBe("")
    expect(readSkillVersion(skillDir("no-version", "---\nname: no-version\nmetadata:\n  author: fxri\n---\n"))).toBe("")
    expect(readSkillVersion(join(home, "not-exists"))).toBe("")
  })
})

describe("readSkillBodyVersion / findSkillVersionMismatches 版本双写位", () => {
  // 造一个只含 SKILL.md 的技能目录，返回其路径
  function bodySkillDir(name: string, content: string): string {
    const dir = join(home, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "SKILL.md"), content, "utf8")
    return dir
  }

  it("读取正文首部「> 本技能版本 x.y.z」声明值", () => {
    const dir = bodySkillDir("body-ok", "# 技能\n\n> 本技能版本 1.2.3（随 @fxri/toolkit 同批分发）。内容变更时同步递增。\n")
    expect(readSkillBodyVersion(dir)).toBe("1.2.3")
  })

  it("容忍 UTF-8 BOM，未声明 / 文件缺失时返回空串，不抛错", () => {
    expect(readSkillBodyVersion(bodySkillDir("body-bom", "\uFEFF# 技能\n\n> 本技能版本 3.1.4（随包分发）\n"))).toBe("3.1.4")
    expect(readSkillBodyVersion(bodySkillDir("body-none", "# 技能\n\n无版本声明\n"))).toBe("")
    expect(readSkillBodyVersion(join(home, "not-exists"))).toBe("")
  })

  it("双写位一致时不出项，不一致（含正文漏写）时报出比对值", () => {
    const ok = bodySkillDir("mm-ok", '---\nname: mm-ok\nmetadata:\n  version: "1.0.0"\n---\n\n> 本技能版本 1.0.0（随包分发）\n')
    const diff = bodySkillDir("mm-diff", '---\nname: mm-diff\nmetadata:\n  version: "1.0.1"\n---\n\n> 本技能版本 1.0.0（随包分发）\n')
    const missing = bodySkillDir("mm-missing", '---\nname: mm-missing\nmetadata:\n  version: "2.0.0"\n---\n\n无版本声明\n')
    const mismatches = findSkillVersionMismatches([
      { name: "mm-ok", dir: ok, version: "1.0.0", tier: "optional", requires: [], previousNames: [] },
      { name: "mm-diff", dir: diff, version: "1.0.1", tier: "optional", requires: [], previousNames: [] },
      { name: "mm-missing", dir: missing, version: "2.0.0", tier: "optional", requires: [], previousNames: [] },
    ])
    expect(mismatches).toEqual([
      { name: "mm-diff", frontmatter: "1.0.1", body: "1.0.0" },
      { name: "mm-missing", frontmatter: "2.0.0", body: "" },
    ])
  })

  it("未声明 frontmatter 版本（第三方技能）跳过比对，不误报", () => {
    const dir = bodySkillDir("mm-third", "# 第三方技能\n\n无版本声明\n")
    expect(findSkillVersionMismatches([{ name: "mm-third", dir, version: "", tier: "optional", requires: [], previousNames: [] }])).toEqual([])
  })

  it("包内全部技能双写位一致（仓库现场无漂移）", () => {
    expect(findSkillVersionMismatches(listPackageSkills())).toEqual([])
  })
})

describe("canonical 共读 agent", () => {
  it("只按 detect 判定：canonical 目录存在不代表共读 agent 已安装", () => {
    // ~/.agents 是主目标自身上级目录，恒存在；用它判可用会把全部共读 agent 误报为已安装
    mkdirSync(join(home, ".agents"), { recursive: true })
    expect(resolveCanonicalReaders()).toEqual([])
    expect(skillsStatus().canonicalReaders).toEqual([])
  })

  it("Codex / Pi 探测路径命中后列为共读 agent", () => {
    mkdirSync(join(home, ".codex"), { recursive: true })
    mkdirSync(join(home, ".pi/agent"), { recursive: true })
    expect(resolveCanonicalReaders()).toContainEqual({ name: "codex", label: agentLabel("codex") })
    expect(resolveCanonicalReaders()).toContainEqual({ name: "pi", label: agentLabel("pi") })
    // 与主目标同路径：不产生第二个写入目标
    expect(resolveSkillTargets().filter((t) => t.dir === primaryDir())).toHaveLength(1)
  })

  it("dsh 安装（~/.dsh 存在）后列为共读 agent，不进下发目标也不进 pendingAgents", () => {
    mkdirSync(join(home, ".dsh"), { recursive: true })
    const status = skillsStatus()
    expect(resolveCanonicalReaders()).toContainEqual({ name: "deepseek-harness", label: "DeepSeek Harness" })
    expect(status.canonicalReaders).toContainEqual({ name: "deepseek-harness", label: "DeepSeek Harness" })
    // 与主目标同路径：目标列表只有一条主目标，共读 agent 不会被当成待安装目标
    expect(status.targets.filter((t) => t.dir === primaryDir())).toHaveLength(1)
    expect(status.pendingAgents.some((a) => a.label === "DeepSeek Harness")).toBe(false)
  })
})

describe("hasGlobalSkillsInstalled 安装态探测", () => {
  it("无状态文件或状态文件损坏时视为未安装", () => {
    expect(hasGlobalSkillsInstalled()).toBe(false)
    mkdirSync(join(home, ".agents"), { recursive: true })
    writeFileSync(skillStateFile(), "{ 非法 json", "utf8")
    expect(hasGlobalSkillsInstalled()).toBe(false)
  })

  it("已登记目标但链接与副本均为空时仍视为未安装", () => {
    writeState([{ dir: primaryDir() }])
    expect(hasGlobalSkillsInstalled()).toBe(false)
  })

  it("任一目标的登记产物仍存在才算已安装", () => {
    mkdirSync(join(primaryDir(), "fxri-plan-task"), { recursive: true })
    writeState([{ dir: primaryDir(), links: ["fxri-plan-task"] }])
    expect(hasGlobalSkillsInstalled()).toBe(true)
    writeState([{ dir: primaryDir(), copies: ["fxri-plan-task"] }])
    expect(hasGlobalSkillsInstalled()).toBe(true)
    // 登记在但产物被删：登记不等于现场，回到未安装
    rmSync(join(primaryDir(), "fxri-plan-task"), { recursive: true, force: true })
    writeState([{ dir: primaryDir(), links: ["fxri-plan-task"] }])
    expect(hasGlobalSkillsInstalled()).toBe(false)
  })
})

describe("skillTargetLabel 反查显示名", () => {
  it("canonical 优先、agent 目录命中快照表、表外目标返回 null", () => {
    // 期望值取自真实解析结果，避免测试内复刻一份标签表
    expect(skillTargetLabel(primaryDir())).toBe(resolveSkillTargets()[0]!.label)
    const cursor = AGENT_SKILL_DIRS.find((a) => a.name === "cursor")
    if (!cursor) throw new Error("内置快照表缺少 agent：cursor")
    expect(skillTargetLabel(agentDir("cursor"))).toBe(".cursor/skills（Grok Build 桌面版）")
    expect(skillTargetLabel(join(home, "custom-skills"))).toBeNull()
  })
})

describe("removeSkills 精确清理", () => {
  it("无状态文件时为空操作", () => {
    const report = removeSkills()
    expect(report.stateExists).toBe(false)
    expect(report.targets).toHaveLength(0)
    expect(report.stateRemoved).toBe(false)
  })

  it("报告目标带显示名，与 install / status 同口径；表外目标回落为 null", () => {
    writeState([
      { dir: primaryDir(), links: ["fxri-plan-task"] },
      { dir: join(home, "custom-skills"), links: ["fxri-plan-task"] },
    ])
    const report = removeSkills({ dryRun: true })
    expect(report.targets[0]!.label).toBe(resolveSkillTargets()[0]!.label)
    expect(report.targets[1]!.label).toBeNull()
  })

  it("预演只报告不删除，正式卸载清空产物并删除状态文件", () => {
    const installed = installSkills({ copy: true })
    const preview = removeSkills({ dryRun: true })
    expect(preview.targets[0]!.removed).toEqual(installed.skills)
    expect(existsSync(join(primaryDir(), installed.skills[0]!, "SKILL.md"))).toBe(true)
    expect(existsSync(skillStateFile())).toBe(true)
    const done = removeSkills()
    expect(done.stateRemoved).toBe(true)
    expect(existsSync(skillStateFile())).toBe(false)
    expect(existsSync(join(primaryDir(), installed.skills[0]!))).toBe(false)
  })

  it("软链产物只摘链，不触碰包内真源", () => {
    const installed = installSkills()
    const name = installed.skills[0]!
    expect(lstatSync(join(primaryDir(), name)).isSymbolicLink()).toBe(true)
    removeSkills()
    expect(existsSync(join(skillSourceDir(), name, "SKILL.md"))).toBe(true)
  })

  it("现场被改动（指向别处 / 内容漂移 / 变成普通文件）时跳过并保留状态文件", () => {
    const installed = installSkills({ copy: true })
    const wrongName = installed.skills[0]!
    const driftName = installed.skills[1]!
    const fileLike = installed.skills[2]!
    rmSync(join(primaryDir(), wrongName), { recursive: true, force: true })
    const other = join(home, "other")
    mkdirSync(other, { recursive: true })
    symlinkSync(other, join(primaryDir(), wrongName), LINK_TYPE)
    writeFileSync(join(primaryDir(), driftName, "SKILL.md"), "drifted", "utf8")
    rmSync(join(primaryDir(), fileLike), { recursive: true, force: true })
    writeFileSync(join(primaryDir(), fileLike), "plain file", "utf8")
    const report = removeSkills()
    expect(report.targets[0]!.skippedForeign.sort()).toEqual([wrongName, driftName, fileLike].sort())
    expect(report.stateRemoved).toBe(false)
    expect(existsSync(skillStateFile())).toBe(true)
    expect(existsSync(join(primaryDir(), driftName))).toBe(true)
  })

  it("产物已被手动删除时计入缺失，仍按清理结果处理状态文件", () => {
    const installed = installSkills({ copy: true })
    const name = installed.skills[0]!
    rmSync(join(primaryDir(), name), { recursive: true, force: true })
    const report = removeSkills()
    expect(report.targets[0]!.missing).toContain(name)
    expect(report.stateRemoved).toBe(true)
  })
})

describe("autoLinkSkills 链接自愈", () => {
  it("无状态文件时不做任何事", () => {
    expect(autoLinkSkills()).toBe(0)
  })

  it("链接已正常时计数为 0", () => {
    installSkills()
    expect(autoLinkSkills()).toBe(0)
  })

  it("补建被删除的链接并重建指向错误的链接", () => {
    const installed = installSkills()
    const gone = installed.skills[0]!
    const wrongName = installed.skills[1]!
    rmSync(join(primaryDir(), gone), { recursive: true, force: true })
    rmSync(join(primaryDir(), wrongName), { recursive: true, force: true })
    const other = join(home, "other")
    mkdirSync(other, { recursive: true })
    symlinkSync(other, join(primaryDir(), wrongName), LINK_TYPE)
    expect(autoLinkSkills()).toBe(2)
    expect(isLinkTo(join(primaryDir(), gone), join(skillSourceDir(), gone))).toBe(true)
    expect(isLinkTo(join(primaryDir(), wrongName), join(skillSourceDir(), wrongName))).toBe(true)
  })

  it("重建时顺带剔除已不在包内的技能记录", () => {
    mkdirSync(primaryDir(), { recursive: true })
    writeState([{ dir: primaryDir(), links: ["fxri-not-exists", "fxri-plan-task"] }])
    expect(autoLinkSkills()).toBe(1)
    expect(readSkillsState()?.sources["toolkit"]?.targets[0]?.entries.map((entry) => entry.name)).toEqual(["fxri-plan-task"])
  })

  it("状态记录的目标目录已不存在时原样保留记录", () => {
    const ghostDir = join(home, "ghost-target")
    writeState([{ dir: ghostDir, links: ["fxri-plan-task"] }])
    expect(autoLinkSkills()).toBe(0)
    expect(stateTarget(ghostDir)?.dir).toBe(ghostDir)
  })

  it("旧段名 skills 仍可读取：autoLink=false 时关闭自愈", () => {
    mkdirSync(primaryDir(), { recursive: true })
    writeState([{ dir: primaryDir(), links: ["fxri-plan-task"] }])
    writeFileSync(join(home, ".toolkitrc.json"), JSON.stringify({ skills: { autoLink: false } }), "utf8")
    resetToolkitConfigCache()
    expect(autoLinkSkills()).toBe(0)
    expect(existsSync(join(primaryDir(), "fxri-plan-task"))).toBe(false)
  })

  it("CI 环境下跳过自愈", () => {
    mkdirSync(primaryDir(), { recursive: true })
    writeState([{ dir: primaryDir(), links: ["fxri-plan-task"] }])
    process.env.CI = "1"
    expect(autoLinkSkills()).toBe(0)
    expect(existsSync(join(primaryDir(), "fxri-plan-task"))).toBe(false)
  })

  it("自愈只返回计数，不向 stdout 写任何内容（提示由调用方走 stderr）", () => {
    const out: string[] = []
    const log = vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => out.push(a.join(" ")))
    const err = vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => out.push(a.join(" ")))
    try {
      mkdirSync(primaryDir(), { recursive: true })
      writeState([{ dir: primaryDir(), links: ["fxri-plan-task"] }])
      expect(autoLinkSkills()).toBe(1)
      // 修链提示在 CLI 层输出，函数本身必须静默，避免混入 --format json 的 stdout
      expect(out).toHaveLength(0)
    } finally {
      log.mockRestore()
      err.mockRestore()
    }
  })
})

describe("落点形态保持与卸载回收", () => {
  it("--force 只解除冲突判定，已登记的副本仍是副本、不翻回软链", () => {
    const installed = installSkills({ copy: true })
    const name = installed.skills[0]!
    expect(lstatSync(join(primaryDir(), name)).isSymbolicLink()).toBe(false)
    const forced = installSkills({ force: true })
    expect(forced.targets[0]!.copies).toContain(name)
    expect(lstatSync(join(primaryDir(), name)).isSymbolicLink()).toBe(false)
    expect(stateOf(primaryDir(), name)).toBe("copy")
  })

  it("裸 install 刷新已登记副本时同样保持副本形态", () => {
    const installed = installSkills({ copy: true })
    const name = installed.skills[0]!
    const again = installSkills()
    expect(again.targets[0]!.copies).toContain(name)
    expect(lstatSync(join(primaryDir(), name)).isSymbolicLink()).toBe(false)
  })

  it("卸载清空产物后一并回收空目录并回报 dirReclaimed", () => {
    const installed = installSkills({ copy: true })
    const report = removeSkills()
    expect(report.targets[0]!.dirReclaimed).toBe(true)
    expect(existsSync(primaryDir())).toBe(false)
    expect(existsSync(join(primaryDir(), installed.skills[0]!))).toBe(false)
  })

  it("目录中留有非本包内容时不回收，dirReclaimed 为假", () => {
    installSkills({ copy: true })
    writeFileSync(join(primaryDir(), "user-note.md"), "keep me", "utf8")
    const report = removeSkills()
    expect(report.targets[0]!.dirReclaimed).toBe(false)
    expect(existsSync(join(primaryDir(), "user-note.md"))).toBe(true)
  })

  it("预演不回收目录，也不标记已回收", () => {
    installSkills({ copy: true })
    const preview = removeSkills({ dryRun: true })
    expect(preview.targets[0]!.dirReclaimed).toBe(false)
    expect(existsSync(primaryDir())).toBe(true)
  })
})

// --no-source-refresh 透传：安装 / 预演 / 项目面入口都复用既有缓存，不再发起远程刷新
describe("--no-source-refresh 透传", { timeout: 30000 }, () => {
  // 建最小 git 仓库作为远程来源：skills.json + 单技能 + v1.0.0 标签
  function makeRemoteRepo(): string {
    const dir = mkdtempSync(join(home, "fxts-tk-refresh-repo-"))
    mkdirSync(join(dir, "skills", "demo"), { recursive: true })
    writeFileSync(
      join(dir, "skills", "demo", "SKILL.md"),
      "---\nname: demo\ndescription: demo\nmetadata:\n  version: \"0.1.0\"\n  tier: optional\n---\n\n# demo\n",
      "utf8",
    )
    writeFileSync(
      join(dir, "skills.json"),
      JSON.stringify({ formatVersion: 1, name: "refresh-demo", version: "0.1.0", skills: [{ name: "demo", path: "skills/demo" }] }),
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

  // 收集报告里各目标行的技能名，便于断言两个面都解析到来源技能
  function plannedNames(report: ReturnType<typeof planSkills>): string[] {
    return report.targets.flatMap((target) => target.items.map((item) => item.name))
  }

  it("sourceRefresh=false 在安装、预演与项目面入口均跳过刷新", () => {
    const repo = makeRemoteRepo()
    const url = pathToFileURL(repo).href
    // 预热缓存后移走源仓库：此后任何刷新都会 fetch 失败并告警
    resolveSource(`${url}#v1.0.0`, { name: "refresh-demo", temporary: false })
    renameSync(repo, `${repo}-moved`)
    // 登记来源时把 ref 写进地址：collectSources 只把 url 交给来源解析
    writeSkillsInstallConfig({ sources: { "refresh-demo": { url: `${url}#v1.0.0` } } })
    const project = mkdtempSync(join(home, "fxts-tk-refresh-proj-"))
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    try {
      // 对照：缺省行为会尝试刷新并告警，证明下面的断言确实能检出刷新
      installSkills({ skills: ["demo"], dryRun: true })
      expect(warn.mock.calls.flat().join("\n")).toContain("远程来源刷新失败")
      warn.mockClear()

      // 全局面安装 / 预演
      expect(installSkills({ skills: ["demo"], dryRun: true, sourceRefresh: false }).skills).toContain("demo")
      expect(plannedNames(planSkills({ skills: ["demo"], sourceRefresh: false }))).toContain("demo")
      // 项目面安装 / 预演
      expect(installProjectSkills({ cwd: project, skills: ["demo"], dryRun: true, sourceRefresh: false }).skills).toContain("demo")
      expect(plannedNames(planProjectSkills({ cwd: project, skills: ["demo"], sourceRefresh: false }))).toContain("demo")

      expect(warn.mock.calls.flat().join("\n")).not.toContain("远程来源刷新失败")
    } finally {
      warn.mockRestore()
      rmSync(`${repo}-moved`, { recursive: true, force: true })
      rmSync(project, { recursive: true, force: true })
    }
  })
})
