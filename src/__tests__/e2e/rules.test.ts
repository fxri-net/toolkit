// 规则模块化单测：清单校验、组合顺序、锚点取值、缓存与剪贴板
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { setHomeDirForTest } from "../../config"
import { composeSkipMessages } from "../../commands/rule"
import { composeRules, listRules, loadRuleModules, loadRuleset } from "../../rule"
import { CLIP_FILE_ENV, clipboardCommands, copyToClipboard, osc52Sequence, writeOsc52, writeToTty } from "../../rule/clipboard"
import { clearRulesSelection, readRulesSelection, rulesSelectionPath, writeRulesSelection } from "../../rule/cache"
import { acquireRulesLock } from "../../rule/lock"
import { CUSTOM_PRESET, defaultPreset } from "../../rule/select"
import { RULE_LOCK_FILE, RULES_SOURCE_FILE, RULE_STATE_FILE } from "../../rule/source"
import { loadRuleTargetDefs } from "../../rule/targets"
import { tempDir } from "../helpers"

let home = ""

beforeEach(() => {
  home = tempDir("fxts-tk-rules-")
  setHomeDirForTest(home)
})

afterEach(() => {
  setHomeDirForTest(undefined)
  rmSync(home, { recursive: true, force: true })
})

describe("规则落点注册表", () => {
  it("agent 均存在，专用落点带 toolkit- 前缀，固定入口豁免", () => {
    const defs = loadRuleTargetDefs()
    expect(defs.length).toBeGreaterThan(0)
    for (const def of defs) {
      if ((def.type === "link" || def.type === "render") && !def.fixed) {
        expect(def.path.split("/").pop()?.startsWith("toolkit-")).toBe(true)
      }
    }
    expect(RULES_SOURCE_FILE.startsWith("toolkit-")).toBe(true)
    expect(RULE_STATE_FILE.startsWith(".toolkit-")).toBe(true)
    expect(RULE_LOCK_FILE.startsWith(".toolkit-")).toBe(true)
    expect(defs.some((def) => def.agents.includes("codebuddy"))).toBe(true)
    expect(defs.some((def) => def.agents.includes("workbuddy"))).toBe(false)
    const byAgent = new Map(defs.map((def) => [def.agents[0], def]))
    expect(byAgent.get("codebuddy")?.type).toBe("frontmatter")
    for (const agent of ["codex", "opencode", "github-copilot", "windsurf"]) {
      expect(byAgent.get(agent)?.type, `${agent} 规则落点应为托管区块`).toBe("block")
    }
  })
})

