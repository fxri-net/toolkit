import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs"

import { dirname, join, normalize } from "node:path"

import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"

import { removeArtifact } from "../../skill/source/artifact"

import { buildSessionPreflight } from "../../skill/version-status"

import { CHARTER_MARKER_VERSION } from "../../charter/format"
import { AGENT_SKILL_DIRS, LEGACY_SKILL_DIRS, autoLinkSkills, detectSkillScope, installProjectSkills, installSkills, listPackageSkills, readSkillsState, removeProjectSkills, removeSkills, resetSkillsRootCache, resolveCanonicalReaders, resolveSkillTargets, setPackageRootForTest, skillSourceDir, skillStateFile, skillsStatus, skillTargetLabel } from "../../skill"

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

// 内置快照表里某个 agent 的显示名
function agentLabel(name: string): string {
  const entry = AGENT_SKILL_DIRS.find((a) => a.name === name)
  if (!entry) throw new Error(`内置快照表缺少 agent：${name}`)
  return entry.label
}

// 临时设置环境变量并在断言后原样恢复，避免用例间串味
function withEnv(vars: Record<string, string>, run: () => void): void {
  const saved = new Map(Object.keys(vars).map((k) => [k, process.env[k]]))
  for (const [k, v] of Object.entries(vars)) process.env[k] = v
  try {
    run()
  } finally {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
}

// 手工写状态文件：模拟上一次 install 的留痕，供 status / remove / autoLink 用例构造现场
function writeState(targets: Array<{ dir: string; links?: string[]; copies?: string[] }>): void {
  mkdirSync(join(home, ".agents"), { recursive: true })
  const now = new Date().toISOString()
  const data = { version: 1, updatedAt: now, targets: targets.map((t) => ({ dir: t.dir, updatedAt: now, links: t.links ?? [], copies: t.copies ?? [] })) }
  writeFileSync(skillStateFile(), `${JSON.stringify(data, null, 2)}\n`, "utf8")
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

// 技能表一行的两列内容：版本与用途
interface SkillTableRow {
  version: string
  usage: string
}

// 从技能表格提取「技能名 → { 版本, 用途 }」：兼容 README 的 markdown 链接写法与 guide 的反引号写法
function skillTableRows(file: string): Map<string, SkillTableRow> {
  const map = new Map<string, SkillTableRow>()
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.startsWith("|")) continue
    const cells = line.split("|").map((c) => c.trim())
    const version = cells[2] ?? ""
    if (!/^\d+\.\d+\.\d+$/.test(version)) continue
    const rawName = cells[1] ?? ""
    const linked = rawName.match(/\[([^\]]+)\]\([^)]*\)/)
    map.set((linked ? (linked[1] ?? "") : rawName).replace(/`/g, "").trim(), { version, usage: cells[3] ?? "" })
  }
  return map
}

// 取 SKILL.md frontmatter 块正文（去掉首尾分隔线）：供命名约定用例读顶层 name / description
function skillFrontmatter(dir: string): string {
  const content = readFileSync(join(dir, "SKILL.md"), "utf8").replace(/^\uFEFF/, "")
  const matched = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  return matched ? (matched[1] ?? "") : ""
}

// 读 frontmatter 顶层单行字段（键从列 0 起，排除 metadata 下的缩进键）
function frontmatterField(frontmatter: string, key: string): string {
  const matched = frontmatter.match(new RegExp(`^${key}:[ \\t]*(.*)$`, "m"))
  return matched ? (matched[1] ?? "").trim() : ""
}

// 递归收集技能目录下的 md 文件，返回相对技能根的 posix 路径（SKILL.md 与 references/、assets/ 内的文档一并纳入）
function collectSkillDocs(root: string, rel = "", found: string[] = []): string[] {
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    const next = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) collectSkillDocs(root, next, found)
    else if (entry.name.endsWith(".md")) found.push(next)
  }
  return found
}

// 提取文档内反引号包裹的 references / assets 相对引用（含 ../ 跨技能形态）；跳过含占位符的示例路径
function skillFileRefs(content: string): string[] {
  const refs = new Set<string>()
  for (const matched of content.matchAll(/`([^`\s]+)`/g)) {
    const token = matched[1] as string
    if (!/(^|\/)(references|assets)\//.test(token)) continue
    if (/[{}*<>]/.test(token)) continue
    refs.add(token)
  }
  return [...refs]
}

// 解析技能文档中的引用路径：同技能内 references/ 相对文档目录，`<技能>/references/…` 形态相对 skills 根
function resolveSkillRef(skillDir: string, doc: string, ref: string): string | null {
  const candidates = [normalize(join(skillDir, doc, "..", ref)), normalize(join(skillSourceDir(), ref))]
  return candidates.find((p) => existsSync(p)) ?? null
}
describe("skill session preflight", () => {
  it("标出落后技能并保留仓库版本", () => {
    const report = {
      builtin: [{ name: "fxri-a", installed: "1.0.0", latest: "1.1.0", source: "toolkit", temporary: false }],
      external: [],
      unknown: [],
      sources: [],
    }
    const result = buildSessionPreflight(report, [
      { name: "fxri-a", version: "1.1.0" },
      { name: "fxri-b", version: "2.0.0" },
    ])
    expect(result.skills.find((item) => item.name === "fxri-a")).toMatchObject({ status: "behind", installed: "1.0.0", version: "1.1.0" })
    expect(result.skills.find((item) => item.name === "fxri-b")).toMatchObject({ status: "current", version: "2.0.0" })
  })
})

describe("技能作者侧核对清单项门禁", () => {
  it("两张技能版本表与 SKILL.md 真源版本一致（skills/README.md、docs/guide/skills.md）", () => {
    const truth = new Map(listPackageSkills().map((s) => [s.name, s.version]))
    expect(truth.size).toBeGreaterThan(0)
    for (const file of ["skills/README.md", "docs/guide/skills.md"]) {
      const table = skillTableRows(file)
      // 行数守卫：整表被删或改名时逐项比对本会失去意义，须先卡住规模
      expect(table.size, `${file} 技能表行数与包内技能数不一致`).toBe(truth.size)
      for (const [name, version] of truth) {
        expect(table.get(name)?.version, `${file} 缺失或错记技能 ${name} 的版本`).toBe(version)
      }
    }
  })

  it("每个技能 frontmatter 命名合规：name 与目录名一致且 kebab-case ≤64、description ≤1024", () => {
    const skills = listPackageSkills()
    expect(skills.length).toBeGreaterThan(0)
    for (const skill of skills) {
      const frontmatter = skillFrontmatter(skill.dir)
      const name = frontmatterField(frontmatter, "name")
      expect(name, `${skill.name} 的 frontmatter name 与目录名不一致`).toBe(skill.name)
      expect(name, `${skill.name} 的 name 非 kebab-case`).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      expect(name.length, `${skill.name} 的 name 超过 64 字符`).toBeLessThanOrEqual(64)
      const description = frontmatterField(frontmatter, "description")
      expect(description.length, `${skill.name} 的 description 为空`).toBeGreaterThan(0)
      expect(description.length, `${skill.name} 的 description 超过 400 字符`).toBeLessThanOrEqual(400)
    }
  })

  // 技能体量检查归 src/skill/lint.ts（12000 硬上限 / 8000 告警线），不在此重复

  it("技能文档引用的 references / assets 相对路径均指向真实文件", () => {
    for (const skill of listPackageSkills()) {
      for (const doc of collectSkillDocs(skill.dir)) {
        for (const ref of skillFileRefs(readFileSync(join(skill.dir, doc), "utf8"))) {
          expect(resolveSkillRef(skill.dir, doc, ref), `${skill.name}/${doc} 引用的 ${ref} 不存在`).not.toBeNull()
        }
      }
    }
  })

  it("两张技能表的用途列逐字一致（skills/README.md ↔ docs/guide/skills.md）", () => {
    const readme = skillTableRows("skills/README.md")
    const guide = skillTableRows("docs/guide/skills.md")
    expect(readme.size).toBeGreaterThan(0)
    // 行数守卫：整表被删或改名时逐项比对本会失去意义，须先卡住规模
    expect(guide.size, "docs/guide/skills.md 技能表行数与 skills/README.md 不一致").toBe(readme.size)
    for (const [name, row] of readme) {
      expect(guide.get(name)?.usage, `docs/guide/skills.md 中 ${name} 的用途描述与 skills/README.md 不一致`).toBe(row.usage)
    }
  })

  it("技能文档中的项目公约标记版本与代码常量一致", () => {
    // 标记命中数：全部消失时逐项比对本会沦为无断言，须先卡住存在性
    let charterHits = 0
    for (const skill of listPackageSkills()) {
      for (const doc of collectSkillDocs(skill.dir)) {
        const content = readFileSync(join(skill.dir, doc), "utf8")
        for (const matched of content.matchAll(/<!--\s*toolkit-charter:\s*v(\d+(?:\.\d+)?)\s*-->/g)) {
          charterHits += 1
          expect(matched[1], `${skill.name}/${doc} 的公约标记版本与 CHARTER_MARKER_VERSION 不一致`).toBe(CHARTER_MARKER_VERSION)
        }
      }
    }
    expect(charterHits, "技能文档中未见任何项目公约标记，同源校验已失效").toBeGreaterThan(0)
  })
})

describe("resolveSkillTargets 三层目标解析", () => {
  it("主目标恒可用且排在最前，与表内同路径 agent 去重", () => {
    const targets = resolveSkillTargets()
    expect(targets[0]!.kind).toBe("primary")
    expect(targets[0]!.dir).toBe(primaryDir())
    expect(targets[0]!.available).toBe(true)
    expect(targets.filter((t) => t.dir === primaryDir())).toHaveLength(1)
    expect(new Set(targets.map((t) => t.dir)).size).toBe(targets.length)
  })

  it("agent 未安装时不可用（不凭空造目录）", () => {
    expect(resolveSkillTargets().find((t) => t.dir === agentDir("claude-code"))?.available).toBe(false)
  })

  it("agent 配置目录存在即视为已安装", () => {
    mkdirSync(join(home, ".claude"), { recursive: true })
    expect(resolveSkillTargets().find((t) => t.dir === agentDir("claude-code"))?.available).toBe(true)
  })

  it("detect 路径命中即视为已安装（如 .codex 进入 canonical 共读名单）", () => {
    mkdirSync(join(home, ".codex"), { recursive: true })
    expect(resolveCanonicalReaders()).toContainEqual({ name: "codex", label: agentLabel("codex") })
  })

  it("--dir 作为 custom 目标恒可用并排在末尾，与内置路径重复时去重", () => {
    const extra = join(home, "extra-skills")
    const targets = resolveSkillTargets([extra, primaryDir()])
    expect(targets[targets.length - 1]!.dir).toBe(extra)
    expect(targets[targets.length - 1]!.kind).toBe("custom")
    expect(targets[targets.length - 1]!.available).toBe(true)
    expect(targets.filter((t) => t.kind === "custom")).toHaveLength(1)
  })
})

describe("agent 目录的环境变量覆盖", () => {
  it("XDG_CONFIG_HOME 替换 dir 首段，探测路径随之迁移", () => {
    const xdg = join(home, "xdg")
    mkdirSync(join(xdg, "opencode"), { recursive: true })
    withEnv({ XDG_CONFIG_HOME: xdg }, () => {
      const target = resolveSkillTargets().find((t) => t.dir === join(xdg, "opencode", "skills"))
      expect(target?.label).toBe(".config/opencode/skills（OpenCode）")
      expect(target?.available).toBe(true)
    })
  })

  it("专属 *_HOME 覆盖目录，反查标签命中新路径", () => {
    const claude = join(home, "claude-config")
    mkdirSync(claude, { recursive: true })
    withEnv({ CLAUDE_CONFIG_DIR: claude }, () => {
      const target = resolveSkillTargets().find((t) => t.dir === join(claude, "skills"))
      expect(target?.label).toBe(".claude/skills（Claude Code）")
      expect(target?.available).toBe(true)
      expect(skillTargetLabel(join(claude, "skills"))).toBe(".claude/skills（Claude Code）")
    })
  })

  it("空值与非绝对路径回落默认目录", () => {
    withEnv({ XDG_CONFIG_HOME: "relative-xdg" }, () => {
      const target = resolveSkillTargets().find((t) => t.dir === join(home, ".config", "opencode", "skills"))
      expect(target?.dir).toBe(join(home, ".config", "opencode", "skills"))
    })
  })

  it("CODEX_HOME 仅参与探测，落点仍是 canonical", () => {
    const codexHome = join(home, "codex-home")
    mkdirSync(codexHome, { recursive: true })
    withEnv({ CODEX_HOME: codexHome }, () => {
      // 探测命中只影响共读名单，不改变写入落点，也不产生第二个 codex 目标
      expect(resolveSkillTargets().some((t) => t.dir.startsWith(codexHome))).toBe(false)
      expect(resolveSkillTargets().filter((t) => t.dir === primaryDir())).toHaveLength(1)
      expect(resolveCanonicalReaders()).toContainEqual({ name: "codex", label: agentLabel("codex") })
    })
  })

  it("detectEnv 命中即视为已安装（SARVAM_HOME / APPDATA）", () => {
    const sarvam = join(home, "sarvam-home")
    const appData = join(home, "appdata")
    mkdirSync(sarvam, { recursive: true })
    mkdirSync(join(appData, "Zed"), { recursive: true })
    withEnv({ SARVAM_HOME: sarvam, APPDATA: appData }, () => {
      expect(resolveCanonicalReaders()).toContainEqual({ name: "sarvam-code", label: agentLabel("sarvam-code") })
      expect(resolveCanonicalReaders()).toContainEqual({ name: "zed", label: agentLabel("zed") })
    })
  })
})

describe("skillsStatus 现场状态", () => {
  it("尚未安装时主目标标为未创建、逐项缺失", () => {
    const status = skillsStatus()
    const primary = status.targets.find((t) => t.kind === "primary")
    expect(primary?.dirExists).toBe(false)
    expect(primary?.recorded).toBe(false)
    expect(primary?.items.every((i) => i.state === "missing")).toBe(true)
    expect(status.stateExists).toBe(false)
  })

  it("安装后逐项报软链正常，副本形态报副本已同步", () => {
    installSkills()
    expect(skillsStatus().targets.find((t) => t.kind === "primary")?.items.every((i) => i.state === "link")).toBe(true)
    rmSync(primaryDir(), { recursive: true, force: true })
    installSkills({ copy: true })
    expect(skillsStatus().targets.find((t) => t.kind === "primary")?.items.every((i) => i.state === "copy")).toBe(true)
  })

  it("来源真源不可读时版本取自登记并打标", () => {
    mkdirSync(join(home, ".agents"), { recursive: true })
    writeFileSync(
      skillStateFile(),
      JSON.stringify({
        format: "fxri.toolkit.skills-state",
        schemaVersion: 1,
        updatedAt: "",
        sources: {
          play: {
            kind: "local",
            version: "1.0.0",
            temporary: false,
            root: join(home, "gone-source"),
            targets: [{ id: "primary", dir: primaryDir(), label: "canonical", kind: "primary", entries: [{ name: "fxri-demo-missing", version: "1.2.3", mode: "link" }] }],
          },
        },
      }),
      "utf8",
    )
    const report = skillsStatus()
    // 来源根缺失时仍能展示现场，但版本来自状态登记，须打标供展示层标注
    expect(report.skillVersions["fxri-demo-missing"]).toBe("1.2.3")
    expect(report.skillVersionsFromState).toContain("fxri-demo-missing")
  })

  it("副本被改动报漂移，产物被删除报缺失", () => {
    const report = installSkills({ copy: true })
    const drifted = report.skills[0]!
    const gone = report.skills[1]!
    writeFileSync(join(primaryDir(), drifted, "SKILL.md"), "changed", "utf8")
    rmSync(join(primaryDir(), gone), { recursive: true, force: true })
    expect(stateOf(primaryDir(), drifted)).toBe("copy-drift")
    expect(stateOf(primaryDir(), gone)).toBe("missing")
  })

  it("未登记的同名目录报同名冲突（裸 install 跳过、--force 才覆盖），登记为本包副本的漂移才报副本漂移", () => {
    const name = listPackageSkills()[0]!.name
    const dest = join(primaryDir(), name)
    mkdirSync(dest, { recursive: true })
    writeFileSync(join(dest, "SKILL.md"), "foreign", "utf8")
    // 未登记来源：报同名冲突，裸 install 按冲突跳过，--force 才重建
    expect(stateOf(primaryDir(), name)).toBe("conflict")
    expect(targetOf(installSkills(), "primary").conflicts).toContain(name)
    expect(targetOf(installSkills({ force: true }), "primary").updated).toContain(name)
    // 同一现场登记为本包副本后，内容不一致才归为副本漂移
    writeState([{ dir: primaryDir(), copies: [name] }])
    rmSync(dest, { recursive: true, force: true })
    mkdirSync(dest, { recursive: true })
    writeFileSync(join(dest, "SKILL.md"), "changed", "utf8")
    expect(stateOf(primaryDir(), name)).toBe("copy-drift")
  })

  it("未安装的 agent 汇总进 pendingAgents，供 --dir 兜底提示", () => {
    const status = skillsStatus()
    expect(status.pendingAgents.some((a) => a.dir === agentDir("claude-code"))).toBe(true)
    expect(status.targets.some((t) => t.dir === agentDir("claude-code"))).toBe(false)
  })

  it("状态文件损坏时按未安装处理，不影响技能比对", () => {
    mkdirSync(join(home, ".agents"), { recursive: true })
    writeFileSync(skillStateFile(), "{ 非法 json", "utf8")
    expect(readSkillsState()).toBeNull()
    const status = skillsStatus()
    expect(status.stateExists).toBe(false)
    expect(status.targets.find((t) => t.kind === "primary")?.items.every((i) => i.state === "missing")).toBe(true)
    writeFileSync(skillStateFile(), JSON.stringify({ version: 1, updatedAt: "", targets: "broken" }), "utf8")
    expect(readSkillsState()).toBeNull()
  })

  it("现场报告 JSON 可序列化且字段齐备（--format json 契约）", () => {
    const name = listPackageSkills()[0]!.name
    mkdirSync(join(primaryDir(), name), { recursive: true })
    writeFileSync(join(primaryDir(), name, "SKILL.md"), "foreign", "utf8")
    const payload = JSON.parse(JSON.stringify(skillsStatus())) as {
      source: string
      stateFile: string
      skills: string[]
      skillVersions: Record<string, string>
      pendingAgents: Array<{ dir: string }>
      canonicalReaders: Array<{ name: string; label: string }>
      targets: Array<{ kind: string; dir: string; items: Array<{ name: string; state: string; version: string }> }>
    }
    expect(payload.skills).toHaveLength(listPackageSkills().length)
    expect(payload.source).toBe(skillSourceDir())
    expect(payload.stateFile).toBe(skillStateFile())
    expect(payload.canonicalReaders).toEqual([])
    // 磁盘基准值：与会话上下文里技能正文声明的版本比对，判断上下文是否已过期
    expect(payload.skillVersions).toEqual(Object.fromEntries(listPackageSkills().map((s) => [s.name, s.version])))
    expect(payload.skillVersions[name]).toMatch(/^\d+\.\d+\.\d+$/)
    const primary = payload.targets.find((t) => t.kind === "primary")
    expect(primary?.items.find((i) => i.name === name)?.state).toBe("conflict")
    expect(primary?.items.find((i) => i.name === name)?.version).toBe(payload.skillVersions[name])
  })
})

describe("悬空链接判定与自动清理", () => {
  it("指向别处且该处已不存在的链接报悬空，卸载可自动清理而不交人工确认", () => {
    const installed = installSkills({ copy: true })
    const name = installed.skills[0]!
    // 模拟指向已失效的旧版本段：目标目录不存在，无从判其内容归属，应归为悬空（而非指向其他版本）
    rmSync(join(primaryDir(), name), { recursive: true, force: true })
    symlinkSync(join(home, "stale-segment", name), join(primaryDir(), name), LINK_TYPE)
    expect(stateOf(primaryDir(), name)).toBe("dangling")
    const report = removeSkills()
    expect(report.targets[0]!.removed).toContain(name)
    expect(report.targets[0]!.skippedForeign).toHaveLength(0)
  })

  it("悬空链接清理不依赖 rmSync（Node 23 Windows 兼容）", () => {
    const target = join(home, "dangling-target")
    const dest = join(home, "dangling-link")
    mkdirSync(target, { recursive: true })
    symlinkSync(target, dest, LINK_TYPE)
    rmSync(target, { recursive: true, force: true })
    removeArtifact(dest, dirname(dest))
    expect(() => lstatSync(dest)).toThrow()
  })

  it("自愈重建指向已失效旧版本段的悬空链接", () => {
    const installed = installSkills()
    const name = installed.skills[0]!
    rmSync(join(primaryDir(), name), { recursive: true, force: true })
    symlinkSync(join(home, "stale-segment", name), join(primaryDir(), name), LINK_TYPE)
    expect(autoLinkSkills()).toBe(1)
    expect(isLinkTo(join(primaryDir(), name), join(skillSourceDir(), name))).toBe(true)
  })

  it("指向别处且内容仍一致的健康链接不受影响（路径不同不等于内容不同）", () => {
    // 取默认选中的 core 技能：optional 技能未选择时状态会归为「已装未选」，与链接健康与否无关
    const name = listPackageSkills().find((skill) => skill.tier === "core")!.name
    // 整目录复制真源到异地再链接过去：内容逐字一致即视为正常，避免体检假警
    const mirror = join(home, "mirror", name)
    cpSync(join(skillSourceDir(), name), mirror, { recursive: true })
    mkdirSync(primaryDir(), { recursive: true })
    symlinkSync(mirror, join(primaryDir(), name), LINK_TYPE)
    expect(stateOf(primaryDir(), name)).toBe("link")
  })
})

describe("status 目标纳入口径", () => {
  // 历史落点：表内路径相对 home 展开为绝对路径
  function legacyDir(index: number): string {
    return join(home, LEGACY_SKILL_DIRS[index]!.dir)
  }

  it("状态文件登记但本次未解析到的目标仍如实呈现，不被静默丢弃", () => {
    const extra = join(home, "custom-skills")
    installSkills({ dirs: [extra] })
    // 不带 --dir 再查：该目录已不在解析结果里，但既有登记必须保留在报告中
    const status = skillsStatus()
    const custom = status.targets.find((t) => t.dir === extra)
    expect(custom?.recorded).toBe(true)
    expect(custom?.kind).toBe("custom")
    expect(custom?.items.every((i) => i.state === "link")).toBe(true)
    // 用户自定义目录不是历史落点，不得误报为残留
    expect(status.legacyTargets).toEqual([])
  })

  it("历史落点有登记且目录仍在时列入 legacyTargets，并标注为历史落点", () => {
    const dir = legacyDir(0)
    mkdirSync(dir, { recursive: true })
    writeState([{ dir, links: [listPackageSkills()[0]!.name] }])
    const status = skillsStatus()
    expect(status.legacyTargets).toEqual([{ dir, label: LEGACY_SKILL_DIRS[0]!.label }])
    expect(status.targets.find((t) => t.dir === dir)?.label).toBe(LEGACY_SKILL_DIRS[0]!.label)
  })

  it("历史落点无本包登记时不提示残留", () => {
    mkdirSync(legacyDir(1), { recursive: true })
    expect(skillsStatus().legacyTargets).toEqual([])
  })

  it("历史落点有登记但目录已删除时不再提示残留", () => {
    writeState([{ dir: legacyDir(0), links: [listPackageSkills()[0]!.name] }])
    expect(skillsStatus().legacyTargets).toEqual([])
  })

  it("有目录但无本包记录且为空时不占版面，登记后照常呈现", () => {
    const dir = agentDir("claude-code")
    mkdirSync(dir, { recursive: true })
    expect(skillsStatus().targets.some((t) => t.dir === dir)).toBe(false)
    writeState([{ dir, links: [listPackageSkills()[0]!.name] }])
    expect(skillsStatus().targets.some((t) => t.dir === dir)).toBe(true)
  })
})

// 作用域判定：以包根与项目根的包含关系为准，兼容 monorepo 子目录执行
describe("技能作用域判定", () => {
  const roots: string[] = []

  // 建临时目录并纳入统一清理
  function tmpRoot(prefix: string): string {
    const dir = tempDir(prefix)
    roots.push(dir)
    return dir
  }

  // 造出真实的包根形态（落盘而非纯字符串），避免依赖实现细节做路径归一
  function fakePackageRoot(base: string): string {
    const dir = join(base, "node_modules", "@fxri", "toolkit")
    mkdirSync(dir, { recursive: true })
    return dir
  }

  afterEach(() => {
    while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true })
  })

  it("包根落在项目根之内时判为项目面", () => {
    const root = tmpRoot("fxts-tk-scope-proj-")
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo" }), "utf8")
    setPackageRootForTest(fakePackageRoot(root))
    expect(detectSkillScope(root)).toBe("project")
  })

  it("无 package.json 的本地安装目录同样判为项目面", () => {
    const root = tmpRoot("fxts-tk-scope-no-manifest-")
    setPackageRootForTest(fakePackageRoot(root))
    expect(detectSkillScope(root)).toBe("project")
    const sub = join(root, "packages", "app")
    mkdirSync(sub, { recursive: true })
    expect(detectSkillScope(sub)).toBe("project")
  })

  it("无 node_modules（如 Yarn PnP）时按包根是否位于项目根内判定", () => {
    const root = tmpRoot("fxts-tk-scope-pnp-")
    mkdirSync(join(root, ".git"), { recursive: true })
    const pkgRoot = join(root, ".yarn", "cache", "@fxri-toolkit")
    mkdirSync(pkgRoot, { recursive: true })
    setPackageRootForTest(pkgRoot)
    expect(detectSkillScope(root)).toBe("project")
    const sub = join(root, "packages", "app")
    mkdirSync(sub, { recursive: true })
    expect(detectSkillScope(sub)).toBe("project")
  })

  it("全局缓存型安装的包根在项目外时仍判全局面", () => {
    const root = tmpRoot("fxts-tk-scope-pnp-global-")
    mkdirSync(join(root, ".git"), { recursive: true })
    const pkgRoot = join(tmpRoot("fxts-tk-scope-yarn-cache-"), "@fxri-toolkit")
    mkdirSync(pkgRoot, { recursive: true })
    setPackageRootForTest(pkgRoot)
    expect(detectSkillScope(root)).toBe("global")
  })

  it("monorepo 子目录内执行同样判为项目面", () => {
    const root = tmpRoot("fxts-tk-scope-mono-")
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root" }), "utf8")
    const sub = join(root, "packages", "app")
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(sub, "package.json"), JSON.stringify({ name: "app" }), "utf8")
    setPackageRootForTest(fakePackageRoot(root))
    expect(detectSkillScope(sub)).toBe("project")
  })

  it("全局 CLI 在项目目录内执行仍判为全局面", () => {
    const root = tmpRoot("fxts-tk-scope-cwd-")
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo" }), "utf8")
    const globalHome = tmpRoot("fxts-tk-scope-global-")
    setPackageRootForTest(fakePackageRoot(globalHome))
    expect(detectSkillScope(root)).toBe("global")
  })

  it("源仓库（包根即项目根）恒判为全局面", () => {
    const root = tmpRoot("fxts-tk-scope-src-")
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "@fxri/toolkit" }), "utf8")
    setPackageRootForTest(root)
    expect(detectSkillScope(root)).toBe("global")
  })

  it("用户主目录含 package.json 且包根在其下时仍判为全局面", () => {
    const home = tmpRoot("fxts-tk-scope-home-")
    writeFileSync(join(home, "package.json"), JSON.stringify({ name: "home" }), "utf8")
    setHomeDirForTest(home)
    setPackageRootForTest(fakePackageRoot(home))
    expect(detectSkillScope(home)).toBe("global")
    const sub = join(home, "Downloads")
    mkdirSync(sub, { recursive: true })
    expect(detectSkillScope(sub)).toBe("global")
  })

  it("用户主目录下项目面安装被拒绝", () => {
    const home = tmpRoot("fxts-tk-scope-install-home-")
    writeFileSync(join(home, "package.json"), JSON.stringify({ name: "home" }), "utf8")
    setHomeDirForTest(home)
    setPackageRootForTest(fakePackageRoot(home))
    expect(() => installProjectSkills({ cwd: home })).toThrow(/用户主目录不作为项目根/)
  })

  it("用户主目录下项目面卸载被拒绝", () => {
    const home = tmpRoot("fxts-tk-scope-uninstall-home-")
    writeFileSync(join(home, "package.json"), JSON.stringify({ name: "home" }), "utf8")
    setHomeDirForTest(home)
    expect(() => removeProjectSkills({ cwd: home })).toThrow(/用户主目录不作为项目根/)
  })
})
