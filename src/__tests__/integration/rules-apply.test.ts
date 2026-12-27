// 全局规则真源同步：链接/引用写入、状态、旧规则接管与移除
import { afterEach, describe, expect, it } from "vitest"
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { setHomeDirForTest } from "../../config"
import { applyRules, listRuleStatus, planRuleApply, resolveRuleComposition, ruleApplyPreviewLines } from "../../rule/apply"
import { composeRules, moduleHeadings } from "../../rule"
import { isLegacyRulesContent } from "../../rule/migrate"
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
    expect(readRulesSource()).toContain("## 输出与表达")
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
    expect(full.ids).toEqual(["role", "core", "output", "workflow", "commit", "usage"])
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
    writeFileSync(file, composeRules(["output"]), "utf8")

    const result = applyRules({ agents: ["claude-code"], modules: ["output"] })
    expect(result.failed).toBe(false)
    expect(result.items[0]?.action).toBe("adopt")
    expect(readFileSync(file, "utf8").trim()).toBe("@../.agents/rules/toolkit-global-rules.md")
  })

  it("共享入口含用户内容时追加托管区块，移除只删区块并保留用户内容", () => {
    const home = tempDir("fxts-tk-rule-block-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codex"), { recursive: true })
    const file = join(home, ".codex", "AGENTS.md")
    writeFileSync(file, "# 我的规则\n\n- 保留我\n", "utf8")

    const result = applyRules({ agents: ["codex"], modules: ["output"] })
    expect(result.failed).toBe(false)
    expect(result.items[0]?.action).toBe("append-block")
    const content = readFileSync(file, "utf8")
    expect(content).toContain("# 我的规则")
    expect(content).toContain("- 保留我")
    expect(content).toContain("<!-- toolkit-rules:start -->")
    expect(content).toContain("## 输出与表达")
    expect(listRuleStatus().find((item) => item.agent === "codex")?.status).toBe("current")
    expect(applyRules({ agents: ["codex"], modules: ["output"] }).items[0]?.action).toBe("current")

    const removed = removeRules({ agents: ["codex"] })
    expect(removed.failed).toBe(false)
    const after = readFileSync(file, "utf8")
    expect(after).toContain("# 我的规则")
    expect(after).toContain("- 保留我")
    expect(after).not.toContain("<!-- toolkit-rules:start -->")
  })

  it("共享入口旧硬链迁移为托管区块且不改写真源", () => {
    const home = tempDir("fxts-tk-rule-block-migrate-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codex"), { recursive: true })
    const text = composeRules(["output"])
    writeRulesSource(text)
    const target = join(home, ".codex", "AGENTS.md")
    linkSync(ruleSourceFile(), target)

    const result = applyRules({ agents: ["codex"], modules: ["output"] })
    expect(result.failed).toBe(false)
    expect(result.items[0]?.action).toBe("replace")
    const content = readFileSync(target, "utf8")
    expect(content).toContain("<!-- toolkit-rules:start -->")
    expect(content).toContain("## 输出与表达")
    expect(readFileSync(ruleSourceFile(), "utf8")).not.toContain("<!-- toolkit-rules:start -->")
  })

  it("共享入口纯旧规则文件接管后写入区块并保留备份", () => {
    const home = tempDir("fxts-tk-rule-block-adopt-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codex"), { recursive: true })
    const file = join(home, ".codex", "AGENTS.md")
    writeFileSync(file, composeRules(["role", "output"]), "utf8")

    const result = applyRules({ agents: ["codex"], modules: ["output"] })
    expect(result.failed).toBe(false)
    expect(result.items[0]?.action).toBe("adopt")
    const content = readFileSync(file, "utf8")
    expect(content).toContain("<!-- toolkit-rules:start -->")
    expect(content).toContain("## 输出与表达")
    expect(content).not.toContain("## 角色定位")
    expect(existsSync(join(result.backupDir, "codex", "AGENTS.md"))).toBe(true)
  })

  it("WorkBuddy Code 保留应用 frontmatter，只替换规则正文", () => {
    const home = tempDir("fxts-tk-rule-frontmatter-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codebuddy", "rules"), { recursive: true })
    const file = join(home, ".codebuddy", "rules", "toolkit-global-rules.md")

    const created = applyRules({ agents: ["codebuddy"], modules: ["output"] })
    expect(created.failed).toBe(false)
    expect(created.items[0]?.action).toBe("create")
    expect(readFileSync(file, "utf8")).toContain("alwaysApply: true")
    expect(readFileSync(file, "utf8")).toContain("## 输出与表达")

    // 模拟应用改写 frontmatter 易变字段，正文不变时应判为最新并保留应用字段
    const rewritten = readFileSync(file, "utf8").replace("alwaysApply: true", "alwaysApply: false\nupdatedAt: 2026-12-27T15:00:33.587+08:00\nprovider: ")
    writeFileSync(file, rewritten, "utf8")
    const current = applyRules({ agents: ["codebuddy"], modules: ["output"] })
    expect(current.items[0]?.action).toBe("current")
    expect(readFileSync(file, "utf8")).toContain("alwaysApply: false")
    expect(readFileSync(file, "utf8")).toContain("updatedAt: 2026-12-27T15:00:33.587+08:00")

    // 真源变化时替换正文，仍保留应用 frontmatter
    const replaced = applyRules({ agents: ["codebuddy"], modules: ["core"] })
    expect(replaced.items[0]?.action).toBe("replace")
    const content = readFileSync(file, "utf8")
    expect(content).toContain("alwaysApply: false")
    expect(content).toContain("updatedAt: 2026-12-27T15:00:33.587+08:00")
    expect(content).toContain("## 代码与数据规范")
    expect(content).not.toContain("## 输出与表达")
  })

  it("WorkBuddy Code frontmatter 落点移除只删本工具文件", () => {
    const home = tempDir("fxts-tk-rule-frontmatter-remove-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codebuddy", "rules"), { recursive: true })
    const file = join(home, ".codebuddy", "rules", "toolkit-global-rules.md")
    applyRules({ agents: ["codebuddy"], modules: ["output"] })
    const removed = removeRules({ agents: ["codebuddy"] })
    expect(removed.failed).toBe(false)
    expect(existsSync(file)).toBe(false)
  })

  it("WorkBuddy Code 旧规则带 frontmatter 时接管并保留 frontmatter", () => {
    const home = tempDir("fxts-tk-rule-frontmatter-adopt-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codebuddy", "rules"), { recursive: true })
    const file = join(home, ".codebuddy", "rules", "toolkit-global-rules.md")
    writeFileSync(file, `---\ndescription: \nenabled: false\n---\n\n${composeRules(["role", "output"])}`, "utf8")

    const result = applyRules({ agents: ["codebuddy"], modules: ["output"] })
    expect(result.failed).toBe(false)
    expect(result.items[0]?.action).toBe("adopt")
    const content = readFileSync(file, "utf8")
    expect(content).toContain("enabled: false")
    expect(content).toContain("## 输出与表达")
    expect(content).not.toContain("## 角色定位")
    expect(existsSync(join(result.backupDir, "codebuddy", "toolkit-global-rules.md"))).toBe(true)
  })

  it("多个旧 Trae 规则文件命中时列冲突", () => {
    const home = tempDir("fxts-tk-rule-multi-legacy-")
    setHomeDirForTest(home)
    const rulesDir = join(home, ".trae-cn", "user_rules")
    mkdirSync(rulesDir, { recursive: true })
    const content = composeRules(["output"])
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
    writeFileSync(legacy, composeRules(["output"]), "utf8")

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
      composeRules(["workflow", "usage"]),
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
    writeFileSync(legacy, composeRules(["workflow"]), "utf8")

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
    writeFileSync(legacy, composeRules(["workflow"]), "utf8")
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
    writeFileSync(legacy, composeRules(["workflow"]), "utf8")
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

  it("共享入口无文件时创建区块，区块变化可刷新，移除后空文件被回收", () => {
    const home = tempDir("fxts-tk-rule-block-create-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codex"), { recursive: true })
    const file = join(home, ".codex", "AGENTS.md")
    const created = applyRules({ agents: ["codex"], modules: ["output"] })
    expect(created.items[0]?.action).toBe("create")
    expect(readFileSync(file, "utf8")).toContain("## 输出与表达")
    expect(listRuleStatus().find((item) => item.agent === "codex")?.status).toBe("current")

    const updated = applyRules({ agents: ["codex"], modules: ["core"] })
    expect(updated.items[0]?.action).toBe("replace")
    expect(readFileSync(file, "utf8")).toContain("## 代码与数据规范")
    expect(readFileSync(file, "utf8")).not.toContain("## 输出与表达")

    const removed = removeRules({ agents: ["codex"] })
    expect(removed.failed).toBe(false)
    expect(existsSync(file)).toBe(false)
  })

  it("共享入口目标是目录或区块标记损坏时列冲突", () => {
    const home = tempDir("fxts-tk-rule-block-conflict-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codex", "AGENTS.md"), { recursive: true })
    const dirPlan = planRuleApply({ agents: ["codex"], modules: ["output"] })
    expect(dirPlan.items[0]?.action).toBe("conflict")
    expect(dirPlan.items[0]?.reason).toBe("目标是目录")
    rmSync(join(home, ".codex", "AGENTS.md"), { recursive: true, force: true })

    const file = join(home, ".codex", "AGENTS.md")
    writeFileSync(file, "用户内容\n<!-- toolkit-rules:start -->\n缺结束标记\n", "utf8")
    const broken = applyRules({ agents: ["codex"], modules: ["output"] })
    expect(broken.failed).toBe(true)
    expect(broken.items[0]?.action).toBe("conflict")
    expect(readFileSync(file, "utf8")).toContain("用户内容")

    // 区块缺失或漂移时状态可判定
    writeFileSync(file, "用户内容\n", "utf8")
    const state = emptyRulesState({ path: ".agents/rules/toolkit-global-rules.md", sha256: sourceHash("x"), version: "2.0.43", modules: ["output"] })
    state.targets.push({ agent: "codex", path: ".codex/AGENTS.md", mode: "block", contentHash: sourceHash("block") })
    writeRulesState(state)
    expect(listRuleStatus().find((item) => item.agent === "codex")?.status).toBe("missing")
    writeFileSync(file, "<!-- toolkit-rules:start -->\n漂移\n<!-- toolkit-rules:end -->\n", "utf8")
    expect(listRuleStatus().find((item) => item.agent === "codex")?.status).toBe("drift")
    const removeMissing = removeRules({ agents: ["codex"] })
    expect(removeMissing.failed).toBe(true)
  })

  it("共享入口移除遇缺失文件或损坏标记分别报告缺失与冲突", () => {
    const home = tempDir("fxts-tk-rule-block-remove-edge-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codex"), { recursive: true })
    applyRules({ agents: ["codex"], modules: ["output"] })
    rmSync(join(home, ".codex", "AGENTS.md"), { force: true })
    const missing = removeRules({ agents: ["codex"] })
    expect(missing.items[0]?.action).toBe("missing")

    const home2 = tempDir("fxts-tk-rule-block-remove-broken-")
    setHomeDirForTest(home2)
    mkdirSync(join(home2, ".codex"), { recursive: true })
    const file = join(home2, ".codex", "AGENTS.md")
    writeFileSync(file, "用户内容\n<!-- toolkit-rules:start -->\n缺结束标记\n", "utf8")
    const state = emptyRulesState({ path: ".agents/rules/toolkit-global-rules.md", sha256: sourceHash("x"), version: "2.0.43", modules: ["output"] })
    state.targets.push({ agent: "codex", path: ".codex/AGENTS.md", mode: "block", contentHash: sourceHash("block") })
    writeRulesState(state)
    const broken = removeRules({ agents: ["codex"] })
    expect(broken.failed).toBe(true)
    expect(broken.items[0]?.action).toBe("conflict")
  })

  it("WorkBuddy Code 正文被手改或非本工具产物时冲突，--force 备份后接管", () => {
    const home = tempDir("fxts-tk-rule-frontmatter-conflict-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codebuddy", "rules"), { recursive: true })
    const file = join(home, ".codebuddy", "rules", "toolkit-global-rules.md")
    writeFileSync(file, "---\nenabled: true\n---\n\n用户自定义规则\n", "utf8")
    const plan = planRuleApply({ agents: ["codebuddy"], modules: ["output"] })
    expect(plan.items[0]?.action).toBe("conflict")
    expect(readFileSync(file, "utf8")).toContain("用户自定义规则")
    const forced = applyRules({ agents: ["codebuddy"], modules: ["output"], force: true })
    expect(forced.failed).toBe(false)
    expect(forced.items[0]?.action).toBe("replace")
    expect(readFileSync(file, "utf8")).toContain("enabled: true")
    expect(readFileSync(file, "utf8")).toContain("## 输出与表达")

    // 已登记后手改正文：默认冲突，force 备份后替换
    writeFileSync(file, "---\nenabled: false\n---\n\n手改正文\n", "utf8")
    const edited = applyRules({ agents: ["codebuddy"], modules: ["core"] })
    expect(edited.items[0]?.action).toBe("conflict")
    expect(edited.failed).toBe(true)
    const editedForced = applyRules({ agents: ["codebuddy"], modules: ["core"], force: true })
    expect(editedForced.items[0]?.action).toBe("replace")
    expect(readFileSync(file, "utf8")).toContain("## 代码与数据规范")
    expect(readFileSync(file, "utf8")).toContain("enabled: false")

    // 状态：手改正文漂移，删除文件缺失
    writeFileSync(file, "---\nenabled: false\n---\n\n漂移正文\n", "utf8")
    expect(listRuleStatus().find((item) => item.agent === "codebuddy")?.status).toBe("drift")
    rmSync(file, { force: true })
    expect(listRuleStatus().find((item) => item.agent === "codebuddy")?.status).toBe("missing")
    expect(removeRules({ agents: ["codebuddy"] }).items[0]?.action).toBe("missing")
  })

  it("WorkBuddy Code 移除遇手改默认冲突，--force 备份后移除", () => {
    const home = tempDir("fxts-tk-rule-frontmatter-remove-conflict-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codebuddy", "rules"), { recursive: true })
    const file = join(home, ".codebuddy", "rules", "toolkit-global-rules.md")
    applyRules({ agents: ["codebuddy"], modules: ["output"] })
    writeFileSync(file, "---\nenabled: false\n---\n\n手改正文\n", "utf8")
    const conflicted = removeRules({ agents: ["codebuddy"] })
    expect(conflicted.failed).toBe(true)
    expect(conflicted.items[0]?.action).toBe("conflict")
    const forced = removeRules({ agents: ["codebuddy"], force: true })
    expect(forced.failed).toBe(false)
    expect(existsSync(file)).toBe(false)
  })

  it("旧规则章节内追加用户内容不判为旧规则，默认跳过且 --force 备份后接管", () => {
    const home = tempDir("fxts-tk-rule-legacy-user-")
    setHomeDirForTest(home)
    const rulesDir = join(home, ".trae-cn", "user_rules")
    mkdirSync(rulesDir, { recursive: true })
    const legacy = join(rulesDir, "toolkit-global-rules.md")
    const withUser = `${composeRules(["output"])}\n- 我的自定义要求\n`
    writeFileSync(legacy, withUser, "utf8")

    const skipped = applyRules({ agents: ["trae-cn"], modules: ["output"] })
    expect(skipped.failed).toBe(true)
    expect(skipped.items[0]?.action).toBe("manual")
    expect(readFileSync(legacy, "utf8")).toBe(withUser)

    const forced = applyRules({ agents: ["trae-cn"], modules: ["output"], force: true })
    expect(forced.failed).toBe(false)
    expect(forced.items[0]?.action).toBe("replace")
    expect(existsSync(join(forced.backupDir, "trae-cn", "toolkit-global-rules.md"))).toBe(true)
    expect(readFileSync(join(forced.backupDir, "trae-cn", "toolkit-global-rules.md"), "utf8")).toContain("我的自定义要求")
  })

  it("渲染副本 --force 覆盖前备份原内容", () => {
    const home = tempDir("fxts-tk-rule-render-backup-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".cursor"), { recursive: true })
    const file = join(home, ".cursor", "rules", "toolkit-global-rules.mdc")
    applyRules({ agents: ["cursor"], modules: ["output"] })
    writeFileSync(file, "手改内容\n", "utf8")
    const forced = applyRules({ agents: ["cursor"], modules: ["core"], force: true })
    expect(forced.failed).toBe(false)
    expect(forced.items[0]?.backup).toBeTruthy()
    expect(readFileSync(forced.items[0]!.backup!, "utf8")).toBe("手改内容\n")
    expect(readFileSync(file, "utf8")).toContain("## 代码与数据规范")
  })

  it("旧规则严格匹配拒绝标题前正文、无标题与未知标题", () => {
    const headings = moduleHeadings()
    const output = composeRules(["output"])
    expect(isLegacyRulesContent(`> 规则更新时间 2026-12-01 10:00\n正文\n\n${output}`, headings)).toBe(false)
    expect(isLegacyRulesContent("> 规则更新时间 2026-12-01 10:00\n", headings)).toBe(false)
    expect(isLegacyRulesContent(`${output}\n\n## 未知章节\n- 用户内容\n`, headings)).toBe(false)
    expect(isLegacyRulesContent(`${output}\n- 我的自定义要求\n`, headings)).toBe(false)
  })

  it("渲染落点旧规则接管与真源变化替换", () => {
    const home = tempDir("fxts-tk-rule-render-legacy-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".cursor", "rules"), { recursive: true })
    const file = join(home, ".cursor", "rules", "toolkit-global-rules.mdc")
    writeFileSync(file, composeRules(["output"]), "utf8")
    const adopted = applyRules({ agents: ["cursor"], modules: ["output"] })
    expect(adopted.failed).toBe(false)
    expect(adopted.items[0]?.action).toBe("adopt")
    expect(readFileSync(file, "utf8")).toContain("alwaysApply: true")

    const replaced = applyRules({ agents: ["cursor"], modules: ["core"] })
    expect(replaced.failed).toBe(false)
    expect(replaced.items[0]?.action).toBe("replace")
    expect(readFileSync(file, "utf8")).toContain("## 代码与数据规范")
  })

  it("托管区块漂移与无登记区块默认冲突，--force 备份后替换", () => {
    const home = tempDir("fxts-tk-rule-block-drift-")
    setHomeDirForTest(home)
    mkdirSync(join(home, ".codex"), { recursive: true })
    const file = join(home, ".codex", "AGENTS.md")
    applyRules({ agents: ["codex"], modules: ["output"] })
    writeFileSync(file, "用户段落\n\n<!-- toolkit-rules:start -->\n手改区块\n<!-- toolkit-rules:end -->\n", "utf8")
    const conflicted = applyRules({ agents: ["codex"], modules: ["core"] })
    expect(conflicted.failed).toBe(true)
    expect(conflicted.items[0]?.action).toBe("conflict")
    expect(readFileSync(file, "utf8")).toContain("手改区块")
    const forced = applyRules({ agents: ["codex"], modules: ["core"], force: true })
    expect(forced.failed).toBe(false)
    expect(forced.items[0]?.action).toBe("replace")
    expect(forced.items[0]?.backup).toBeTruthy()
    expect(readFileSync(file, "utf8")).toContain("## 代码与数据规范")
    expect(readFileSync(file, "utf8")).toContain("用户段落")

    // 无登记状态时区块与真源不一致同样默认冲突
    writeFileSync(file, "<!-- toolkit-rules:start -->\n未知区块\n<!-- toolkit-rules:end -->\n", "utf8")
    writeRulesState(emptyRulesState({ path: ".agents/rules/toolkit-global-rules.md", sha256: sourceHash("x"), version: "2.0.43", modules: ["output"] }))
    expect(planRuleApply({ agents: ["codex"], modules: ["output"] }).items[0]?.action).toBe("conflict")
  })
})
