// 项目面分发形态：gated 落入口壳、off 不落产物、状态与 guard 按项目层配置判定
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { resolveGuard } from "../../scope/guard"
import { resetScopeCache } from "../../scope/load"
import {
  buildSkillGateShell,
  buildSkillShell,
  installProjectSkills,
  isSkillGateShell,
  planProjectSkills,
  projectSkillsStatus,
  readSkillDescription,
  resetDeliveryWarnings,
  resetSkillsConfigWarnings,
  resetSkillsRootCache,
} from "../../skill"
import { tempDir } from "../helpers"

// 临时 home 与项目：配置与产物只落在临时目录
let home = ""
let project = ""
let savedCI: string | undefined

// 项目面候选薄壳目录（测试固定用 .trae/skills）
const SHELL_DIR = ".trae/skills"

// 写项目层配置并失效缓存
function writeProjectConfig(value: unknown): void {
  writeFileSync(join(project, ".toolkitrc.json"), JSON.stringify(value))
  resetToolkitConfigCache()
  resetScopeCache()
}

// 安装两个技能：一个按规则收口、一个保持全文
function installPair(): ReturnType<typeof installProjectSkills> {
  return installProjectSkills({ cwd: project, skills: ["fxri-plan-task", "fxri-base-encoding"] })
}

// 项目面某目录下某技能的状态
function stateIn(dir: string, name: string): string | undefined {
  return projectSkillsStatus(project).dirs.find((item) => item.dir === dir)?.items.find((item) => item.name === name)?.state
}

beforeEach(() => {
  home = tempDir("fxts-tk-proj-delivery-")
  project = mkdtempSync(join(home, "repo-"))
  setHomeDirForTest(home)
  mkdirSync(join(project, ".tasks"), { recursive: true })
  mkdirSync(join(project, SHELL_DIR), { recursive: true })
  resetToolkitConfigCache()
  resetScopeCache()
  resetSkillsConfigWarnings()
  resetDeliveryWarnings()
  savedCI = process.env.CI
  delete process.env.CI
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  if (savedCI === undefined) delete process.env.CI
  else process.env.CI = savedCI
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  resetScopeCache()
  resetSkillsRootCache()
  resetSkillsConfigWarnings()
  resetDeliveryWarnings()
  rmSync(home, { recursive: true, force: true })
})

