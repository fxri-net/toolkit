// 项目公约核心：分层 context、显式 init、format、status 与旧数据 upgrade
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  AGENTS_POINTER_END,
  AGENTS_POINTER_START,
  CHARTER_MARKER,
  LEGACY_CONVENTIONS_DIR,
  LEGACY_SHELL_NAME,
  charterContext,
  charterStatus,
  formatCharter,
  initCharter,
  resolveCharterLayers,
  upgradeCharter,
} from "../../charter/core"
import {
  HISTORY_BOUNDARY_LINE,
  HISTORY_INTRO_LINE,
  INDEX_READING_LINES,
  LEGACY_MARKER_NAME,
  RETIRED_META_LINE,
  readCarrier,
} from "../../charter/format"
import { resetToolkitConfigCache } from "../../config"
import { cleanToolkit } from "../../clean/clean"
import { tempDir } from "../helpers"

const TABLE_HEADER = ["| ID | 规则 | 当前语义 | 归属 | 单一事实源 |", "| --- | --- | --- | --- | --- |"]
const LEGACY_MARKER = `<!-- ${LEGACY_MARKER_NAME}: v3.0 -->`

// 建最小当前形态公约：index + common 分册
function makeCharter(root: string): void {
  writeCharter(root, ["| C-1 | 规则 | 语义 | common | [common.md](./common.md) |"], { "common.md": "正文\n" })
}

function writeCharter(dir: string, rows: string[], topics: Record<string, string> = {}, marker = CHARTER_MARKER): void {
  const target = join(dir, ".toolkit", "charter")
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, "index.md"), `${marker}\n\n# 项目协作规范索引\n\n${[...TABLE_HEADER, ...rows].join("\n")}\n`, "utf8")
  for (const [name, content] of Object.entries(topics)) writeFileSync(join(target, name), content, "utf8")
}

