// Node API 导出面：docs/api.md 承诺的配置函数必须可从包入口导入
import { describe, it, expect } from "vitest"
import { rmSync } from "node:fs"
import * as api from "../../index"
import { tempDir } from "../helpers"

describe("Node API 导出面与文档一致", () => {
  it("导出 resolveTaskDir 与 configStatus", () => {
    expect(typeof api.resolveTaskDir).toBe("function")
    expect(typeof api.configStatus).toBe("function")
  })

  it("resolveTaskDir 无参回落默认 .toolkit/task", () => {
    expect(api.resolveTaskDir()).toBe(".toolkit/task")
  })

  it("导出会话反查函数供只读审计复用", () => {
    expect(typeof api.detectAgent).toBe("function")
    expect(typeof api.parseSessionTranscript).toBe("function")
    expect(typeof api.lookupSessionTranscript).toBe("function")
    expect(typeof api.findLeakCandidates).toBe("function")
  })

  it("导出 runChild 供外部脚本复用", () => {
    expect(typeof api.runChild).toBe("function")
  })

  it("configStatus 返回三层报告结构", () => {
    const dir = tempDir("fxts-tk-api-exports-")
    try {
      const report = api.configStatus(dir)
      expect(Array.isArray(report.levels)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
