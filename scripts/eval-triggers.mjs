#!/usr/bin/env node
// 触发语料评测：逐个技能独立校验，不跨技能比较
// 校验项：描述自足（不引用其它技能 / 不依赖全局索引 / 写了边界）、每条正例至少命中一个触发词、每条负例不得命中触发词
// 只读、只报不改：真实被动命中率需要活的 agent 会话，本脚本不伪造
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const skillsDir = join(root, "skills")
const corpusFile = join(root, "scripts", "trigger-cases.json")

const TRIGGER_MIN = 6
const TRIGGER_MAX = 10
const UTTERANCE_MIN = 6
const UTTERANCE_MAX = 8
const NEGATIVE_COUNT = 2
// 自足性判据与技能检查保持一致：技能独立激活，描述只写自己的判据
const CROSS_SKILL_PATTERN = /\bfxri-[a-z0-9-]+\b/
const GLOBAL_INDEX_PHRASES = ["兜底索引", "skill route", "路由卡"]
const BOUNDARY_PHRASES = ["不适用于", "不归本技能", "不属于本技能", "不用于"]

const corpus = JSON.parse(readFileSync(corpusFile, "utf8"))
const cases = new Map(corpus.cases.map((item) => [item.skill, item]))
const skillNames = readdirSync(skillsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => existsSync(join(skillsDir, name, "SKILL.md")))

const errors = []
const lines = []

for (const skill of skillNames) {
  const text = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8")
  const description = /^description:\s*(.*)$/m.exec(text)?.[1] ?? ""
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
  if (CROSS_SKILL_PATTERN.test(description)) errors.push(`${skill}：description 引用了其它技能名，独立激活时无法自足`)
  for (const phrase of GLOBAL_INDEX_PHRASES) {
    if (description.includes(phrase)) errors.push(`${skill}：description 依赖全局索引或路由卡（${phrase}）`)
  }
  if (!BOUNDARY_PHRASES.some((phrase) => description.includes(phrase))) errors.push(`${skill}：description 缺少边界（不适用于的通用情形）`)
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
  const negatives = item.negative ?? []
  if (negatives.length !== NEGATIVE_COUNT) {
    errors.push(`${skill}：负例须 ${NEGATIVE_COUNT} 条，当前 ${negatives.length} 条`)
  }
  for (const sample of negatives) {
    const hit = triggers.find((term) => sample.includes(term))
    if (hit) errors.push(`${skill}：负例「${sample}」命中了触发词「${hit}」，换一条相邻域的通用说法`)
  }
  lines.push(`${skill}：正例 ${matched}/${utterances.length}，负例 ${negatives.length}`)
}

for (const skill of cases.keys()) {
  if (!skillNames.includes(skill)) errors.push(`${skill}：语料存在但技能不存在`)
}

if (errors.length > 0) {
  console.error(`触发语料评测：${errors.length} 项未通过`)
  for (const error of errors) console.error(`✖ ${error}`)
  process.exit(1)
}
console.log(`触发语料评测：${skillNames.length}/${skillNames.length} 技能通过，语料 ${corpus.cases.reduce((sum, item) => sum + (item.utterances?.length ?? 0), 0)} 条正例`)
for (const line of lines) console.log(`- ${line}`)
