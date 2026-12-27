// 统一 agent 注册表：加载校验、按适配器列目标、按 agent 解析与统一展示文案
import { describe, expect, it } from "vitest"
import {
  AGENT_REGISTRY_VERSION,
  AgentRegistryError,
  agentLabel,
  agentNamesForAdapter,
  formatTargetLabel,
  listTargets,
  loadAgentRegistry,
  resolveTargetByAgent,
  validateAgentRegistry,
} from "../../agent/registry"
import { AGENT_SKILL_DIRS } from "../../skill/types"
import { PROJECT_SKILL_DIRS } from "../../skill/project-dirs"

describe("统一 agent 注册表", () => {
  it("加载注册表：agent 身份与按路径合并的目标", () => {
    const registry = loadAgentRegistry()
    expect(registry.schemaVersion).toBe(AGENT_REGISTRY_VERSION)
    expect(registry.agents.some((agent) => agent.name === "codex")).toBe(true)
    expect(registry.agents.some((agent) => agent.name === "generic")).toBe(true)
    const pointer = listTargets("charterPointer")
    const agentsMd = pointer.find((target) => target.path === "AGENTS.md")
    expect(agentsMd?.agents).toEqual(["codex", "opencode"])
    expect(agentsMd?.shared).toBe(true)
    expect(agentsMd?.labels).toEqual(["Codex", "OpenCode"])
    const skills = listTargets("skillGlobal").find((target) => target.path === ".agents/skills")
    expect(skills?.shared).toBe(true)
    expect(skills?.agents).toContain("codex")
    expect(skills?.agents).toContain("cline")
  })

  it("按 agent 解析目标：同路径合并后多个 agent 指向同一目标", () => {
    const codex = resolveTargetByAgent("charterPointer", "codex")
    const opencode = resolveTargetByAgent("charterPointer", "opencode")
    expect(codex?.path).toBe("AGENTS.md")
    expect(opencode?.path).toBe("AGENTS.md")
    expect(resolveTargetByAgent("rule", "codex")?.path).toBe(".codex/AGENTS.md")
    expect(resolveTargetByAgent("workspace", "generic")?.path).toBe("AGENTS.md")
    expect(resolveTargetByAgent("charterPointer", "unknown")).toBeUndefined()
  })

  it("统一展示文案：通用目标加通用，agent 多时显示多家共读", () => {
    const pointer = listTargets("charterPointer")
    const agentsMd = pointer.find((target) => target.path === "AGENTS.md")!
    expect(formatTargetLabel(agentsMd)).toBe("AGENTS.md（通用，Codex / OpenCode）")
    const claude = pointer.find((target) => target.path === "CLAUDE.md")!
    expect(formatTargetLabel(claude)).toBe("CLAUDE.md（Claude Code）")
    const skills = listTargets("skillGlobal").find((target) => target.path === ".agents/skills")!
    expect(formatTargetLabel(skills)).toBe(".agents/skills（通用，多家 agent 共读）")
    const manual = pointer.find((target) => target.path === "")!
    expect(formatTargetLabel(manual)).toBe("无文件入口（WorkBuddy）")
  })

  it("适配器 agent 并集与显示名", () => {
    const names = agentNamesForAdapter("charterPointer")
    expect(names).toContain("codex")
    expect(names).toContain("opencode")
    expect(names).toContain("workbuddy")
    expect(agentLabel("codex")).toBe("Codex")
    expect(agentLabel("codebuddy")).toBe("WorkBuddy Code")
    expect(agentLabel("cursor")).toBe("Grok Build 桌面版")
    expect(agentLabel("grok")).toBe("Grok Build 终端版")
    expect(agentLabel("windsurf")).toBe("Devin Desktop")
    expect(agentLabel("lingma")).toBe("Qoder CN（Lingma）")
    expect(agentLabel("unknown")).toBe("unknown")
  })

  it("技能目录视图从注册表派生：AGENT_SKILL_DIRS 与 PROJECT_SKILL_DIRS", () => {
    const codex = AGENT_SKILL_DIRS.find((agent) => agent.name === "codex")
    expect(codex).toMatchObject({ dir: ".agents/skills", viaCanonical: true })
    const claude = AGENT_SKILL_DIRS.find((agent) => agent.name === "claude-code")
    expect(claude).toMatchObject({ dir: ".claude/skills", projectDir: ".claude/skills" })
    expect(AGENT_SKILL_DIRS.some((agent) => agent.name === "generic")).toBe(false)
    expect(PROJECT_SKILL_DIRS[0]).toBe(".agents/skills")
    expect(PROJECT_SKILL_DIRS).toContain(".claude/skills")
  })

  it("校验失败一次列全：版本、重复 agent、未登记引用、重复目标与非法适配器", () => {
    expect(() => validateAgentRegistry({ schemaVersion: "1.0", agents: [], targets: [] })).toThrow(AgentRegistryError)
    expect(() =>
      validateAgentRegistry({
        schemaVersion: AGENT_REGISTRY_VERSION,
        agents: [
          { name: "a", label: "A" },
          { name: "a", label: "A2" },
        ],
        targets: [
          { path: "AGENTS.md", scope: "repo", agents: ["missing"], shared: true, adapters: { charterPointer: { type: "bad" } } },
          { path: "AGENTS.md", scope: "repo", agents: ["a"], shared: true, adapters: { workspace: { type: "block" } } },
        ],
      }),
    ).toThrow(/重复登记|未登记的 agent|目标重复登记|charterPointer\.type/)
  })
})
