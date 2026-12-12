// 版本面注册表：所有带版本号的内容在此登记，格式检查与增量检查只认这一张表
// 新增版本常量未登记时由 check-version-markers 拦截；语义是否该升版仍由人工判断
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

// 字符串常量读取：允许显式类型标注
export function stringConstant(name) {
  const pattern = new RegExp(`(?:const|let|var)\\s+${name}\\s*(?::[^=\\n]+)?=\\s*"([^"]+)"`)
  return (text) => pattern.exec(text)?.[1] ?? null
}

// 入口壳版本是 { major, minor } 对象，按两段式文本归一
export function entryVersionValue(text) {
  const matched = /(?:const|let|var)\s+ENTRY_VERSION\s*(?::[^=\n]+)?=\s*\{\s*major:\s*(\d+),\s*minor:\s*(\d+)\s*\}/.exec(text)
  return matched ? `${matched[1]}.${matched[2]}` : null
}

// 技能双写位：frontmatter metadata.version 与正文首部版本行
export function skillVersionValues(text) {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ""
  const version = /^[ \t]+version:[ \t]*"([^"]+)"/m.exec(frontmatter)?.[1] ?? null
  const body = /^> 本技能版本 ([^\s（(]+)/m.exec(text)?.[1] ?? null
  return { version, body }
}

// 两段式批次面：未发布批次最多一次增量
const batch = (id, label, source, symbol, options = {}) => ({
  id,
  label,
  kind: "batch",
  width: 2,
  source,
  symbol,
  extract: options.extract ?? stringConstant(symbol),
  content: options.content ?? [source],
  mirrors: options.mirrors ?? [],
  warnContent: options.warnContent ?? [],
})

// 三段式每次变更面：每次内容 / 规则变更单步递增
const perChange = (id, label, source, symbol, options = {}) => ({
  id,
  label,
  kind: "per-change",
  width: 3,
  source,
  symbol,
  extract: options.extract ?? stringConstant(symbol),
  content: options.content ?? [source],
  mirrors: options.mirrors ?? [],
})

// 规则版本表：docs-check 规则表最新行须等于常量
const ruleTableMirror = (command) => ({ kind: "ruleTable", file: "docs/cli/docs-check.md", command })

