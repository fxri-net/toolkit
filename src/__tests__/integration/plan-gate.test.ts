// 计划门禁：建档 / 转进行中 / 验收提交共用的开始校验、租约与引用收集
import { describe, expect, it } from "vitest"
import { readFileSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { bumpPlanBoundary, isPlanShown, markPlanShown, PLAN_TTL_MS, parsePlanRows, planDisplayStatus, planHash, planIdFor, recordPlanGrant, renderPlanTable, writePlanTemp } from "../../task/plan"
import { assertPlanLease, assertPlanStart, checkPlanConsistency, checkPlanGrantDisplayed, checkPlanLease, collectReferencedPlanHashes, resumePlan, showPlan } from "../../task/plan-gate"
import { validateTasks } from "../../task/validate"
import { tempDir, grantPlanTable, writeActiveTask, writeArchiveFile } from "../helpers"

// 项目根 + 任务区 + 计划缓存：门禁的三个前置条件一次备齐
function setup() {
  const root = tempDir("fxts-tk-plan-gate-")
  writeFileSync(join(root, "package.json"), "{}\n")
  const taskDir = join(root, ".tasks")
  const draft = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
  const hash = planHash(draft)
  // 授权经 grant 流程记录：授权列与用户原话凭据同时就位
  const table = grantPlanTable(root, hash, draft)
  markPlanShown(root, hash)
  const id = planIdFor(root, hash)
  writeActiveTask(taskDir, "20261202-唐启云-任务.md", { body: `> 计划：${id}` })
  return { root, taskDir, table, hash, id, file: writePlanTemp(root, hash, table) }
}

// 已授权计划：先渲染「待授权」表，再走 grant 流程写授权凭据（授权列不得由出表方预填）
function authorizedPlan(root: string, rows: string[], shown = true, requirements: string[] = ["R1"]) {
  const draft = renderPlanTable(parsePlanRows(rows))
  const hash = planHash(draft)
  const table = grantPlanTable(root, hash, draft, requirements)
  if (shown) markPlanShown(root, hash)
  return { table, hash }
}

describe("计划门禁：授权前置", () => {
  // 待授权版从未确认展示：拒绝授权，避免同一轮先出待授权表又紧跟已授权表
  it("待授权版未确认展示时拒绝授权并给出两条合法路径", () => {
    const root = tempDir("fxts-tk-grant-shown-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const draft = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(draft)
    writePlanTemp(root, hash, draft)
    const result = checkPlanGrantDisplayed({ cwd: root, hash })
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("尚未确认展示")
    expect(result.detail).toContain("--row")
    expect(result.detail).toContain("--shown")
  })

  it("确认展示后放行，重印致确认过期（stale）仍放行", () => {
    const root = tempDir("fxts-tk-grant-shown-ok-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const draft = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(draft)
    writePlanTemp(root, hash, draft)
    markPlanShown(root, hash)
    expect(checkPlanGrantDisplayed({ cwd: root, hash }).ok).toBe(true)
    // 授权列变更等边界推进后旧确认过期（stale）：确认过仍放行，避免长答复 / 重印后误拒
    bumpPlanBoundary(root, hash)
    expect(planDisplayStatus(root, hash)).toBe("stale")
    expect(checkPlanGrantDisplayed({ cwd: root, hash }).ok).toBe(true)
  })
})

describe("计划门禁：开始", () => {
  it("建档缺标识或缓存过期即拒绝", () => {
    const ctx = setup()
    expect(() => assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir })).toThrow("--plan-hash")
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(ctx.file, stale, stale)
    expect(() => assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id })).toThrow("不存在或已过期")
  })

  it("转进行中要求标识与任务档一致，裸哈希被拒", () => {
    const ctx = setup()
    expect(() =>
      assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: "20261202-abcdef123456", content: "> 计划：20261202-123456abcdef" }),
    ).toThrow("不一致")
    expect(() => assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, content: `> 计划：${ctx.id}` })).toThrow("须提供 --plan-hash")
    expect(() => assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.hash, content: `> 计划：${ctx.id}` })).toThrow("格式非法")
    const started = assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content: `> 计划：${ctx.id}` })
    expect(started.external).toBe(false)
    expect(started.planId).toBe(ctx.id)
  })

  it("计划行类型为过程时拒绝建档与转进行中", () => {
    const root = tempDir("fxts-tk-plan-gate-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const { hash } = authorizedPlan(root, ["R1|整理任务|原句|过程|待授权|待执行"])
    const id = planIdFor(root, hash)
    expect(() => assertPlanStart({ cwd: root, taskDir, planId: id, content: `# 整理任务\n\n> 计划：${id}` })).toThrow("过程")
  })

  it("计划表仍为待授权时拒绝转进行中", () => {
    const root = tempDir("fxts-tk-plan-gate-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    writePlanTemp(root, hash, table)
    markPlanShown(root, hash)
    const id = planIdFor(root, hash)
    expect(() => assertPlanStart({ cwd: root, taskDir, planId: id, content: `> 计划：${id}` })).toThrow("待授权")
  })

  it("计划表未确认展示时拒绝建档与转进行中", () => {
    const root = tempDir("fxts-tk-plan-gate-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const draft = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(draft)
    grantPlanTable(root, hash, draft)
    const id = planIdFor(root, hash)
    expect(() => assertPlanStart({ cwd: root, taskDir, planId: id })).toThrow("未确认展示")
    expect(() => assertPlanStart({ cwd: root, taskDir, planId: id, content: `> 计划：${id}` })).toThrow("未确认展示")
    markPlanShown(root, hash)
    expect(assertPlanStart({ cwd: root, taskDir, planId: id, content: `> 计划：${id}` }).external).toBe(false)
  })
})

describe("计划门禁：租约兜底", () => {
  it("租约过期后拒绝，重印续租后放行", () => {
    const ctx = setup()
    const content = `> 计划：${ctx.id}`
    expect(checkPlanLease({ cwd: ctx.root, taskDir: ctx.taskDir, content })).toEqual({ ok: true })
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(ctx.file, stale, stale)
    expect(checkPlanLease({ cwd: ctx.root, taskDir: ctx.taskDir, content }).ok).toBe(false)
    expect(() => assertPlanLease({ cwd: ctx.root, taskDir: ctx.taskDir, content })).toThrow("task plan --show")
    expect(showPlan(ctx.root, ctx.id)).toBe(ctx.table.trim())
    expect(checkPlanLease({ cwd: ctx.root, taskDir: ctx.taskDir, content }).ok).toBe(true)
  })

  it("存量任务无计划哈希时跳过", () => {
    const ctx = setup()
    expect(checkPlanLease({ cwd: ctx.root, taskDir: ctx.taskDir, content: "# 存量任务" })).toEqual({ ok: true })
  })
})

describe("计划缓存引用", () => {
  it("收集 active 任务登记的哈希", () => {
    const ctx = setup()
    expect(collectReferencedPlanHashes(ctx.taskDir).has(ctx.hash)).toBe(true)
  })
})

describe("恢复执行", () => {
  it("重印时按 active 与归档任务当前状态刷新状态列", () => {
    const root = tempDir("fxts-tk-plan-status-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const { hash } = authorizedPlan(root, [
      "R1|任务一|原句一|任务|待授权|待执行",
      "R2|任务二|原句二|任务|待授权|待执行",
    ], true, ["R1", "R2"])
    const id = planIdFor(root, hash)
    writeActiveTask(taskDir, "20261202-唐启云-任务一.md", { status: "进行中", title: "任务一", body: `> 计划：${id}` })
    writeArchiveFile(taskDir, "2026-12-02", [{ title: "任务二", completed: "2026-12-02 10:00:00", body: `> 计划：${id}` }])
    const resumed = resumePlan({ cwd: root, taskDir, content: `> 计划：${id}` })
    expect(resumed.table).toContain("| 1 | R1 | 任务一 | 原句一 | 任务 | 已授权 | 进行中 |")
    expect(resumed.table).toContain("| 2 | R2 | 任务二 | 原句二 | 任务 | 已授权 | 已完成 |")
  })

  it("按登记标识重印计划表并续租，缺缓存时给出重建提示", () => {
    const ctx = setup()
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(ctx.file, stale, stale)
    const resumed = resumePlan({ cwd: ctx.root, taskDir: ctx.taskDir, content: `> 计划：${ctx.id}` })
    expect(resumed.ok).toBe(true)
    expect(resumed.table).toBe(ctx.table.trim())
    // 重印即续租：超期缓存也能恢复
    expect(checkPlanLease({ cwd: ctx.root, taskDir: ctx.taskDir, content: `> 计划：${ctx.id}` }).ok).toBe(true)

    const missing = resumePlan({ cwd: ctx.root, taskDir: ctx.taskDir, content: "> 计划：20261202-ffffff111111" })
    expect(missing.ok).toBe(false)
    expect(missing.detail).toContain("重新出表")
    expect(resumePlan({ cwd: ctx.root, taskDir: ctx.taskDir, content: "# 无计划" }).ok).toBe(false)
  })
})

