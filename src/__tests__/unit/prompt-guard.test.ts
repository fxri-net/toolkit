// 测试环境提示守门：未 mock 的真实交互提示必须立即失败，不得等待 stdin 到超时
import { describe, expect, it } from "vitest"
import { loadPrompts } from "../../prompts"

describe("交互提示测试守门", () => {
  it("未 mock 的 inquirer 提示调用立即抛错", async () => {
    const prompts = await loadPrompts()
    expect(() => prompts.select({ message: "选择", choices: [] } as never)).toThrow(/不得调用真实交互提示/)
    expect(() => prompts.checkbox({ message: "多选", choices: [] } as never)).toThrow(/不得调用真实交互提示/)
    expect(() => prompts.confirm({ message: "确认" } as never)).toThrow(/不得调用真实交互提示/)
  })
})
