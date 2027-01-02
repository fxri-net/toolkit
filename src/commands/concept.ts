// 概念目录：给 AI 读取的概念清单与采纳步骤；本仓参考实现另存 reference.json，不混入概念本体
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Command } from "commander"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import { isContractVersion, type ContractVersion } from "../contract-version"
import { line, style } from "../term-style"
import { listConceptActions, runConceptTool } from "../concept/tools"
import { printJson } from "./shared"

// 概念分类与落地形态：与 schemas/concept-catalog.schema.json 的枚举一致
export const CONCEPT_CATEGORIES = ["engineering", "delivery", "safety", "collaboration", "distribution", "platform"] as const
export const CONCEPT_ADOPTION = ["generic", "tooling"] as const

export const CONCEPT_CATALOG_VERSION: ContractVersion = "1.2"
export const CONCEPT_REFERENCE_VERSION: ContractVersion = "1.1"

export type ConceptCategory = (typeof CONCEPT_CATEGORIES)[number]
export type ConceptAdoption = (typeof CONCEPT_ADOPTION)[number]

// 落地形态的人读文案：机器键只进 JSON
const ADOPTION_LABELS: Record<ConceptAdoption, string> = { generic: "通用", tooling: "需工具" }

export interface ConceptVariant {
  id: string
  name: string
  summary: string
}

export interface Concept {
  id: string
  name: string
  aliases: string[]
  category: ConceptCategory
  summary: string
  problem: string
  value: string[]
  adoptionLevel: ConceptAdoption
  // 用户口语触发词：供主动匹配，缺省表示未声明
  triggers?: string[]
  signals: string[]
  variants: ConceptVariant[]
  related: string[]
  adoption: { prerequisites: string[]; steps: { title: string; detail: string }[]; files: string[] }
  cost: { effort: "low" | "medium" | "high"; risk: "low" | "medium" | "high"; reversible: boolean }
  examples: string[]
}

export interface ConceptBundle {
  id: string
  name: string
  summary: string
  concepts: string[]
}

export interface ConceptCatalog {
  schemaVersion: ContractVersion
  concepts: Concept[]
  bundles: ConceptBundle[]
}

// 本仓参考实现：按概念 id 登记命令 / 技能 / 模板 / 检查
export interface ConceptReferenceEntry {
  commands: string[]
  skills: string[]
  templates: string[]
  checks: string[]
}

export interface ConceptReferenceCatalog {
  schemaVersion: ContractVersion
  note: string
  references: Record<string, ConceptReferenceEntry>
}

// 从模块位置向上找包根：源码在 src/commands，产物在 dist，安装后都能定位 concepts/
function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  while (dir !== dirname(dir)) {
    const pkg = join(dir, "package.json")
    if (existsSync(pkg)) {
      try {
        if ((JSON.parse(readFileSync(pkg, "utf8")) as { name?: string }).name === "@fxri/toolkit") return dir
      } catch {
        // 非法 package.json 继续向上找
      }
    }
    dir = dirname(dir)
  }
  throw new Error("未找到 @fxri/toolkit 包根，无法读取概念目录")
}

let cached: ConceptCatalog | null = null
let cachedReferences: ConceptReferenceCatalog | null = null

// 读取概念目录：只读一次，供 list / show 共用
export function readConceptCatalog(): ConceptCatalog {
  if (cached) return cached
  const file = join(packageRoot(), "concepts", "catalog.json")
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"))
  } catch (error) {
    throw new Error(`概念目录不可读：${file}（${(error as Error).message}）`, { cause: error })
  }
  const catalog = parsed as ConceptCatalog
  if (!Array.isArray(catalog.concepts) || !Array.isArray(catalog.bundles)) {
    throw new Error(`概念目录结构异常：${file}`)
  }
  if (!isContractVersion(catalog.schemaVersion, CONCEPT_CATALOG_VERSION)) {
    throw new Error(`概念目录契约版本应为 ${CONCEPT_CATALOG_VERSION}（实际：${String(catalog.schemaVersion)}）：${file}`)
  }
  cached = catalog
  return catalog
}

