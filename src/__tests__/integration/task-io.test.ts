// 任务导入导出 I/O 契约：目标/格式解析、标准输出、标准输入与冲突策略
import { afterEach, describe, expect, it, vi } from "vitest"
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Readable } from "node:stream"
import { exportTasks, resolveExportTarget, toJSON } from "../../task/export"
import { importTasks } from "../../task/import"
import { queryTasks } from "../../task/query"
import type { TaskSummary } from "../../task/types"
import { tempDir } from "../helpers"

const summary: TaskSummary = { total: 0, byStatus: {}, byOwner: {} }

// 造两个待完成任务的源目录
function makeActiveSource(): string {
  const dir = tempDir("fxts-tk-io-src-")
  mkdirSync(join(dir, "active", "202609"), { recursive: true })
  for (const [name, title] of [
    ["20260903-唐启云-任务甲.md", "任务甲"],
    ["20260903-唐启云-任务乙.md", "任务乙"],
  ] as const) {
    writeFileSync(
      join(dir, "active", "202609", name),
      `---\nowner: 唐启云\nstatus: 待办\ncreated: 20260903\nupdated: 20260903\ncompleted: ''\ndepends_on: []\nscope: 工程化\n---\n\n# ${title}\n`,
      "utf8",
    )
  }
  return dir
}

// 统计 active 下的任务文件数（递归月份目录）
function countActiveFiles(dir: string): number {
  const activeDir = join(dir, "active")
  if (!existsSync(activeDir)) return 0
  return readdirSync(activeDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .reduce((total, entry) => total + readdirSync(join(activeDir, entry.name)).length, 0)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("导出目标与格式解析", () => {
  it("省略路径或 - 表示标准输出，缺省 json", () => {
    expect(resolveExportTarget(undefined, undefined)).toEqual({ format: "json", file: null })
    expect(resolveExportTarget("-", "csv")).toEqual({ format: "csv", file: null })
  })

  it("文件路径按扩展名推断，--format 可覆盖", () => {
    expect(resolveExportTarget("out.xlsx", undefined)).toEqual({ format: "xlsx", file: "out.xlsx" })
    expect(resolveExportTarget("out.data", "json")).toEqual({ format: "json", file: "out.data" })
  })

  it("未知扩展名与非法格式报错；xlsx 标准输出在非终端允许", () => {
    expect(() => resolveExportTarget("out.data", undefined)).toThrow(/无法从扩展名识别/)
    expect(() => resolveExportTarget("out.csv", "yaml")).toThrow(/不支持的导出格式/)
    expect(resolveExportTarget(undefined, "xlsx")).toEqual({ format: "xlsx", file: null })
  })

  it("--format 与扩展名不一致时给出覆盖告警", () => {
    const result = resolveExportTarget("out.csv", "json")
    expect(result.warning).toContain("覆盖扩展名")
  })

  it("xlsx 直出终端时拒绝，重定向允许", async () => {
    // 测试环境 stdout 无 isTTY 属性：临时定义后清理
    Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true })
    try {
      await expect(exportTasks(undefined, [], summary, true, { format: "xlsx" })).rejects.toThrow(/不能输出到终端/)
    } finally {
      delete (process.stdout as unknown as { isTTY?: boolean }).isTTY
    }
  })

  it("省略路径时把同格式内容写到标准输出", async () => {
    const src = makeActiveSource()
    const { rows } = queryTasks(src, "active", {})
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true)
    const result = await exportTasks(undefined, rows, summary)
    expect(result).toMatchObject({ format: "json", file: null, count: 2 })
    const written = String(write.mock.calls[0]?.[0] ?? "")
    const payload = JSON.parse(written) as { items: unknown[] }
    expect(payload.items).toHaveLength(2)
    rmSync(src, { recursive: true, force: true })
  })
})

describe("导入来源与冲突策略", () => {
  it("--format 覆盖扩展名：无扩展名文件按 json 解析", async () => {
    const src = makeActiveSource()
    const { rows } = queryTasks(src, "active", {})
    const file = join(tempDir("fxts-tk-io-json-"), "data.txt")
    writeFileSync(file, toJSON(rows, summary), "utf8")

    const dst = tempDir("fxts-tk-io-dst-")
    const result = await importTasks(file, dst, { format: "json" })
    expect(result.created).toBe(2)
    rmSync(src, { recursive: true, force: true })
  })

  it("同名任务在 skip 策略下跳过，不生成第二份文件", async () => {
    const src = makeActiveSource()
    const { rows } = queryTasks(src, "active", {})
    const file = join(tempDir("fxts-tk-io-csv-"), "data.csv")
    writeFileSync(file, "\uFEFF任务名,负责人\n重复任务,唐启云\n", "utf8")

    const dst = tempDir("fxts-tk-io-dst-")
    const first = await importTasks(file, dst, { onConflict: "skip" })
    const second = await importTasks(file, dst, { onConflict: "skip" })
    expect(first.created).toBe(1)
    expect(second.created).toBe(0)
    expect(second.skipped).toBe(1)
    expect(countActiveFiles(dst)).toBe(1)
    expect(rows).toHaveLength(2)
    rmSync(src, { recursive: true, force: true })
  })

  it("从标准输入读取时按 --format 解析", async () => {
    const stdin = Readable.from([Buffer.from("任务名,负责人\n管道任务,唐启云\n", "utf8")])
    vi.spyOn(process, "stdin", "get").mockReturnValue(stdin as unknown as typeof process.stdin)
    const dst = tempDir("fxts-tk-io-stdin-")
    const result = await importTasks("-", dst, { format: "csv" })
    expect(result.created).toBe(1)
    expect(countActiveFiles(dst)).toBe(1)
  })
})
