// 计划表：固定列渲染、哈希、缓存保留、恢复重印与过期校验
import { describe, expect, it } from "vitest"
import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { PLAN_RESUME_HEADING, planHeading } from "../../commands/task"
import {
  PLAN_TTL_MS,
  applyRowStatusUpdates,
  clearPlanCache,
  hasUnresolvedNonTaskRows,
  isPlanShown,
  markPlanShown,
  mergePlanRows,
  newPlanHash,
  parsePlanHash,
  parsePlanPositionLine,
  parsePlanRows,
  parsePlanTable,
  planHash,
  planIdFor,
  planRowBehavior,
  samePlanPasted,
  planNotePath,
  planTempFile,
  positionFromTasks,
  readPlanTable,
  refreshedPlanTable,
  refreshPlanStatuses,
  removePlanTemp,
  renderPlanTable,
  requirementItemOf,
  samePlanExceptStatus,
  showPlanTable,
  sweepPlanTemps,
  writePlanTemp,
} from "../../task/plan"
import { checkPlanRequirements } from "../../task/plan-gate"
import { tempDir } from "../helpers"

describe("计划位置匹配", () => {
  it("按忽略空白归一匹配，空格差异也能命中", () => {
    expect(positionFromTasks(["任务甲", "CI 双平台"], "CI双平台")).toBe("> 计划位置：第 2 个（共 2 个）；前置：任务甲；后继：无")
  })

  it("找不到或归一后重名返回 null", () => {
    expect(positionFromTasks(["任务甲"], "任务乙")).toBeNull()
    expect(positionFromTasks(["任务甲", "任务 甲"], "任务甲")).toBeNull()
  })
})

