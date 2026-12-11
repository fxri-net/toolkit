// 入口壳模板守门：正文变化会在这里以快照差异暴露，防「改了文案忘了抬版本」的静默漂移
// 确认改动后运行 pnpm bump:entry-version（次版本 +1 并刷新快照）；结构变更请人工改主版本
import { describe, expect, it } from "vitest"
import { buildEntryShell } from "../conventions/entry"

// 快照忽略版本标记：抬版本本身不应改变模板，只有正文改写才应产生差异
const normalize = (shell: string) => shell.replace(/toolkit-conventions-entry: v[\d.]+/, "toolkit-conventions-entry: v<version>")

describe("入口壳模板", () => {
  it("正文与快照一致；改正文请运行 pnpm bump:entry-version", () => {
    expect(normalize(buildEntryShell())).toMatchSnapshot()
  })

  it("含何时使用与默认约束，段落顺序与 plan 系列一致，且保持极薄", () => {
    const shell = buildEntryShell()
    expect(shell).toContain("**何时使用**：在本项目内进行任何操作之前")
    expect(shell).toContain("**默认约束**：未读目标项目的规范索引")
    expect(shell).toContain("**跨项目口径**：规范按被操作对象所属项目生效")
    expect(shell).toContain("plan 系列技能管流程")
    // 段落顺序：何时使用 → 取用顺序 → 默认约束 → 跨项目口径 → 退出说明
    const at = (text: string) => shell.indexOf(text)
    expect(at("**何时使用**")).toBeLessThan(at("按以下顺序取用"))
    expect(at("按以下顺序取用")).toBeLessThan(at("**默认约束**"))
    expect(at("**默认约束**")).toBeLessThan(at("**跨项目口径**"))
    expect(at("**跨项目口径**")).toBeLessThan(at("不属于任何项目的纯闲聊直接退出"))
    // 极薄：非空行不超过 17 行（新增目标范围与跨项目路由职责），且不搬条文正文
    expect(shell.split("\n").filter((line) => line.trim() !== "").length).toBeLessThanOrEqual(17)
    expect(shell).not.toContain("## ")
  })
})
