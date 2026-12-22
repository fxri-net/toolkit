// 概念命令人读口径：列表以名称开头，show 支持名称 / 别名 / id
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest"
import { mkdirSync, rmSync } from "node:fs"
import { tempPath } from "../helpers"

// 沙箱路径：home 指向受管临时目录，产物不外溢
let home = ""

// 跑一次 CLI：重置模块注册表 → 注入 home 与 argv → 动态导入 cli 并等待主流程
async function runCli(args: string[]): Promise<{ code: number; log: string[]; err: string[] }> {
  vi.resetModules()
  const config = await import("../../config")
  config.setHomeDirForTest(home)
  config.resetToolkitConfigCache()
  const log: string[] = []
  const err: string[] = []
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
    log.push(a.join(" "))
  })
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
    err.push(a.join(" "))
  })
  vi.spyOn(process.stdout, "write").mockImplementation((() => true) as unknown as typeof process.stdout.write)
  process.argv = ["node", "toolkit", ...args]
  process.exitCode = 0
  const cli = await import("../../cli")
  await cli.cliReady
  vi.restoreAllMocks()
  return { code: Number(process.exitCode ?? 0), log, err }
}

beforeAll(() => {
  home = tempPath("fxts-tk-concept-")
  mkdirSync(home, { recursive: true })
})

afterAll(() => {
  rmSync(home, { recursive: true, force: true })
})

describe("concept 命令人读口径", () => {
  it("list 以中文名称开头并附 id", async () => {
    const { code, log } = await runCli(["concept", "list", "--match", "发版"])
    expect(code).toBe(0)
    const row = log.find((item) => item.includes("发版链路"))
    expect(row).toBeDefined()
    expect(row).toContain("发版链路（release-pipeline）")
  })

  it("show 接受中文名称", async () => {
    const { code, log } = await runCli(["concept", "show", "单一真源"])
    expect(code).toBe(0)
    expect(log[0]).toBe("单一真源（single-source）")
  })

  it("show 接受别名", async () => {
    const { code, log } = await runCli(["concept", "show", "SSOT"])
    expect(code).toBe(0)
    expect(log[0]).toBe("单一真源（single-source）")
  })

  it("未命中时提示未找到并退出 1", async () => {
    const { code, err } = await runCli(["concept", "show", "不存在的概念"])
    expect(code).toBe(1)
    expect(err.join("\n")).toContain("未找到概念")
  })

  it("参考实现的检查项标注工具集仓库自检不随包", async () => {
    const { code, log } = await runCli(["concept", "show", "授权豁免"])
    expect(code).toBe(0)
    const row = log.find((item) => item.includes("工具集仓库自检"))
    expect(row).toBeDefined()
    expect(row).toContain("工具集仓库自检（不随包，用户项目不可用）：")
  })

  it("show 输出前置条件、变体摘要与配套动作", async () => {
    const { code, log } = await runCli(["concept", "show", "history-compaction"])
    expect(code).toBe(0)
    const text = log.join("\n")
    expect(text).toContain("前置条件：")
    expect(text).toContain("普通修正优先")
    expect(text).toContain("变体：")
    expect(text).toContain("中粒度主题块（theme-block-medium）：默认力度")
    expect(text).toContain("配套实现（高风险，执行前必须加载技能）：")
    expect(text).toContain("配套工具：toolkit concept run history-compaction check")
    expect(text).not.toContain("可选参考实现")
    expect(text).not.toContain("需安装 @fxri/toolkit")
  })

  it("非高风险概念的配套实现提示执行前加载技能", async () => {
    const { code, log } = await runCli(["concept", "show", "单一真源"])
    expect(code).toBe(0)
    const text = log.join("\n")
    expect(text).toContain("配套实现（执行前加载技能）：")
    expect(text).not.toContain("高风险")
  })

  it("route 按口语命中概念", async () => {
    const { code, log } = await runCli(["concept", "route", "帮我把提交历史整理一下"])
    expect(code).toBe(0)
    const row = log.find((item) => item.includes("history-compaction"))
    expect(row).toContain("提交历史压缩（history-compaction）")
  })

  it("route 无匹配时返回空并退出 0", async () => {
    const { code, log } = await runCli(["concept", "route", "今天天气怎么样"])
    expect(code).toBe(0)
    expect(log.join("\n")).toContain("未匹配到概念")
  })

  it("route 的 --limit 非法时报错退出 1", async () => {
    const { code, err } = await runCli(["concept", "route", "整理历史", "--limit", "0"])
    expect(code).toBe(1)
    expect(err.join("\n")).toContain("--limit")
  })
})
