// 计划表：固定列渲染、哈希、缓存保留、恢复重印与过期校验
import { describe, expect, it } from "vitest"
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  PLAN_TTL_MS,
  parsePlanHash,
  parsePlanRows,
  planHash,
  planIdFor,
  readPlanTable,
  removePlanTemp,
  renderPlanTable,
  showPlanTable,
  sweepPlanTemps,
  writePlanTemp,
} from "../tasks/plan"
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

  it("临时文件落 .toolkit/cache/plan，按 日期-哈希 命名，删除后不留计划文件", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    mkdirSync(join(dir, "docs"), { recursive: true })
    const table = renderPlanTable(parsePlanRows(["R1|原句|任务|写文件|待执行"]))
    const hash = planHash(table)
    const file = writePlanTemp(dir, hash, table)
    expect(file.replace(/\\/g, "/")).toMatch(/\/\.toolkit\/cache\/plan\/\d{8}-[0-9a-f]{12}\.md$/)
    expect(existsSync(file)).toBe(true)
    removePlanTemp(file)
    expect(existsSync(file)).toBe(false)
  })

  it("缺少必填列时报错", () => {
    expect(() => parsePlanRows(["R1||任务"])).toThrow("缺少必填列")
  })

  it("计划缓存可按哈希读取，过期后返回 null", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|原句|任务|写文件|待执行"]))
    const hash = planHash(table)
    writePlanTemp(dir, hash, table)
    expect(readPlanTable(dir, hash)).toBe(table.trim())
    expect(readPlanTable(dir, hash, Date.now() + PLAN_TTL_MS + 1000)).toBeNull()
    expect(readPlanTable(dir, "不存在")).toBeNull()
  })

  it("过期清理删旧留新，仍被引用的缓存跳过", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|原句|任务|写文件|待执行"]))
    const hash = planHash(table)
    const file = writePlanTemp(dir, hash, table)
    sweepPlanTemps(dir)
    expect(existsSync(file)).toBe(true)
    sweepPlanTemps(dir, Date.now() + PLAN_TTL_MS + 1000, new Set([hash]))
    expect(existsSync(file)).toBe(true)
    sweepPlanTemps(dir, Date.now() + PLAN_TTL_MS + 1000)
    expect(existsSync(file)).toBe(false)
  })

  it("重印读取忽略有效期并续租", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|原句|任务|写文件|待执行"]))
    const hash = planHash(table)
    const file = writePlanTemp(dir, hash, table)
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(file, stale, stale)
    expect(readPlanTable(dir, hash)).toBeNull()
    expect(showPlanTable(dir, hash)).toBe(table.trim())
    // 重印后 mtime 续到当前，租约恢复有效
    expect(readPlanTable(dir, hash)).toBe(table.trim())
  })

  it("计划哈希只认带日期标识", () => {
    expect(parsePlanHash("> 计划：abcdef123456")).toBe("")
    expect(parsePlanHash("> 计划：20261202-abcdef123456")).toBe("abcdef123456")
    expect(parsePlanHash("> 计划：20261202-abcdef123456.md")).toBe("abcdef123456")
    expect(parsePlanHash("> 计划：testplan")).toBe("")
  })

  it("计划标识带日期，可按标识反查缓存", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|原句|任务|写文件|待执行"]))
    const hash = planHash(table)
    writePlanTemp(dir, hash, table)
    const id = planIdFor(dir, hash)
    expect(id).toMatch(new RegExp(`^\\d{8}-${hash}$`))
    expect(readPlanTable(dir, id)).toBe(table.trim())
  })
})
