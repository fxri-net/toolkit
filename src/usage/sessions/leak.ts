// 漏触发反查：用户消息命中技能触发词、但同一消息窗口内没有加载该技能时给候选
// 只给候选与证据，不把「未加载」直接判成漏触发；窗口按记录序号划定，时间缺失时同样可用
import type { SessionTranscript } from "./types"

// 触发词索引：技能名与它声明的用户侧触发词
export interface TriggerEntry {
  skill: string
  triggers: string[]
}

// 候选漏触发：消息片段、命中的触发词、候选技能与该窗口内已加载的技能
export interface LeakCandidate {
  prompt: string
  trigger: string
  skill: string
  loaded: string[]
}

// 消息片段长度上限：只留足够定位的开头
const SNIPPET_MAX = 60

// 归一消息：折叠空白，过长截断
function snippet(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim()
  return flat.length > SNIPPET_MAX ? `${flat.slice(0, SNIPPET_MAX)}…` : flat
}

// 反查候选：逐条用户消息取到下一个用户消息之间的窗口，命中触发词且该技能未加载即记一条
export function findLeakCandidates(transcript: Pick<SessionTranscript, "messages" | "calls">, index: TriggerEntry[]): LeakCandidate[] {
  const candidates: LeakCandidate[] = []
  const seen = new Set<string>()
  transcript.messages.forEach((message, position) => {
    const from = message.order ?? position
    const to = transcript.messages[position + 1]?.order
    const windowCalls = transcript.calls.filter((call) => {
      const order = call.order ?? 0
      return order >= from && (to === undefined || order < to)
    })
    const loaded = [...new Set(windowCalls.map((call) => call.skill))]
    for (const entry of index) {
      if (loaded.includes(entry.skill)) continue
      const trigger = entry.triggers.find((term) => term.trim() !== "" && message.text.includes(term))
      if (!trigger) continue
      const key = `${position}\u0000${entry.skill}`
      if (seen.has(key)) continue
      seen.add(key)
      candidates.push({ prompt: snippet(message.text), trigger, skill: entry.skill, loaded })
    }
  })
  return candidates
}
