// 计划门禁：建档 / 转进行中 / 验收提交共用的开始校验、租约与引用收集
import { describe, expect, it } from "vitest"
import { utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { PLAN_TTL_MS, parsePlanRows, planHash, planIdFor, renderPlanTable, writePlanTemp } from "../tasks/plan"
import { assertPlanLease, assertPlanStart, checkPlanLease, collectReferencedPlanHashes, resumePlan, showPlan } from "../tasks/plan-gate"
import { tempDir, writeActiveTask, writeArchiveFile } from "./helpers"

// 项目根 + 任务区 + 计划缓存：门禁的三个前置条件一次备齐
function setup() {
  const root = tempDir("fxts-tk-plan-gate-")
  writeFileSync(join(root, "package.json"), "{}\n")
  const tasksDir = join(root, ".tasks")
  const table = renderPlanTable(parsePlanRows(["R1|任务|原句|已授权|待办"]))
  const hash = planHash(table)
  const file = writePlanTemp(root, hash, table)
  const id = planIdFor(root, hash)
  writeActiveTask(tasksDir, "20261202-唐启云-任务.md", { body: `> 计划：${id}` })
  return { root, tasksDir, table, hash, id, file }
}

describe("计划门禁：开始", () => {
  it("建档缺标识或缓存过期即拒绝", () => {
    const ctx = setup()
    expect(() => assertPlanStart({ cwd: ctx.root, tasksDir: ctx.tasksDir })).toThrow("--plan-hash")
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(ctx.file, stale, stale)
    expect(() => assertPlanStart({ cwd: ctx.root, tasksDir: ctx.tasksDir, planId: ctx.id })).toThrow("不存在或已过期")
  })

  it("转进行中要求标识与任务档一致，裸哈希被拒", () => {
    const ctx = setup()
    expect(() =>
      assertPlanStart({ cwd: ctx.root, tasksDir: ctx.tasksDir, planId: "20261202-abcdef123456", content: "> 计划：20261202-123456abcdef" }),
    ).toThrow("不一致")
    expect(() => assertPlanStart({ cwd: ctx.root, tasksDir: ctx.tasksDir, content: `> 计划：${ctx.id}` })).toThrow("须提供 --plan-hash")
    expect(() => assertPlanStart({ cwd: ctx.root, tasksDir: ctx.tasksDir, planId: ctx.hash, content: `> 计划：${ctx.id}` })).toThrow("格式非法")
    const started = assertPlanStart({ cwd: ctx.root, tasksDir: ctx.tasksDir, planId: ctx.id, content: `> 计划：${ctx.id}` })
    expect(started.external).toBe(false)
    expect(started.planId).toBe(ctx.id)
  })

  it("计划表仍为待授权时拒绝转进行中", () => {
    const root = tempDir("fxts-tk-plan-gate-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const tasksDir = join(root, ".tasks")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|待授权|待办"]))
    const hash = planHash(table)
    writePlanTemp(root, hash, table)
    const id = planIdFor(root, hash)
    expect(() => assertPlanStart({ cwd: root, tasksDir, planId: id, content: `> 计划：${id}` })).toThrow("待授权")
  })
})

describe("计划门禁：租约兜底", () => {
  it("租约过期后拒绝，重印续租后放行", () => {
    const ctx = setup()
    const content = `> 计划：${ctx.id}`
    expect(checkPlanLease({ cwd: ctx.root, tasksDir: ctx.tasksDir, content })).toEqual({ ok: true })
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(ctx.file, stale, stale)
    expect(checkPlanLease({ cwd: ctx.root, tasksDir: ctx.tasksDir, content }).ok).toBe(false)
    expect(() => assertPlanLease({ cwd: ctx.root, tasksDir: ctx.tasksDir, content })).toThrow("task plan --show")
    expect(showPlan(ctx.root, ctx.id)).toBe(ctx.table.trim())
    expect(checkPlanLease({ cwd: ctx.root, tasksDir: ctx.tasksDir, content }).ok).toBe(true)
  })

  it("存量任务无计划哈希时跳过", () => {
    const ctx = setup()
    expect(checkPlanLease({ cwd: ctx.root, tasksDir: ctx.tasksDir, content: "# 存量任务" })).toEqual({ ok: true })
  })
})

describe("计划缓存引用", () => {
  it("收集 active 任务登记的哈希", () => {
    const ctx = setup()
    expect(collectReferencedPlanHashes(ctx.tasksDir).has(ctx.hash)).toBe(true)
  })
})

describe("恢复执行", () => {
  it("重印时按 active 与归档任务当前状态刷新状态列", () => {
    const root = tempDir("fxts-tk-plan-status-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const tasksDir = join(root, ".tasks")
    const table = renderPlanTable(parsePlanRows(["R1|任务一|原句一|写文件|待执行", "R2|任务二|原句二|写文件|待执行"]))
    const hash = planHash(table)
    writePlanTemp(root, hash, table)
    const id = planIdFor(root, hash)
    writeActiveTask(tasksDir, "20261202-唐启云-任务一.md", { status: "进行中", title: "任务一", body: `> 计划：${id}` })
    writeArchiveFile(tasksDir, "2026-12-02", [{ title: "任务二", completed: "2026-12-02 10:00:00", body: `> 计划：${id}` }])
    const resumed = resumePlan({ cwd: root, tasksDir, content: `> 计划：${id}` })
    expect(resumed.table).toContain("| 1 | R1 | 任务一 | 原句一 | 写文件 | 进行中 |")
    expect(resumed.table).toContain("| 2 | R2 | 任务二 | 原句二 | 写文件 | 已完成 |")
  })

  it("按登记标识重印计划表并续租，缺缓存时给出重建提示", () => {
    const ctx = setup()
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(ctx.file, stale, stale)
    const resumed = resumePlan({ cwd: ctx.root, tasksDir: ctx.tasksDir, content: `> 计划：${ctx.id}` })
    expect(resumed.ok).toBe(true)
    expect(resumed.table).toBe(ctx.table.trim())
    // 重印即续租：超期缓存也能恢复
    expect(checkPlanLease({ cwd: ctx.root, tasksDir: ctx.tasksDir, content: `> 计划：${ctx.id}` }).ok).toBe(true)

    const missing = resumePlan({ cwd: ctx.root, tasksDir: ctx.tasksDir, content: "> 计划：20261202-ffffff111111" })
    expect(missing.ok).toBe(false)
    expect(missing.detail).toContain("重新出表")
    expect(resumePlan({ cwd: ctx.root, tasksDir: ctx.tasksDir, content: "# 无计划" }).ok).toBe(false)
  })
})