describe("计划门禁：最新哈希与整表预建档", () => {
  // 两行已授权表：用于预建档与一致性校验
  function twoRowPlan() {
    const root = tempDir("fxts-tk-plan-prefile-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const { table, hash } = authorizedPlan(
      root,
      ["R1|任务甲|原句一|任务|待授权|待执行", "R2|任务乙|原句二|任务|待授权|待执行"],
      true,
      ["R1", "R2"],
    )
    return { root, taskDir, table, hash, id: planIdFor(root, hash) }
  }

  it("多个计划可同时存在，旧计划不被新计划取代", () => {
    const ctx = setup()
    const next = renderPlanTable(parsePlanRows(["R1|任务二|原句|任务|待授权|待执行"]))
    const nextHash = planHash(next)
    writePlanTemp(ctx.root, nextHash, next)
    markPlanShown(ctx.root, nextHash)
    expect(assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content: `> 计划：${ctx.id}` }).external).toBe(false)
  })

  it("任务行缺档时拒绝转进行中，补齐后放行", () => {
    const ctx = twoRowPlan()
    const first = writeActiveTask(ctx.taskDir, "20261202-测试-任务甲.md", {
      title: "任务甲",
      body: `> 计划位置：第 1 个（共 2 个）；前置：无；后继：任务乙\n> 计划：${ctx.id}\n> 需求项：R1 完成任务甲`,
    })
    const content = readFileSync(first, "utf8")
    expect(() => assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content })).toThrow("整表预建档未完成")
    writeActiveTask(ctx.taskDir, "20261202-测试-任务乙.md", {
      title: "任务乙",
      body: `> 计划位置：第 2 个（共 2 个）；前置：任务甲；后继：无\n> 计划：${ctx.id}\n> 需求项：R2 完成任务乙`,
    })
    expect(assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content }).external).toBe(false)
  })

  it("计划位置展示缓存不一致不再阻断一致性", () => {
    const ctx = twoRowPlan()
    const file = writeActiveTask(ctx.taskDir, "20261202-测试-任务乙.md", {
      title: "任务乙",
      body: `> 计划位置：第 1 个（共 2 个）；前置：无；后继：无\n> 计划：${ctx.id}`,
    })
    const content = readFileSync(file, "utf8")
    const result = checkPlanConsistency({ cwd: ctx.root, taskDir: ctx.taskDir, content })
    expect(result.ok).toBe(true)
  })

  it("计划表列结构不符时拒绝一致性通过", () => {
    const ctx = twoRowPlan()
    const legacy = ["| 顺序 | 需求 ID | 任务 | 原始指令 | 授权 | 状态 |", "| --- | --- | --- | --- | --- | --- |", "| 1 | R1 | 任务乙 | 原句 | 已授权 | 待办 |"].join("\n")
    const legacyHash = planHash(legacy)
    writePlanTemp(ctx.root, legacyHash, legacy)
    const content = `# 任务乙\n\n> 计划位置：第 1 个（共 1 个）\n> 计划：${planIdFor(ctx.root, legacyHash)}`
    const result = checkPlanConsistency({ cwd: ctx.root, taskDir: ctx.taskDir, content })
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("列结构不符")
  })
})