describe("规则清单与模块", () => {
  it("清单包含 6 个模块，id 唯一且首行锚点合法", () => {
    const ruleset = loadRuleset()
    const modules = loadRuleModules()
    expect(ruleset.modules.map((mod) => mod.id)).toEqual(["role", "core", "output", "workflow", "commit", "usage"])
    expect(modules).toHaveLength(6)
    for (const mod of modules) {
      expect(mod.anchor, `${mod.id} 锚点格式`).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
      expect(mod.body.length).toBeGreaterThan(0)
    }
  })

  it("清单使用 schemaVersion 字符串，不再保留旧 schema 键", () => {
    const raw = JSON.parse(readFileSync("templates/rules/ruleset.json", "utf8")) as Record<string, unknown>
    expect(raw.schemaVersion).toBe("1.0")
    expect(raw).not.toHaveProperty("schema")
    expect(loadRuleset().schemaVersion).toBe("1.0")
  })

  it("清单多处错误一次全部报出", () => {
    const dir = tempDir("fxts-tk-ruleset-bad-")
    writeFileSync(
      join(dir, "ruleset.json"),
      JSON.stringify({
        schemaVersion: "1.0",
        modules: [{ id: "a", title: "A", summary: "a", file: "a.md" }, { bad: true }],
        presets: { p: { label: "P", summary: "p", modules: ["missing"] } },
        pages: [{ page: "x", modules: ["nope"] }],
      }),
      "utf8",
    )
    let message = ""
    try {
      loadRuleset(dir)
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain("不合法的模块条目")
    expect(message).toContain("未知模块")
    rmSync(dir, { recursive: true, force: true })
  })

  it("推荐与全量预设组成固定，极简预设已移除", () => {
    const ruleset = loadRuleset()
    expect(ruleset.presets.minimal).toBeUndefined()
    expect(ruleset.presets.recommended?.modules).toEqual(["role", "core", "output", "workflow", "commit"])
    expect(ruleset.presets.full?.modules).toEqual(["role", "core", "output", "workflow", "commit", "usage"])
    expect(ruleset.presets.complete).toBeUndefined()
    // 预设说明供交互与文档派生：显示名非空，说明写清适合谁
    for (const [name, preset] of Object.entries(ruleset.presets)) {
      expect(preset.label, `预设 ${name} 缺少显示名`).not.toBe("")
      expect(preset.summary, `预设 ${name} 缺少说明`).not.toBe("")
    }
  })

  it("组合顺序按传入 id，锚点取最大值", () => {
    const text = composeRules(["usage", "core"])
    const lines = text.split("\n")
    // 期望值取参与模块真源的锚点最大值：锚点随规则变更递增，不在测试里写死具体时刻
    const anchors = loadRuleModules()
      .filter((mod) => mod.id === "usage" || mod.id === "core")
      .map((mod) => mod.anchor)
      .sort()
    expect(lines[0]).toContain(anchors[anchors.length - 1])
    expect(text.indexOf("## 技能使用情况")).toBeLessThan(text.indexOf("## 代码与数据规范"))
    // 锚点与顺序无关
    expect(composeRules(["core", "usage"]).split("\n")[0]).toBe(lines[0])
  })

  it("重复模块保留首次位置，空选择与未知模块报错", () => {
    const text = composeRules(["output", "core", "output"])
    expect(text.indexOf("## 输出与表达")).toBeLessThan(text.indexOf("## 代码与数据规范"))
    expect(text.match(/## 输出与表达/g)).toHaveLength(1)
    expect(() => composeRules([])).toThrow("至少选择一个规则模块")
    expect(() => composeRules(["absent"])).toThrow("未知规则模块「absent」")
  })

  it("--no-anchor 等价只输出正文", () => {
    const text = composeRules(["core"], { anchor: false })
    expect(text.startsWith("> 规则更新时间")).toBe(false)
    expect(text.startsWith("## 代码与数据规范")).toBe(true)
  })

  it("工作流单独组合以二级标题开头", () => {
    expect(composeRules(["workflow"], { anchor: false }).startsWith("## 工作流")).toBe(true)
  })

  it("listRules 返回预设归属与当前锚点", () => {
    const listed = listRules()
    const workflow = listed.modules.find((mod) => mod.id === "workflow")
    const core = listed.modules.find((mod) => mod.id === "core")
    const coreAnchor = loadRuleModules().find((mod) => mod.id === "core")?.anchor
    expect(workflow?.presets).toEqual(expect.arrayContaining(["recommended", "full"]))
    expect(core?.presets).toEqual(expect.arrayContaining(["recommended", "full"]))
    expect(core?.anchor).toBe(coreAnchor)
  })
})

describe("规则组合缓存", () => {
  it("写入后往返读取，清空后不可再读", () => {
    expect(readRulesSelection()).toBeNull()
    writeRulesSelection(["workflow", "core"])
    expect(readRulesSelection()).toEqual({ schemaVersion: "1.0", modules: ["workflow", "core"] })
    const persisted = JSON.parse(readFileSync(rulesSelectionPath(), "utf8")) as Record<string, unknown>
    expect(persisted.schemaVersion).toBe("1.0")
    expect(persisted).not.toHaveProperty("schema")
    expect(clearRulesSelection()).toBe(true)
    expect(readRulesSelection()).toBeNull()
    expect(clearRulesSelection()).toBe(false)
  })

  it("读写都去重，并剔除缓存中的未知模块 id", () => {
    writeRulesSelection(["core", "core", "output"])
    expect(readRulesSelection(["core", "output", "workflow"])).toEqual({ schemaVersion: "1.0", modules: ["core", "output"] })
    mkdirSync(dirname(rulesSelectionPath()), { recursive: true })
    writeFileSync(rulesSelectionPath(), JSON.stringify({ schema: 1, modules: ["core", "absent"] }), "utf8")
    expect(readRulesSelection(["core", "output"])).toEqual({ schemaVersion: "1.0", modules: ["core"] })
  })

  it("已废弃模块 id 不保留兼容迁移，按未知 id 忽略并告警", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    mkdirSync(dirname(rulesSelectionPath()), { recursive: true })
    writeFileSync(rulesSelectionPath(), JSON.stringify({ schema: 1, modules: ["workflow", "practices"] }), "utf8")
    expect(readRulesSelection(["workflow", "core"])).toEqual({ schemaVersion: "1.0", modules: ["workflow"] })
    expect(warn).toHaveBeenCalled()
    const persisted = JSON.parse(readFileSync(rulesSelectionPath(), "utf8")) as { modules: string[] }
    expect(persisted.modules).toEqual(["workflow"])
    warn.mockRestore()
  })

  it("记录预设名，自定义组合不残留旧预设", () => {
    writeRulesSelection(["workflow"], "recommended")
    expect(readRulesSelection()).toEqual({ schemaVersion: "1.0", modules: ["workflow"], preset: "recommended" })
    writeRulesSelection(["workflow", "core"])
    expect(readRulesSelection()).toEqual({ schemaVersion: "1.0", modules: ["workflow", "core"] })
  })

  it("交互默认预设：缓存预设仍存在时沿用，否则自定义或推荐", () => {
    const presets = loadRuleset().presets
    const custom = { modules: ["workflow"] }
    const withPreset = { modules: ["workflow"], preset: "recommended" }
    const stalePreset = { modules: ["workflow"], preset: "absent" }
    expect(defaultPreset(null, presets)).toBe("recommended")
    expect(defaultPreset(custom, presets)).toBe(CUSTOM_PRESET)
    expect(defaultPreset(withPreset, presets)).toBe("recommended")
    // 预设已从清单移除时回落到自定义
    expect(defaultPreset(stalePreset, presets)).toBe(CUSTOM_PRESET)
  })
})

describe("剪贴板命令", () => {
  it("平台候选命令顺序固定", () => {
    expect(clipboardCommands("win32")[0]?.[0]).toBe("powershell")
    // clip 走 ANSI 通道会乱码，不再作为兜底
    expect(clipboardCommands("win32")).toHaveLength(1)
    expect(clipboardCommands("darwin")).toEqual([["pbcopy"]])
    expect(clipboardCommands("linux")).toEqual([["wl-copy"], ["xclip", "-selection", "clipboard"]])
  })

  it("Linux 按显示环境排序：仅 X11 时 xclip 优先，其余 wl-copy 优先", () => {
    expect(clipboardCommands("linux", { DISPLAY: ":0" })).toEqual([["xclip", "-selection", "clipboard"], ["wl-copy"]])
    expect(clipboardCommands("linux", { WAYLAND_DISPLAY: "wayland-0" })).toEqual([["wl-copy"], ["xclip", "-selection", "clipboard"]])
    expect(clipboardCommands("linux", { DISPLAY: ":0", WAYLAND_DISPLAY: "wayland-0" })).toEqual([["wl-copy"], ["xclip", "-selection", "clipboard"]])
  })

  it("Windows 经 UTF-8 临时文件传给 PowerShell，调用后清理", () => {
    let capturedText = ""
    let capturedPath = ""
    const fake = ((_command: string, _args: string[], options: { env?: NodeJS.ProcessEnv }) => {
      capturedPath = options.env?.[CLIP_FILE_ENV] ?? ""
      capturedText = readFileSync(capturedPath, "utf8")
      return { status: 0 }
    }) as unknown as typeof import("node:child_process").spawnSync
    const result = copyToClipboard("规则更新时间：2026-11-21 中文", "win32", fake)
    expect(result.ok).toBe(true)
    expect(result.label).toBe("powershell")
    expect(result.command).toContain("powershell")
    expect(capturedText).toBe("规则更新时间：2026-11-21 中文")
    expect(existsSync(capturedPath)).toBe(false)
  })

  it("首个成功命令即返回；全部失败返回错误", () => {
    const success = copyToClipboard("text", "linux", (() => ({ status: 0 })) as unknown as typeof import("node:child_process").spawnSync)
    expect(success.ok).toBe(true)
    expect(success.label).toBe("wl-copy")
    expect(success.command).toContain("wl-copy")
    const failure = copyToClipboard(
      "text",
      "linux",
      (() => ({ status: 1, error: new Error("not found") })) as unknown as typeof import("node:child_process").spawnSync,
      () => false,
    )
    expect(failure.ok).toBe(false)
    expect(failure.error).toContain("wl-copy")
    expect(failure.error).toContain("OSC 52")
  })

  it("OSC 52 序列为 ESC ] 52 ; c ; base64 BEL", () => {
    const esc = String.fromCharCode(27)
    const bel = String.fromCharCode(7)
    expect(osc52Sequence("text")).toBe(`${esc}]52;c;dGV4dA==${bel}`)
  })

  it("writeOsc52 把序列交给写入器并返回其结果", () => {
    const esc = String.fromCharCode(27)
    const bel = String.fromCharCode(7)
    const written: string[] = []
    expect(writeOsc52("text", (sequence) => {
      written.push(sequence)
      return true
    })).toBe(true)
    expect(written).toEqual([`${esc}]52;c;dGV4dA==${bel}`])
    expect(writeOsc52("text", () => false)).toBe(false)
  })

  it("writeToTty 在 Windows 或无控制终端时返回 false，成功写入时返回 true", () => {
    expect(writeToTty("seq", { platform: "win32", stderr: { isTTY: false, write: () => undefined } })).toBe(false)
    expect(writeToTty("seq", {
      platform: "linux",
      open: () => {
        throw new Error("no tty")
      },
    })).toBe(false)
    const written: string[] = []
    let closed = false
    expect(writeToTty("seq", {
      platform: "linux",
      open: () => 3,
      write: (_fd, data) => {
        written.push(data)
        return data.length
      },
      close: () => {
        closed = true
      },
    })).toBe(true)
    expect(written).toEqual(["seq"])
    expect(closed).toBe(true)
    expect(writeToTty("seq", {
      platform: "linux",
      open: () => 3,
      write: () => 3,
      close: () => {
        throw new Error("close failed")
      },
    })).toBe(true)
  })

  it("writeToTty 在 Windows 仅 stderr 为 TTY 时写入", () => {
    const written: string[] = []
    expect(writeToTty("seq", {
      platform: "win32",
      stderr: {
        isTTY: true,
        write: (chunk) => {
          written.push(chunk)
        },
      },
    })).toBe(true)
    expect(written).toEqual(["seq"])
    expect(writeToTty("seq", {
      platform: "win32",
      stderr: {
        isTTY: true,
        write: () => {
          throw new Error("write failed")
        },
      },
    })).toBe(false)
  })

  it("原生剪贴板失败时回落 OSC 52", () => {
    const osc52Calls: string[] = []
    const result = copyToClipboard(
      "text",
      "linux",
      (() => ({ status: 1, error: new Error("not found") })) as unknown as typeof import("node:child_process").spawnSync,
      (value) => {
        osc52Calls.push(value)
        return true
      },
    )
    expect(result).toMatchObject({ ok: true, via: "osc52", label: "osc52" })
    expect(osc52Calls).toEqual(["text"])
  })

  it("原生与 OSC 52 都失败时返回错误明细", () => {
    const result = copyToClipboard(
      "text",
      "linux",
      (() => ({ status: 1, error: new Error("not found") })) as unknown as typeof import("node:child_process").spawnSync,
      () => false,
    )
    expect(result.ok).toBe(false)
    expect(result.error).toContain("wl-copy")
    expect(result.error).toContain("OSC 52")
  })

  it("Windows 原生剪贴板失败时回落 OSC 52", () => {
    const osc52Calls: string[] = []
    const result = copyToClipboard(
      "text",
      "win32",
      (() => ({ status: 1, error: new Error("clipboard unavailable") })) as unknown as typeof import("node:child_process").spawnSync,
      (value) => {
        osc52Calls.push(value)
        return true
      },
    )
    expect(result).toMatchObject({ ok: true, via: "osc52", label: "osc52" })
    expect(osc52Calls).toEqual(["text"])
  })

  it("Windows 原生与 OSC 52 都失败时返回错误明细", () => {
    const result = copyToClipboard(
      "text",
      "win32",
      (() => ({ status: 1, error: new Error("clipboard unavailable") })) as unknown as typeof import("node:child_process").spawnSync,
      () => false,
    )
    expect(result.ok).toBe(false)
    expect(result.error).toContain("powershell")
    expect(result.error).toContain("OSC 52")
  })

  it("Linux 调用忽略 stdout/stderr 管道，避免后台进程继承管道阻塞", () => {
    const calls: Array<{ command: string; options: { input?: string; stdio?: unknown } }> = []
    const fake = ((command: string, _args: string[], options: { input?: string; stdio?: unknown }) => {
      calls.push({ command, options })
      return { status: 0 }
    }) as unknown as typeof import("node:child_process").spawnSync
    const result = copyToClipboard("text", "linux", fake)
    expect(result.ok).toBe(true)
    expect(calls[0]?.command).toBe("wl-copy")
    expect(calls[0]?.options.input).toBe("text")
    expect(calls[0]?.options.stdio).toEqual(["pipe", "ignore", "ignore"])
  })
})

describe("rule compose 剪贴板失败提示", () => {
  it("原生复制成功时提示仅保留复制", () => {
    expect(composeSkipMessages({ ok: true, via: "native" })).toEqual({
      prompt: "同步到哪些 Agent 的全局规则？（ESC 跳过，仅保留复制）",
      skipped: "已跳过写入；规则文本已复制，可手动粘贴",
    })
  })

  it("OSC 52 成功时提示已发送复制请求", () => {
    expect(composeSkipMessages({ ok: true, via: "osc52" })).toEqual({
      prompt: "同步到哪些 Agent 的全局规则？（ESC 跳过，仅保留复制）",
      skipped: "已跳过写入；已通过终端 OSC 52 发送复制请求，可尝试粘贴",
    })
  })

  it("复制失败时提示仅保留输出，不误称已复制", () => {
    expect(composeSkipMessages({ ok: false })).toEqual({
      prompt: "同步到哪些 Agent 的全局规则？（ESC 跳过，仅保留输出）",
      skipped: "已跳过写入；规则文本已输出到 stdout，可手动复制",
    })
  })
})

describe("规则操作锁", () => {
  it("刚创建但内容尚未写完的锁视为占用，不误删接管", () => {
    const file = join(home, ".agents", RULE_LOCK_FILE)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, "", "utf8")
    expect(() => acquireRulesLock(file)).toThrow(/锁被占用/)
    expect(existsSync(file)).toBe(true)
  })

  it("陈旧且内容不可解析的锁按年龄接管", () => {
    const file = join(home, ".agents", RULE_LOCK_FILE)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, "{broken", "utf8")
    const old = new Date(Date.now() - 10 * 60 * 1000)
    utimesSync(file, old, old)
    const release = acquireRulesLock(file)
    release()
    expect(existsSync(file)).toBe(false)
  })
})
