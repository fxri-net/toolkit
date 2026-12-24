// usage init 步骤机：前进、ESC 回上一步与取消传播
import { rmSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetToolkitConfigCache, setHomeDirForTest } from "../../config"
import { loadUsageConfig } from "../../usage/config"
import { runUsageInitInteractive, runUsageInteractive } from "../../usage/interactive"
import { promptStub, resetPromptStub } from "../support/prompt-stub"
import { tempDir } from "../helpers"

// 调用计数：用于断言某一步被重新提问
const calls = vi.hoisted(() => ({
  trigger: 0,
  backOnTrigger: false,
  selectMessages: [] as string[],
}))

// inquirer 风格的取消错误
function cancelError(): Error {
  return Object.assign(new Error("Prompt was canceled"), { name: "CancelPromptError" })
}

// 可被 ESC 取消的待定提示：暴露 cancel() 供 askWithBack 调用
function pendingConfirm(): Promise<boolean> {
  let rejectFn: (error: unknown) => void = () => {}
  const promise = new Promise<boolean>((_, reject) => {
    rejectFn = reject
  })
  Object.assign(promise, { cancel: () => rejectFn(cancelError()) })
  setTimeout(() => process.stdin.emit("keypress", "", { name: "escape", meta: true }), 0)
  return promise
}

vi.mock("../../prompts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../prompts")>()
  const stub = await import("../support/prompt-stub")
  return { ...actual, loadPrompts: async () => stub.createPromptStubModule() as unknown as Awaited<ReturnType<typeof actual.loadPrompts>> }
})

let home = ""

// 伪 TTY：向导要求 stdin / stdout 均为终端
function setTty(value: boolean): void {
  Object.defineProperty(process.stdin, "isTTY", { value, configurable: true })
  Object.defineProperty(process.stdout, "isTTY", { value, configurable: true })
}

beforeEach(() => {
  home = tempDir("fxts-tk-usage-steps-")
  setHomeDirForTest(home)
  resetToolkitConfigCache()
  calls.trigger = 0
  calls.backOnTrigger = false
  calls.selectMessages.length = 0
  resetPromptStub()
  promptStub.handlers.select = (options) => {
    const message = String((options as { message?: string }).message ?? "")
    calls.selectMessages.push(message)
    if (message === "技能使用情况") return "exit"
    const opts = options as { default?: unknown; choices?: Array<{ value: unknown }> }
    return opts.default ?? opts.choices?.[0]?.value
  }
  promptStub.handlers.checkbox = () => []
  promptStub.handlers.input = (options) => String((options as { default?: unknown }).default ?? "")
  promptStub.handlers.confirm = (options) => {
    const opts = options as { message?: string; default?: unknown }
    if (String(opts.message ?? "").includes("采集触发词")) {
      calls.trigger += 1
      if (calls.backOnTrigger && calls.trigger === 1) return pendingConfirm()
    }
    return Promise.resolve(Boolean(opts.default))
  }
  setTty(true)
  vi.spyOn(console, "log").mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  delete (process.stdin as { isTTY?: boolean }).isTTY
  delete (process.stdout as { isTTY?: boolean }).isTTY
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  rmSync(home, { recursive: true, force: true })
  process.exitCode = 0
})

describe("usage init 步骤机", () => {
  it("逐步前进并写入配置", async () => {
    await runUsageInitInteractive()
    const config = loadUsageConfig()
    expect(config.enabled).toBe(true)
    expect(config.channel).toBe("rule")
    expect(config.sources.thirdParty).toBe(true)
    expect(calls.trigger).toBe(1)
    expect(calls.selectMessages).toContain("采集通道")
  })

  it("ESC 回到上一步并重新提问，而不是放弃整个向导", async () => {
    calls.backOnTrigger = true
    await runUsageInitInteractive()
    // 第一次触发词确认被 ESC 取消，随后重新提问一次
    expect(calls.trigger).toBe(2)
    expect(loadUsageConfig().enabled).toBe(true)
  })

  it("菜单顶层选「退出」：不改任何配置", async () => {
    await runUsageInteractive()
    expect(loadUsageConfig().enabled).toBe(false)
  })
})
