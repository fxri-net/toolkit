// 交互基座的出口口径：单选末位补「退出 / ← 返回」；多选不设出口项，改由提示文案声明 ESC 语义
import { beforeEach, describe, expect, it, vi } from "vitest"
import { cancelPromptError, promptStub, resetPromptStub } from "../support/prompt-stub"

vi.mock("../../prompts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../prompts")>()
  const stub = await import("../support/prompt-stub")
  return {
    ...actual,
    loadPrompts: async () => stub.createPromptStubModule() as unknown as Awaited<ReturnType<typeof actual.loadPrompts>>,
  }
})

import { askCheckbox, askSelectBack, askSelectOrExit } from "../../cli-ui"

// 取最近一次单选 / 多选调用的选项参数
function lastSelectChoices(): Array<{ name: string; value: string }> {
  return (promptStub.selectCalls.at(-1)?.choices as Array<{ name: string; value: string }>) ?? []
}

function lastCheckboxMessage(): string {
  return String(promptStub.checkboxCalls.at(-1)?.message ?? "")
}

beforeEach(() => {
  resetPromptStub()
})

describe("首步出口", () => {
  it("单选末位补「退出」，选中即返回 null", async () => {
    promptStub.select.push("exit")
    await expect(askSelectOrExit({ message: "选一个", choices: [{ name: "a", value: "a" }] })).resolves.toBeNull()
    expect(lastSelectChoices().at(-1)?.value).toBe("exit")
  })

  it("单选正常值原样返回", async () => {
    promptStub.select.push("a")
    await expect(askSelectOrExit({ message: "选一个", choices: [{ name: "a", value: "a" }] })).resolves.toBe("a")
  })
})

describe("子流程出口", () => {
  it("单选末位补「← 返回」，选中即回上一步", async () => {
    promptStub.select.push("back")
    await expect(askSelectBack({ message: "选一个", choices: [{ name: "a", value: "a" }] })).resolves.toBeNull()
    expect(lastSelectChoices().at(-1)?.name).toBe("← 返回")
  })
})

describe("多选出口", () => {
  it("选项列表不追加出口项，避免全选键把出口一并勾上", async () => {
    promptStub.checkbox.push(["a"])
    await expect(askCheckbox({ message: "多选", choices: [{ name: "a", value: "a" }], escape: "back" })).resolves.toEqual(["a"])
    expect(promptStub.checkboxCalls.at(-1)?.choices).toHaveLength(1)
  })

  it("escape=back 在提示里声明 ESC 返回上一步", async () => {
    promptStub.checkbox.push([])
    await askCheckbox({ message: "多选", choices: [{ name: "a", value: "a" }], escape: "back" })
    expect(lastCheckboxMessage()).toBe("多选（空格切换，回车确认）；ESC 返回上一步")
  })

  it("escape=cancel 在提示里声明 ESC 取消", async () => {
    promptStub.checkbox.push([])
    await askCheckbox({ message: "多选", choices: [{ name: "a", value: "a" }], escape: "cancel" })
    expect(lastCheckboxMessage()).toBe("多选（空格切换，回车确认）；ESC 取消")
  })

  it("未指定 escape 时只补操作提示", async () => {
    promptStub.checkbox.push([])
    await askCheckbox({ message: "多选", choices: [{ name: "a", value: "a" }] })
    expect(lastCheckboxMessage()).toBe("多选（空格切换，回车确认）")
  })

  it("提示里已声明 ESC 语义时不重复追加", async () => {
    promptStub.checkbox.push([])
    await askCheckbox({ message: "多选（ESC 返回上一步）", choices: [{ name: "a", value: "a" }], escape: "back" })
    expect(lastCheckboxMessage()).toBe("多选（ESC 返回上一步）")
  })

  it("ESC 返回 null，由调用方决定回上一步还是取消", async () => {
    promptStub.checkbox.push(cancelPromptError())
    await expect(askCheckbox({ message: "多选", choices: [{ name: "a", value: "a" }], escape: "cancel" })).resolves.toBeNull()
  })
})
