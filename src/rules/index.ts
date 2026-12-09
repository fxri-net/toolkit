// 规则清单与组合：从包内 templates/rules 读取，CLI 与文档站共用同一份模块真源
import { existsSync } from "node:fs"
import { join } from "node:path"
import { skillsPackageDir } from "../skills"
import { readTextFile } from "../read-text"
import { isContractVersion, type ContractVersion } from "../contract-version"
import { composeModules, isRuleAnchor, type RuleModule } from "./core"

export const RULESET_VERSION: ContractVersion = "1.0"

export interface RuleModuleMeta {
  id: string
  title: string
  summary: string
  file: string
}

export interface RulePage {
  page: string
  modules: string[]
}

// 预设：label 为交互与文档的显示名，summary 说明包含哪些模块、适合谁，modules 为模块清单
export interface RulePreset {
  label: string
  summary: string
  modules: string[]
}

export interface Ruleset {
  schemaVersion: ContractVersion
  modules: RuleModuleMeta[]
  presets: Record<string, RulePreset>
  pages: RulePage[]
}

export interface RuleDefinition extends RuleModule {
  title: string
  summary: string
  file: string
}

export interface RuleListModule extends RuleModuleMeta {
  anchor: string
  presets: string[]
}

export interface RuleList {
  modules: RuleListModule[]
  presets: Record<string, RulePreset>
  pages: RulePage[]
}

// 模块真源目录：随包分发，安装后无需 docs/ 即可组合
export function defaultRulesDir(): string {
  return join(skillsPackageDir(), "templates", "rules")
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

// 读取并校验清单：id 唯一、预设 / 页面只引用已知模块，避免运行期才暴露拼写错误
export function loadRuleset(dir = defaultRulesDir()): Ruleset {
  const file = join(dir, "ruleset.json")
  if (!existsSync(file)) throw new Error(`规则清单不存在：${file}`)
  const parsed = JSON.parse(readTextFile(file)) as unknown
  // 兼容旧写法：早期清单用整数 schema；新写法统一 schemaVersion 两位字符串
  const legacy = isRecord(parsed) && parsed.schema === 1
  if (!isRecord(parsed) || (!isContractVersion(parsed.schemaVersion, RULESET_VERSION) && !legacy)) {
    throw new Error(`规则清单格式不合法（schemaVersion 须为 ${RULESET_VERSION}）：${file}`)
  }
  if (!Array.isArray(parsed.modules) || !isRecord(parsed.presets) || !Array.isArray(parsed.pages)) {
    throw new Error(`规则清单缺少 modules / presets / pages：${file}`)
  }
  // 条目级问题全部收集后一次抛出：编辑器逐个修正时无需每次重跑才知道下一处
  const problems: string[] = []
  const modules: RuleModuleMeta[] = []
  const ids = new Set<string>()
  for (const [index, item] of (parsed.modules as unknown[]).entries()) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      typeof item.title !== "string" ||
      typeof item.summary !== "string" ||
      typeof item.file !== "string"
    ) {
      problems.push(`规则清单存在不合法的模块条目（第 ${index + 1} 条）`)
      continue
    }
    if (ids.has(item.id)) {
      problems.push(`规则清单存在重复模块 id「${item.id}」`)
      continue
    }
    ids.add(item.id)
    modules.push({ id: item.id, title: item.title, summary: item.summary, file: item.file })
  }
  const presets: Record<string, RulePreset> = {}
  for (const [name, value] of Object.entries(parsed.presets)) {
    if (
      !isRecord(value) ||
      typeof value.label !== "string" ||
      typeof value.summary !== "string" ||
      !Array.isArray(value.modules) ||
      value.modules.some((item) => typeof item !== "string")
    ) {
      problems.push(`规则预设「${name}」须为 label / summary / modules 对象`)
      continue
    }
    const unknown = (value.modules as string[]).filter((id) => !ids.has(id))
    if (unknown.length > 0) {
      problems.push(`规则预设「${name}」引用了未知模块「${unknown.join("、")}」`)
      continue
    }
    presets[name] = { label: value.label, summary: value.summary, modules: value.modules as string[] }
  }
  const pages: RulePage[] = []
  for (const [index, item] of (parsed.pages as unknown[]).entries()) {
    if (!isRecord(item) || typeof item.page !== "string" || !Array.isArray(item.modules)) {
      problems.push(`规则清单存在不合法的页面映射（第 ${index + 1} 条）`)
      continue
    }
    const unknown = (item.modules as unknown[]).filter((id) => typeof id !== "string" || !ids.has(id))
    if (unknown.length > 0) {
      problems.push(`规则页面「${item.page}」引用了未知模块「${unknown.map((id) => String(id)).join("、")}」`)
      continue
    }
    pages.push({ page: item.page, modules: item.modules as string[] })
  }
  if (problems.length > 0) {
    throw new Error(`规则清单校验未通过：\n${problems.map((item) => `- ${item}`).join("\n")}：${file}`)
  }
  return { schemaVersion: RULESET_VERSION, modules, presets, pages }
}

// 读取模块正文：首行为锚点，其余为可组合正文
export function loadRuleModules(dir = defaultRulesDir()): RuleDefinition[] {
  return loadRuleset(dir).modules.map((meta) => {
    const file = join(dir, meta.file)
    if (!existsSync(file)) throw new Error(`规则模块文件不存在：${file}`)
    const lines = readTextFile(file).replace(/\r\n/g, "\n").split("\n")
    const anchor = (lines[0] ?? "").trim().replace(/^> 规则更新时间\s+/, "")
    if (!isRuleAnchor(anchor)) throw new Error(`规则模块「${meta.id}」首行缺少更新时间锚点：${file}`)
    const body = lines.slice(1).join("\n").trim()
    if (!body) throw new Error(`规则模块「${meta.id}」正文为空：${file}`)
    return { ...meta, anchor, body }
  })
}

// 模块正文的二级标题：旧规则识别按正文标题比对，不能用显示标题 title（两者可能不同）
export function moduleHeadings(dir = defaultRulesDir()): string[] {
  return loadRuleModules(dir)
    .map((mod) => /^## (.+)$/m.exec(mod.body)?.[1]?.trim())
    .filter((heading): heading is string => Boolean(heading))
}

// 组合指定模块：ids 顺序即输出顺序
export function composeRules(ids: string[], options: { dir?: string; anchor?: boolean } = {}): string {
  return composeModules(loadRuleModules(options.dir), ids, { anchor: options.anchor })
}

// 列出模块、预设、页面与当前锚点，供 CLI list / JSON 输出
export function listRules(dir = defaultRulesDir()): RuleList {
  const ruleset = loadRuleset(dir)
  const definitions = loadRuleModules(dir)
  return {
    presets: ruleset.presets,
    pages: ruleset.pages,
    modules: definitions.map((mod) => ({
      id: mod.id,
      title: mod.title,
      summary: mod.summary,
      file: mod.file,
      anchor: mod.anchor,
      presets: Object.entries(ruleset.presets)
        .filter(([, preset]) => preset.modules.includes(mod.id))
        .map(([name]) => name),
    })),
  }
}
