// 技能版本检测：内置技能对比包内真源、外部来源对比缓存目录内的技能版本；
// 已装侧按落点形态取证——link 读目标文件实际版本，copy / shell 读状态登记
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest"
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { collectSkillVersionUpdates } from "../../skill/version-status"
import { writeSkillsState } from "../../skill/state"
import type { SkillsState, StateMode } from "../../skill/types"

const sandbox = `${(process.env.TEMP || process.env.TMP || "/tmp").replace(/[\\/]+$/, "")}/fxts-tk-version-status-${process.pid.toString(36)}`
const home = join(sandbox, "home")
const work = join(sandbox, "work")
const sourceRoot = join(work, "source")
const targetDir = join(home, ".agents", "skills")
const secondTargetDir = join(home, ".copilot", "skills")
const targetRoots = [targetDir, secondTargetDir]
const originalCwd = process.cwd()

// 目标侧版本读取计数：验证多目标同源时按真实路径去重，只读一次
const readCounter = vi.hoisted(() => ({ targetReads: 0 }))

vi.mock("../../skill/source", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../skill/source")>()
  return {
    ...actual,
    readSkillVersion: (dir: string) => {
      if (targetRoots.some((root) => dir.startsWith(root))) readCounter.targetReads += 1
      return actual.readSkillVersion(dir)
    },
  }
})

function state(sources: SkillsState["sources"]): SkillsState {
  return { format: "fxri.toolkit.skills-state", schemaVersion: "1.0", updatedAt: "", sources }
}

function source(entries: Array<{ name: string; version: string; mode?: StateMode }>, extra: Record<string, unknown> = {}, dir = targetDir) {
  return {
    kind: "local",
    version: "",
    temporary: false,
    root: sourceRoot,
    targets: [{ id: "primary", dir, label: "canonical", kind: "primary" as const, entries: entries.map((item) => ({ ...item, mode: item.mode ?? ("link" as const) })) }],
    ...extra,
  }
}

// 技能 frontmatter 夹具：来源缓存与已装目标共用同一形态
function skillMarkdown(name: string, version: string): string {
  return `---\nname: ${name}\ndescription: 技能夹具\nmetadata:\n  version: "${version}"\n  tier: optional\n---\n`
}

// 在缓存来源目录下写一份技能真源：版本是技能自身版本，不等于来源级版本
function writeSourceSkill(name: string, version: string): void {
  const dir = join(sourceRoot, "skills", name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "SKILL.md"), skillMarkdown(name, version), "utf8")
}

// 在目标目录写已装产物：link 模式软链指向的真源内容即这里的文件
function writeInstalledSkill(name: string, version: string, dir = targetDir): void {
  const skillDir = join(dir, name)
  mkdirSync(skillDir, { recursive: true })
  writeFileSync(join(skillDir, "SKILL.md"), skillMarkdown(name, version), "utf8")
}

beforeEach(() => {
  mkdirSync(home, { recursive: true })
  mkdirSync(work, { recursive: true })
  mkdirSync(join(work, ".git"), { recursive: true })
  mkdirSync(sourceRoot, { recursive: true })
  process.chdir(work)
  setHomeDirForTest(home)
  resetToolkitConfigCache()
})

afterEach(() => {
  process.chdir(originalCwd)
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  rmSync(sandbox, { recursive: true, force: true })
})

afterAll(() => rmSync(sandbox, { recursive: true, force: true }))