describe("计划表临时渲染", () => {
  it("渲染固定列并按传入顺序编号", () => {
    const rows = parsePlanRows(["R1|任务甲|原句一|任务|待授权|待执行", "R2|任务乙|原句二|任务|待授权|待执行"])
    const table = renderPlanTable(rows)
    expect(table).toContain("| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |")
    expect(table).toContain("| 1 | R1 | 任务甲 | 原句一 | 任务 | 待授权 | 待执行 |")
    expect(table).toContain("| 2 | R2 | 任务乙 | 原句二 | 任务 | 待授权 | 待执行 |")
  })

  it("表体不含计划标识或哈希", () => {
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    expect(table).not.toContain("计划标识")
    expect(table).not.toMatch(/\d{8}-[0-9a-f]{12}/)
  })

  it("哈希稳定且只取 12 位", () => {
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    expect(planHash(table)).toMatch(/^[0-9a-f]{12}$/)
    expect(planHash(table)).toBe(planHash(table))
  })

  it("临时文件落 .toolkit/cache/plan，按 日期-哈希 命名，删除后不留计划文件", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    mkdirSync(join(dir, "docs"), { recursive: true })
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    const file = writePlanTemp(dir, hash, table)
    expect(file.replace(/\\/g, "/")).toMatch(/\/\.toolkit\/cache\/plan\/\d{8}-[0-9a-f]{12}\.md$/)
    expect(existsSync(file)).toBe(true)
    removePlanTemp(file)
    expect(existsSync(file)).toBe(false)
  })

  it("计划便笺与计划表同键，扩展名为 note", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    writePlanTemp(dir, hash, table)
    const note = planNotePath(dir, hash)
    expect(note.replace(/\\/g, "/")).toMatch(/\/\.toolkit\/cache\/plan\/\d{8}-[0-9a-f]{12}\.note$/)
    expect(note.replace(/\.note$/, "")).toBe(planTempFile(dir, hash).replace(/\.md$/, ""))
  })

  it("缺少必填列时报错", () => {
    expect(() => parsePlanRows(["R1||任务"])).toThrow("缺少必填列")
  })

  it("类型只接受闭集，非法值报错", () => {
    expect(() => parsePlanRows(["R1|任务|原句|随便|待授权|待执行"])).toThrow("类型非法")
    expect(parsePlanRows(["R1|任务|原句|仅建档|待授权|待执行"])[0]?.type).toBe("仅建档")
    expect(() => parsePlanRows(["R1|任务|原句|任务|用户已授权|待执行"])).toThrow("授权非法")
    expect(() => parsePlanRows(["R1|任务|原句|任务||待执行"])).toThrow("授权非法")
    expect(() => parsePlanRows(["R1|任务|原句|任务|待授权|待办"])).toThrow("状态非法")
  })

  it("计划缓存可按哈希读取，过期后返回 null", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    writePlanTemp(dir, hash, table)
    expect(readPlanTable(dir, hash)).toBe(table.trim())
    expect(readPlanTable(dir, hash, Date.now() + PLAN_TTL_MS + 1000)).toBeNull()
    expect(readPlanTable(dir, "不存在")).toBeNull()
  })

  it("新计划标识随机生成且不与既有缓存冲突", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const first = newPlanHash(dir)
    expect(first).toMatch(/^[0-9a-f]{12}$/)
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    writePlanTemp(dir, first, table)
    const second = newPlanHash(dir)
    expect(second).toMatch(/^[0-9a-f]{12}$/)
    expect(second).not.toBe(first)
  })

  it("未引用的计划表保留一个租约期，超期才清理；被引用的一直保留", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    const file = writePlanTemp(dir, hash, table)
    // 刚写入的表尚未建档，必须保留
    sweepPlanTemps(dir)
    expect(existsSync(file)).toBe(true)
    sweepPlanTemps(dir, new Set([hash]))
    expect(existsSync(file)).toBe(true)
    // 无人引用且超过租约期才删除
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(file, stale, stale)
    sweepPlanTemps(dir)
    expect(existsSync(file)).toBe(false)
  })

  it("便笺租约跟随计划表，不按自身 mtime", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    const file = writePlanTemp(dir, hash, table)
    const note = planNotePath(dir, hash)
    writeFileSync(note, "note\n")
    const stale = new Date(Date.now() - PLAN_TTL_MS - 1000)
    utimesSync(note, stale, stale)
    sweepPlanTemps(dir)
    expect(existsSync(note)).toBe(true)
    utimesSync(file, stale, stale)
    sweepPlanTemps(dir)
    expect(existsSync(file)).toBe(false)
    expect(existsSync(note)).toBe(false)
  })

  it("清理孤儿展示标记与临时文件", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const planDir = join(dir, ".toolkit", "cache", "plan")
    mkdirSync(planDir, { recursive: true })
    writeFileSync(join(planDir, "20261202-deadbeef0000.shown"), "1\n")
    writeFileSync(join(planDir, "20261202-deadbeef0000.note"), "note\n")
    writeFileSync(join(planDir, ".tmp-123.md"), "x\n")
    sweepPlanTemps(dir)
    expect(readdirSync(planDir)).toEqual([])
  })

  it("计划结束清理表、展示标记与便笺", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    writePlanTemp(dir, hash, table)
    markPlanShown(dir, hash)
    const note = planNotePath(dir, hash)
    writeFileSync(note, "note\n")
    clearPlanCache(dir, hash)
    expect(readPlanTable(dir, hash)).toBeNull()
    expect(isPlanShown(dir, hash)).toBe(false)
    expect(existsSync(note)).toBe(false)
  })

  it("重印读取忽略有效期并续租", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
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
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    writePlanTemp(dir, hash, table)
    const id = planIdFor(dir, hash)
    expect(id).toMatch(new RegExp(`^\\d{8}-${hash}$`))
    expect(readPlanTable(dir, id)).toBe(table.trim())
  })

  it("合并计划行时追加来源行并重新编号，标题冲突单独列出", () => {
    const target = parsePlanRows(["R1|任务甲|甲|任务|待授权|待执行", "R2|任务乙|乙|任务|待授权|待执行"])
    const source = parsePlanRows(["R1|任务甲|重复|任务|待授权|待执行", "R2|任务丙|丙|任务|待授权|待执行"])
    const merged = mergePlanRows(target, [source])
    expect(merged.conflicts).toEqual(["任务甲"])
    expect(merged.rows.map((row) => `${row.order}:${row.task}`)).toEqual(["1:任务甲", "2:任务乙", "3:任务丙"])
  })

  it("解析计划表时校验七列结构，旧结构被拒并提示重出", () => {
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const parsed = parsePlanTable(table)
    expect(parsed.error).toBeUndefined()
    expect(parsed.rows[0]).toMatchObject({ order: 1, requirement: "R1", type: "任务", authorization: "待授权", status: "待执行" })
    const legacySix = ["| 顺序 | 需求 ID | 任务 | 原始指令 | 授权 | 状态 |", "| --- | --- | --- | --- | --- | --- |", "| 1 | R1 | 任务 | 原句 | 已授权 | 待办 |"].join("\n")
    expect(parsePlanTable(legacySix).error).toContain("列结构不符")
    const legacySeven = ["| 顺序 | 需求 ID | 任务 | 原始指令 | 执行方式 | 授权 | 状态 |", "| --- | --- | --- | --- | --- | --- | --- |", "| 1 | R1 | 任务 | 原句 | 执行 | 已授权 | 待办 |"].join("\n")
    expect(parsePlanTable(legacySeven).error).toContain("列已升级")
  })

  it("重印时把任务档「待办」映射为状态列「待执行」", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务甲|甲|任务|待授权|待执行"]))
    const hash = planHash(table)
    const file = join(dir, ".tasks", "active", "task.md")
    mkdirSync(join(dir, ".tasks", "active"), { recursive: true })
    writeFileSync(file, ["---", "status: 待办", "---", "", "# 任务甲", "", `> 计划：${planIdFor(dir, hash)}`].join("\n"))
    expect(refreshPlanStatuses(table, join(dir, ".tasks"), planIdFor(dir, hash))).toContain("| 1 | R1 | 任务甲 | 甲 | 任务 | 待授权 | 待执行 |")
  })

  it("状态变化后展示确认按刷新表通过，原始缓存仍为旧状态", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务甲|甲|任务|待授权|待执行"]))
    const hash = planHash(table)
    const id = planIdFor(dir, hash)
    writePlanTemp(dir, hash, table)
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active"), { recursive: true })
    writeFileSync(join(taskDir, "active", "task.md"), ["---", "status: 已完成", "---", "", "# 任务甲", "", `> 计划：${id}`].join("\n"))
    const refreshed = refreshedPlanTable(dir, hash, taskDir)
    expect(refreshed).toContain("| 1 | R1 | 任务甲 | 甲 | 任务 | 待授权 | 已完成 |")
    // 旧实现直接拿原始缓存比较会误拒展示确认；刷新后的表与展示一致
    expect(samePlanPasted(readPlanTable(dir, hash) ?? "", refreshed ?? "")).toBe(false)
    expect(samePlanPasted(refreshedPlanTable(dir, hash, taskDir) ?? "", refreshed ?? "")).toBe(true)
  })

  it("已展示标记按哈希记录，并与计划缓存一同过期", () => {
    const dir = tempDir("fxts-tk-plan-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    const hash = planHash(table)
    expect(isPlanShown(dir, hash)).toBe(false)
    markPlanShown(dir, hash)
    expect(isPlanShown(dir, hash)).toBe(true)
    expect(isPlanShown(dir, hash, Date.now() + PLAN_TTL_MS + 1000)).toBe(false)
  })

  it("非任务行单行状态推进只改过程 / 分析行", () => {
    const before = renderPlanTable(parsePlanRows(["R1|只读分析|原句|分析|待授权|待执行", "R2|任务甲|原句|任务|待授权|待执行"]))
    const result = applyRowStatusUpdates(before, [{ requirement: "R1", status: "已完成" }])
    expect(result.changed).toEqual([{ requirement: "R1", task: "只读分析", type: "分析", from: "待执行", to: "已完成" }])
    expect(result.table).toContain("| 1 | R1 | 只读分析 | 原句 | 分析 | 待授权 | 已完成 |")
    expect(samePlanExceptStatus(before, result.table)).toBe(true)
    expect(() => applyRowStatusUpdates(before, [{ requirement: "R2", status: "已完成" }])).toThrow("task update")
    expect(() => applyRowStatusUpdates(before, [{ requirement: "R1", status: "非法" }])).toThrow("状态值非法")
    expect(() => applyRowStatusUpdates(before, [{ requirement: "R9", status: "已完成" }])).toThrow("未找到需求 ID")
  })

  it("出表禁止预填已授权，授权只能走 grant", () => {
    expect(() => parsePlanRows(["R1|任务|原句|任务|已授权|待执行"])).toThrow("不能预填")
    expect(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"])[0]?.authorization).toBe("待授权")
  })

  it("计划修订只改状态列时视为状态推进", () => {
    const before = renderPlanTable(parsePlanRows(["R1|任务甲|甲|任务|待授权|待执行", "R2|任务乙|乙|任务|待授权|待执行"]))
    const statusOnly = renderPlanTable(parsePlanRows(["R1|任务甲|甲|任务|待授权|已完成", "R2|任务乙|乙|任务|待授权|进行中"]))
    expect(samePlanExceptStatus(before, statusOnly)).toBe(true)
    const changedTask = renderPlanTable(parsePlanRows(["R1|任务丙|甲|任务|待授权|待执行", "R2|任务乙|乙|任务|待授权|待执行"]))
    expect(samePlanExceptStatus(before, changedTask)).toBe(false)
    // 授权列变化属非状态列变化：经 grant 流程产生的已授权表与待授权表不同
    const changedAuth = renderPlanTable(parsePlanRows(["R1|任务甲|甲|任务|待授权|待执行", "R2|任务乙|乙|任务|待授权|待执行"])).replace(/\| 待授权 \|/g, "| 已授权 |")
    expect(samePlanExceptStatus(before, changedAuth)).toBe(false)
    const changedType = renderPlanTable(parsePlanRows(["R1|任务甲|甲|仅建档|待授权|待执行", "R2|任务乙|乙|任务|待授权|待执行"]))
    expect(samePlanExceptStatus(before, changedType)).toBe(false)
    expect(samePlanExceptStatus("不是计划表", before)).toBe(false)
  })

  it("恢复重印标题与正常出表区分", () => {
    const id = "20261207-abcdef123456"
    const revision = "0123456789ab"
    expect(planHeading(id, revision)).toBe(`计划：${id} · 修订 ${revision}`)
    expect(planHeading(id, revision, true)).toBe(`计划（恢复重印）：${id} · 修订 ${revision}`)
    expect(PLAN_RESUME_HEADING).toContain("恢复重印")
  })

  it("计划位置行只接受合法的第 N 个共 M 个", () => {
    expect(parsePlanPositionLine("> 计划位置：第 2 个（共 7 个）；前置：无；后继：无")).toEqual({ current: 2, total: 7 })
    expect(parsePlanPositionLine("> 计划位置：待排期")).toBeNull()
    expect(parsePlanPositionLine("> 计划位置：第 8 个（共 7 个）")).toBeNull()
  })
})

