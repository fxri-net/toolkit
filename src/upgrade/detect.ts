// 升级迁移检测：只读扫描各迁移面，产出可展示、可勾选的迁移项
// 判定依据取「旧形态是否仍然存在」，不依赖旧补丁版本号
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import {
  CONFIG_LEGACY_KEYS,
  CONFIG_LEGACY_SECTIONS,
  CONFIG_LOCAL_FILE,
  getConfigPath,
  getHomeDir,
  hasUsablePath,
  isGlobalConfigPath,
  loadToolkitConfig,
  migrateLegacySectionsInPlace,
} from "../config"
import { configFileForLayer } from "../config-edit"
import { commandMigrationRows } from "../command-registry"
import { readTextFile } from "../read-text"
import { findProjectRoot, isHomeDirectory } from "../scope/paths"
import { findChildRepos } from "../scope/project-root"
import { canonicalPath, normalizePathForCompare } from "../git-ignore"
import { SKILL_SECTION_LAYERS } from "../skills/config"
import { planConfigContent, layerLabel, isInertActivation } from "./config-plan"
import { detectDataItems } from "./data"
import { readProjectState, readSkillsState, skillsStateFile, projectStateFile } from "../skills/state"
import { LEGACY_PREPARE_SCRIPTS } from "../tasks/init"
import type { UpgradeItem, UpgradeLayer } from "./types"
import { scanLegacyTaskFields } from "../tasks/legacy-fields"
import { scanArchivePrecision } from "../tasks/archive-seconds"
import { DEFAULT_TASKS_DIR, LEGACY_TASKS_DIR } from "../tasks/defaults"
import { planPrettierIgnoreRewrite } from "../tasks/migrate"

// 旧技能名 → 当前技能名：与升级页对照表同源，用于识别历史安装产物
export const LEGACY_SKILL_NAMES: Readonly<Record<string, string>> = {
  "fxri-plan-to-task": "fxri-plan-task",
  "fxri-session-recap": "fxri-plan-recap",
  "fxri-skill-authoring": "fxri-writing-skill",
  "fxri-docs-writing": "fxri-writing-docs",
  "fxri-text-encoding": "fxri-base-encoding",
  "fxri-code-encoding": "fxri-base-encoding",
  "fxri-code-safety": "fxri-base-safety",
}

// 迁移层全集：检测与 --layers 过滤共用
export const ALL_LAYERS: readonly UpgradeLayer[] = ["global", "project", "local"]

