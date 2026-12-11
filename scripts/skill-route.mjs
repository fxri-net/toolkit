#!/usr/bin/env node
// 会话技能路由卡：只读输出「技能 → 意图 / 范围 / 产物 / 负例」，供会话开始或写前浏览
// 不改技能加载机制；写前 gate 与平台 hook 仅评估，不在本脚本实现
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const corpus = JSON.parse(readFileSync(join(root, "scripts", "trigger-cases.json"), "utf8"))
const list = (values) => values.join(" / ")

console.log("会话技能路由卡")
for (const item of corpus.cases) {
  console.log(`- ${item.skill}：意图 ${list(item.intent)}；范围 ${list(item.scope)}；产物 ${list(item.artifact)}；不适用于 ${list(item.negative)}`)
}
console.log("提示：这是只读路由参考；写前 gate 与平台 hook 需另行评估，不在本脚本实现。")
