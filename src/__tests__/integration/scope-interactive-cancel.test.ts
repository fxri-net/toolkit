// 交互取消：验证取消向外传播、返回项、退出码与 ESC 返回键
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { rmSync } from "node:fs"
import { setHomeDirForTest } from "../../config"
import { askWithBack, exitOnPromptCancel, exitWithCancel, isPromptCancel } from "../../prompts"
import { runScopeInteractive } from "../../scope/interactive"
import { promptStub, resetPromptStub } from "../support/prompt-stub"
import { tempDir } from "../helpers"

let home = ""

// 交互取消场景：按调用序号在第 N 次 select 抛取消错误
const cancelGate = { throwAt: 0, cancelName: "ExitPromptError" }

// 构造 inquirer 风格的取消错误
function cancelError(name = "ExitPromptError"): Error {
  return Object.assign(new Error("User force closed the prompt with SIGINT"), { name })
}

vi.mock("../../prompts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../prompts")>()
  const stub = await import("../support/prompt-stub")
  return { ...actual, loadPrompts: async () => stub.createPromptStubModule() as unknown as Awaited<ReturnType<typeof actual.loadPrompts>> }
})

// 伪 TTY：设置生效范围要求 stdin / stdout 均为终端
function setTty(value: boolean): void {
  Object.defineProperty(process.stdin, "isTTY", { value, configurable: true })
  Object.defineProperty(process.stdout, "isTTY", { value, configurable: true })
}

beforeEach(() => {
  home = tempDir("fxts-tk-scope-cancel-")
  setHomeDirForTest(home)
  resetPromptStub()
  cancelGate.throwAt = 0
  cancelGate.cancelName = "ExitPromptError"
  promptStub.handlers.select = (options) => {
    if (cancelGate.throwAt > 0 && promptStub.selectCalls.length === cancelGate.throwAt) throw cancelError(cancelGate.cancelName)
    return promptStub.select.shift() ?? Promise.resolve(options?.default)
  }
  setTty(true)
  vi.spyOn(console, "log").mockImplementation(() => {})
})

afterEach(() => {
  setHomeDirForTest(undefined)
  rmSync(home, { recursive: true, force: true })
  vi.restoreAllMocks()
  delete (process.stdin as { isTTY?: boolean }).isTTY
  delete (process.stdout as { isTTY?: boolean }).isTTY
  process.exitCode = 0
})

describe("取消判定", () => {
  it("只认 inquirer 的错误名与 force closed", () => {
    expect(isPromptCancel(cancelError("ExitPromptError"))).toBe(true)
    expect(isPromptCancel(cancelError("AbortPromptError"))).toBe(true)
    expect(isPromptCancel(cancelError("CancelPromptError"))).toBe(true)
    expect(isPromptCancel(new Error("User force closed the prompt with SIGINT"))).toBe(true)
    expect(isPromptCancel(new Error("cannot cancel the transfer"))).toBe(false)
    expect(isPromptCancel(undefined)).toBe(false)
  })

  it("命中取消才以 130 结束进程", () => {
    Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true })
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    process.exitCode = 0
    expect(exitOnPromptCancel(new Error("普通失败"))).toBe(false)
    expect(exit).not.toHaveBeenCalled()
    expect(exitOnPromptCancel(cancelError())).toBe(true)
    expect(exit).toHaveBeenCalledWith(130)
    expect(process.exitCode).toBe(130)
  })

  it("无错误对象时也能按取消退出", () => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never)
    process.exitCode = 0
    exitWithCancel()
    expect(exit).toHaveBeenCalledWith(130)
    expect(process.exitCode).toBe(130)
  })
})

describe("ESC 返回", () => {
  it("escape 触发提示 cancel 后返回 back，并移除监听", async () => {
    const before = process.stdin.listenerCount("keypress")
    let cancel = (): void => {}
    const prompt = Object.assign(
      new Promise<string>((_, reject) => {
        cancel = () => reject(cancelError("CancelPromptError"))
      }),
      { cancel: () => cancel() },
    )
    const task = askWithBack(() => prompt)
    process.stdin.emit("keypress", "", { name: "escape", meta: true })
    await expect(task).resolves.toEqual({ back: true })
    expect(process.stdin.listenerCount("keypress")).toBe(before)
  })

  it("普通按键不触发返回，正常应答原样返回", async () => {
    const before = process.stdin.listenerCount("keypress")
    const task = askWithBack(() => Promise.resolve("ok"))
    expect(await task).toEqual({ value: "ok" })
    expect(process.stdin.listenerCount("keypress")).toBe(before)
  })
})

describe("作用域向导取消与返回", () => {
  it("层选择按 ESC 返回并结束向导", async () => {
    cancelGate.cancelName = "CancelPromptError"
    cancelGate.throwAt = 1
    await expect(runScopeInteractive()).resolves.toBeUndefined()
    expect(promptStub.selectCalls).toHaveLength(1)
  })

  it("首步层选择带「退出」项，选中后不再进入菜单", async () => {
    promptStub.select.push("exit")
    await expect(runScopeInteractive()).resolves.toBeUndefined()
    const first = promptStub.selectCalls[0] as { choices: Array<{ name: string; value: string }> }
    expect(first.choices.some((choice) => choice.value === "exit")).toBe(true)
    expect(promptStub.selectCalls).toHaveLength(1)
    expect(process.exitCode).toBe(0)
  })

  it("层选择 Ctrl+C 向外抛出", async () => {
    cancelGate.cancelName = "ExitPromptError"
    cancelGate.throwAt = 1
    await expect(runScopeInteractive()).rejects.toMatchObject({ name: "ExitPromptError" })
    expect(promptStub.selectCalls).toHaveLength(1)
  })

  it("主菜单取消只发起两次提示并向外抛出", async () => {
    promptStub.select.push("global")
    cancelGate.cancelName = "ExitPromptError"
    cancelGate.throwAt = 2
    await expect(runScopeInteractive()).rejects.toMatchObject({ name: "ExitPromptError" })
    expect(promptStub.selectCalls).toHaveLength(2)
  })
})
