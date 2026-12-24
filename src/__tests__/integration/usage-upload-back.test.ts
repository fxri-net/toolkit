// 上传向导三步：第 2、3 步可退回上一步，首步取消即整体退出，确认后写配置
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { rmSync } from "node:fs"
import { setHomeDirForTest } from "../../config"
import { promptStub, resetPromptStub } from "../support/prompt-stub"
import { tempDir } from "../helpers"

const ui = vi.hoisted(() => ({ cancelled: 0 }))

// 交互提示共用 prompt-stub；仅保留非交互环境放行与取消统计的必要替身
vi.mock("../../prompts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../prompts")>()
  const stub = await import("../support/prompt-stub")
  return {
    ...actual,
    loadPrompts: async () => stub.createPromptStubModule() as unknown as Awaited<ReturnType<typeof actual.loadPrompts>>,
    requireInteractive: () => true,
    reportCancelled: () => {
      ui.cancelled += 1
    },
  }
})

const updateSpy = vi.hoisted(() => vi.fn())
vi.mock("../../usage/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../usage/config")>()
  return { ...actual, updateUsageConfig: updateSpy }
})

import { runUploadSetup } from "../../usage/upload"

let home = ""

beforeEach(() => {
  home = tempDir("fxts-tk-upload-")
  setHomeDirForTest(home)
  resetPromptStub()
  ui.cancelled = 0
  updateSpy.mockReset()
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  setHomeDirForTest(undefined)
  rmSync(home, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe("上传向导的返回与取消", () => {
  it("第 2、3 步按 ESC 退回上一步，确认拒绝后不写配置", async () => {
    promptStub.select.push("file", "webhook")
    promptStub.input.push(null, "https://a.example", null, "https://b.example", "{}")
    promptStub.confirm.push(false)
    await runUploadSetup({})
    expect(promptStub.selectCalls).toHaveLength(2)
    expect(promptStub.inputCalls).toHaveLength(5)
    expect(ui.cancelled).toBe(1)
    expect(updateSpy).not.toHaveBeenCalled()
  })

  it("首步取消即整体退出，不再问后续步骤", async () => {
    promptStub.select.push(null)
    await runUploadSetup({})
    expect(promptStub.inputCalls).toHaveLength(0)
    expect(ui.cancelled).toBe(1)
    expect(updateSpy).not.toHaveBeenCalled()
  })

  it("完整走完三步并确认后写入配置", async () => {
    promptStub.select.push("file")
    promptStub.input.push("out.jsonl", "{}")
    promptStub.confirm.push(true)
    await runUploadSetup({})
    expect(updateSpy).toHaveBeenCalledTimes(1)
    expect(updateSpy.mock.calls[0]?.[0]).toMatchObject({ upload: { enabled: true, protocol: "file", endpoint: "out.jsonl" } })
  })
})