describe("项目面分发形态", () => {
  it("未配置 skillsDelivery 时保持全文：真源副本 + 项目薄壳", () => {
    const report = installPair()
    expect(report.source.created).toEqual(expect.arrayContaining(["fxri-plan-task", "fxri-base-encoding"]))
    const skill = { name: "fxri-plan-task", dir: join(project, ".agents/skills/fxri-plan-task") }
    const shell = readFileSync(join(project, SHELL_DIR, "fxri-plan-task", "SKILL.md"), "utf8")
    expect(isSkillGateShell(shell)).toBe(false)
    expect(shell).toBe(buildSkillShell(skill.name, ".agents/skills", readSkillDescription(skill.dir)))
  })

  it("安装完成后计划为零动作", () => {
    installPair()
    const plan = planProjectSkills({ cwd: project, skills: ["fxri-plan-task", "fxri-base-encoding"] })
    expect(plan.pending).toBe(0)
    expect(plan.targets.flatMap((target) => target.items).every((item) => item.action === "keep")).toBe(true)
  })

  it("薄壳行尾为 CRLF 时仍判零动作，重装不重写也不改行尾", () => {
    installPair()
    const shellFile = join(project, SHELL_DIR, "fxri-plan-task", "SKILL.md")
    const crlf = readFileSync(shellFile, "utf8").replace(/\n/g, "\r\n")
    writeFileSync(shellFile, crlf, "utf8")

    const plan = planProjectSkills({ cwd: project, skills: ["fxri-plan-task", "fxri-base-encoding"] })
    expect(plan.pending).toBe(0)

    installProjectSkills({ cwd: project, skills: ["fxri-plan-task", "fxri-base-encoding"] })
    expect(readFileSync(shellFile, "utf8")).toBe(crlf)
  })

  it("项目层规则指定 gated 时只写入口壳，真源副本保留", () => {
    writeProjectConfig({ skillsDelivery: { rules: [{ match: ["fxri-plan-task"], delivery: "gated" }] } })
    const report = installPair()
    expect(report.shells[0]?.gates).toContain("fxri-plan-task")
    const gate = readFileSync(join(project, SHELL_DIR, "fxri-plan-task", "SKILL.md"), "utf8")
    expect(isSkillGateShell(gate)).toBe(true)
    expect(gate).toContain("toolkit scope guard fxri-plan-task")
    // 真源副本仍写入，作为 guard 的正文来源
    expect(existsSync(join(project, ".agents/skills/fxri-plan-task/SKILL.md"))).toBe(true)
    // 未被规则覆盖的技能仍是项目薄壳
    const other = readFileSync(join(project, SHELL_DIR, "fxri-base-encoding", "SKILL.md"), "utf8")
    expect(isSkillGateShell(other)).toBe(false)
  })

  it("入口壳就绪、被改动或真源缺失时状态可分辨", () => {
    writeProjectConfig({ skillsDelivery: { rules: [{ match: ["fxri-plan-task"], delivery: "gated" }] } })
    installPair()
    expect(stateIn(SHELL_DIR, "fxri-plan-task")).toBe("ready")
    // 保留本包标记但内容过期 → 漂移，重跑 install 恢复
    const gateFile = join(project, SHELL_DIR, "fxri-plan-task", "SKILL.md")
    writeFileSync(gateFile, `${readFileSync(gateFile, "utf8")}<!-- 过期 -->\n`, "utf8")
    expect(stateIn(SHELL_DIR, "fxri-plan-task")).toBe("drift")
    installPair()
    expect(stateIn(SHELL_DIR, "fxri-plan-task")).toBe("ready")
    // 真源副本缺失 → 真源目录报缺失
    rmSync(join(project, ".agents/skills/fxri-plan-task"), { recursive: true, force: true })
    expect(stateIn(".agents/skills", "fxri-plan-task")).toBe("missing")
  })

  it("off 不落产物，既有产物单列残留并由 --prune 清理", () => {
    installPair()
    writeProjectConfig({ skillsDelivery: { rules: [{ match: ["fxri-plan-task"], delivery: "off" }] } })
    expect(stateIn(SHELL_DIR, "fxri-plan-task")).toBe("residue")
    installProjectSkills({ cwd: project, skills: ["fxri-plan-task"], prune: true })
    expect(existsSync(join(project, SHELL_DIR, "fxri-plan-task"))).toBe(false)
    expect(existsSync(join(project, ".agents/skills/fxri-plan-task"))).toBe(false)
    expect(stateIn(SHELL_DIR, "fxri-plan-task")).toBeUndefined()
  })
})