describe("计划门禁：错误分支与边界", () => {
  function twoRowPlan() {
    const root = tempDir("fxts-tk-plan-branch-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const { hash } = authorizedPlan(
      root,
      ["R1|任务甲|原句一|任务|待授权|待执行", "R2|任务乙|原句二|任务|待授权|待执行"],
      true,
      ["R1", "R2"],
    )
    return { root, taskDir, hash, id: planIdFor(root, hash) }
  }

  it("旧列结构在启动门禁即被拒绝", () => {
    const root = tempDir("fxts-tk-plan-branch-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const legacy = ["| 顺序 | 需求 ID | 任务 | 原始指令 | 授权 | 状态 |", "| --- | --- | --- | --- | --- | --- |", "| 1 | R1 | 任务甲 | 原句 | 已授权 | 待办 |"].join("\n")
    const hash = planHash(legacy)
    writePlanTemp(root, hash, legacy)
    const id = planIdFor(root, hash)
    const content = `# 任务甲\n\n> 计划位置：第 1 个（共 1 个）\n> 计划：${id}`
    expect(() => assertPlanStart({ cwd: root, taskDir, planId: id, content })).toThrow("列结构不符")
  })

  it("一致性校验拒绝旧表与未唯一定位", () => {
    const ctx = twoRowPlan()
    const legacy = ["| 顺序 | 需求 ID | 任务 | 原始指令 | 授权 | 状态 |", "| --- | --- | --- | --- | --- | --- |", "| 1 | R1 | 任务甲 | 原句 | 已授权 | 待办 |"].join("\n")
    const legacyHash = planHash(legacy)
    writePlanTemp(ctx.root, legacyHash, legacy)
    const legacyId = planIdFor(ctx.root, legacyHash)
    expect(checkPlanConsistency({ cwd: ctx.root, taskDir: ctx.taskDir, content: `# 任务甲\n\n> 计划：${legacyId}` }).detail).toContain("列结构不符")
    expect(checkPlanConsistency({ cwd: ctx.root, taskDir: ctx.taskDir, content: `# 任务丁\n\n> 计划：${ctx.id}` }).detail).toContain("未唯一定位")
  })

  it("缓存缺失时一致性跳过，由租约提醒", () => {
    const root = tempDir("fxts-tk-plan-branch-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const content = "> 计划：20261202-abcdef123456"
    expect(checkPlanConsistency({ cwd: root, taskDir: join(root, ".tasks"), content }).ok).toBe(true)
  })

  it("预建档提示其它任务哈希或位置不一致", () => {
    const ctx = twoRowPlan()
    const first = writeActiveTask(ctx.taskDir, "20261202-测试-任务甲.md", {
      title: "任务甲",
      body: `> 计划位置：第 1 个（共 2 个）；前置：无；后继：任务乙\n> 计划：${ctx.id}\n> 需求项：R1 完成任务甲`,
    })
    writeActiveTask(ctx.taskDir, "20261202-测试-任务乙.md", {
      title: "任务乙",
      body: `> 计划位置：第 2 个（共 2 个）；前置：任务甲；后继：无\n> 计划：20261202-deadbeef1234`,
    })
    expect(() => assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content: readFileSync(first, "utf8") })).toThrow("与当前表不一致")
  })

  it("预建档不再要求计划位置，归属按计划与标题判定", () => {
    const ctx = twoRowPlan()
    const first = writeActiveTask(ctx.taskDir, "20261202-测试-任务甲.md", {
      title: "任务甲",
      body: `> 计划位置：第 1 个（共 2 个）；前置：无；后继：任务乙\n> 计划：${ctx.id}\n> 需求项：R1 完成任务甲`,
    })
    writeActiveTask(ctx.taskDir, "20261202-测试-任务乙.md", { title: "任务乙", body: `> 计划：${ctx.id}\n> 需求项：R2 完成任务乙` })
    expect(assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content: readFileSync(first, "utf8") }).external).toBe(false)
  })

  it("需求项与计划行不一致时拒绝转进行中", () => {
    const ctx = twoRowPlan()
    const first = writeActiveTask(ctx.taskDir, "20261202-测试-任务甲.md", {
      title: "任务甲",
      body: `> 计划：${ctx.id}\n> 需求项：R2 完成任务甲`,
    })
    writeActiveTask(ctx.taskDir, "20261202-测试-任务乙.md", {
      title: "任务乙",
      body: `> 计划：${ctx.id}\n> 需求项：R2 完成任务乙`,
    })
    expect(() =>
      assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content: readFileSync(first, "utf8") }),
    ).toThrow("需求项")
  })

  it("归档任务只核对存在，不追溯旧哈希", () => {
    const ctx = twoRowPlan()
    writeArchiveFile(ctx.taskDir, "2026-12-02", [{ title: "任务甲", completed: "2026-12-02 10:00:00", body: "> 计划：20261202-deadbeef1234" }])
    const second = writeActiveTask(ctx.taskDir, "20261202-测试-任务乙.md", {
      title: "任务乙",
      body: `> 计划位置：第 2 个（共 2 个）；前置：任务甲；后继：无\n> 计划：${ctx.id}\n> 需求项：R2 完成任务乙`,
    })
    expect(assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content: readFileSync(second, "utf8") }).external).toBe(false)
  })

  it("计划表中找不到任务行时拒绝转进行中", () => {
    const ctx = twoRowPlan()
    const content = `# 任务丁\n\n> 计划位置：第 1 个（共 2 个）\n> 计划：${ctx.id}`
    expect(() => assertPlanStart({ cwd: ctx.root, taskDir: ctx.taskDir, planId: ctx.id, content })).toThrow("未找到本任务所在行")
  })

  it("任务区在项目外时只校验哈希非空", () => {
    const root = tempDir("fxts-tk-plan-branch-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const outside = tempDir("fxts-tk-plan-outside-")
    const id = `20261202-${"abcdef123456"}`
    const started = assertPlanStart({ cwd: root, taskDir: outside, planId: id, content: `> 计划：${id}` })
    expect(started.external).toBe(true)
  })

  it("计划列结构只约束执行态，搁置任务不被旧缓存阻断", () => {
    const root = tempDir("fxts-tk-plan-status-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const legacy = ["| 顺序 | 需求 ID | 任务 | 原始指令 | 授权 | 状态 |", "| --- | --- | --- | --- | --- | --- |", "| 1 | R1 | 搁置任务 | 原句 | 已授权 | 搁置 |"].join("\n")
    const hash = planHash(legacy)
    writePlanTemp(root, hash, legacy)
    const id = planIdFor(root, hash)
    writeActiveTask(taskDir, "20261203-测试-搁置.md", { status: "搁置", title: "搁置任务", body: `> 计划：${id}` })
    expect(validateTasks(taskDir, root).issues.filter((issue) => issue.check === "plan-schema")).toHaveLength(0)
    writeActiveTask(taskDir, "20261203-测试-进行.md", { status: "进行中", title: "进行任务", body: `> 计划：${id}` })
    expect(validateTasks(taskDir, root).issues.filter((issue) => issue.check === "plan-schema").length).toBeGreaterThan(0)
  })
})

