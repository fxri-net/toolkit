#!/usr/bin/env node
// 技能审计：只读输出结构缺口、未登记语料与漏触发候选
// 漏触发反查依赖会话正文：Claude Code 有可读 jsonl 时给候选与证据；其它 Agent 不可读时只降级说明
// 候选不等于确定漏触发：命中触发词只说明「该加载」，是否真该加载仍需人工判断
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const skillsDir = join(root, "skills")
const corpusFile = join(root, "scripts", "trigger-cases.json")
const distEntry = join(root, "dist", "index.js")

const corpus = JSON.parse(readFileSync(corpusFile, "utf8"))
const cases = new Map(corpus.cases.map((item) => [item.skill, item]))
const skillTexts = new Map()
const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => existsSync(join(skillsDir, name, "SKILL.md")))
  .map((name) => {
    skillTexts.set(name, readFileSync(join(skillsDir, name, "SKILL.md"), "utf8"))
    return name
  })

const gaps = []
for (const skill of skills) {
  const text = skillTexts.get(skill) ?? ""
  const description = /^description:\s*(.*)$/m.exec(text)?.[1] ?? ""
  if (!cases.has(skill)) gaps.push(`${skill}：未登记触发语料`)
  if (!description.includes("意图：")) gaps.push(`${skill}：description 缺少「意图：」`)
  if (!description.includes("范围：") && !description.includes("产物：")) gaps.push(`${skill}：description 缺少「范围：」或「产物：」`)
}

console.log(`技能审计：${skills.length} 个技能，${gaps.length} 项结构缺口`)
for (const gap of gaps) console.log(`✖ ${gap}`)

// 触发词索引：取 SKILL.md 的 metadata.triggers（面向用户的短触发词），不用 AI 视角的 description
function triggerIndex() {
  const index = []
  for (const skill of skills) {
    const text = skillTexts.get(skill) ?? ""
    const raw = /^\s*triggers:\s*\[([^\]]*)\]\s*$/m.exec(text)?.[1] ?? ""
    const triggers = raw
      .split(",")
      .map((term) => term.trim().replace(/^["']|["']$/g, ""))
      .filter(Boolean)
    if (triggers.length > 0) index.push({ skill, triggers })
  }
  return index
}

// 取命令行参数：--session <文件> 指定会话记录，--agent <名> 覆盖 Agent 识别
function readOption(name) {
  const at = process.argv.indexOf(name)
  return at >= 0 ? process.argv[at + 1] : undefined
}

// 载入编译产物：会话解析与反查复用 src/usage/sessions，未构建时明确降级
async function loadApi() {
  if (!existsSync(distEntry)) return null
  try {
    return await import(pathToFileURL(distEntry).href)
  } catch {
    return null
  }
}

// 降级说明：不同 Agent 给不同原因，不伪造漏触发结论
function unavailableReason(agent) {
  if (agent === "trae") return "Trae 会话正文不落可读文件（IDE 内部存储），只能看结构与 usage 缺口"
  if (agent === "dsh") return "DeepSeek Harness 会话格式尚未适配，只能看结构与 usage 缺口"
  if (agent === "unknown") return "未识别出 Agent，也无法定位会话记录"
  return "未找到可读的会话记录"
}

const api = await loadApi()
if (!api) {
  console.log("漏触发反查：不可用（未找到可导入的 dist/index.js，先运行 pnpm build 后重试）")
} else {
  const sessionFile = readOption("--session")
  const agent = readOption("--agent") ?? (sessionFile ? "claude" : api.detectAgent())
  let transcript = null
  if (sessionFile) {
    const text = readFileSync(sessionFile, "utf8")
    const parsed = api.parseSessionTranscript(text)
    transcript = { agent, file: sessionFile, messages: parsed.messages, calls: parsed.calls }
  } else {
    const sessionId = process.env.CLAUDE_SESSION_ID ?? process.env.TRAE_SESSION_ID ?? process.env.DSH_SESSION_ID ?? ""
    transcript = api.lookupSessionTranscript(agent, sessionId)
  }
  if (!transcript) {
    console.log(`漏触发反查：会话正文不可读（agent=${agent}）；${unavailableReason(agent)}，不判定漏触发。`)
  } else {
    const candidates = api.findLeakCandidates(transcript, triggerIndex())
    console.log(`漏触发反查：${transcript.file}（agent=${agent}，消息 ${transcript.messages.length} 条，技能调用 ${transcript.calls.length} 次）`)
    if (candidates.length === 0) {
      console.log("✔ 未发现候选：消息命中触发词的场景都已加载对应技能")
    } else {
      console.log(`候选 ${candidates.length} 项（命中触发词但消息窗口内未加载；候选不等于确定漏触发）`)
      for (const item of candidates) {
        console.log(`✖ [${item.trigger}] ${item.skill} ← ${item.prompt}`)
        console.log(`  窗口内已加载：${item.loaded.length > 0 ? item.loaded.join("、") : "无"}`)
      }
    }
  }
}

console.log("提示：漏触发需要会话正文；usage 只记已加载的技能，本脚本不把「未使用」直接判为漏触发。")
if (gaps.length > 0) process.exit(1)