describe("collectSkillVersionUpdates", () => {
  it("内置技能落后于包内真源、外部来源落后于缓存技能的自身版本时分别上报", () => {
    writeSourceSkill("fxri-dev-profile-web", "2.0.0")
    writeInstalledSkill("fxri-plan-task", "0.0.1")
    writeInstalledSkill("fxri-dev-profile-web", "1.0.0")
    writeSkillsState(
      state({
        toolkit: source([{ name: "fxri-plan-task", version: "0.0.1" }], { kind: "builtin", version: "1.0.0" }),
        play: source([{ name: "fxri-dev-profile-web", version: "1.0.0" }], { version: "9.9.9", temporary: true }),
      }),
    )
    const report = collectSkillVersionUpdates()
    expect(report.builtin.map((item) => item.name)).toContain("fxri-plan-task")
    // 外部来源用缓存目录里的技能版本 2.0.0，而不是来源级版本 9.9.9
    expect(report.external.find((item) => item.name === "fxri-dev-profile-web")).toMatchObject({ installed: "1.0.0", latest: "2.0.0" })
    expect(report.sources.find((item) => item.name === "play")).toMatchObject({ version: "9.9.9", temporary: true })
  })

  it("link 模式记录落后但目标文件已随包升级时不再提示", () => {
    writeSourceSkill("fxri-dev-profile-web", "2.0.0")
    writeInstalledSkill("fxri-dev-profile-web", "2.0.0")
    writeSkillsState(state({ play: source([{ name: "fxri-dev-profile-web", version: "1.0.0" }], { version: "2.0.0" }) }))
    const report = collectSkillVersionUpdates()
    expect(report.external).toHaveLength(0)
    expect(report.unknown).toHaveLength(0)
  })

  it("copy 模式是独立产物，仍以状态登记判断落后", () => {
    writeSourceSkill("fxri-dev-profile-web", "2.0.0")
    writeInstalledSkill("fxri-dev-profile-web", "2.0.0")
    writeSkillsState(state({ play: source([{ name: "fxri-dev-profile-web", version: "1.0.0", mode: "copy" }], { version: "2.0.0" }) }))
    const report = collectSkillVersionUpdates()
    expect(report.external.find((item) => item.name === "fxri-dev-profile-web")).toMatchObject({ installed: "1.0.0", latest: "2.0.0" })
  })

  it("link 模式目标不存在（悬空）时不计入已装", () => {
    writeSourceSkill("fxri-dev-profile-web", "2.0.0")
    writeSkillsState(state({ play: source([{ name: "fxri-dev-profile-web", version: "1.0.0" }], { version: "2.0.0" }) }))
    const report = collectSkillVersionUpdates()
    expect(report.external).toHaveLength(0)
    expect(report.unknown.find((item) => item.name === "fxri-dev-profile-web")).toMatchObject({ missing: "installed" })
  })

  it("link 模式文件在但版本缺失时回退状态登记", () => {
    writeSourceSkill("fxri-dev-profile-web", "2.0.0")
    writeInstalledSkill("fxri-dev-profile-web", "")
    writeSkillsState(state({ play: source([{ name: "fxri-dev-profile-web", version: "1.0.0" }], { version: "2.0.0" }) }))
    const report = collectSkillVersionUpdates()
    expect(report.external.find((item) => item.name === "fxri-dev-profile-web")).toMatchObject({ installed: "1.0.0", latest: "2.0.0" })
  })

  it("多目标指向同一真源时版本文件只读一次", () => {
    writeSourceSkill("fxri-dev-profile-web", "2.0.0")
    writeInstalledSkill("fxri-dev-profile-web", "2.0.0")
    // 第二个目标用软链指向第一份真源，模拟 canonical 与各 agent 共读同一份技能
    mkdirSync(secondTargetDir, { recursive: true })
    symlinkSync(join(targetDir, "fxri-dev-profile-web"), join(secondTargetDir, "fxri-dev-profile-web"), process.platform === "win32" ? "junction" : "dir")
    const entry = { name: "fxri-dev-profile-web", version: "2.0.0", mode: "link" as const }
    writeSkillsState(
      state({
        play: {
          kind: "local",
          version: "2.0.0",
          temporary: false,
          root: sourceRoot,
          targets: [
            { id: "primary", dir: targetDir, label: "canonical", kind: "primary", entries: [entry] },
            { id: "agent", dir: secondTargetDir, label: "copilot", kind: "agent", entries: [entry] },
          ],
        },
      }),
    )
    readCounter.targetReads = 0
    const report = collectSkillVersionUpdates()
    expect(report.external).toHaveLength(0)
    expect(readCounter.targetReads).toBe(1)
  })

  it("技能版本与缓存一致或更高时不提示降级；缓存缺失技能时归入 unknown 并标明缺 latest", () => {
    writeSourceSkill("fxri-dev-profile-web", "2.0.0")
    writeInstalledSkill("fxri-dev-profile-web", "3.0.0")
    writeInstalledSkill("fxri-dev-profile-vue", "1.0.0")
    writeSkillsState(
      state({
        play: source([{ name: "fxri-dev-profile-web", version: "3.0.0" }], { version: "2.0.0" }),
        remote: source([{ name: "fxri-dev-profile-vue", version: "1.0.0" }], { version: "2.0.0" }),
      }),
    )
    const report = collectSkillVersionUpdates()
    expect(report.external.map((item) => item.name)).not.toContain("fxri-dev-profile-web")
    const vue = report.unknown.find((item) => item.name === "fxri-dev-profile-vue")
    expect(vue).toMatchObject({ missing: "latest", installed: "1.0.0" })
  })

  it("已装侧无版本时归入 unknown 并标明缺 installed", () => {
    writeSourceSkill("fxri-dev-profile-web", "2.0.0")
    writeSkillsState(state({ play: source([{ name: "fxri-dev-profile-web", version: "" }], { version: "2.0.0" }) }))
    const report = collectSkillVersionUpdates()
    expect(report.unknown.find((item) => item.name === "fxri-dev-profile-web")).toMatchObject({ missing: "installed" })
    expect(report.external).toHaveLength(0)
  })

  it("项目态内置技能落后同样计入 builtin", () => {
    const projectTarget = join(work, ".agents", "skills")
    writeInstalledSkill("fxri-plan-recap", "0.0.1", projectTarget)
    mkdirSync(join(work, ".toolkit"), { recursive: true })
    writeFileSync(
      join(work, ".toolkit", "state.json"),
      JSON.stringify(state({ toolkit: source([{ name: "fxri-plan-recap", version: "0.0.1" }], { kind: "builtin", version: "1.0.0" }, projectTarget) })),
      "utf8",
    )
    const report = collectSkillVersionUpdates()
    expect(report.builtin.map((item) => item.name)).toContain("fxri-plan-recap")
  })

  it("项目态账写逻辑路径、项目根取物理路径时仍计入", () => {
    // 模拟 macOS /tmp → /private/tmp：同一目录两种写法，账里写别名、root 用真实路径
    const realRoot = join(sandbox, "real-root")
    const aliasRoot = join(sandbox, "alias-root")
    mkdirSync(realRoot, { recursive: true })
    symlinkSync(realRoot, aliasRoot, process.platform === "win32" ? "junction" : "dir")
    writeInstalledSkill("fxri-plan-recap", "0.0.1", join(realRoot, ".agents", "skills"))
    mkdirSync(join(realRoot, ".toolkit"), { recursive: true })
    writeFileSync(
      join(realRoot, ".toolkit", "state.json"),
      JSON.stringify(state({ toolkit: source([{ name: "fxri-plan-recap", version: "0.0.1" }], { kind: "builtin", version: "1.0.0" }, join(aliasRoot, ".agents", "skills")) })),
      "utf8",
    )
    const report = collectSkillVersionUpdates(realRoot)
    expect(report.builtin.map((item) => item.name)).toContain("fxri-plan-recap")
  })
})
