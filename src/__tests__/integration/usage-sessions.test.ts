// 会话反查单测：JSONL 解析、Claude 会话定位、Agent 识别与不可用降级
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { parseSessionJsonl, parseSessionTranscript } from "../../usage/sessions/jsonl"
import { findClaudeSessionFile, lookupClaudeSession } from "../../usage/sessions/claude"
import { detectAgent, lookupSessionTranscript } from "../../usage/sessions"
import { findLeakCandidates } from "../../usage/sessions/leak"
import { tempDir } from "../helpers"

let home = ""

// Claude 会话样本：一次带触发词、参数的技能调用与成功结果
const CLAUDE_LINES = [
  { type: "user", message: { role: "user", content: "把这次方案落档" }, timestamp: "2026-11-07T10:00:00.000+08:00" },
  {
    type: "assistant",
    message: {
      role: "assistant",
      content: [
        { type: "text", text: "调用技能" },
        {
          type: "tool_use",
          id: "toolu_1",
          name: "Skill",
          input: { name: "fxri-plan-task", args: { path: "x" } },
        },
      ],
    },
    timestamp: "2026-11-07T10:00:01.000+08:00",
  },
  {
    type: "user",
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "ok", is_error: false }],
    },
    timestamp: "2026-11-07T10:00:02.500+08:00",
  },
]

beforeEach(() => {
  home = tempDir("fxts-tk-usage-sessions-")
  setHomeDirForTest(home)
  resetToolkitConfigCache()
})

afterEach(() => {
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  delete process.env.CLAUDE_CONFIG_DIR
  delete process.env.FX_TOOLKIT_USAGE_AGENT
  delete process.env.CLAUDE_SESSION_ID
  delete process.env.TRAE_SESSION_ID
  delete process.env.DSH_SESSION_ID
  rmSync(home, { recursive: true, force: true })
})

describe("会话 JSONL 解析", () => {
  it("提取技能名、触发词、参数、结果与耗时", () => {
    const calls = parseSessionJsonl(CLAUDE_LINES.map((line) => JSON.stringify(line)).join("\n"))
    expect(calls).toHaveLength(1)
    expect(calls[0]?.skill).toBe("fxri-plan-task")
    expect(calls[0]?.prompt).toBe("把这次方案落档")
    expect(calls[0]?.args).toContain('"path"')
    expect(calls[0]?.outcome).toBe("success")
    expect(calls[0]?.durationMs).toBe(1500)
  })

  it("无技能调用的记录返回空数组，损坏行被跳过", () => {
    const text = ["{broken", JSON.stringify({ type: "user", message: { content: "hi" } })].join("\n")
    expect(parseSessionJsonl(text)).toEqual([])
  })
})

describe("Claude 会话定位", () => {
  it("按 session id 命中同名文件并解析出调用", () => {
    const dir = join(home, ".claude", "projects", "-d-work-demo")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "sess-1.jsonl"), CLAUDE_LINES.map((line) => JSON.stringify(line)).join("\n"), "utf8")
    expect(findClaudeSessionFile("sess-1")).toBe(join(dir, "sess-1.jsonl"))
    const found = lookupClaudeSession("sess-1")
    expect(found?.calls[0]?.skill).toBe("fxri-plan-task")
  })

  it("目录不存在或文件无调用时返回 null", () => {
    expect(findClaudeSessionFile("nope")).toBeNull()
    expect(lookupClaudeSession("nope")).toBeNull()
  })
})

describe("Agent 识别", () => {
  it("显式变量优先，其次各 Agent 变量与目录", () => {
    expect(detectAgent({ FX_TOOLKIT_USAGE_AGENT: "custom" })).toBe("custom")
    expect(detectAgent({ CLAUDE_SESSION_ID: "s" })).toBe("claude")
    expect(detectAgent({ TRAE_SESSION_ID: "s" })).toBe("trae")
    expect(detectAgent({ DSH_SESSION_ID: "s" })).toBe("dsh")
    mkdirSync(join(home, ".trae-cn"), { recursive: true })
    expect(detectAgent({})).toBe("trae")
  })
})

// 会话样本：同一用户消息下带一次技能调用
function transcriptOf(lines: unknown[]) {
  return parseSessionTranscript(lines.map((line) => JSON.stringify(line)).join("\n"))
}

const INDEX = [{ skill: "fxri-plan-task", triggers: ["任务归档", "计划表"] }]

describe("漏触发反查", () => {
  it("消息命中触发词且窗口内未加载技能时给候选", () => {
    const transcript = transcriptOf([{ type: "user", message: { role: "user", content: "这次任务归档一下" } }])
    const candidates = findLeakCandidates(transcript, INDEX)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]?.skill).toBe("fxri-plan-task")
    expect(candidates[0]?.trigger).toBe("任务归档")
    expect(candidates[0]?.loaded).toEqual([])
  })

  it("窗口内已加载该技能时不算候选", () => {
    const transcript = transcriptOf([
      { type: "user", message: { role: "user", content: "这次任务归档一下" } },
      { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Skill", input: { name: "fxri-plan-task" } }] } },
    ])
    expect(findLeakCandidates(transcript, INDEX)).toEqual([])
  })

  it("下一条用户消息之后的调用不算进上一条窗口", () => {
    const transcript = transcriptOf([
      { type: "user", message: { role: "user", content: "这次任务归档一下" } },
      { type: "user", message: { role: "user", content: "先说说计划表" } },
      { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Skill", input: { name: "fxri-plan-task" } }] } },
    ])
    const candidates = findLeakCandidates(transcript, INDEX)
    // 第一条消息的窗口在下一条消息处截断，之后才加载的技能不算已加载；第二条窗口内已加载，不算候选
    expect(candidates.map((item) => item.prompt)).toEqual(["这次任务归档一下"])
    expect(candidates[0]?.loaded).toEqual([])
  })

  it("无时间戳时按记录序号划窗口", () => {
    const transcript = transcriptOf([
      { type: "user", message: { role: "user", content: "任务归档" } },
      { type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Skill", input: { name: "fxri-plan-task" } }] } },
    ])
    expect(transcript.messages[0]?.order).toBe(1)
    expect(transcript.calls[0]?.order).toBe(2)
    expect(findLeakCandidates(transcript, INDEX)).toEqual([])
  })
})

describe("会话全文反查", () => {
  it("Claude 会话可取到消息与调用", () => {
    const dir = join(home, ".claude", "projects", "-d-work-demo")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "sess-2.jsonl"), CLAUDE_LINES.map((line) => JSON.stringify(line)).join("\n"), "utf8")
    const transcript = lookupSessionTranscript("claude", "sess-2")
    expect(transcript?.file).toBe(join(dir, "sess-2.jsonl"))
    expect(transcript?.messages[0]?.text).toBe("把这次方案落档")
    expect(transcript?.calls[0]?.skill).toBe("fxri-plan-task")
  })

  it("Trae 等正文不可读的 Agent 返回 null，由调用方降级说明", () => {
    expect(lookupSessionTranscript("trae", "any")).toBeNull()
    expect(lookupSessionTranscript("dsh", "any")).toBeNull()
  })
})
