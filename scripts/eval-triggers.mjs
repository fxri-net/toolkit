#!/usr/bin/env node
// 触发结构评测：校验每个技能的 description 是否覆盖「意图 × 范围 × 产物」三维，并核对触发语料齐全
// 只读、只报不改；真实被动命中率需要活的 agent 会话，本脚本不伪造
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const skillsDir = join(root, "skills")
const corpusFile = join(root, "scripts", "trigger-cases.json")

const corpus = JSON.parse(readFileSync(corpusFile, "utf8"))
const cases = new Map(corpus.cases.map((item) => [item.skill, item]))
const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => existsSync(join(skillsDir, name, "SKILL.md")))

const errors = []
for (const skill of skills) {
  const text = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8")
  const description = /^description:\s*(.*)$/m.exec(text)?.[1] ?? ""
  const item = cases.get(skill)
  if (!item) {
    errors.push(`${skill}：未登记触发语料`)
    continue
  }
  if (!item.intent?.length || !item.scope?.length || !item.artifact?.length) {
    errors.push(`${skill}：语料缺少意图 / 范围 / 产物`)
  }
  if (!description.includes("意图：")) errors.push(`${skill}：description 缺少「意图：」`)
  if (!description.includes("范围：") && !description.includes("产物：")) errors.push(`${skill}：description 缺少「范围：」或「产物：」`)
  if (description.length > 400) errors.push(`${skill}：description 超长 ${description.length}`)
}
for (const skill of cases.keys()) {
  if (!skills.includes(skill)) errors.push(`${skill}：语料存在但技能不存在`)
}

if (errors.length > 0) {
  console.error(`触发结构评测：${skills.length - errors.length}/${skills.length} 通过`)
  for (const error of errors) console.error(`✖ ${error}`)
  process.exit(1)
}
console.log(`触发结构评测：${skills.length}/${skills.length} 技能通过`)
console.log(`语料：${cases.size} 条；指标 = 意图必选 + 范围 / 产物至少一项 + 语料齐全`)