// 读取本仓参考实现：与概念本体分开存放，缺失时按空处理
export function readConceptReferences(): ConceptReferenceCatalog {
  if (cachedReferences) return cachedReferences
  const file = join(packageRoot(), "concepts", "reference.json")
  if (!existsSync(file)) {
    cachedReferences = { schemaVersion: CONCEPT_REFERENCE_VERSION, note: "", references: {} }
    return cachedReferences
  }
  const parsed = JSON.parse(readFileSync(file, "utf8")) as ConceptReferenceCatalog
  if (!isContractVersion(parsed.schemaVersion, CONCEPT_REFERENCE_VERSION)) {
    throw new Error(`参考实现契约版本应为 ${CONCEPT_REFERENCE_VERSION}（实际：${String(parsed.schemaVersion)}）：${file}`)
  }
  cachedReferences = parsed
  return cachedReferences
}

interface ListOptions {
  category?: string
  adoption?: string
  match?: string
  format?: string
}

function parseCategory(value: string | undefined): ConceptCategory | undefined | false {
  if (value === undefined) return undefined
  if ((CONCEPT_CATEGORIES as readonly string[]).includes(value)) return value as ConceptCategory
  console.error(`⚠️ --category 只接受 ${CONCEPT_CATEGORIES.join(" / ")}（实际：${value}）`)
  process.exitCode = 1
  return false
}

function parseAdoption(value: string | undefined): ConceptAdoption | undefined | false {
  if (value === undefined) return undefined
  if ((CONCEPT_ADOPTION as readonly string[]).includes(value)) return value as ConceptAdoption
  console.error(`⚠️ --adoption 只接受 ${CONCEPT_ADOPTION.join(" / ")}（实际：${value}）`)
  process.exitCode = 1
  return false
}

// 字面匹配归一：去空白与标点、统一小写；查询词按空白切分后要求全部命中
function normalizeMatchText(value: string): string {
  return value.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "")
}

export interface ConceptRouteHit {
  field: "name" | "trigger" | "alias" | "signal" | "summary"
  term: string
  length: number
}

export interface ConceptRouteMatch {
  id: string
  name: string
  score: number
  hits: ConceptRouteHit[]
}

// 路由字段权重：名称 > 触发词 > 别名 > 信号 > 摘要
const ROUTE_WEIGHTS: Record<ConceptRouteHit["field"], number> = { name: 5, trigger: 4, alias: 3, signal: 2, summary: 1 }
const ROUTE_MIN_LENGTH = 2
const ROUTE_MIN_SCORE = 20
const ROUTE_MAX_HITS = 3

// 最长公共子串长度：中文口语与触发词常只共享片段，整词包含无法命中
function longestCommonLength(a: string, b: string): number {
  if (!a || !b) return 0
  let best = 0
  let prev = new Array<number>(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    const row = new Array<number>(b.length + 1).fill(0)
    for (let j = 1; j <= b.length; j++) {
      if (a[i - 1] === b[j - 1]) {
        const next = (prev[j - 1] ?? 0) + 1
        row[j] = next
        if (next > best) best = next
      }
    }
    prev = row
  }
  return best
}

/** 按用户原话路由到候选概念：名称 / 触发词 / 别名 / 信号 / 摘要取最长公共片段打分 */
export function routeConcepts(catalog: ConceptCatalog, query: string, limit = 3): ConceptRouteMatch[] {
  const text = normalizeMatchText(query)
  if (!text) return []
  const matches: ConceptRouteMatch[] = []
  for (const concept of catalog.concepts) {
    const fields: Array<{ field: ConceptRouteHit["field"]; term: string }> = [
      { field: "name", term: concept.name },
      ...(concept.triggers ?? []).map((term) => ({ field: "trigger" as const, term })),
      ...concept.aliases.map((term) => ({ field: "alias" as const, term })),
      ...concept.signals.map((term) => ({ field: "signal" as const, term })),
      { field: "summary", term: concept.summary },
    ]
    const hits: ConceptRouteHit[] = []
    let score = 0
    for (const { field, term } of fields) {
      const length = longestCommonLength(text, normalizeMatchText(term))
      if (length < ROUTE_MIN_LENGTH) continue
      score += length * length * ROUTE_WEIGHTS[field]
      hits.push({ field, term, length })
    }
    if (score < ROUTE_MIN_SCORE) continue
    hits.sort((a, b) => b.length * ROUTE_WEIGHTS[b.field] - a.length * ROUTE_WEIGHTS[a.field])
    matches.push({ id: concept.id, name: concept.name, score, hits: hits.slice(0, ROUTE_MAX_HITS) })
  }
  return matches.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id)).slice(0, limit)
}

