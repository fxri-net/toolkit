// 会话反查：把各 Agent 的会话记录归一为「技能调用」序列，仅用于补齐规则上报的明细字段
import type { UsageOutcome } from "../types"

// 单次技能调用：字段缺一不可用则留空，不伪造
export interface SessionCall {
  skill: string
  prompt?: string
  args?: string
  outcome?: UsageOutcome
  durationMs?: number
  at?: number
  // 记录序号：同一会话内按出现顺序递增，时间缺失时用它划定消息窗口
  order?: number
}

// 用户消息：只取纯文本，工具结果等非触发内容不入列
export interface SessionMessage {
  text: string
  at?: number
  order?: number
}

// 反查结果：calls 为空表示没匹配到，调用方回退为基础事件
export interface SessionLookup {
  agent: string
  file: string
  calls: SessionCall[]
}

// 会话全文：消息与技能调用按同一记录序号排序，供漏触发反查划窗口
export interface SessionTranscript {
  agent: string
  file: string
  messages: SessionMessage[]
  calls: SessionCall[]
}

// 反查函数签名：测试可注入替身
export type SessionLookupFn = (agent: string, sessionId: string, cwd?: string) => SessionLookup | null