// 需求项粒度：一条消息可含多个需求项，各自建任务；一个需求项不按完成面拆
describe("需求项粒度", () => {
  const multi = parsePlanRows(["R1|任务甲|原句|任务|待授权|待执行", "R2|任务乙|原句|任务|待授权|待执行"])

  it("解析 > 需求项 行的 ID 与用户可见结果", () => {
    expect(requirementItemOf("> 需求项：R1 用户可以导出报表")).toEqual({ id: "R1", outcome: "用户可以导出报表" })
    expect(requirementItemOf("## 背景")).toBeNull()
  })

  it("单任务计划不要求需求项行", () => {
    expect(checkPlanRequirements(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))).toEqual({ ok: true })
  })

  it("多需求项计划要求需求 ID 唯一且任务声明一致", () => {
    expect(checkPlanRequirements(multi).ok).toBe(true)
    expect(checkPlanRequirements(multi, "## 背景").ok).toBe(false)
    expect(checkPlanRequirements(multi, "> 需求项：R3 结果").ok).toBe(false)
    expect(checkPlanRequirements(multi, "> 需求项：R1 结果")).toEqual({ ok: true })
    expect(checkPlanRequirements(multi, "# 任务甲\n\n> 需求项：R2 结果").ok).toBe(false)
  })

  it("需求 ID 重复或非法时报错", () => {
    expect(checkPlanRequirements(parsePlanRows(["R1|任务甲|原句|任务|待授权|待执行", "R1|任务乙|原句|任务|待授权|待执行"])).ok).toBe(false)
    expect(checkPlanRequirements(parsePlanRows(["A1|任务甲|原句|任务|待授权|待执行", "R2|任务乙|原句|任务|待授权|待执行"])).ok).toBe(false)
  })
})