describe("项目面 refresh 收敛", () => {
  it("只刷新已存在产物，不新增技能；连续两次第二次零动作", () => {
    installProjectSkills({ cwd: project, skills: ["fxri-plan-task"] })
    const first = installProjectSkills({ cwd: project, refresh: true })
    const second = installProjectSkills({ cwd: project, refresh: true })
    // 不新增技能：只处理归属账已有的那一个
    expect(second.skills).toEqual(["fxri-plan-task"])
    expect(second.source.created).toEqual([])
    expect(second.source.updated).toEqual([])
    expect(second.shells.every((dir) => dir.created.length === 0 && dir.updated.length === 0)).toBe(true)
    expect(first.source.skipped).toContain("fxri-plan-task")
  })

  it("归属账登记但来源不可解析时 plan 与 status 都报待收敛", () => {
    installProjectSkills({ cwd: project, skills: ["fxri-plan-task"] })
    const stateFile = join(project, ".toolkit", "state.json")
    const state = JSON.parse(readFileSync(stateFile, "utf8")) as {
      sources: Record<string, { targets: Array<{ kind: string; entries: Array<{ name: string; version: string; mode: string }> }> }>
    }
    // 外部来源的登记仍在、来源根已不可解析
    state.sources.ext = {
      kind: "local",
      version: "",
      temporary: false,
      root: "",
      targets: [
        {
          id: "source",
          dir: ".agents/skills",
          label: "真源副本",
          kind: "source",
          entries: [{ name: "ghost-skill", version: "1.0.0", mode: "copy" }],
        },
      ],
    } as never
    writeFileSync(stateFile, JSON.stringify(state), "utf8")
    // 选择集包含该名字，模拟「曾安装过的外部技能来源被删」
    writeProjectConfig({ projectSkills: { selection: ["fxri-plan-task", "ghost-skill"] } })

    const plan = planProjectSkills({ cwd: project, skills: ["fxri-plan-task"] })
    expect(plan.pending).toBeGreaterThan(0)
    expect(plan.targets.flatMap((target) => target.items).some((item) => item.name === "ghost-skill" && item.source === "来源不可解析")).toBe(true)
    expect(projectSkillsStatus(project).pending.some((item) => item.name === "ghost-skill")).toBe(true)
  })
})

describe("guard 读取项目真源", () => {
  it("仓库内真源副本优先，子目录运行结论一致", () => {
    writeProjectConfig({ skillsDelivery: { rules: [{ match: ["fxri-plan-task"], delivery: "gated" }] } })
    installPair()
    const body = "# 项目内正文\n\n按项目层配置下发\n"
    writeFileSync(join(project, ".agents/skills/fxri-plan-task/SKILL.md"), body, "utf8")
    const fromRoot = resolveGuard("fxri-plan-task", project)
    expect(fromRoot.active).toBe(true)
    expect(fromRoot.content).toBe(body)
    const sub = join(project, "packages", "child")
    mkdirSync(sub, { recursive: true })
    expect(resolveGuard("fxri-plan-task", sub).content).toBe(body)
  })

  it("项目层作用域配置优先于全局层", () => {
    writeProjectConfig({
      skillsDelivery: { rules: [{ match: ["fxri-plan-task"], delivery: "gated" }] },
      policies: [{ id: "allow-project", effect: "allow" }],
    })
    installPair()
    // 全局层拒绝该项目目录，项目层允许：按项目层结论下发正文
    writeFileSync(
      join(home, ".toolkitrc.json"),
      JSON.stringify({ policies: [{ id: "deny-global", effect: "deny", when: { paths: [`${project}/**`] } }] }),
    )
    resetToolkitConfigCache()
    resetScopeCache()
    const result = resolveGuard("fxri-plan-task", project)
    expect(result.active).toBe(true)
    expect(result.content).toContain("fxri-plan-task")
    expect(result.content).not.toBe(buildSkillGateShell("fxri-plan-task", ""))
  })
})

describe("未启用项目面的状态口径", () => {
  it("无归属账且无项目层选择集时不报缺失，默认名单只作启用预览", () => {
    const report = projectSkillsStatus(project)
    expect(report.enabled).toBe(false)
    expect(report.pending).toEqual([])
    expect(report.dirs.flatMap((dir) => dir.items).some((item) => item.state === "missing")).toBe(false)
    // 默认 core 名单仍保留，供启用预览展示
    expect(report.selection.length).toBeGreaterThan(0)
  })

  it("保存项目层选择集后按已启用口径报缺失", () => {
    writeProjectConfig({ projectSkill: { selection: ["fxri-plan-task"] } })
    const report = projectSkillsStatus(project)
    expect(report.enabled).toBe(true)
    expect(report.pending.some((item) => item.name === "fxri-plan-task")).toBe(true)
  })
})