describe("项目公约路由与初始化", () => {
  it("显式 init 生成完整当前形态骨架且重复初始化或目录不存在时报错", () => {
    const root = tempDir("fxts-tk-charter-")
    expect(() => initCharter(join(root, "missing"))).toThrow("目标目录不存在")
    const report = initCharter(root)
    expect(report.created).toBe(true)
    const indexText = readFileSync(report.indexFile, "utf8")
    const historyText = readFileSync(join(root, ".toolkit", "charter", "history.md"), "utf8")
    expect(indexText).toContain(CHARTER_MARKER)
    for (const line of INDEX_READING_LINES) expect(indexText).toContain(`> ${line}`)
    expect(indexText).toContain("## 一、端清单")
    expect(indexText).toContain("## 二、索引")
    expect(indexText).toContain("| ID | 规则 | 当前语义 | 归属 | 单一事实源 |")
    expect(historyText).toContain(HISTORY_INTRO_LINE)
    expect(historyText).toContain(HISTORY_BOUNDARY_LINE)
    expect(historyText).toContain("| ID | 修订内容 | 修订来源任务 |")
    expect(readCarrier(root).form).toBe("current")
    expect(charterStatus(root).items).toEqual([])
    expect(() => initCharter(root)).toThrow("已存在")
  })

  it("init 在只缺 index.md 或 history.md 时拒绝且不产生半写文件", () => {
    const root = tempDir("fxts-tk-charter-half-")
    const dir = join(root, ".toolkit", "charter")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "history.md"), "# 已存在\n", "utf8")
    expect(() => initCharter(root)).toThrow("已存在")
    expect(existsSync(join(dir, "index.md"))).toBe(false)
  })

  it("模板、规范、生成常量与本仓公约文案逐字一致", () => {
    const spec = readFileSync("skills/fxri-plan-task/references/charter-spec.md", "utf8")
    const templates = readFileSync("skills/fxri-plan-task/references/charter-templates.md", "utf8")
    const index = readFileSync(".toolkit/charter/index.md", "utf8")
    const history = readFileSync(".toolkit/charter/history.md", "utf8")
    const retired = readFileSync(".toolkit/charter/retired.md", "utf8")
    for (const line of INDEX_READING_LINES) {
      expect(spec).toContain(`> ${line}`)
      expect(templates).toContain(`> ${line}`)
      expect(index).toContain(`> ${line}`)
    }
    expect(spec).toContain(HISTORY_INTRO_LINE)
    expect(history).toContain(HISTORY_INTRO_LINE)
    expect(spec).toContain(HISTORY_BOUNDARY_LINE)
    expect(history).toContain(HISTORY_BOUNDARY_LINE)
    expect(spec).toContain(RETIRED_META_LINE)
    expect(retired).toContain(RETIRED_META_LINE)
  })

  it("祖先链按外层到内层收集全部公约，旧载体只读标记且按目标路径解析", () => {
    const root = tempDir("fxts-tk-charter-")
    const child = join(root, "a", "b", "child")
    mkdirSync(join(root, "a"), { recursive: true })
    writeCharter(join(root, "a"), ["| C-1 | 外层 | 外层语义 | common | [common.md](./common.md) |"], { "common.md": "外层正文\n" })
    writeCharter(child, ["| C-2 | 内层 | 内层语义 | common | [common.md](./common.md) |"], { "common.md": "内层正文\n" })
    const layers = resolveCharterLayers(join(child, "new-file.ts"))
    expect(layers.map((layer) => layer.dir)).toEqual([join(join(root, "a"), ".toolkit", "charter"), join(child, ".toolkit", "charter")])
    const context = charterContext(join(child, "new-file.ts"), "common")
    expect(context.layers).toHaveLength(2)
    expect(context.topics.map((item) => item.content)).toEqual(["外层正文\n", "内层正文\n"])
    expect(context.layers[0]?.entries[0]?.id).toBe("C-1")
    expect(charterContext(join(child, "new-file.ts")).topics).toEqual([])
  })

  it("识别旧任务区公约载体为 legacy 层", () => {
    const root = tempDir("fxts-tk-charter-")
    const legacy = join(root, ".tasks", LEGACY_CONVENTIONS_DIR)
    mkdirSync(legacy, { recursive: true })
    writeFileSync(join(legacy, "index.md"), `${LEGACY_MARKER}\n\n${[...TABLE_HEADER, "| C-9 | 旧条目 | 旧语义 | common | - |"].join("\n")}\n`, "utf8")
    const layers = resolveCharterLayers(root)
    expect(layers[0]?.legacy).toBe(true)
    expect(layers[0]?.markerVersion).toBe("3.0")
    expect(charterStatus(root).items.some((item) => item.message.includes("2.1 移除"))).toBe(true)
  })

  it("旧单文件与新默认任务区下的旧载体同样可读，新路径存在时以新路径优先", () => {
    const root = tempDir("fxts-tk-charter-legacy-single-")
    mkdirSync(join(root, ".tasks"), { recursive: true })
    writeFileSync(join(root, ".tasks", "conventions.md"), "# 旧规范\n", "utf8")
    const ctx = charterContext(root)
    expect(ctx.layers.some((layer) => layer.legacy)).toBe(true)
    expect(charterStatus(root).items.some((item) => item.message.includes("2.1 移除"))).toBe(true)

    const nested = join(root, ".toolkit", "task", "conventions")
    mkdirSync(nested, { recursive: true })
    writeFileSync(join(nested, "index.md"), `${LEGACY_MARKER}\n\n${[...TABLE_HEADER, "| C-8 | 新位旧载体 | 旧语义 | common | - |"].join("\n")}\n`, "utf8")
    const layers = resolveCharterLayers(root)
    expect(layers[0]?.dir).toBe(nested)
    // 新公约与旧载体并存时以新路径为准
    writeCharter(root, ["| C-1 | 新规则 | 新语义 | common | [common.md](./common.md) |"], { "common.md": "新正文\n" })
    const final = resolveCharterLayers(root)
    expect(final[0]?.dir).toBe(join(root, ".toolkit", "charter"))
    expect(final[0]?.legacy).toBe(false)
  })

  it("自定义 task.dir 下的旧载体也纳入路由候选", () => {
    const root = tempDir("fxts-tk-charter-custom-dir-")
    writeFileSync(join(root, ".toolkitrc.json"), JSON.stringify({ task: { dir: "custom/tasks" } }), "utf8")
    resetToolkitConfigCache()
    const legacy = join(root, "custom", "tasks", LEGACY_CONVENTIONS_DIR)
    mkdirSync(legacy, { recursive: true })
    writeFileSync(join(legacy, "index.md"), `${LEGACY_MARKER}\n\n${[...TABLE_HEADER, "| C-7 | 自定义目录旧条目 | 旧语义 | common | - |"].join("\n")}\n`, "utf8")
    const layers = resolveCharterLayers(root)
    expect(layers[0]?.dir).toBe(legacy)
    expect(layers[0]?.legacy).toBe(true)
    expect(charterStatus(root).items.some((item) => item.message.includes("2.1 移除"))).toBe(true)
    resetToolkitConfigCache()
  })
})