// 固定版本面：契约、载体、主题、规则清单、概念目录与规则版本
export const STATIC_VERSION_SURFACES = [
  batch("theme", "文档主题", "src/docs/theme.ts", "THEME_VERSION", {
    content: ["src/docs/theme.ts", "templates/docs-theme/custom.css", "docs/.vitepress/theme/custom.css"],
    warnContent: ["templates/docs-theme/custom.css", "docs/.vitepress/theme/custom.css"],
    mirrors: [
      { kind: "pattern", file: "templates/docs-theme/custom.css", pattern: "fxri-docs-theme: ([0-9.]+)" },
      { kind: "pattern", file: "docs/.vitepress/theme/custom.css", pattern: "fxri-docs-theme: ([0-9.]+)" },
      { kind: "contains", file: "docs/cli/docs-theme.md", text: (version) => `/* fxri-docs-theme: ${version} */` },
    ],
  }),
  batch("carrier", "规范载体", "src/conventions/format.ts", "CARRIER_VERSION", {
    content: ["src/conventions/format.ts"],
  }),
  batch("entry", "入口壳", "src/conventions/format.ts", "ENTRY_VERSION", {
    extract: entryVersionValue,
    content: ["src/conventions/format.ts"],
  }),
  batch("skill-shell", "技能薄壳", "src/skills/source/artifact.ts", "SKILL_SHELL_VERSION", {
    content: ["src/skills/source/artifact.ts"],
  }),
  batch("ruleset", "规则清单", "src/rules/index.ts", "RULESET_VERSION", {
    content: ["src/rules/index.ts", "templates/rules/ruleset.json"],
    mirrors: [{ kind: "json", file: "templates/rules/ruleset.json", field: "schemaVersion" }],
  }),
  batch("rules-state", "规则状态", "src/rules/state.ts", "RULES_STATE_VERSION", {
    content: ["src/rules/state.ts"],
  }),
  batch("rule-targets", "规则落点注册表", "src/rules/targets.ts", "RULE_TARGETS_VERSION", {
    content: ["src/rules/targets.ts", "schemas/rule-targets.json"],
    mirrors: [{ kind: "json", file: "schemas/rule-targets.json", field: "schemaVersion" }],
  }),
  batch("concept-catalog", "概念目录", "src/commands/concept.ts", "CONCEPT_CATALOG_VERSION", {
    content: ["src/commands/concept.ts", "concepts/catalog.json", "schemas/concept-catalog.schema.json"],
    warnContent: ["schemas/concept-catalog.schema.json"],
    mirrors: [{ kind: "json", file: "concepts/catalog.json", field: "schemaVersion" }],
  }),
  batch("concept-reference", "概念参考", "src/commands/concept.ts", "CONCEPT_REFERENCE_VERSION", {
    content: ["src/commands/concept.ts", "concepts/reference.json", "schemas/concept-reference.schema.json"],
    warnContent: ["schemas/concept-reference.schema.json"],
    mirrors: [{ kind: "json", file: "concepts/reference.json", field: "schemaVersion" }],
  }),
  batch("workspace-schema", "工作区结构", "src/workspace/shell.ts", "WORKSPACE_SCHEMA_VERSION", {
    mirrors: [{ kind: "contains", file: "docs/cli/workspace.md", text: (version) => `schemaVersion: ${version}` }],
  }),
  batch("workspace-marker", "工作区标记", "src/workspace/marker.ts", "WORKSPACE_MARKER_SCHEMA_VERSION"),
  batch("skill-state", "技能状态", "src/skills/types.ts", "STATE_SCHEMA_VERSION", {
    mirrors: [
      { kind: "contains", file: "docs/config/skill.md", text: (version) => `"${version}"` },
      { kind: "contains", file: "docs/cli.md", text: (version) => `"${version}"` },
    ],
  }),
  batch("tasks-export", "任务导出", "src/tasks/export.ts", "TASKS_EXPORT_VERSION", {
    mirrors: [
      { kind: "contains", file: "docs/cli/task.md", text: (version) => `schemaVersion: "${version}"` },
      { kind: "contains", file: "docs/api.md", text: (version) => `schemaVersion: "${version}"` },
    ],
  }),
  batch("json-envelope", "JSON 信封", "src/json-output.ts", "JSON_ENVELOPE_VERSION", {
    mirrors: [{ kind: "contains", file: "docs/cli.md", text: (version) => `"${version}"` }],
  }),
  batch("usage-event", "使用事件", "src/usage/types.ts", "USAGE_EVENT_VERSION", {
    content: ["src/usage/types.ts", "schemas/skill-usage-event.schema.json"],
    warnContent: ["schemas/skill-usage-event.schema.json"],
    mirrors: [{ kind: "contains", file: "docs/usage/schema.md", text: (version) => `"${version}"` }],
  }),
  batch("usage-index", "使用索引", "src/usage/store.ts", "USAGE_INDEX_VERSION"),
  batch("usage-queue", "上报队列", "src/usage/queue.ts", "USAGE_QUEUE_VERSION"),
  batch("usage-upload", "上传账本", "src/usage/upload.ts", "USAGE_UPLOAD_VERSION"),
  batch("trash-manifest", "回收站清单", "src/trash/store.ts", "TRASH_MANIFEST_VERSION"),
  batch("skill-manifest", "技能清单格式", "src/skills/source/metadata.ts", "MANIFEST_FORMAT_VERSION"),
  batch("setup-selection", "接入选择", "src/setup/selection.ts", "SETUP_SELECTION_VERSION"),
  batch("rules-selection", "规则选择", "src/rules/cache.ts", "RULES_SELECTION_VERSION"),
  batch("docs-storage", "文档站本地记忆", "docs/components/RuleComposer.vue", "STORAGE_VERSION", {
    extract: stringConstant("STORAGE_VERSION"),
    content: ["docs/components/RuleComposer.vue"],
  }),
  perChange("rule-nav", "规则 docs nav check", "src/docs/nav.ts", "NAV_RULES_VERSION", {
    mirrors: [ruleTableMirror("docs nav check")],
  }),
  perChange("rule-titles", "规则 docs titles check", "src/docs/titles.ts", "TITLES_RULES_VERSION", {
    mirrors: [ruleTableMirror("docs titles check")],
  }),
  perChange("rule-dist", "规则 docs check", "src/docs/dist.ts", "DIST_RULES_VERSION", {
    mirrors: [ruleTableMirror("docs check")],
  }),
]