// 读 JSON 对象：文件不存在或解析失败返回 null（解析失败由调用方归入人工项）
function readJsonObject(file: string): Record<string, unknown> | null {
  if (!existsSync(file)) return null
  try {
    const parsed: unknown = JSON.parse(readTextFile(file))
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// 取旧命令 token：只取两段及以上的旧路径，避免把 task 这类当前段名误判为旧命令
function legacyCommandTokens(): Array<{ from: string; to: string }> {
  return commandMigrationRows().map((row) => ({ from: row.from, to: row.to }))
}

// 命令位置命中的旧命令：只在以 toolkit 开头的命令段里找，普通字符串（如 echo）不算
export function legacyCommandIn(text: string): { from: string; to: string } | null {
  const tokens = legacyCommandTokens()
  for (const segment of text.split(/(&&|\|\||;)/)) {
    const trimmed = segment.trim()
    if (!/^(pnpm\s+exec\s+|npx\s+)?toolkit\s+/.test(trimmed)) continue
    for (const token of tokens) {
      const pattern = new RegExp(`\\btoolkit\\s+${token.from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`)
      if (pattern.test(trimmed)) return token
    }
  }
  return null
}

// 配置文件检测：旧段名、旧键路径、旧闸门键与误放层键各记一条，file 为实际命中的配置文件
// 用户主目录不作为项目根；非全局层落点等于全局文件时跳过，避免同一文件被两层各报一条
// 新旧路径内容不同等需用户取舍的情况在检测阶段即判 manual，避免「永远可自动处理」的死循环
function detectConfigLayer(layer: UpgradeLayer, cwd: string, pruneLegacy: boolean): UpgradeItem[] {
  if (layer !== "global" && isHomeDirectory(cwd)) return []
  const file = configFileForLayer(layer, cwd)
  if (layer !== "global" && isGlobalConfigPath(file)) return []
  const data = readJsonObject(file)
  if (!data) return []
  const legacySections = Object.keys(CONFIG_LEGACY_SECTIONS).filter((key) => key in data)
  const actions: string[] = []
  for (const legacy of legacySections) {
    const canonical = CONFIG_LEGACY_SECTIONS[legacy] as string
    if (hasUsablePath(data, canonical)) {
      const same = JSON.stringify(getConfigPath(data, canonical)) === JSON.stringify(data[legacy])
      actions.push(same ? `删除同内容的旧写法：${legacy}` : `删除已被新写法覆盖的旧写法：${legacy}（与 ${canonical} 内容不同）`)
      continue
    }
    actions.push(`重写旧段名：${legacy} → ${canonical}`)
  }
  // 迁到新形态后再判键级旧名与误放层：旧段名迁走前谈不上「写错层」，旧键也随段整体搬走
  migrateLegacySectionsInPlace(data)
  for (const legacy of Object.keys(CONFIG_LEGACY_KEYS)) {
    if (!hasUsablePath(data, legacy)) continue
    actions.push(`重写旧键名：${legacy} → ${CONFIG_LEGACY_KEYS[legacy]}`)
  }
  const misplaced = Object.entries(SKILL_SECTION_LAYERS)
    .filter(([path, owners]) => !owners.includes(layer) && hasUsablePath(data, path))
    .map(([path]) => path)
  const gate = getConfigPath(data, "skill.install.gate")
  if (misplaced.length > 0) actions.push(`删除误放键：${misplaced.join("、")}（${layerLabel(layer)}不读取）`)
  if (gate !== undefined) actions.push("把旧键 skill.install.gate 映射为 skill.delivery")
  if ("activation" in data) {
    actions.push(isInertActivation(data.activation) ? "删除空名单的旧 activation 段" : "旧 activation 段需人工确认后迁移为策略")
  }
  const deliverySection = getConfigPath(data, "skill.delivery")
  const deliveryRules = deliverySection && typeof deliverySection === "object" && !Array.isArray(deliverySection)
    ? (deliverySection as Record<string, unknown>).rules
    : undefined
  if (Array.isArray(deliveryRules) && deliveryRules.length > 0) actions.push("skill.delivery.rules 需人工确认后迁移为策略")
  if (actions.length === 0) return []
  const planned = planConfigContent(file, { pruneLegacy, layer })
  return [
    {
      id: `config:${layer}`,
      surface: "config",
      layers: [layer],
      action: actions.join("；"),
      risk: "low",
      files: [file],
      reason: "配置文件仍使用 v1 段名、误放层段、旧闸门键或旧作用域形态",
      // 有可自动改写的内容即 planned；应用后仍未解决的部分会在结果里转人工项
      status: planned.changed ? "planned" : "manual",
      manualHint: planned.manual.length > 0 ? `${file}：${planned.manual.join("；")}` : undefined,
    },
  ]
}

// 工程文件检测：prepare 旧钩子与 scripts 里的旧命令名
function detectPackage(cwd: string): UpgradeItem[] {
  const file = join(cwd, "package.json")
  const pkg = readJsonObject(file)
  if (!pkg) return []
  const scripts = pkg.scripts && typeof pkg.scripts === "object" && !Array.isArray(pkg.scripts) ? (pkg.scripts as Record<string, unknown>) : {}
  const hits: string[] = []
  for (const [name, value] of Object.entries(scripts)) {
    if (typeof value !== "string") continue
    if (name === "prepare" && LEGACY_PREPARE_SCRIPTS.includes(value.trim())) {
      hits.push(`prepare 钩子旧写法「${value}」`)
      continue
    }
    const matched = legacyCommandIn(value)
    if (matched) hits.push(`${name} 使用旧命令「toolkit ${matched.from}」`)
  }
  if (hits.length === 0) return []
  return [
    {
      id: "project:package",
      surface: "project-file",
      layers: ["project"],
      action: `改写 ${hits.length} 处：${hits.join("；")}`,
      risk: "medium",
      files: [file],
      reason: "工程脚本仍引用 v1 命令或旧 prepare 钩子",
      status: "planned",
    },
  ]
}

// 状态里登记的旧名技能：检测与应用共用，避免两处各实现一遍
export function legacySkillNames(scope: "global" | "project", root: string | null): string[] {
  const state = scope === "global" ? readSkillsState() : root ? readProjectState(root) : null
  if (!state) return []
  const names = new Set<string>()
  for (const source of Object.values(state.sources)) {
    for (const target of source.targets) {
      for (const entry of target.entries) {
        if (entry.name in LEGACY_SKILL_NAMES) names.add(entry.name)
      }
    }
  }
  return [...names]
}

// 技能现场检测：全局 / 项目状态里登记过的旧名产物（只扫本次选中的层）
function detectSkills(cwd: string, layers: readonly UpgradeLayer[]): UpgradeItem[] {
  const enabled = new Set(layers)
  const items: UpgradeItem[] = []
  const projectRoot = findProjectRoot(cwd)
  const globalNames = enabled.has("global") ? legacySkillNames("global", null) : []
  const projectNames = enabled.has("project") ? legacySkillNames("project", projectRoot) : []
  if (globalNames.length > 0) {
    items.push({
      id: "skill:global",
      surface: "skill",
      layers: ["global"],
      action: `清理旧名技能：${globalNames.join("、")}`,
      risk: "medium",
      files: [skillsStateFile()],
      reason: "全局技能状态仍登记 v1 技能名",
      status: "planned",
    })
  }
  if (projectNames.length > 0) {
    items.push({
      id: "skill:project",
      surface: "skill",
      layers: ["project"],
      action: `清理旧名技能：${projectNames.join("、")}`,
      risk: "medium",
      files: [projectStateFile(projectRoot)],
      reason: "项目技能状态仍登记 v1 技能名",
      status: "planned",
    })
  }
  return items
}

// 任务目录：按指定起点读取 task.dir 配置；未配置时若旧默认目录仍存在，优先返回旧目录供存量项扫描与迁移
// 旧目录清理完成后回落新默认 .toolkit/task；不依赖进程 cwd
export function tasksDirFor(cwd: string): string {
  const dir = loadToolkitConfig(cwd)?.task
  const configured = dir && typeof dir === "object" && !Array.isArray(dir) ? (dir as Record<string, unknown>).dir : undefined
  if (typeof configured === "string" && configured) return resolve(cwd, configured)
  const legacy = join(cwd, LEGACY_TASKS_DIR)
  return existsSync(legacy) ? legacy : join(cwd, DEFAULT_TASKS_DIR)
}

// 单个配置文件中的 task.dir（含旧段名 tasks.dir）是否指向项目根旧默认 .tasks
function configTaskDirIsLegacy(file: string, root: string): boolean {
  const data = readJsonObject(file)
  if (!data) return false
  for (const sectionName of ["task", "tasks"]) {
    const section = data[sectionName]
    if (!section || typeof section !== "object" || Array.isArray(section)) continue
    const value = (section as Record<string, unknown>).dir
    if (typeof value !== "string" || !value.trim()) continue
    if (resolve(root, value) === resolve(root, LEGACY_TASKS_DIR)) return true
  }
  return false
}

// 任务区默认地址迁移检测：旧 .tasks 残留、项目/本地层显式 task.dir 旧默认、.prettierignore 旧排除行任一命中即出项
function detectTaskDirLegacy(cwd: string): UpgradeItem[] {
  const root = findProjectRoot(cwd)
  const legacyDir = join(root, LEGACY_TASKS_DIR)
  const legacyExists = existsSync(legacyDir)
  const configFiles: string[] = []
  for (const layer of ["project", "local"] as const) {
    const file = configFileForLayer(layer, root)
    if (existsSync(file) && configTaskDirIsLegacy(file, root)) configFiles.push(file)
  }
  const prettier = planPrettierIgnoreRewrite(root)
  if (!legacyExists && configFiles.length === 0 && !prettier) return []
  const files = [...(legacyExists ? [legacyDir] : []), ...configFiles, ...(prettier ? [prettier.file] : [])]
  const parts: string[] = []
  if (legacyExists) parts.push(`把旧任务区 ${LEGACY_TASKS_DIR}/ 合并迁移到 ${DEFAULT_TASKS_DIR}/`)
  if (configFiles.length > 0) parts.push(`把显式 task.dir: ${LEGACY_TASKS_DIR} 改写为 ${DEFAULT_TASKS_DIR}`)
  if (prettier) parts.push(`把 .prettierignore 的旧任务区排除行改为 ${DEFAULT_TASKS_DIR}/`)
  return [
    {
      id: "project:task-dir-legacy",
      surface: "project-file",
      layers: ["project"],
      action: parts.join("；"),
      risk: "medium",
      files,
      reason: `任务区默认地址已切到 ${DEFAULT_TASKS_DIR}；旧默认目录与配置仅保留只读兼容，兼容将在 2.1 移除`,
      status: "planned",
    },
  ]
}

// 任务档旧字段名（> 授权：/ > 执行授权：/ > 开工凭据：/ > 执行意图：）：项目层可自动改名；未命中不产项，避免每次升级都多扫一遍正文
function detectTaskFieldLegacy(cwd: string): UpgradeItem[] {
  const scan = scanLegacyTaskFields(tasksDirFor(cwd))
  if (scan.files.length === 0) return []
  return [
    {
      id: "project:task-field-legacy",
      surface: "project-file",
      layers: ["project"],
      action: "把任务档旧字段名改为 需求来源 / 用户原话 / 意图判定",
      risk: "low",
      files: scan.files,
      reason: `检测到 ${scan.lines} 行旧字段（> 授权：/ > 执行授权：/ > 开工凭据：/ > 执行意图：）`,
      status: "planned",
    },
  ]
}

// 归档完成时间精度：分钟精度块可自动补秒（引入提交可查时用真实秒，否则补 :00），只在升级时全量扫描
function detectArchivePrecision(cwd: string): UpgradeItem[] {
  const scan = scanArchivePrecision(tasksDirFor(cwd))
  if (scan.blocks === 0) return []
  return [
    {
      id: "project:archive-completed-precision",
      surface: "data",
      layers: ["project"],
      action: `补齐 ${scan.blocks} 个归档块的完成时间秒位`,
      risk: "low",
      files: scan.files,
      reason: "归档块完成时间仍为分钟精度，同分钟多块无法定序",
      status: "planned",
    },
  ]
}

// 项目公约检测：任务区旧版载体目录或旧单文件可自动迁移到项目根 `.toolkit/charter/`
function detectConventions(cwd: string): UpgradeItem[] {
  const tasksDir = tasksDirFor(cwd)
  const legacyDir = join(tasksDir, "conventions")
  const legacyFile = join(tasksDir, "conventions.md")
  const hasLegacyDir = existsSync(join(legacyDir, "index.md"))
  const hasLegacyFile = existsSync(legacyFile)
  if (!hasLegacyDir && !hasLegacyFile) return []
  return [
    {
      id: "charter:legacy",
      surface: "charter",
      layers: ["project"],
      action: "把旧版任务区公约迁移到项目根 .toolkit/charter/，并清理旧入口壳",
      risk: "medium",
      files: [hasLegacyDir ? legacyDir : legacyFile],
      reason: "发现旧版任务区公约载体，迁移保留全部条目、历史与退休记录",
      status: "planned",
    },
  ]
}

// 备份收编检测：全局面与项目面分开成项，避免全局 .bak 被收编进当前项目备份目录
// layers 元数据按文件实际所属层生成，`--layers` 过滤不失真
function detectBackups(cwd: string, layers: readonly UpgradeLayer[]): UpgradeItem[] {
  const enabled = new Set(layers)
  const items: UpgradeItem[] = []
  if (enabled.has("global")) {
    const files = [...new Set([`${configFileForLayer("global", cwd)}.bak`, `${skillsStateFile()}.bak`])].filter((file) => existsSync(file))
    if (files.length > 0) {
      items.push({
        id: "backup:global",
        surface: "backup",
        layers: ["global"],
        action: `收编 ${files.length} 个全局 .bak 到全局备份目录`,
        risk: "low",
        files,
        reason: "存在旧版遗留的全局面 .bak 备份文件",
        status: "planned",
      })
    }
  }
  if (enabled.has("project") || enabled.has("local")) {
    const files = [
      `${configFileForLayer("project", cwd)}.bak`,
      `${configFileForLayer("local", cwd)}.bak`,
      `${projectStateFile(findProjectRoot(cwd))}.bak`,
    ]
    const existing = [...new Set(files)].filter((file) => existsSync(file))
    if (existing.length > 0) {
      items.push({
        id: "backup:legacy",
        surface: "backup",
        layers: ["project"],
        action: `收编 ${existing.length} 个历史 .bak 到统一备份目录`,
        risk: "low",
        files: existing,
        reason: "存在旧版遗留的 .bak 备份文件",
        status: "planned",
      })
    }
  }
  return items
}

// CI 文本检测：按行找 toolkit 旧命令，跳过注释与 echo 一类的非执行行
function ciHasLegacyCommand(text: string): boolean {
  const tokens = legacyCommandTokens()
  return text.split("\n").some((line) => {
    if (/^\s*#/.test(line) || /\becho\b/.test(line)) return false
    return tokens.some((token) => new RegExp(`\\btoolkit\\s+${token.from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(line))
  })
}

// CI 配置检测：只报告旧命令名，不自动改写
function detectCi(cwd: string): UpgradeItem[] {
  const files: string[] = []
  const workflowDir = join(cwd, ".github", "workflows")
  if (existsSync(workflowDir)) {
    for (const name of readdirSync(workflowDir)) {
      if (/\.ya?ml$/.test(name)) files.push(join(workflowDir, name))
    }
  }
  const gitlab = join(cwd, ".gitlab-ci.yml")
  if (existsSync(gitlab)) files.push(gitlab)
  const hits = files.filter((file) => ciHasLegacyCommand(readFileSync(file, "utf8")))
  if (hits.length === 0) return []
  return [
    {
      id: "project:ci",
      surface: "project-file",
      layers: ["project"],
      action: `CI 配置命中旧命令：${hits.map((file) => basename(file)).join("、")}`,
      risk: "high",
      files: hits,
      reason: "CI 文件不宜自动改写，需人工确认",
      status: "manual",
      manualHint: "按升级页的命令对照表手工替换，避免改坏流水线",
    },
  ]
}

// 汇总检测：按固定顺序返回，保证计划与 diff 稳定
// 用户主目录不作为项目根：project / local 面整体跳过，仅保留全局面迁移项
// 旧落点：落点统一到项目根之前，在子目录执行会留下任务区 / 运行态目录 / 本地配置
// 与项目根不一致时列出供人工合并；只提示，不自动搬移或删除
function detectLegacyLandings(cwd: string): UpgradeItem[] {
  // 与项目根同一形态再比对：短名 / 软链书写形态不同但指向同一目录时不能误报旧落点
  const origin = canonicalPath(resolve(cwd))
  const root = findProjectRoot(cwd)
  if (isHomeDirectory(origin) || normalizePathForCompare(origin) === normalizePathForCompare(canonicalPath(root))) return []
  const stray = [".tasks", ".toolkit", CONFIG_LOCAL_FILE].filter((name) => existsSync(join(origin, name)))
  if (stray.length === 0) return []
  return [
    {
      id: "project-file:legacy-landing",
      surface: "project-file",
      layers: ["project"],
      action: "子目录存在旧落点，需人工确认后合并或删除",
      risk: "medium",
      files: stray.map((name) => join(origin, name)),
      reason: `当前目录与项目根 ${root} 不一致，且存在 ${stray.join("、")}`,
      status: "manual",
      manualHint: `把 ${stray.join(" / ")} 并入项目根 ${root}，确认无残留后手工删除子目录副本`,
    },
  ]
}

// 嵌套仓库：项目根内一级子目录各自是仓库且项目根已有工具产物；只提示，不自动处理
function detectNestedRepos(cwd: string): UpgradeItem[] {
  const root = findProjectRoot(cwd)
  if (existsSync(join(root, ".gitmodules"))) return []
  // 任务区可外置或改名：按配置解析后再判是否存在工具产物，避免改名后整段漏检
  if (!existsSync(tasksDirFor(root)) && !existsSync(join(root, ".toolkit"))) return []
  const nested = findChildRepos(root)
  if (nested.length === 0) return []
  return [
    {
      id: "project-file:nested-repos",
      surface: "project-file",
      layers: ["project"],
      action: `嵌套仓库需确认纳管方式：${nested.map((repo) => basename(repo.dir)).join("、")}`,
      risk: "medium",
      files: nested.map((repo) => repo.dir),
      reason: "项目根内一级子目录各自是独立仓库，可能与当前仓库重复纳管同一批文件",
      status: "manual",
      manualHint: "确认用子模块声明（写入 .gitmodules）或把子目录加入忽略，再重跑 toolkit upgrade --check",
    },
  ]
}

export function detectUpgradeItems(
  cwd: string,
  layers: readonly UpgradeLayer[] = ALL_LAYERS,
  options: { pruneLegacy?: boolean; skipEvents?: boolean } = {},
): UpgradeItem[] {
  const enabled = new Set(layers)
  if (isHomeDirectory(cwd)) {
    enabled.delete("project")
    enabled.delete("local")
  }
  const items: UpgradeItem[] = []
  for (const layer of ALL_LAYERS) {
    if (enabled.has(layer)) items.push(...detectConfigLayer(layer, cwd, Boolean(options.pruneLegacy)))
  }
  if (enabled.has("project")) {
    items.push(
      ...detectPackage(cwd),
      ...detectTaskFieldLegacy(cwd),
      ...detectArchivePrecision(cwd),
      ...detectConventions(cwd),
      ...detectTaskDirLegacy(cwd),
      ...detectCi(cwd),
      ...detectLegacyLandings(cwd),
      ...detectNestedRepos(cwd),
    )
  }
  items.push(...detectSkills(cwd, [...enabled]))
  items.push(...detectBackups(cwd, [...enabled]))
  items.push(...detectDataItems(cwd, [...enabled], { skipEvents: options.skipEvents }))
  return items
}

// 需要迁移的自动项数：--check 的退出码只由它决定
export function countAutoResidue(items: UpgradeItem[]): number {
  return items.filter((item) => item.status === "planned").length
}

// 对外暴露全局配置路径，供备份与报告复用
export function globalConfigFile(): string {
  return join(getHomeDir(), ".toolkitrc.json")
}
