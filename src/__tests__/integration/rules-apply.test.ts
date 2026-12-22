// 全局规则真源同步：链接/引用写入、状态、旧规则接管与移除
import { afterEach, describe, expect, it } from "vitest"
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { setHomeDirForTest } from "../../config"
import { applyRules, listRuleStatus, planRuleApply, resolveRuleComposition, ruleApplyPreviewLines } from "../../rule/apply"
import { composeRules } from "../../rule"
import { classifyRuleArtifact } from "../../rule/link"
import { removeRules } from "../../rule/remove"
import { readRulesSource, ruleSourceFile, ruleStateFile, sourceHash, writeRulesSource } from "../../rule/source"
import { emptyRulesState, readRulesState, writeRulesState } from "../../rule/state"
import { listRuleTargets, resolveRuleTargets } from "../../rule/targets"
import { tempDir } from "../helpers"

describe("全局规则真源同步", () => {
  afterEach(() => setHomeDirForTest(undefined))

  it("写入 Trae 链接与 Claude 引用，移除后复原", () => {
    const home = tempDir("fxts-tk-rule-home-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".trae-cn", "user_rules"), { recursive: true })
    mkdirSync(join(home, ".claude"), { recursive: true })

    const result = applyRules({ agents: ["trae-cn", "claude-code"], modules: ["output"] })
    expect(result.failed).toBe(false)
    expect(readRulesSource()).toContain("## 输出要求")
    expect(existsSync(ruleStateFile())).toBe(true)

    const traeTarget = join(home, ".trae-cn", "user_rules", "toolkit-global-rules.md")
    expect(existsSync(traeTarget)).toBe(true)
    expect(["link-ok", "hardlink-ok"]).toContain(classifyRuleArtifact(traeTarget, ruleSourceFile()))

    const claudeFile = join(home, ".claude", "CLAUDE.md")
    expect(readFileSync(claudeFile, "utf8")).toContain("@../.agents/rules/toolkit-global-rules.md")

    const statuses = listRuleStatus()
    expect(statuses.find((item) => item.agent === "trae-cn")?.status).toBe("current")
    expect(statuses.find((item) => item.agent === "claude-code")?.status).toBe("current")

    const second = applyRules({ agents: ["trae-cn", "claude-code"], modules: ["output"] })
    expect(second.items.every((item) => item.action === "current")).toBe(true)

    const removed = removeRules({ agents: ["trae-cn", "claude-code"] })
    expect(removed.failed).toBe(false)
    expect(existsSync(traeTarget)).toBe(false)
    expect(existsSync(claudeFile)).toBe(false)
  })

  it("dry-run 只生成计划，不写真源与落点", () => {
    const home = tempDir("fxts-tk-rule-dry-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".trae-cn", "user_rules"), { recursive: true })
    const plan = planRuleApply({ agents: ["trae-cn"], modules: ["output"], dryRun: true })
    expect(plan.items).toHaveLength(1)
    expect(plan.items[0]?.action).toBe("create")
    expect(existsSync(ruleSourceFile())).toBe(false)
    expect(existsSync(join(home, ".trae-cn", "user_rules", "toolkit-global-rules.md"))).toBe(false)
  })

  it("显式预设组合覆盖推荐组合，未知预设报错", () => {
    const full = resolveRuleComposition({ preset: "full" })
    expect(full.ids).toEqual(["role", "core", "output", "workflow", "preferences", "commit", "usage"])
    expect(() => resolveRuleComposition({ preset: "absent" })).toThrow("未知预设")
  })

  it("链接降级副本后再次 apply 判定为最新，不重复接管", () => {
    const home = tempDir("fxts-tk-rule-copy-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".trae-cn", "user_rules"), { recursive: true })
    const text = composeRules(["output"])
    writeRulesSource(text)
    const target = join(home, ".trae-cn", "user_rules", "toolkit-global-rules.md")
    writeFileSync(target, text, "utf8")
    const state = emptyRulesState({ path: ".agents/rules/toolkit-global-rules.md", sha256: sourceHash(text), version: "test", modules: ["output"] })
    state.targets.push({ agent: "trae-cn", path: ".trae-cn/user_rules/toolkit-global-rules.md", mode: "copy", contentHash: sourceHash(text) })
    writeRulesState(state)

    const plan = planRuleApply({ agents: ["trae-cn"], modules: ["output"] })
    expect(plan.items[0]?.action).toBe("current")
  })

  it("渲染型落点写入 frontmatter 副本，手改后需 --force", () => {
    const home = tempDir("fxts-tk-rule-render-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".cursor"), { recursive: true })
    const file = join(home, ".cursor", "rules", "toolkit-global-rules.mdc")

    const first = applyRules({ agents: ["cursor"], modules: ["output"] })
    expect(first.failed).toBe(false)
    expect(readFileSync(file, "utf8")).toContain("alwaysApply: true")
    const second = applyRules({ agents: ["cursor"], modules: ["output"] })
    expect(second.items[0]?.action).toBe("current")

    writeFileSync(file, "手工改动\n", "utf8")
    const conflicted = applyRules({ agents: ["cursor"], modules: ["output"] })
    expect(conflicted.items[0]?.action).toBe("conflict")
    expect(conflicted.failed).toBe(true)
    const forced = applyRules({ agents: ["cursor"], modules: ["output"], force: true })
    expect(forced.items[0]?.action).toBe("replace")
    expect(readFileSync(file, "utf8")).toContain("alwaysApply: true")

    const removed = removeRules({ agents: ["cursor"] })
    expect(removed.failed).toBe(false)
    expect(existsSync(file)).toBe(false)
  })

  it("共享记忆文件含用户内容时追加引用行，移除只删该行", () => {
    const home = tempDir("fxts-tk-rule-append-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".claude"), { recursive: true })
    const file = join(home, ".claude", "CLAUDE.md")
    writeFileSync(file, "# 我的记忆\n\n- 保留我\n", "utf8")

    const result = applyRules({ agents: ["claude-code"], modules: ["output"] })
    expect(result.items[0]?.action).toBe("append")
    const content = readFileSync(file, "utf8")
    expect(content).toContain("# 我的记忆")
    expect(content).toContain("@../.agents/rules/toolkit-global-rules.md")

    removeRules({ agents: ["claude-code"] })
    const after = readFileSync(file, "utf8")
    expect(after).toContain("# 我的记忆")
    expect(after).not.toContain("@../.agents/rules/toolkit-global-rules.md")
  })

  it("共享记忆文件全是旧规则时改为引用行", () => {
    const home = tempDir("fxts-tk-rule-import-adopt-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".claude"), { recursive: true })
    const file = join(home, ".claude", "CLAUDE.md")
    writeFileSync(file, "> 规则更新时间 2026-12-08 12:00\n\n## 输出要求\n- 旧规则\n", "utf8")

    const result = applyRules({ agents: ["claude-code"], modules: ["output"] })
    expect(result.failed).toBe(false)
    expect(result.items[0]?.action).toBe("adopt")
    expect(readFileSync(file, "utf8").trim()).toBe("@../.agents/rules/toolkit-global-rules.md")
  })

  it("固定入口文件含用户内容时列手动，不覆盖", () => {
    const home = tempDir("fxts-tk-rule-manual-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codex"), { recursive: true })
    const file = join(home, ".codex", "AGENTS.md")
    writeFileSync(file, "我的规则\n", "utf8")

    const result = applyRules({ agents: ["codex"], modules: ["output"] })
    expect(result.items[0]?.action).toBe("manual")
    expect(result.failed).toBe(true)
    expect(readFileSync(file, "utf8")).toBe("我的规则\n")
  })

  it("多个旧 Trae 规则文件命中时列冲突", () => {
    const home = tempDir("fxts-tk-rule-multi-legacy-")
    setHomeDirForTest(home)
    const rulesDir = join(home, ".trae-cn", "user_rules")
    mkdirSync(rulesDir, { recursive: true })
    const content = "> 规则更新时间 2026-12-08 12:00\n\n## 输出要求\n- 旧规则\n"
    writeFileSync(join(rulesDir, "rule-1.md"), content, "utf8")
    writeFileSync(join(rulesDir, "rule-2.md"), content, "utf8")

    const result = applyRules({ agents: ["trae-cn"], modules: ["output"] })
    expect(result.items[0]?.action).toBe("conflict")
    expect(result.failed).toBe(true)
  })

  it("未知与未检测到的 Agent 单独回报", () => {
    const home = tempDir("fxts-tk-rule-resolve-")
    setHomeDirForTest(home)
    const resolved = resolveRuleTargets(["does-not-exist", "trae-cn"])
    expect(resolved.invalid).toContain("does-not-exist")
    expect(resolved.unavailable).toContain("trae-cn")
    expect(listRuleTargets().some((target) => target.agent === "codebuddy")).toBe(true)
  })

  it("状态账损坏时按空状态处理", () => {
    const home = tempDir("fxts-tk-rule-state-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".agents"), { recursive: true })
    writeFileSync(ruleStateFile(), "{ bad json", "utf8")
    expect(readRulesState()).toBeNull()
  })

  it("移除遇非本工具文件时冲突，--force 备份后移除；purge 清真源", () => {
    const home = tempDir("fxts-tk-rule-remove-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".trae-cn", "user_rules"), { recursive: true })
    const target = join(home, ".trae-cn", "user_rules", "toolkit-global-rules.md")
    applyRules({ agents: ["trae-cn"], modules: ["output"] })
    rmSync(target, { force: true })
    writeFileSync(target, "用户文件\n", "utf8")

    const conflicted = removeRules({ agents: ["trae-cn"] })
    expect(conflicted.failed).toBe(true)
    expect(existsSync(target)).toBe(true)
    const forced = removeRules({ agents: ["trae-cn"], force: true })
    expect(forced.failed).toBe(false)
    expect(existsSync(target)).toBe(false)

    applyRules({ agents: ["trae-cn"], modules: ["output"] })
    const purged = removeRules({ agents: ["trae-cn"], purgeSource: true })
    expect(purged.sourcePurged).toBe(true)
    expect(existsSync(ruleSourceFile())).toBe(false)
  })

  it("移除已缺失落点标缺失", () => {
    const home = tempDir("fxts-tk-rule-remove-missing-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".trae-cn", "user_rules"), { recursive: true })
    const target = join(home, ".trae-cn", "user_rules", "toolkit-global-rules.md")
    applyRules({ agents: ["trae-cn"], modules: ["output"] })
    rmSync(target, { force: true })
    const result = removeRules({ agents: ["trae-cn"] })
    expect(result.items[0]?.action).toBe("missing")
  })

  it("移除手改渲染副本需 --force", () => {
    const home = tempDir("fxts-tk-rule-remove-render-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".cursor"), { recursive: true })
    applyRules({ agents: ["cursor"], modules: ["output"] })
    const file = join(home, ".cursor", "rules", "toolkit-global-rules.mdc")
    writeFileSync(file, "手工改动\n", "utf8")
    const conflicted = removeRules({ agents: ["cursor"] })
    expect(conflicted.failed).toBe(true)
    expect(existsSync(file)).toBe(true)
    const forced = removeRules({ agents: ["cursor"], force: true })
    expect(forced.failed).toBe(false)
    expect(existsSync(file)).toBe(false)
  })

  it("--all-agents 计划覆盖本机已检测到的可写落点", () => {
    const home = tempDir("fxts-tk-rule-all-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".trae-cn", "user_rules"), { recursive: true })
    mkdirSync(join(home, ".claude"), { recursive: true })
    const plan = planRuleApply({ allAgents: true, modules: ["output"] })
    expect(plan.items.length).toBe(2)
    expect(plan.items.every((item) => item.action === "create" || item.action === "append")).toBe(true)
  })

  it("计划对未知 / 未检测到 Agent 回报，dirEnv 改写入路径", () => {
    const home = tempDir("fxts-tk-rule-env-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".claude"), { recursive: true })
    const custom = tempDir("fxts-tk-rule-env-config-")
    process.env.CLAUDE_CONFIG_DIR = custom
    try {
      const target = listRuleTargets().find((item) => item.agent === "claude-code")
      expect(target?.absolutePath).toBe(join(custom, "CLAUDE.md"))
      const plan = planRuleApply({ agents: ["does-not-exist", "codex"], modules: ["output"] })
      expect(plan.invalid).toContain("does-not-exist")
      expect(plan.unavailable).toContain("codex")
    } finally {
      delete process.env.CLAUDE_CONFIG_DIR
    }
  })

  it("接管旧 Trae 规则文件并保留原文件名", () => {
    const home = tempDir("fxts-tk-rule-legacy-")
    setHomeDirForTest(home)
    const rulesDir = join(home, ".trae-cn", "user_rules")
    mkdirSync(rulesDir, { recursive: true })
    const legacy = join(rulesDir, "rule-1.md")
    writeFileSync(legacy, "> 规则更新时间 2026-12-08 12:00\n\n## 输出要求\n- 旧规则\n", "utf8")

    const result = applyRules({ agents: ["trae-cn"], modules: ["output"] })
    expect(result.failed).toBe(false)
    expect(existsSync(legacy)).toBe(true)
    expect(["link-ok", "hardlink-ok"]).toContain(classifyRuleArtifact(legacy, ruleSourceFile()))
    expect(existsSync(join(result.backupDir, "trae-cn", "rule-1.md"))).toBe(true)
  })

  it("旧规则正文标题与规则集显示标题不同也能识别并接管", () => {
    const home = tempDir("fxts-tk-rule-legacy-heading-")
    setHomeDirForTest(home)
    const rulesDir = join(home, ".trae-cn", "user_rules")
    mkdirSync(rulesDir, { recursive: true })
    const legacy = join(rulesDir, "rule-old.md")
    writeFileSync(
      legacy,
      "> 规则更新时间 2026-12-01 10:00\n\n## 工作流\n- 旧规则\n\n## 技能使用情况（必做）\n- 旧规则\n",
      "utf8",
    )

    const plan = planRuleApply({ agents: ["trae-cn"], modules: ["workflow", "usage"] })
    expect(plan.items[0]?.action).toBe("adopt")
    const result = applyRules({ agents: ["trae-cn"], modules: ["workflow", "usage"] })
    expect(result.failed).toBe(false)
    expect(["link-ok", "hardlink-ok"]).toContain(classifyRuleArtifact(legacy, ruleSourceFile()))
    expect(existsSync(join(result.backupDir, "trae-cn", "rule-old.md"))).toBe(true)
  })

  it("同步预览列出真源、落点、备份与状态文件", () => {
    const home = tempDir("fxts-tk-rule-preview-")
    setHomeDirForTest(home)
    const rulesDir = join(home, ".trae-cn", "user_rules")
    mkdirSync(rulesDir, { recursive: true })
    const legacy = join(rulesDir, "rule-old.md")
    writeFileSync(legacy, "> 规则更新时间 2026-12-01 10:00\n\n## 工作流\n- 旧规则\n", "utf8")

    const plan = planRuleApply({ agents: ["trae-cn"], modules: ["workflow"] })
    expect(plan.items).toHaveLength(1)
    const item = plan.items[0]!
    const lines = ruleApplyPreviewLines(plan, (action) => action)
    expect(lines[0]).toContain(plan.sourcePath)
    expect(lines.some((value) => value.includes(item.path))).toBe(true)
    expect(lines.some((value) => value.includes(item.backup as string))).toBe(true)
    expect(lines).toContain(`状态：${plan.stateFile}`)
    expect(lines).toContain(`备份目录：${plan.backupDir}`)
  })

  it("已登记新链接旁的遗留旧规则迁移为旧文件名", () => {
    const home = tempDir("fxts-tk-rule-migrate-")
    setHomeDirForTest(home)
    const rulesDir = join(home, ".trae-cn", "user_rules")
    mkdirSync(rulesDir, { recursive: true })
    const legacy = join(rulesDir, "rule-old.md")
    writeFileSync(legacy, "> 规则更新时间 2026-12-01 10:00\n\n## 工作流\n- 旧规则\n", "utf8")
    const sourceText = "> 规则更新时间 2026-12-01 10:00\n\n## 工作流\n- 新规则\n"
    writeRulesSource(sourceText)
    const newLink = join(rulesDir, "toolkit-global-rules.md")
    linkSync(ruleSourceFile(), newLink)
    const state = emptyRulesState({ path: ".agents/rules/toolkit-global-rules.md", sha256: sourceHash(sourceText), version: "2.0.20", modules: ["workflow"] })
    state.targets.push({ agent: "trae-cn", path: ".trae-cn/user_rules/toolkit-global-rules.md", mode: "link", linkKind: "hardlink" })
    writeRulesState(state)

    const plan = planRuleApply({ agents: ["trae-cn"], modules: ["workflow"] })
    expect(plan.items[0]?.action).toBe("adopt")
    expect(plan.items[0]?.path).toBe(legacy)
    expect(plan.items[0]?.removePath).toBe(newLink)
    expect(ruleApplyPreviewLines(plan, (action) => action).some((value) => value.includes("移除旧登记"))).toBe(true)

    const result = applyRules({ agents: ["trae-cn"], modules: ["workflow"] })
    expect(result.failed).toBe(false)
    expect(existsSync(newLink)).toBe(false)
    expect(["link-ok", "hardlink-ok"]).toContain(classifyRuleArtifact(legacy, ruleSourceFile()))
    expect(existsSync(join(result.backupDir, "trae-cn", "rule-old.md"))).toBe(true)
  })

  it("已登记落点被替换为用户文件时不迁移遗留旧规则", () => {
    const home = tempDir("fxts-tk-rule-migrate-conflict-")
    setHomeDirForTest(home)
    const rulesDir = join(home, ".trae-cn", "user_rules")
    mkdirSync(rulesDir, { recursive: true })
    const legacy = join(rulesDir, "rule-old.md")
    writeFileSync(legacy, "> 规则更新时间 2026-12-01 10:00\n\n## 工作流\n- 旧规则\n", "utf8")
    const sourceText = "> 规则更新时间 2026-12-01 10:00\n\n## 工作流\n- 新规则\n"
    writeRulesSource(sourceText)
    writeFileSync(join(rulesDir, "toolkit-global-rules.md"), "用户内容", "utf8")
    const state = emptyRulesState({ path: ".agents/rules/toolkit-global-rules.md", sha256: sourceHash(sourceText), version: "2.0.20", modules: ["workflow"] })
    state.targets.push({ agent: "trae-cn", path: ".trae-cn/user_rules/toolkit-global-rules.md", mode: "link", linkKind: "hardlink" })
    writeRulesState(state)

    const plan = planRuleApply({ agents: ["trae-cn"], modules: ["workflow"] })
    expect(plan.items[0]?.action).toBe("conflict")
    expect(existsSync(legacy)).toBe(true)
  })
})
