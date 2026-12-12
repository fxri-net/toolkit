#!/usr/bin/env node
// 触发语料评测：校验每条用户原话至少与一个触发词有词面交集，并输出覆盖率
// 只读、只报不改：真实被动命中率需要活的 agent 会话，本脚本不伪造
// 跨技能相似度只作护栏告警，不承担命中率判定
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const skillsDir = join(root, "skills")
const corpusFile = join(root, "scripts", "trigger-cases.json")

const TRIGGER_MIN = 6
const TRIGGER_MAX = 10
const TRIGGER_IN_DESCRIPTION = 2
const UTTERANCE_MIN = 6
const UTTERANCE_MAX = 8
// 描述相似度只作护栏：超过该值提示复核两条描述是否在争同一批任务
const SIMILARITY_WARN = 0.55

const corpus = JSON.parse(readFileSync(corpusFile, "utf8"))
const cases = new Map(corpus.cases.map((item) => [item.skill, item]))
const skillNames = readdirSync(skillsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => existsSync(join(skillsDir, name, "SKILL.md")))

const errors = []
const lines = []
const descriptions = new Map()

for (const skill of skillNames) {
  const text = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8")
  const description = /^description:\s*(.*)$/m.exec(text)?.[1] ?? ""
  descriptions.set(skill, description)
  const raw = /^\s*triggers:\s*\[([^\]]*)\]\s*$/m.exec(text)?.[1] ?? ""
  const triggers = raw
    .split(",")
    .map((term) => term.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean)
  const item = cases.get(skill)
  if (!item) {
    errors.push(`${skill}：未登记触发语料`)
    continue
  }
  if (triggers.length < TRIGGER_MIN || triggers.length > TRIGGER_MAX) {
    errors.push(`${skill}：metadata.triggers 须 ${TRIGGER_MIN}–${TRIGGER_MAX} 个，当前 ${triggers.length} 个`)
  }
  const coveredInDescription = triggers.filter((term) => description.includes(term)).length
  if (coveredInDescription < TRIGGER_IN_DESCRIPTION) {
    errors.push(`${skill}：description 只覆盖 ${coveredInDescription} 个触发词，至少 ${TRIGGER_IN_DESCRIPTION} 个`)
  }
  const utterances = item.utterances ?? []
  if (utterances.length < UTTERANCE_MIN || utterances.length > UTTERANCE_MAX) {
    errors.push(`${skill}：语料须 ${UTTERANCE_MIN}–${UTTERANCE_MAX} 条用户原话，当前 ${utterances.length} 条`)
  }
  let matched = 0
  for (const utterance of utterances) {
    const hit = triggers.find((term) => utterance.includes(term))
    if (hit) {
      matched += 1
      continue
    }
    errors.push(`${skill}：「${utterance}」未命中任何触发词（${triggers.join(" / ")}）`)
  }
  lines.push(`${skill}：${matched}/${utterances.length}`)
}

for (const skill of cases.keys()) {
  if (!skillNames.includes(skill)) errors.push(`${skill}：语料存在但技能不存在`)
}

// 相似度护栏：描述去掉固定标记后按字符二元组比较，只提示不判失败
function bigrams(text) {
  const plain = text.replace(/用于：|不用于：/g, "")
  const out = new Set()
  for (let i = 0; i < plain.length - 1; i += 1) out.add(plain.slice(i, i + 2))
  return out
}
const pairs = []
for (let i = 0; i < skillNames.length; i += 1) {
  for (let j = i + 1; j < skillNames.length; j += 1) {
    const a = bigrams(descriptions.get(skillNames[i]) ?? "")
    const b = bigrams(descriptions.get(skillNames[j]) ?? "")
    if (a.size === 0 || b.size === 0) continue
    let shared = 0
    for (const item of a) if (b.has(item)) shared += 1
    pairs.push({ a: skillNames[i], b: skillNames[j], score: shared / (a.size + b.size - shared) })
  }
}
pairs.sort((left, right) => right.score - left.score)

if (errors.length > 0) {
  console.error(`触发语料评测：${errors.length} 项未通过`)
  for (const error of errors) console.error(`✖ ${error}`)
  process.exit(1)
}
console.log(`触发语料评测：${skillNames.length}/${skillNames.length} 技能通过，语料 ${corpus.cases.reduce((sum, item) => sum + (item.utterances?.length ?? 0), 0)} 条`)
for (const line of lines) console.log(`- ${line}`)
const top = pairs[0]
if (top) {
  const level = top.score > SIMILARITY_WARN ? "⚠️ 超过护栏" : "护栏内"
  console.log(`相似度护栏：最高 ${top.a} ↔ ${top.b} = ${top.score.toFixed(2)}（${level}，只提示不判失败）`)
}
