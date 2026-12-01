// 计划表：固定列渲染、哈希与临时文件展示即删
import { describe, expect, it } from "vitest"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parsePlanRows, planHash, removePlanTemp, renderPlanTable, writePlanTemp } from "../tasks/plan"
import { tempDir } from "./helpers"

describe("计划表临时渲染", () => {
  it("渲染固定列并按传入顺序编号", () => {
    const rows = parsePlanRows(["R1|原句一|任务甲|写文件|待执行", "R2|原句二|任务乙|只读|待执行"])
    const table = renderPlanTable(rows)
    expect(table).toContain("| 顺序 | 需求 ID | 原始指令 | 任务 | 授权 | 状态 |")
    expect(table).toContain("| 1 | R1 | 原句一 | 任务甲 | 写文件 | 待执行 |")
    expect(table).toContain("| 2 | R2 | 原句二 | 任务乙 | 只读 | 待执行 |")
  })

  it("哈希稳定且只取 12 位", () => {
    const table = renderPlanTable(parsePlanRows(["R1|原句|任务|写文件|待执行"]))
    expect(planHash(table)).toMatch(/^[0-9a-f]{12}$/)
    expect(planHash(table)).toBe(planHash(table))
  })

  it("临时文件落 .toolkit/cache/plan，删除后不留计划文件", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    mkdirSync(join(dir, "docs"), { recursive: true })
    const table = renderPlanTable(parsePlanRows(["R1|原句|任务|写文件|待执行"]))
    const hash = planHash(table)
    const file = writePlanTemp(dir, hash, table)
    expect(file.replace(/\\/g, "/")).toContain("/.toolkit/cache/plan/")
    expect(existsSync(file)).toBe(true)
    removePlanTemp(file)
    expect(existsSync(file)).toBe(false)
  })

  it("缺少必填列时报错", () => {
    expect(() => parsePlanRows(["R1||任务"])).toThrow("缺少必填列")
  })
})