// 技能表文件：版本列与 frontmatter 保持一致
export const SKILL_TABLE_FILES = ["skills/README.md", "docs/guide/skills.md"]

// 标记检查：标记值与对应常量一致
export const MARKER_CHECKS = [
  { label: "规范载体标记", marker: "toolkit-conventions", symbol: "CARRIER_VERSION", dirs: ["docs", "skills"] },
  { label: "入口壳标记", marker: "toolkit-conventions-entry", symbol: "ENTRY_VERSION", dirs: ["docs", "skills"] },
  { label: "技能薄壳标记", marker: "toolkit-skill-shell", symbol: "SKILL_SHELL_VERSION", dirs: ["skills"] },
]

// 规则时间锚点：模块首行与规则页围栏首行
export const RULES_ANCHOR = {
  kind: "timestamp",
  label: "规则时间锚点",
  modules: "templates/rules",
  pages: "docs/rules",
  ruleset: "templates/rules/ruleset.json",
}

/**
 * 收集技能版本面：每个含 SKILL.md 的目录一个面。
 * @param {string} root 仓库根
 * @return {object[]} 技能版本面
 */
export function collectSkillSurfaces(root) {
  const skillsDir = join(root, "skills")
  if (!existsSync(skillsDir)) return []
  return readdirSync(skillsDir)
    .filter((name) => existsSync(join(skillsDir, name, "SKILL.md")))
    .sort()
    .map((name) => ({
      id: `skill:${name}`,
      label: `技能 ${name}`,
      // 技能版本是三段式内容版本：内容变了就单步递增，不按批次合并
      kind: "per-change",
      width: 3,
      format: "skill",
      source: `skills/${name}/SKILL.md`,
      symbol: null,
      content: [`skills/${name}`],
      mirrors: [],
    }))
}

// 包版本：发布派生，按语义化单步
const PACKAGE_SURFACE = {
  id: "package",
  label: "包版本",
  kind: "release",
  width: 3,
  source: "package.json",
  symbol: null,
  extract: (text) => JSON.parse(text).version ?? null,
  content: ["package.json"],
  mirrors: [],
}

/**
 * 构建全部版本面：固定面 + 技能面 + 包版本 + 时间锚点。
 * @param {string} root 仓库根
 * @return {object[]} 版本面
 */
export function buildVersionSurfaces(root) {
  return [...STATIC_VERSION_SURFACES, ...collectSkillSurfaces(root), PACKAGE_SURFACE, RULES_ANCHOR]
}

/**
 * 扫描 src 与 scripts 下的版本常量声明：用于注册完整性与整数写法检查。
 * 只收录字符串、整数与 { major, minor } 对象，正则常量（如 STRICT_SKILL_VERSION）不参与。
 * scripts 下的生成物与测试 fixture 目录不扫描。
 * @param {string} root 仓库根
 * @return {Array<{symbol: string, file: string, line: number, valueText: string}>} 声明列表
 */
export function collectVersionDeclarations(root) {
  const roots = [join(root, "src"), join(root, "scripts")]
  const files = []
  const skipped = new Set(["__tests__", "__fixtures__", "fixtures", "node_modules", "dist"])
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (skipped.has(entry.name) || entry.name.startsWith("tmp-")) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|tsx|mjs)$/.test(entry.name)) files.push(full)
    }
  }
  for (const dir of roots) if (existsSync(dir)) walk(dir)
  const pattern = /(?:const|let|var)\s+([A-Z][A-Z0-9_]*_VERSION)\s*(?::[^=\n]+)?=\s*([^\n]+)/g
  const declarations = []
  for (const file of files) {
    const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n")
    for (const matched of text.matchAll(pattern)) {
      const valueText = matched[2].trim()
      // 正则常量、函数调用等不是版本值，不纳入注册完整性检查
      if (!/^["'\d{]/.test(valueText)) continue
      if (/^\{/.test(valueText) && !/major\s*:/.test(valueText)) continue
      const line = text.slice(0, matched.index).split("\n").length
      declarations.push({ symbol: matched[1], file: file.slice(root.length + 1).split("\\").join("/"), line, valueText })
    }
  }
  return declarations
}

// 读取 JSON 字段：镜像与注册检查共用
export function jsonField(text, field) {
  try {
    return JSON.parse(text)?.[field] ?? null
  } catch {
    return null
  }
}