function filterConcepts(catalog: ConceptCatalog, category?: ConceptCategory, adoption?: ConceptAdoption, match?: string): Concept[] {
  const tokens = (match ?? "")
    .split(/\s+/)
    .map((token) => normalizeMatchText(token))
    .filter((token) => token.length > 0)
  return catalog.concepts.filter((item) => {
    if (category && item.category !== category) return false
    if (adoption && item.adoptionLevel !== adoption) return false
    if (tokens.length === 0) return true
    // 触发词、别名、名称与摘要一并参与匹配，便于按口语说法找概念
    const haystack = normalizeMatchText(
      [item.id, item.name, ...item.aliases, ...(item.triggers ?? []), item.summary, ...item.signals].join(" "),
    )
    return tokens.every((token) => haystack.includes(token))
  })
}

// 名称 / 别名查找：id 精确优先，其次名称与别名；英文 id 大小写不敏感
function findConcept(concepts: Concept[], query: string): Concept | undefined {
  const text = query.trim()
  const lower = text.toLowerCase()
  return (
    concepts.find((item) => item.id === text) ??
    concepts.find((item) => item.id.toLowerCase() === lower) ??
    concepts.find((item) => item.name === text) ??
    concepts.find((item) => item.aliases.includes(text))
  )
}

// 未命中时给相近名称，便于按中文名重试
function suggestConcepts(concepts: Concept[], query: string): Concept[] {
  const key = normalizeMatchText(query)
  if (!key) return []
  return concepts
    .filter((item) => normalizeMatchText([item.name, item.id, ...item.aliases].join(" ")).includes(key))
    .slice(0, 5)
}

function printConceptList(concepts: Concept[], category?: ConceptCategory, adoption?: ConceptAdoption, match?: string): void {
  const scope = [
    category ? `分类 ${category}` : "",
    adoption ? `落地形态 ${ADOPTION_LABELS[adoption]}` : "",
    match ? `匹配「${match}」` : "",
  ]
    .filter(Boolean)
    .join("，")
  console.log(`概念目录${scope ? `（${scope}）` : ""}，共 ${concepts.length} 项：`)
  for (const item of concepts) {
    console.log(`  ${style.accent(item.name)}（${item.id}）  [${ADOPTION_LABELS[item.adoptionLevel]}]  ${item.summary}`)
  }
  console.log(line.hint("查看采纳步骤：toolkit concept show <名称|id>；按口语找概念：toolkit concept list --match <词>；JSON：--format json"))
}

function printConcept(concept: Concept, reference: ConceptReferenceEntry | null): void {
  console.log(`${concept.name}（${concept.id}）`)
  console.log(`  分类：${concept.category}　落地形态：${ADOPTION_LABELS[concept.adoptionLevel]}`)
  console.log(`  一句话：${concept.summary}`)
  if (concept.triggers && concept.triggers.length > 0) console.log(`  触发词：${concept.triggers.join("、")}`)
  console.log(`  解决：${concept.problem}`)
  if (concept.adoption.prerequisites.length > 0) {
    console.log("  前置条件：")
    for (const [index, item] of concept.adoption.prerequisites.entries()) {
      console.log(`    ${index + 1}. ${item}`)
    }
  }
  if (concept.variants.length > 0) {
    console.log("  变体：")
    for (const item of concept.variants) {
      console.log(`    - ${item.name}（${item.id}）：${item.summary}`)
    }
  }
  console.log("  采纳步骤：")
  for (const [index, step] of concept.adoption.steps.entries()) {
    console.log(`    ${index + 1}. ${step.title}：${step.detail}`)
  }
  console.log(`  成本：${concept.cost.effort}　风险：${concept.cost.risk}　可逆：${concept.cost.reversible ? "是" : "否"}`)
  const actions = listConceptActions(concept.id)
  if (!reference && !actions) return
  // 配套实现单独成段：与概念本体区分；高风险概念明确要求执行前加载技能
  const loadHint = concept.cost.risk === "high" ? "高风险，执行前必须加载技能" : "执行前加载技能"
  console.log(line.hint(`  配套实现（${loadHint}）：`))
  if (reference) {
    if (reference.commands.length > 0) console.log(line.hint(`    命令：${reference.commands.join("、")}`))
    if (reference.skills.length > 0) console.log(line.hint(`    技能：${reference.skills.join("、")}`))
    if (reference.templates.length > 0) console.log(line.hint(`    模板：${reference.templates.join("、")}`))
  }
  if (actions) {
    for (const action of actions.actions) {
      console.log(line.hint(`    配套工具：toolkit concept run ${concept.id} ${action.name}（${action.description}）`))
    }
  }
  if (reference && reference.checks.length > 0) {
    console.log(line.hint(`    工具集仓库自检（不随包，用户项目不可用）：${reference.checks.join("、")}`))
  }
}

