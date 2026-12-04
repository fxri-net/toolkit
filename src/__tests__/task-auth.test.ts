// 开工凭据结构校验：用户原话 + 意图判定，工具不做语义判断
import { describe, expect, it } from "vitest"
import {
  INTENTS,
  startProofHint,
  hasValidStartProof,
  hasExecutionStartProof,
  isValidUserMessage,
  isValidIntent,
  readStartProof,
  renderUserMessage,
  renderIntent,
  renderIntentNote,
  setStartProofInBody,
} from "../tasks/auth"

describe("用户原话与意图判定：结构校验", () => {
  it("用户原话接受任意语言与长度，只拒绝空值、占位与纯标点", () => {
    for (const text of ["执行", "【1、2、3】都要处理", "go ahead", "開始する", "ابدأ", "x".repeat(500)]) {
      expect(isValidUserMessage(text), text).toBe(true)
    }
    expect(isValidUserMessage("")).toBe(false)
    expect(isValidUserMessage("   ")).toBe(false)
    expect(isValidUserMessage("（待补）")).toBe(false)
    expect(isValidUserMessage("。。。")).toBe(false)
  })

  it("意图只认闭集", () => {
    for (const intent of INTENTS) expect(isValidIntent(intent), intent).toBe(true)
    expect(isValidIntent("执行吧")).toBe(false)
    expect(isValidIntent("")).toBe(false)
  })

  it("读取凭据：两行齐全才有效，语义不参与判定", () => {
    const body = "> 用户原话：【1、2、3】都要处理\n> 意图判定：执行"
    const state = readStartProof(body)
    expect(state.valid).toBe(true)
    expect(state.message).toBe("【1、2、3】都要处理")
    expect(state.intent).toBe("执行")
    expect(hasValidStartProof(body)).toBe(true)
    expect(hasExecutionStartProof(body)).toBe(true)
    expect(hasValidStartProof("> 用户原话：方案可以，定稿\n> 意图判定：执行")).toBe(true)
  })

  it("缺原话或意图即无效", () => {
    expect(hasValidStartProof("> 用户原话：执行")).toBe(false)
    expect(hasValidStartProof("> 意图判定：执行")).toBe(false)
    expect(hasValidStartProof("> 用户原话：（待补）\n> 意图判定：执行")).toBe(false)
    expect(hasValidStartProof("> 用户原话：执行\n> 意图判定：执行吧")).toBe(false)
  })

  it("讨论与无需执行不是执行类凭据", () => {
    for (const intent of ["讨论", "无需执行"]) {
      const body = `> 用户原话：先评估一下\n> 意图判定：${intent}`
      expect(hasValidStartProof(body), intent).toBe(true)
      expect(hasExecutionStartProof(body), intent).toBe(false)
    }
  })

  it("多行只采纳首条，代码块内不看", () => {
    const body = "> 用户原话：第一句\n> 用户原话：第二句\n> 意图判定：执行\n> 意图判定：讨论"
    const state = readStartProof(body)
    expect(state.message).toBe("第一句")
    expect(state.intent).toBe("执行")
    expect(hasValidStartProof("```\n> 用户原话：执行\n> 意图判定：执行\n```")).toBe(false)
  })

  it("渲染：用户原话逐字保留，拒绝空值、占位与换行", () => {
    expect(renderUserMessage("【1、2、3】都要处理")).toBe("> 用户原话：【1、2、3】都要处理")
    expect(() => renderUserMessage("")).toThrow("不能为空")
    expect(() => renderUserMessage("（待补）")).toThrow("占位")
    expect(() => renderUserMessage("第一行\n第二行")).toThrow("换行")
    expect(renderIntent("执行")).toBe("> 意图判定：执行")
    expect(() => renderIntent("执行吧")).toThrow("非法意图判定")
    expect(renderIntentNote("执行第 3 项；讨论 1、2")).toBe("> 判定说明：执行第 3 项；讨论 1、2")
    expect(renderIntentNote("  ")).toBe("")
  })

  it("写入顺序为用户原话 → 意图判定 → 判定说明，并清掉旧字段", () => {
    const body = "# t\n\n> 需求来源：用户「方案」\n> 开工凭据：用户原句「执行」\n> 执行意图：执行\n"
    const updated = setStartProofInBody(body, "【1、2、3】都要处理", "执行", "执行第 3 项；讨论 1、2")
    const lines = updated.split("\n")
    expect(lines).toContain("> 用户原话：【1、2、3】都要处理")
    expect(lines).toContain("> 意图判定：执行")
    expect(lines).toContain("> 判定说明：执行第 3 项；讨论 1、2")
    expect(updated).not.toContain("开工凭据")
    expect(updated).not.toContain("执行意图")
    const messageAt = lines.indexOf("> 用户原话：【1、2、3】都要处理")
    expect(lines[messageAt + 1]).toBe("> 意图判定：执行")
    expect(lines[messageAt + 2]).toBe("> 判定说明：执行第 3 项；讨论 1、2")
  })

  it("省略判定说明时清除旧行", () => {
    const body = "> 用户原话：执行\n> 意图判定：执行\n> 判定说明：旧说明\n"
    const updated = setStartProofInBody(body, "执行", "执行")
    expect(updated).not.toContain("判定说明")
    expect(updated).toContain("> 用户原话：执行")
  })

  it("提示带任务唯一键与新参数", () => {
    const hint = startProofHint("20261204-任务")
    expect(hint).toContain("toolkit task update 20261204-任务 --user-message")
    expect(hint).toContain("--intent")
    expect(hint).not.toContain("--start-proof")
    expect(hint).not.toContain("…")
  })
})