describe("计划表授权闭集", () => {
  it("旧值「单独授权」给出移除提示，不再静默放行或当成待授权", () => {
    const legacy = [
      "| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      "| 1 | R1 | 任务 | 原句 | 任务 | 单独授权 | 待执行 |",
    ].join("\n")
    const parsed = parsePlanTable(legacy)
    expect(parsed.error).toContain("已移除")
  })
})

describe("计划表贴出比对", () => {
  it("只容忍 CRLF / 行尾空白 / 首尾空行差异，内容不同即拒绝", () => {
    const table = renderPlanTable(parsePlanRows(["R1|任务|原句|任务|待授权|待执行"]))
    expect(samePlanPasted(table, `${table.replace(/\n/g, "\r\n")}\r\n`)).toBe(true)
    expect(samePlanPasted(table, table.replace("任务", "任务甲"))).toBe(false)
  })
})

describe("类型行为派生", () => {
  it("类型只表达交付形态，建档 / 提交 / 进度由派生表决定", () => {
    expect(planRowBehavior("任务")).toEqual({ hasTaskFile: true, commits: true, countsProgress: true, requiresDeliverable: true })
    expect(planRowBehavior("仅建档")).toEqual({ hasTaskFile: true, commits: false, countsProgress: false, requiresDeliverable: false })
    expect(planRowBehavior("过程").hasTaskFile).toBe(false)
    expect(planRowBehavior("分析").countsProgress).toBe(false)
  })
})

describe("计划收口", () => {
  it("过程 / 分析行未终结时保留缓存，全部收口后允许清理", () => {
    const open = renderPlanTable(parsePlanRows([
      "R1|任务|原句|任务|待授权|已完成",
      "R2|过程|原句|过程|待授权|待执行",
    ]))
    expect(hasUnresolvedNonTaskRows(open)).toBe(true)
    const done = renderPlanTable(parsePlanRows([
      "R1|任务|原句|任务|待授权|已完成",
      "R2|过程|原句|过程|待授权|已完成",
    ]))
    expect(hasUnresolvedNonTaskRows(done)).toBe(false)
  })
})
