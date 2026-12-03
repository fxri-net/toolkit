// 计划表：固定列渲染、哈希、缓存保留、恢复重印与过期校验
import { describe, expect, it } from "vitest"
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import {
  PLAN_TTL_MS,
  ackPlan,
  isPlanAcked,
  parsePlanHash,
  parsePlanPositionLine,
  parsePlanRows,
  parsePlanTable,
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
    const rows = parsePlanRows(["R1|任务甲|原句一|执行|写文件|待执行", "R2|任务乙|原句二|执行|只读|待执行"])
    const table = renderPlanTable(rows)
    expect(table).toContain("| 顺序 | 需求 ID | 任务 | 原始指令 | 执行方式 | 授权 | 状态 |")
    expect(table).toContain("| 1 | R1 | 任务甲 | 原句一 | 执行 | 写文件 | 待执行 |")
    expect(table).toContain("| 2 | R2 | 任务乙 | 原句二 | 执行 | 只读 | 待执行 |")
  })

  it("哈希稳定且只取 12 位", () => {
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|执行|写文件|待执行"]))
    expect(planHash(table)).toMatch(/^[0-9a-f]{12}$/)
    expect(planHash(table)).toBe(planHash(table))
  })

  it("临时文件落 .toolkit/cache/plan，按 日期-哈希 命名，删除后不留计划文件", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    mkdirSync(join(dir, "docs"), { recursive: true })
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|执行|写文件|待执行"]))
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

  it("执行方式只接受闭集，非法值报错", () => {
    expect(() => parsePlanRows(["R1|任务|原句|随便|已授权|待办"])).toThrow("执行方式非法")
    expect(parsePlanRows(["R1|任务|原句|仅建档|已授权|待办"])[0]?.action).toBe("仅建档")
  })

  it("计划缓存可按哈希读取，过期后返回 null", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|执行|写文件|待执行"]))
    const hash = planHash(table)
    writePlanTemp(dir, hash, table)
    expect(readPlanTable(dir, hash)).toBe(table.trim())
    expect(readPlanTable(dir, hash, Date.now() + PLAN_TTL_MS + 1000)).toBeNull()
    expect(readPlanTable(dir, "不存在")).toBeNull()
  })

  it("过期清理删旧留新，仍被引用的缓存跳过", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|执行|写文件|待执行"]))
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
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|执行|写文件|待执行"]))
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
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|执行|写文件|待执行"]))
    const hash = planHash(table)
    writePlanTemp(dir, hash, table)
    const id = planIdFor(dir, hash)
    expect(id).toMatch(new RegExp(`^\\d{8}-${hash}$`))
    expect(readPlanTable(dir, id)).toBe(table.trim())
  })

  it("解析计划表时校验七列结构，旧六列被拒", () => {
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|执行|写文件|待执行"]))
    const parsed = parsePlanTable(table)
    expect(parsed.error).toBeUndefined()
    expect(parsed.rows[0]).toMatchObject({ order: 1, requirement: "R1", action: "执行", authorization: "写文件" })
    const legacy = ["| 顺序 | 需求 ID | 任务 | 原始指令 | 授权 | 状态 |", "| --- | --- | --- | --- | --- | --- |", "| 1 | R1 | 任务 | 原句 | 已授权 | 待办 |"].join("\n")
    expect(parsePlanTable(legacy).error).toContain("列结构不符")
  })

  it("已展示标记按哈希记录，并与计划缓存一同过期", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|执行|写文件|待执行"]))
    const hash = planHash(table)
    expect(isPlanAcked(dir, hash)).toBe(false)
    ackPlan(dir, hash)
    expect(isPlanAcked(dir, hash)).toBe(true)
    expect(isPlanAcked(dir, hash, Date.now() + PLAN_TTL_MS + 1000)).toBe(false)
  })

  it("计划位置行只接受合法的第 N 个共 M 个", () => {
    expect(parsePlanPositionLine("> 计划位置：第 2 个（共 7 个）；前置：无；后继：无")).toEqual({ current: 2, total: 7 })
    expect(parsePlanPositionLine("> 计划位置：待排期")).toBeNull()
    expect(parsePlanPositionLine("> 计划位置：第 8 个（共 7 个）")).toBeNull()
  })
})
