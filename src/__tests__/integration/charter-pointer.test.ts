// 项目公约只读兜底指针：渲染、显式写入、不自动创建、漂移检测与矩阵校验
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { charterStatus } from "../../charter/core"
import {
  CHARTER_POINTER_END,
  CHARTER_POINTER_START,
  inspectCharterPointers,
  loadCharterPointerTargets,
  renderCharterPointer,
  syncCharterPointers,
} from "../../charter/pointer"
import { tempDir } from "../helpers"

// 建最小当前形态公约：index.md 存在即可
function makeCharter(root: string): void {
  const dir = join(root, ".toolkit", "charter")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "index.md"), "<!-- toolkit-charter: v1.0 -->\n\n# 项目协作规范索引\n", "utf8")
}

describe("项目公约只读兜底指针", () => {
  it("渲染最小指针：触发式文案，点名技能与兜底读法，不含技能内部命令", () => {
    const text = renderCharterPointer()
    expect(text).toContain(CHARTER_POINTER_START)
    expect(text).toContain(CHARTER_POINTER_END)
    expect(text).toContain("schemaVersion: 1.0")
    expect(text).toContain("`.toolkit/charter/index.md`")
    expect(text).toContain("`fxri-base-charter`")
    expect(text).toContain("在本项目内进行任何阅读、搜索、查询、执行命令、评估、出方案或改动文件之前，先读取项目公约")
    expect(text).toContain("不适用于：不属于任何项目的一次性问答与纯闲聊")
    expect(text).toContain("由 toolkit 生成")
    expect(text).not.toContain("toolkit charter context")
    expect(text).not.toContain("@fxri/toolkit")
    expect(text).not.toContain("fxri-plan-task")
  })

  it("目标矩阵只作目录：包含共享入口、专用文件、渲染文件与 manual", () => {
    const targets = loadCharterPointerTargets()
    const byAgent = (name: string) => targets.find((target) => target.agents.includes(name))
    expect(byAgent("claude-code")).toMatchObject({ type: "block", path: "CLAUDE.md" })
    expect(byAgent("trae")).toMatchObject({ type: "file", path: ".trae/rules/toolkit-charter.md" })
    expect(byAgent("cursor")).toMatchObject({ type: "render", path: ".cursor/rules/toolkit-charter.mdc" })
    expect(byAgent("workbuddy")).toMatchObject({ type: "manual" })
    // 同路径合并：codex 与 opencode 指向同一 AGENTS.md 目标，标通用
    const codex = byAgent("codex")
    expect(codex).toMatchObject({ type: "block", path: "AGENTS.md", shared: true })
    expect(codex?.agents).toEqual(["codex", "opencode"])
    expect(byAgent("opencode")).toBe(codex)
  })

  it("未找到公约、旧载体、未指定 agent 与未知 agent 均明确报错", () => {
    const empty = tempDir("fxts-tk-charter-pointer-")
    expect(() => syncCharterPointers(empty, { agents: ["claude-code"] })).toThrow("未找到项目公约")

    const legacy = tempDir("fxts-tk-charter-pointer-")
    mkdirSync(join(legacy, ".tasks", "conventions"), { recursive: true })
    writeFileSync(join(legacy, ".tasks", "conventions", "index.md"), "old\n", "utf8")
    expect(() => syncCharterPointers(legacy, { agents: ["claude-code"] })).toThrow("旧版公约载体")

    const root = tempDir("fxts-tk-charter-pointer-")
    makeCharter(root)
    expect(() => syncCharterPointers(root, { agents: [] })).toThrow("未指定 agent")
    expect(() => syncCharterPointers(root, { agents: ["unknown"] })).toThrow("未知 agent")
  })

  it("只写显式指定的 agent，不自动创建其他入口", () => {
    const root = tempDir("fxts-tk-charter-pointer-")
    makeCharter(root)
    const report = syncCharterPointers(root, { agents: ["claude-code"] })
    expect(report.failed).toBe(0)
    expect(report.written).toBe(1)
    expect(existsSync(join(root, "CLAUDE.md"))).toBe(true)
    expect(existsSync(join(root, "GEMINI.md"))).toBe(false)
    expect(existsSync(join(root, ".trae"))).toBe(false)
    expect(existsSync(join(root, ".cursor"))).toBe(false)
    const text = readFileSync(join(root, "CLAUDE.md"), "utf8")
    expect(text).toContain(CHARTER_POINTER_START)
    expect(text).toContain("`fxri-base-charter`")
    expect(text).not.toContain("toolkit charter context")
  })

  it("共享入口前置写入，保留用户内容与行尾，重复执行幂等", () => {
    const root = tempDir("fxts-tk-charter-pointer-")
    makeCharter(root)
    const file = join(root, "CLAUDE.md")
    writeFileSync(file, "# 用户内容\r\n\r\n用户段落\r\n", "utf8")
    const first = syncCharterPointers(root, { agents: ["claude-code"] })
    expect(first.items[0]?.action).toBe("update")
    const after = readFileSync(file, "utf8")
    expect(after.startsWith(CHARTER_POINTER_START)).toBe(true)
    expect(after).toContain("# 用户内容\r\n\r\n用户段落\r\n")
    expect(after).toContain(CHARTER_POINTER_START)
    expect(after).toContain("\r\n")
    const second = syncCharterPointers(root, { agents: ["claude-code"] })
    expect(second.items[0]?.action).toBe("unchanged")
    expect(second.written).toBe(0)
    expect(readFileSync(file, "utf8")).toBe(after)
  })

  it("专用文件与渲染文件：新建、更新、冲突与 frontmatter", () => {
    const root = tempDir("fxts-tk-charter-pointer-")
    makeCharter(root)
    const report = syncCharterPointers(root, { agents: ["trae", "cursor"] })
    expect(report.failed).toBe(0)
    expect(report.written).toBe(2)
    expect(readFileSync(join(root, ".trae", "rules", "toolkit-charter.md"), "utf8")).toContain(CHARTER_POINTER_START)
    const mdc = readFileSync(join(root, ".cursor", "rules", "toolkit-charter.mdc"), "utf8")
    expect(mdc.startsWith("---\ndescription: 项目公约入口\n")).toBe(true)
    expect(mdc).toContain(CHARTER_POINTER_START)

    const conflictRoot = tempDir("fxts-tk-charter-pointer-")
    makeCharter(conflictRoot)
    mkdirSync(join(conflictRoot, ".trae", "rules"), { recursive: true })
    writeFileSync(join(conflictRoot, ".trae", "rules", "toolkit-charter.md"), "用户文件\n", "utf8")
    const conflict = syncCharterPointers(conflictRoot, { agents: ["trae"] })
    expect(conflict.items[0]?.action).toBe("conflict")
    expect(conflict.failed).toBe(1)
    expect(readFileSync(join(conflictRoot, ".trae", "rules", "toolkit-charter.md"), "utf8")).toBe("用户文件\n")
  })

  it("标记损坏时报错且不覆盖", () => {
    const root = tempDir("fxts-tk-charter-pointer-")
    makeCharter(root)
    const file = join(root, "CLAUDE.md")
    const broken = `${CHARTER_POINTER_START}\n\n用户内容\n`
    writeFileSync(file, broken, "utf8")
    const report = syncCharterPointers(root, { agents: ["claude-code"] })
    expect(report.items[0]?.action).toBe("error")
    expect(report.failed).toBe(1)
    expect(readFileSync(file, "utf8")).toBe(broken)
  })

  it("manual agent 不写文件；同路径多 agent 去重只写一次", () => {
    const root = tempDir("fxts-tk-charter-pointer-")
    makeCharter(root)
    const manual = syncCharterPointers(root, { agents: ["workbuddy"] })
    expect(manual.items[0]?.action).toBe("manual")
    expect(manual.written).toBe(0)
    expect(existsSync(join(root, ".workbuddy"))).toBe(false)

    const shared = syncCharterPointers(root, { agents: ["codex", "opencode"] })
    expect(shared.items).toHaveLength(1)
    expect(shared.items[0]?.agents).toEqual(["codex", "opencode"])
    expect(shared.written).toBe(1)
    expect(existsSync(join(root, "AGENTS.md"))).toBe(true)
  })

  it("预演不写盘；只读检测未启用、已同步、漂移与缺失", () => {
    const root = tempDir("fxts-tk-charter-pointer-")
    makeCharter(root)
    const dry = syncCharterPointers(root, { agents: ["claude-code"], dryRun: true })
    expect(dry.dryRun).toBe(true)
    expect(dry.written).toBe(0)
    expect(dry.items[0]?.action).toBe("create")
    expect(existsSync(join(root, "CLAUDE.md"))).toBe(false)

    const none = inspectCharterPointers(root)
    expect(none.enabled).toBe(false)
    expect(none.agents).toEqual([])
    expect(none.drift).toEqual([])

    syncCharterPointers(root, { agents: ["claude-code"] })
    const synced = inspectCharterPointers(root)
    expect(synced.enabled).toBe(true)
    expect(synced.drift).toEqual([])
    expect(synced.agents[0]?.status).toBe("synced")

    const file = join(root, "CLAUDE.md")
    writeFileSync(file, readFileSync(file, "utf8").replace("项目公约读取（兜底）", "被手改"), "utf8")
    const drifted = inspectCharterPointers(root)
    expect(drifted.drift).toHaveLength(1)
    expect(drifted.agents[0]?.status).toBe("drift")

    // 区块不在文件顶部（旧版追加在末尾）按前置口径判漂移
    const tailRoot = tempDir("fxts-tk-charter-pointer-")
    makeCharter(tailRoot)
    const tailFile = join(tailRoot, "CLAUDE.md")
    writeFileSync(tailFile, `# 用户内容\n\n${renderCharterPointer()}\n`, "utf8")
    const tailDrift = inspectCharterPointers(tailRoot)
    expect(tailDrift.drift).toHaveLength(1)
    expect(tailDrift.agents[0]?.status).toBe("drift")

    const missing = inspectCharterPointers(root, { agents: ["gemini-cli"] })
    expect(missing.drift).toHaveLength(1)
    expect(missing.agents[0]?.status).toBe("missing")

    const manual = inspectCharterPointers(root, { agents: ["workbuddy"] })
    expect(manual.agents[0]?.status).toBe("manual")
    expect(manual.drift).toEqual([])
  })

  it("charterStatus 带指针状态；漂移计入告警", () => {
    const root = tempDir("fxts-tk-charter-pointer-")
    makeCharter(root)
    const before = charterStatus(root)
    expect(before.pointer.enabled).toBe(false)
    expect(before.items.some((item) => item.message.includes("项目公约指针漂移"))).toBe(false)

    syncCharterPointers(root, { agents: ["claude-code"] })
    const synced = charterStatus(root)
    expect(synced.pointer.enabled).toBe(true)
    expect(synced.pointer.drift).toEqual([])

    const file = join(root, "CLAUDE.md")
    writeFileSync(file, readFileSync(file, "utf8").replace("项目公约读取（兜底）", "被手改"), "utf8")
    const drifted = charterStatus(root)
    expect(drifted.pointer.drift).toHaveLength(1)
    expect(drifted.items.some((item) => item.message.includes("项目公约指针漂移"))).toBe(true)
    expect(drifted.warnings).toBeGreaterThan(0)
  })
})
