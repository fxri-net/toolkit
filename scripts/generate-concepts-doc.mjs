#!/usr/bin/env node
// 生成概念清单页的详情区：concepts/catalog.json 是唯一真源，页面只保留手写外壳
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const root = process.cwd()
const catalogFile = join(root, "concepts", "catalog.json")
const pageFile = join(root, "docs", "concepts.md")
const START = "<!-- concepts:generated:start -->"
const END = "<!-- concepts:generated:end -->"

// 分类标题与顺序：与 catalog 的分类序、概念页分组一致
const CATEGORY_ORDER = ["engineering", "delivery", "safety", "collaboration", "distribution", "platform"]
const CATEGORY_TITLES = {
  engineering: "工程与构建",
  delivery: "交付与发布",
  safety: "安全与边界",
  collaboration: "协作与任务",
  distribution: "分发与配置",
  platform: "平台与契约",
}
const ADOPTION_LABELS = { generic: "照步骤即可", tooling: "需配套工具" }
const EFFORT_LABELS = { low: "小", medium: "中", high: "大" }
const RISK_LABELS = { low: "低", medium: "中", high: "高" }

const catalog = JSON.parse(readFileSync(catalogFile, "utf8"))
const concepts = catalog.concepts || []
const nameById = new Map(concepts.map((concept) => [concept.id, concept.name]))

// 转义 HTML 与表格分隔符：概念正文里出现尖括号或竖线时不破坏页面
function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function escapeCell(text) {
  return escapeHtml(text).replace(/\|/g, "\\|")
}

function joinList(items, separator = "；") {
  return (items || []).filter(Boolean).join(separator)
}

// 单个概念：details 折叠块，summary 一行，正文按固定字段顺序展开
function detailBlock(concept) {
  const lines = []
  const adoption = ADOPTION_LABELS[concept.adoptionLevel] || concept.adoptionLevel
  lines.push(`<details class="fx-concept" id="concept-${concept.id}">`)
  lines.push(`<summary><strong>${escapeHtml(concept.name)}</strong>（<code>${concept.id}</code>）· 采纳：${adoption}</summary>`)
  lines.push("")
  lines.push(`**解决什么问题**：${escapeHtml(concept.problem)}`)
  lines.push("")

  if (concept.signals?.length) {
    lines.push(`**什么时候适用**：${joinList(concept.signals)}`)
    lines.push("")
  }

  const prerequisites = concept.adoption?.prerequisites || []
  if (prerequisites.length) {
    lines.push(`**前置条件**：${joinList(prerequisites)}`)
    lines.push("")
  }

  const steps = concept.adoption?.steps || []
  if (steps.length) {
    lines.push("**怎么落地**：")
    lines.push("")
    steps.forEach((step, index) => lines.push(`${index + 1}. **${step.title}**：${step.detail}`))
    lines.push("")
  }

  const variants = concept.variants || []
  if (variants.length) {
    lines.push("**变体**：")
    lines.push("")
    variants.forEach((variant) => lines.push(`- **${variant.name}**：${variant.summary}`))
    lines.push("")
  }

  const cost = concept.cost || {}
  const effort = EFFORT_LABELS[cost.effort] || cost.effort || "未注明"
  const risk = RISK_LABELS[cost.risk] || cost.risk || "未注明"
  lines.push(`**代价**：${effort}工作量 / ${risk}风险 / ${cost.reversible === false ? "不可逆" : "可逆"}`)
  lines.push("")

  const related = (concept.related || []).map((id) => `${nameById.get(id) || id}（${id}）`)
  if (related.length) {
    lines.push(`**相关概念**：${related.join("、")}`)
    lines.push("")
  }

  if (concept.triggers?.length) {
    lines.push(`**常见说法**：${joinList(concept.triggers, "、")}`)
    lines.push("")
  }

  if (concept.examples?.length) {
    lines.push(`**示例**：${joinList(concept.examples)}`)
    lines.push("")
  }

  lines.push("</details>")
  return lines.join("\n")
}

// 分类分节：分类序来自 CATEGORY_ORDER，组内保持 catalog 顺序（名称拼音序）
const sections = []
for (const category of CATEGORY_ORDER) {
  const items = concepts.filter((concept) => concept.category === category)
  if (items.length === 0) continue
  sections.push(`## ${CATEGORY_TITLES[category] || category}`)
  sections.push("")
  sections.push("| 概念 | 一句话 | 采纳 |")
  sections.push("| --- | --- | --- |")
  for (const item of items) {
    const adoption = ADOPTION_LABELS[item.adoptionLevel] || item.adoptionLevel
    sections.push(`| ${escapeCell(item.name)} | ${escapeCell(item.summary)} | ${adoption} |`)
  }
  sections.push("")
  sections.push("每个概念点开后可见前置条件、采纳步骤、变体、代价与相关概念。")
  sections.push("")
  sections.push(items.map(detailBlock).join("\n\n"))
  sections.push("")
}

// 概念包：由 catalog.bundles 生成，避免与概念名改动手工不同步
const bundles = catalog.bundles || []
if (bundles.length > 0) {
  sections.push("## 概念包")
  sections.push("")
  sections.push("概念包把一组相关概念按场景组合，适合成组引入：")
  sections.push("")
  sections.push("| 概念包 | 一句话 | 包含 |")
  sections.push("| --- | --- | --- |")
  for (const bundle of bundles) {
    const names = (bundle.concepts || []).map((id) => nameById.get(id) || id).join("、")
    sections.push(`| ${escapeCell(bundle.name)} | ${escapeCell(bundle.summary)} | ${escapeCell(names)} |`)
  }
  sections.push("")
}

const generated = sections.join("\n").trimEnd()
const page = readFileSync(pageFile, "utf8").replace(/\r\n/g, "\n")
const start = page.indexOf(START)
const end = page.indexOf(END)
if (start < 0 || end < start) throw new Error(`docs/concepts.md 缺少生成区标记：${START} / ${END}`)

const next = `${page.slice(0, start + START.length)}\n${generated}\n${page.slice(end)}`
if (process.argv.includes("--check")) {
  if (next !== page) {
    console.error("⚠️ 概念清单页未同步：运行 pnpm sync:concepts-doc")
    process.exit(1)
  }
  console.log("概念清单页已同步")
} else {
  // 先写临时文件再改名：与 docs:dev 并行时不读到半截内容
  const tmp = `${pageFile}.tmp`
  writeFileSync(tmp, next, "utf8")
  renameSync(tmp, pageFile)
  console.log(`已生成：${pageFile}`)
}
