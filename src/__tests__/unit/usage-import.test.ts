// 使用数据导入来源：扩展名推断、显式格式优先、标准输入必须指定格式、JSON BOM 兼容
import { describe, expect, it } from "vitest"
import { parseImportContent, resolveImportFormat } from "../../usage/cli/context"

describe("usage data import 来源格式", () => {
  it("按扩展名推断 json / jsonl", () => {
    expect(resolveImportFormat("events.json")).toBe("json")
    expect(resolveImportFormat("events.jsonl")).toBe("jsonl")
    expect(resolveImportFormat("events.ndjson")).toBe("jsonl")
  })

  it("显式格式优先，非法格式报错", () => {
    expect(resolveImportFormat("events.json", "transcript")).toBe("transcript")
    expect(() => resolveImportFormat("events.json", "csv")).toThrow(/不支持的导入格式/)
    expect(() => resolveImportFormat("events.txt")).toThrow(/无法从扩展名识别/)
  })

  it("标准输入必须显式指定格式", () => {
    expect(() => resolveImportFormat("-")).toThrow(/标准输入/)
    expect(resolveImportFormat("-", "jsonl")).toBe("jsonl")
  })

  it("JSON 导入兼容 BOM", () => {
    expect(parseImportContent("\uFEFF[]", "json")).toEqual([])
    expect(parseImportContent("\uFEFF{\"events\":[]}", "json")).toEqual([])
  })
})