describe("项目公约形态归一与体检", () => {
  it("format 按 ID 升序重排分册条文，报告记录移动标题行号", () => {
    const root = tempDir("fxts-tk-charter-order-")
    writeCharter(
      root,
      ["| C-1 | 甲 | 做甲时：要求 | common | [common.md](./common.md) |", "| C-2 | 乙 | 做乙时：要求 | common | [common.md](./common.md) |"],
      { "common.md": ["# 通用", "", "## C-2. 乙", "", "乙", "", "## C-1. 甲", "", "甲", ""].join("\n") },
    )
    const check = formatCharter(root, { check: true })
    expect(check.status).toBe("needs-format")
    const formatted = formatCharter(root)
    expect(formatted.status).toBe("formatted")
    expect(formatted.changes.find((item) => item.file.endsWith("common.md"))?.reordered).toEqual([3, 7])
    const after = readFileSync(join(root, ".toolkit", "charter", "common.md"), "utf8")
    expect(after.indexOf("## C-1. 甲")).toBeLessThan(after.indexOf("## C-2. 乙"))
    expect(formatCharter(root).status).toBe("already-compact")
  })

  it("format --check 只读报出需归一项，format 写回紧凑表格后再次检查通过", () => {
    const root = tempDir("fxts-tk-charter-")
    writeCharter(root, ["|  C-1  |  规则  |  语义  |  common  |  -  |"], { "common.md": "正文\n" })
    const check = formatCharter(root, { check: true })
    expect(check.status).toBe("needs-format")
    expect(check.changedLines).toBeGreaterThan(0)
    expect(readFileSync(join(root, ".toolkit", "charter", "index.md"), "utf8")).toContain("|  C-1  |")
    const formatted = formatCharter(root)
    expect(formatted.status).toBe("formatted")
    expect(readFileSync(join(root, ".toolkit", "charter", "index.md"), "utf8")).toContain("| C-1 |")
    expect(formatCharter(root).status).toBe("already-compact")
  })

  it("format 归一索引单元格（链接化 / 去包裹 / 去引号），语义缺冒号仅告警且跳过代码块", () => {
    const root = tempDir("fxts-tk-charter-cells-")
    const dir = join(root, ".toolkit", "charter")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "common.md"), "正文\n", "utf8")
    const fenced = ["```md", "|  C-9  |  示例  |  示例语义  |  common  |  common.md  |", "```"].join("\n")
    const source = [
      CHARTER_MARKER,
      "",
      "# 项目协作规范索引",
      "",
      "| ID | 规则 | 当前语义 | 归属 | 单一事实源 |",
      "| --- | --- | --- | --- | --- |",
      "| C-1 | 「规则甲」 | 缺冒号语义 | `common` | common.md |",
      "| C-2 | 规则乙 | 适用时：要求 | common | `common.md` |",
      "| C-3 | 规则丙 | 适用时：要求 | common | missing.md |",
      "",
      fenced,
      "",
    ].join("\n")
    writeFileSync(join(dir, "index.md"), source, "utf8")
    const check = formatCharter(root, { check: true })
    expect(check.status).toBe("needs-format")
    expect(check.warnings.some((warning) => warning.includes("缺全角冒号"))).toBe(true)
    expect(check.warnings.some((warning) => warning.includes("单一事实源不存在") && warning.includes("missing.md"))).toBe(true)
    expect(readFileSync(join(dir, "index.md"), "utf8")).toBe(source)
    expect(formatCharter(root, { dryRun: true }).status).toBe("needs-format")
    expect(readFileSync(join(dir, "index.md"), "utf8")).toBe(source)
    const formatted = formatCharter(root)
    expect(formatted.status).toBe("formatted")
    const after = readFileSync(join(dir, "index.md"), "utf8")
    expect(after).toContain("| C-1 | 规则甲 | 缺冒号语义 | common | [common.md](./common.md) |")
    expect(after).toContain("| C-2 | 规则乙 | 适用时：要求 | common | [common.md](./common.md) |")
    expect(after).toContain("| C-3 | 规则丙 | 适用时：要求 | common | missing.md |")
    expect(after).toContain("|  C-9  |  示例  |  示例语义  |  common  |  common.md  |")
    expect(formatCharter(root).status).toBe("already-compact")
  })

  it("format 与主题路由不误拆链接文字和组合来源，外部来源不进入分册输出", () => {
    const root = tempDir("fxts-tk-charter-source-")
    writeFileSync(join(root, "AGENTS.md"), "# 规则\n")
    writeFileSync(join(root, "config.yml"), "key: value\n")
    mkdirSync(join(root, "scripts"), { recursive: true })
    writeFileSync(join(root, "scripts", "check.mjs"), "export {}")
    writeCharter(
      root,
      ["| C-7 | 组合来源 | 验证来源解析时：使用组合路径 | common | [common.md](./common.md) + [AGENTS.md](../../AGENTS.md#验收) + config.yml + `scripts/check.mjs` |"],
      { "common.md": "主题正文\n" },
    )
    const result = formatCharter(root, { check: true })
    expect(result.warnings.filter((warning) => warning.includes("单一事实源不存在"))).toEqual([])
    const context = charterContext(root, "组合来源")
    expect(context.topics.map((topic) => topic.file)).toEqual(["common.md"])
    expect(context.topics[0]?.content).toBe("主题正文\n")
  })

  it("自定义任务目录的旧公约按项目根解析裸来源，URL 与占位路径不误报", () => {
    const root = tempDir("fxts-tk-charter-custom-source-")
    writeFileSync(join(root, ".toolkitrc.json"), JSON.stringify({ task: { dir: "custom/tasks" } }), "utf8")
    writeFileSync(join(root, "AGENTS.md"), "# 项目规则\n")
    const legacy = join(root, "custom", "tasks", LEGACY_CONVENTIONS_DIR)
    mkdirSync(legacy, { recursive: true })
    writeFileSync(
      join(legacy, "index.md"),
      `${LEGACY_MARKER}\n\n${[...TABLE_HEADER, "| C-7 | 自定义 | 验证自定义目录时：解析项目根 | common | AGENTS.md + https://example.com/config.yml + <组织>/<项目>/config.yml |"].join("\n")}\n`,
      "utf8",
    )
    resetToolkitConfigCache()
    const result = formatCharter(root, { check: true })
    expect(result.warnings.filter((warning) => warning.includes("单一事实源不存在"))).toEqual([])
    resetToolkitConfigCache()
  })

  it("体检报告层数、条目与旧入口壳、AGENTS 指针块、gitignore 告警", () => {
    const root = tempDir("fxts-tk-charter-")
    writeCharter(root, ["| C-1 | 规则 | 语义 | common | [missing.md](./missing.md) |"], {})
    mkdirSync(join(root, ".agents", "skills", LEGACY_SHELL_NAME), { recursive: true })
    writeFileSync(join(root, ".agents", "skills", LEGACY_SHELL_NAME, "SKILL.md"), "old\n", "utf8")
    writeFileSync(join(root, "AGENTS.md"), `${AGENTS_POINTER_START}\nx\n${AGENTS_POINTER_END}\n`, "utf8")
    writeFileSync(join(root, ".gitignore"), ".toolkit/\n", "utf8")
    const report = charterStatus(root)
    expect(report.initialized).toBe(true)
    expect(report.layers[0]?.entries).toBe(1)
    expect(report.items.some((item) => item.scope === "旧入口壳" && item.message.includes("SKILL.md"))).toBe(true)
    expect(report.items.some((item) => item.message.includes("AGENTS.md"))).toBe(true)
    expect(report.items.some((item) => item.scope === "忽略规则")).toBe(true)
    expect(report.items.some((item) => item.message.includes("链接目标不存在"))).toBe(true)
    const warnings = formatCharter(root).warnings
    expect(warnings.some((warning) => warning.includes("单一事实源不存在"))).toBe(true)
    expect(charterStatus(tempDir("fxts-tk-empty-")).summary).toBe("未找到项目公约")
  })

  it("charterStatus 报告缺入口与形态异常", () => {
    const missingRoot = tempDir("fxts-tk-charter-status-missing-")
    mkdirSync(join(missingRoot, ".toolkit", "charter"), { recursive: true })
    expect(charterStatus(missingRoot).items.some((item) => item.message.includes("缺 index.md"))).toBe(true)
    const abnormalRoot = tempDir("fxts-tk-charter-status-abnormal-")
    writeCharter(abnormalRoot, ["| C-1 | 规则 | 语义 | common | [common.md](./common.md) |"], {})
    expect(charterStatus(abnormalRoot).items.some((item) => item.message.includes("形态异常"))).toBe(true)
  })

  it("charterStatus 复用索引完整性、语义超长与形态偏离判据", () => {
    const root = tempDir("fxts-tk-charter-status-findings-")
    const long = "做某事前：" + "长".repeat(130)
    writeCharter(root, [`| C-1 | 示例 | ${long} | common | [missing.md](./missing.md) |`], {})
    const indexFile = join(root, ".toolkit", "charter", "index.md")
    writeFileSync(join(root, ".toolkit", "charter", "history.md"), "# 规范演进记录\n\n| ID | 修订内容 | 修订来源任务 |\n| --- | --- | --- |\n", "utf8")
    writeFileSync(indexFile, `${readFileSync(indexFile, "utf8")}\n## 三、用法说明\n\n- 旧说明\n`, "utf8")
    const messages = charterStatus(root).items.map((item) => item.message).join("\n")
    expect(messages).toContain("链接目标不存在")
    expect(messages).toContain("上限 120")
    expect(messages).toContain("索引表之后不应再有其他章节")
  })
})