describe("计划门禁：授权凭据", () => {
  it("已授权但缺用户原话凭据时拒绝转进行中，记录后放行", () => {
    const root = tempDir("fxts-tk-plan-grant-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    // 绕过 grant 直接写已授权表：没有授权凭据仍被拒
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"])).replace(/\| 待授权 \|/g, "| 已授权 |")
    const hash = planHash(table)
    writePlanTemp(root, hash, table)
    markPlanShown(root, hash)
    const id = planIdFor(root, hash)
    expect(() => assertPlanStart({ cwd: root, taskDir, planId: id, content: `> 计划：${id}` })).toThrow("缺少用户原话")
    recordPlanGrant(root, hash, "R1", "执行")
    expect(assertPlanStart({ cwd: root, taskDir, planId: id, content: `> 计划：${id}` }).external).toBe(false)
  })

  it("建档提示贴表后等授权，不再催促继续执行", () => {
    const text = readFileSync(join(process.cwd(), "src", "commands", "task.ts"), "utf8")
    expect(text).not.toContain("不得因展示结束本轮")
    expect(text).toContain("确认展示后结束本轮")
    expect(text).toContain("--grant")
    expect(text).toContain("不要先出待授权表")
  })

  it("计划表打印提示区分已授权与未授权两种贴表形态", () => {
    const text = readFileSync(join(process.cwd(), "src", "commands", "task.ts"), "utf8")
    // 已获授权时不贴待授权表：直接一次 --grant --row 出已授权表，只贴那一张
    expect(text).toContain("不要贴这张待授权表")
    expect(text).toContain("一次输出已授权表，只贴那一张")
  })
})

describe("计划门禁：重印不自动标记", () => {
  it("show 与 resume 只重印续租，不自动标记已展示", () => {
    const root = tempDir("fxts-tk-plan-reprint-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    writePlanTemp(root, hash, table)
    const id = planIdFor(root, hash)
    expect(showPlan(root, hash, taskDir)).toBeTruthy()
    expect(isPlanShown(root, hash)).toBe(false)
    const resumed = resumePlan({ cwd: root, taskDir, content: `# 任务\n\n> 计划：${id}` })
    expect(resumed.ok).toBe(true)
    expect(isPlanShown(root, hash)).toBe(false)
  })
})

describe("计划门禁：验收/提交一致性", () => {
  it("本行仍为待授权时一致性失败", () => {
    const root = tempDir("fxts-tk-plan-consistency-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    writePlanTemp(root, hash, table)
    const id = planIdFor(root, hash)
    const result = checkPlanConsistency({ cwd: root, taskDir, content: `# 任务\n\n> 计划：${id}` })
    expect(result.ok).toBe(false)
    expect(result.detail).toContain("待授权")
  })

  it("本行已授权时一致性通过", () => {
    const root = tempDir("fxts-tk-plan-consistency-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const { hash } = authorizedPlan(root, ["R1|任务|原句|任务|待授权|待执行"])
    const id = planIdFor(root, hash)
    expect(checkPlanConsistency({ cwd: root, taskDir, content: `# 任务\n\n> 计划：${id}` }).ok).toBe(true)
  })
})

describe("计划门禁：展示凭据绑定版本与边界", () => {
  // 建一个未授权计划并写缓存，展示确认由调用方按需标记
  function draftPlan(root: string, rows = ["R1|任务|原句|任务|待授权|待执行"]) {
    const table = renderPlanTable(parsePlanRows(rows))
    const hash = planHash(table)
    writePlanTemp(root, hash, table)
    return { table, hash }
  }

  it("授权态变化即新版本，旧确认不靠调用点清除也自动失效", () => {
    const root = tempDir("fxts-tk-plan-display-version-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const { table, hash } = draftPlan(root)
    markPlanShown(root, hash)
    expect(isPlanShown(root, hash)).toBe(true)
    writePlanTemp(root, hash, table.replace("| 待授权 |", "| 已授权 |"))
    expect(isPlanShown(root, hash)).toBe(false)
    expect(planDisplayStatus(root, hash)).toBe("stale")
    markPlanShown(root, hash)
    expect(isPlanShown(root, hash)).toBe(true)
  })

  it("状态列变化不产生新版本，确认保留", () => {
    const root = tempDir("fxts-tk-plan-display-status-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const { table, hash } = draftPlan(root)
    markPlanShown(root, hash)
    writePlanTemp(root, hash, table.replace("| 待执行 |", "| 进行中 |"))
    expect(isPlanShown(root, hash)).toBe(true)
    expect(planDisplayStatus(root, hash)).toBe("confirmed")
  })

  it("边界事件递增序号后旧确认失效，重贴一次即恢复", () => {
    const root = tempDir("fxts-tk-plan-display-boundary-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const { hash } = draftPlan(root)
    markPlanShown(root, hash)
    expect(bumpPlanBoundary(root, hash)).toBe(1)
    expect(planDisplayStatus(root, hash)).toBe("stale")
    expect(isPlanShown(root, hash)).toBe(false)
    markPlanShown(root, hash)
    expect(isPlanShown(root, hash)).toBe(true)
  })

  it("旧版纯时间戳标记不算确认，须重新贴表确认一次", () => {
    const root = tempDir("fxts-tk-plan-display-legacy-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const { hash } = draftPlan(root)
    writeFileSync(join(root, ".toolkit", "cache", "plan", `${planIdFor(root, hash)}.shown`), String(Date.now()), "utf8")
    expect(isPlanShown(root, hash)).toBe(false)
    expect(planDisplayStatus(root, hash)).toBe("stale")
  })

  it("授权后再转进行中：未重贴已授权表被拒，重贴后放行", () => {
    const root = tempDir("fxts-tk-plan-display-gate-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    const draft = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(draft)
    markPlanShown(root, hash)
    const table = grantPlanTable(root, hash, draft)
    const id = planIdFor(root, hash)
    writeActiveTask(taskDir, "20261202-唐启云-任务.md", { title: "任务", body: `> 计划：${id}` })
    expect(() => assertPlanStart({ cwd: root, taskDir, planId: id, content: `# 任务\n\n> 计划：${id}` })).toThrow("展示确认已失效")
    markPlanShown(root, hash)
    expect(assertPlanStart({ cwd: root, taskDir, planId: id, content: `# 任务\n\n> 计划：${id}` }).external).toBe(false)
    expect(table).toContain("| 已授权 |")
  })
})
