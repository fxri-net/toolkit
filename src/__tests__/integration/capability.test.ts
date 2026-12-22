// 能力复读：简报各段直接读单一真源，旧路径别名不混入命令组
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { buildCapabilityReport, printCapabilityReport } from "../../capability"

describe("能力简报", () => {
  it("技能、概念、规则与命令组来自包内真源", () => {
    const report = buildCapabilityReport()
    const skill = report.skills.find((item) => item.name === "fxri-plan-recap")
    expect(skill).toBeDefined()
    const frontmatter = readFileSync(join(process.cwd(), "skills", "fxri-plan-recap", "SKILL.md"), "utf8")
    expect(skill?.version).toBe(/metadata:\s*\n(?:.*\n)*?\s+version:\s*"([^"]+)"/.exec(frontmatter)?.[1])

    const concept = report.concepts.find((item) => item.id === "single-source")
    expect(concept?.name).toBe("单一真源")
    expect(report.rules.map((item) => item.id)).toContain("core")

    const task = report.commands.find((item) => item.name === "task")
    expect(task?.subcommands).toEqual(expect.arrayContaining(["init", "archive", "check"]))
    // 旧路径别名已标记 deprecatesTo，不应作为独立命令组出现
    expect(report.commands.map((item) => item.name)).not.toContain("tasks")
    expect(report.commands.map((item) => item.name)).toContain("capability")
  })

  it("--brief 只列名称与版本，不展开摘要", () => {
    const report = buildCapabilityReport()
    const log = vi.spyOn(console, "log").mockImplementation(() => {})
    let text = ""
    try {
      printCapabilityReport(report, { brief: true })
      // mockRestore 会清空调用记录，先在还原前取文本
      text = log.mock.calls.map((call) => String(call[0] ?? "")).join("\n")
    } finally {
      log.mockRestore()
    }
    expect(text).toContain("fxri-plan-recap")
    expect(text).toContain("single-source｜单一真源")
    expect(text).not.toContain("工作记忆的生命周期管理") // 摘要首句在 brief 模式不出现
  })
})