describe("项目公约与清理保护", () => {
  it("clean 清理缓存与备份时保留 .toolkit/charter/", () => {
    const root = tempDir("fxts-tk-charter-clean-")
    makeCharter(root)
    mkdirSync(join(root, ".toolkit", "cache"), { recursive: true })
    writeFileSync(join(root, ".toolkit", "cache", "x.json"), "{}\n", "utf8")
    cleanToolkit(root, { categories: ["cache"], target: "project", selection: { kind: "all" }, dryRun: false })
    expect(existsSync(join(root, ".toolkit", "charter", "index.md"))).toBe(true)
    expect(existsSync(join(root, ".toolkit", "charter", "common.md"))).toBe(true)
  })
})

describe("旧载体迁移", () => {
  it("check 只读不写；upgrade 迁移目录、改标记并清理旧壳与指针块", () => {
    const root = tempDir("fxts-tk-charter-")
    const legacy = join(root, ".tasks", LEGACY_CONVENTIONS_DIR)
    mkdirSync(legacy, { recursive: true })
    writeFileSync(join(legacy, "index.md"), `${LEGACY_MARKER}\n\n${[...TABLE_HEADER, "| C-1 | 规则 | 语义 | common | [common.md](./common.md) |"].join("\n")}\n`, "utf8")
    writeFileSync(join(legacy, "common.md"), "规则正文\n", "utf8")
    mkdirSync(join(root, ".agents", "skills", LEGACY_SHELL_NAME), { recursive: true })
    writeFileSync(join(root, ".agents", "skills", LEGACY_SHELL_NAME, "SKILL.md"), "old\n", "utf8")
    writeFileSync(join(root, "AGENTS.md"), `前言\n\n${AGENTS_POINTER_START}\nx\n${AGENTS_POINTER_END}\n`, "utf8")
    const dry = upgradeCharter({ cwd: root, check: true })
    expect(dry.status).toBe("would-migrate")
    expect(existsSync(join(root, ".toolkit", "charter", "index.md"))).toBe(false)
    const migrated = upgradeCharter({ cwd: root })
    expect(migrated.status).toBe("migrated")
    const targetIndex = join(root, ".toolkit", "charter", "index.md")
    expect(readFileSync(targetIndex, "utf8")).toContain(CHARTER_MARKER)
    expect(readFileSync(join(root, ".toolkit", "charter", "common.md"), "utf8")).toBe("规则正文\n")
    expect(existsSync(legacy)).toBe(false)
    expect(existsSync(join(root, ".agents", "skills", LEGACY_SHELL_NAME))).toBe(false)
    expect(readFileSync(join(root, "AGENTS.md"), "utf8")).not.toContain(AGENTS_POINTER_START)
    expect(upgradeCharter({ cwd: root }).status).toBe("none")
  })

  it("v1 单文件迁移与目标已存在拒绝合并", () => {
    const root = tempDir("fxts-tk-charter-")
    mkdirSync(join(root, ".tasks"), { recursive: true })
    writeFileSync(join(root, ".tasks", "conventions.md"), "# 旧规范\n\n## 1. 规则\n", "utf8")
    const report = upgradeCharter({ cwd: root, dryRun: true })
    expect(report.status).toBe("would-migrate")
    expect(report.legacyFile).not.toBeNull()
    upgradeCharter({ cwd: root })
    expect(readFileSync(join(root, ".toolkit", "charter", "index.md"), "utf8")).toContain("# 旧规范")

    const conflict = tempDir("fxts-tk-charter-")
    mkdirSync(join(conflict, ".tasks", LEGACY_CONVENTIONS_DIR), { recursive: true })
    writeFileSync(join(conflict, ".tasks", LEGACY_CONVENTIONS_DIR, "index.md"), "old\n", "utf8")
    writeCharter(conflict, [])
    expect(() => upgradeCharter({ cwd: conflict })).toThrow("拒绝自动合并")
  })

  it("任务区默认切换后无参 charter upgrade 仍定位旧 .tasks 载体并迁移", () => {
    const root = tempDir("fxts-tk-charter-taskdir-")
    mkdirSync(join(root, ".toolkit", "task"), { recursive: true })
    const legacy = join(root, ".tasks", LEGACY_CONVENTIONS_DIR)
    mkdirSync(legacy, { recursive: true })
    writeFileSync(join(legacy, "index.md"), `${LEGACY_MARKER}\n\n${[...TABLE_HEADER, "| C-1 | 规则 | 语义 | common | [common.md](./common.md) |"].join("\n")}\n`, "utf8")
    writeFileSync(join(legacy, "common.md"), "旧规则正文\n", "utf8")
    const report = upgradeCharter({ cwd: root })
    expect(report.status).toBe("migrated")
    expect(readFileSync(join(root, ".toolkit", "charter", "index.md"), "utf8")).toContain(CHARTER_MARKER)
    expect(readFileSync(join(root, ".toolkit", "charter", "common.md"), "utf8")).toBe("旧规则正文\n")
    expect(existsSync(legacy)).toBe(false)
  })
})
