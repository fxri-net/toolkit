#!/usr/bin/env node
// 技能审计：只读输出结构缺口、未登记语料与漏触发判定限制
// 刻意不把「最近未使用」当作漏触发：Trae 会话正文不可读，usage 只记已加载的技能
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

const gaps = []
for (const skill of skills) {
  const text = readFileSync(join(skillsDir, skill, "SKILL.md"), "utf8")
  const description = /^description:\s*(.*)$/m.exec(text)?.[1] ?? ""
  if (!cases.has(skill)) gaps.push(`${skill}：未登记触发语料`)
  if (!description.includes("意图：")) gaps.push(`${skill}：description 缺少「意图：」`)
  if (!description.includes("范围：") && !description.includes("产物：")) gaps.push(`${skill}：description 缺少「范围：」或「产物：」`)
}

console.log(`技能审计：${skills.length} 个技能，${gaps.length} 项结构缺口`)
for (const gap of gaps) console.log(`✖ ${gap}`)
console.log("提示：漏触发需要会话正文；Trae 会话正文不可读，usage 只记已加载的技能，本脚本不把「未使用」直接判为漏触发。")
if (gaps.length > 0) process.exit(1)