// 按扩展名计数摘要：数量降序、同数按扩展名排序，保证输出稳定
function formatFileCounts(counts: Record<string, number>): string {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([ext, count]) => `${ext} ${count}`)
    .join("、")
}

export function registerConceptCommands(program: Command): void {
  const conceptCmd = program.command("concept").description("概念目录：查看可引入的工程概念与采纳步骤（默认列出）")

  const addCommon = (cmd: Command): Command =>
    cmd
      .option("--category <category>", `按分类过滤：${CONCEPT_CATEGORIES.join(" / ")}`)
      .option("--adoption <level>", `按落地形态过滤：${CONCEPT_ADOPTION.join(" / ")}`)
      .option("--match <text>", "按触发词 / 别名 / 名称 / 摘要匹配")
      .option("--format <format>", "输出格式（json，输出到 stdout）")

  const list = (options: ListOptions): void => {
    const category = parseCategory(options.category)
    const adoption = parseAdoption(options.adoption)
    if (category === false || adoption === false || !assertJsonFormat(options.format)) return
    const catalog = readConceptCatalog()
    const concepts = filterConcepts(catalog, category, adoption, options.match)
    if (options.format === "json") {
      printJson(
        jsonEnvelope({
          command: "concept list",
          data: { category: category ?? null, adoption: adoption ?? null, match: options.match ?? null, concepts },
        }),
      )
      return
    }
    printConceptList(concepts, category, adoption, options.match)
  }

  addCommon(conceptCmd).action(list)
  addCommon(conceptCmd.command("list").description("列出概念目录")).action(list)

  conceptCmd
    .command("show <name>")
    .description("按名称或 id 查看单个概念的采纳步骤")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((name: string, options: { format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      const catalog = readConceptCatalog()
      const concept = findConcept(catalog.concepts, name)
      if (!concept) {
        const suggestions = suggestConcepts(catalog.concepts, name)
        const hint =
          suggestions.length > 0
            ? `；相近：${suggestions.map((item) => `${item.name}（${item.id}）`).join("、")}`
            : "；可用：toolkit concept list"
        console.error(`⚠️ 未找到概念「${name.trim()}」${hint}`)
        process.exitCode = 1
        return
      }
      const reference = readConceptReferences().references[concept.id] ?? null
      if (options.format === "json") {
        printJson(jsonEnvelope({ command: "concept show", data: { concept, reference } }))
        return
      }
      printConcept(concept, reference)
    })

  conceptCmd
    .command("route <text>")
    .description("按用户原话路由到候选概念（名称 / 触发词 / 别名 / 信号 / 摘要取最长公共片段）")
    .option("--limit <n>", "返回候选数（默认 3）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((text: string, options: { limit?: string; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      const limit = options.limit === undefined ? 3 : Number(options.limit)
      if (!Number.isInteger(limit) || limit <= 0) {
        console.error(`⚠️ --limit 只接受正整数（实际：${options.limit}）`)
        process.exitCode = 1
        return
      }
      const matches = routeConcepts(readConceptCatalog(), text, limit)
      if (options.format === "json") {
        printJson(jsonEnvelope({ command: "concept route", data: { query: text, matches } }))
        return
      }
      if (matches.length === 0) {
        console.log(line.hint(`未匹配到概念：${text}；可运行 toolkit concept list 按分类浏览`))
        return
      }
      console.log(`路由「${text}」，候选 ${matches.length} 个：`)
      for (const match of matches) {
        console.log(`  ${style.accent(match.name)}（${match.id}） 分数 ${match.score}`)
        const hits = match.hits.map((hit) => `${hit.term}（${hit.field}，${hit.length} 字）`).join("；")
        console.log(line.hint(`    命中：${hits}`))
      }
      console.log(line.hint("查看采纳步骤：toolkit concept show <id>；JSON：--format json"))
    })

  conceptCmd
    .command("run <id> [action]")
    .description("运行概念配套工具：只读动作直接执行，写动作默认预览并需 --write")
    .option("--range <range>", "检查范围，默认 origin/main..HEAD")
    .option("--write", "执行写动作（默认只预览）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((id: string, action: string | undefined, options: { range?: string; write?: boolean; format?: string }) => {
      if (!assertJsonFormat(options.format)) return
      const listing = listConceptActions(id)
      if (!listing) {
        console.error(`⚠️ 未知概念工具「${id}」；可用：toolkit concept list`)
        process.exitCode = 1
        return
      }
      if (!action) {
        if (options.format === "json") {
          printJson(jsonEnvelope({ command: "concept run", data: { id, description: listing.description, actions: listing.actions } }))
          return
        }
        console.log(`概念工具 ${id}：${listing.description}`)
        for (const item of listing.actions) {
          console.log(`  ${item.name}  只读：${item.readOnly ? "是" : "否"}  ${item.description}`)
        }
        console.log(line.hint("运行：toolkit concept run <id> <action>"))
        return
      }
      try {
        const result = runConceptTool(id, action, { cwd: process.cwd(), range: options.range, write: options.write })
        if (options.format === "json") {
          printJson(
            jsonEnvelope({
              command: "concept run",
              data: result,
              issues: result.issues.map((issue) => ({ level: "error" as const, scope: "concept run", message: `${issue.commit} ${issue.path}：${issue.message}` })),
              exitCode: result.issues.length > 0 ? 1 : 0,
            }),
          )
          if (result.issues.length > 0) process.exitCode = 1
          return
        }
        if (result.preflight) {
          console.log(`概念工具 ${id} / ${action}：${result.preflight.message}`)
          if (result.preflight.activeTaskFiles.length > 0) {
            console.log(`active 任务档（${result.preflight.activeTaskFiles.length}）：${result.preflight.activeTaskFiles.join("、")}`)
          }
          if (result.preflight.otherChanges.length > 0) {
            console.log(`其他未提交改动（${result.preflight.otherChanges.length}）：${result.preflight.otherChanges.join("、")}`)
          }
          for (const command of result.preflight.commands) console.log(line.hint(`  ${command}`))
          for (const issue of result.issues) console.error(`✖ ${issue.path}：${issue.message}`)
          if (result.issues.length > 0) {
            console.error(`发现 ${result.issues.length} 处阻塞`)
            process.exitCode = 1
          } else {
            console.log("✔ 预检通过")
          }
          return
        }
        console.log(`概念工具 ${id} / ${action}；范围 ${result.range}；提交 ${result.commits}；文件 ${result.files}`)
        if (result.summary && result.summary.length > 0) {
          for (const text of result.summary) console.log(text)
        } else {
          console.log(`已检查：${formatFileCounts(result.checked) || "无"}`)
          if (Object.keys(result.skipped).length > 0) console.log(`已跳过：${formatFileCounts(result.skipped)}`)
          console.log(line.hint("只做语法层检查，不替代类型检查、lint 与测试；跳过项请用项目自己的检查命令"))
        }
        for (const issue of result.issues) console.error(`✖ ${issue.commit} ${issue.path}：${issue.message}`)
        if (result.issues.length > 0) {
          console.error(`发现 ${result.issues.length} 处问题`)
          process.exitCode = 1
        } else {
          console.log("✔ 未发现问题")
        }
      } catch (error) {
        console.error(`⚠️ ${(error as Error).message}`)
        process.exitCode = 1
      }
    })
}
