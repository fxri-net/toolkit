// 任务周期统计单测：周期计算边界（同日、跨月、缺日期跳过、已放弃排除）、滞留口径、分布分段、过滤联动、JSON 输出契约
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { computeStats, computeStatsFromRows, renderStats } from "../../task/stats"
import { queryTasks } from "../../task/query"
import { jsonEnvelope, toJsonText, JSON_ENVELOPE_VERSION } from "../../json-output"
import { tempDir } from "../helpers"

// 临时目录收集，用例结束后统一清理
const dirs: string[] = []
function makeDir(): string {
  const dir = tempDir("fxts-tk-stats-")
  dirs.push(dir)
  return dir
}

// 写活跃任务文件（年月子目录 + frontmatter + 正文）
function writeTask(dir: string, name: string, fm: Record<string, string>, body = "正文"): void {
  mkdirSync(join(dir, "active", name.slice(0, 6)), { recursive: true })
  const lines = Object.entries(fm).map(([k, v]) => `${k}: ${v}`)
  writeFileSync(join(dir, "active", name.slice(0, 6), `${name}.md`), `---\n${lines.join("\n")}\n---\n\n# ${name}\n\n${body}\n`, "utf8")
}

// 写归档文件（按完成日期分组的任务块）
function writeArchive(dir: string, date: string, blocks: string[]): void {
  mkdirSync(join(dir, "archive", date.slice(0, 6)), { recursive: true })
  writeFileSync(join(dir, "archive", date.slice(0, 6), `${date}.md`), `# ${date} 归档\n\n${blocks.join("\n\n---\n\n")}\n`, "utf8")
}

afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs.length = 0
  vi.useRealTimers()
})

// 固定「今天」：滞留时长依赖当天日期，统一假定时钟保证断言稳定
function freezeToday(date: string): void {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(`${date}T10:00:00`))
}

describe("computeStats", () => {
  it("同日任务周期为 0 天，落入 ≤1 天分段", () => {
    const dir = makeDir()
    writeArchive(dir, "20260905", ["## 20260905-张三-同日完成\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-09-05 10:00:00\n\n正文\n"])
    const stats = computeStats(dir)
    expect(stats.duration.count).toBe(1)
    expect(stats.duration.avg).toBe(0)
    expect(stats.duration.max).toBe(0)
    expect(stats.duration.buckets["≤1 天"]).toBe(1)
    expect(stats.skipped).toBe(0)
  })

  it("跨月归档任务周期按天计算（创建 0801 → 完成 09-10 为 40 天）", () => {
    const dir = makeDir()
    writeArchive(dir, "20260910", ["## 20260801-李四-跨月任务\n\n> 负责人：李四　状态：已完成　范围：core　完成时间：2026-09-10 18:00:00\n\n正文\n"])
    const stats = computeStats(dir)
    expect(stats.duration.avg).toBe(40)
    expect(stats.duration.buckets[">30 天"]).toBe(1)
  })

  it("缺创建日期的归档块跳过并计数（标题不符合 YYYYMMDD- 前缀）", () => {
    const dir = makeDir()
    writeArchive(dir, "20260905", ["## 手工迁移的块\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-09-05 10:00:00\n\n正文\n"])
    const stats = computeStats(dir)
    expect(stats.duration.count).toBe(0)
    expect(stats.skipped).toBe(1)
  })

  it("已完成但缺完成时间的活跃任务跳过；吞吐不统计", () => {
    const dir = makeDir()
    writeTask(dir, "20260905-张三-已完成未归档", { owner: "张三", status: "已完成", created: "20260905", updated: "20260905", completed: "", depends_on: "[]", scope: "core" })
    const stats = computeStats(dir)
    expect(stats.duration.count).toBe(0)
    expect(stats.skipped).toBe(1)
    expect(stats.byMonth).toEqual({})
  })

  it("已放弃任务不计入周期与吞吐", () => {
    const dir = makeDir()
    writeArchive(dir, "20260905", ["## 20260901-王五-放弃的任务\n\n> 负责人：王五　状态：已放弃　范围：core　完成时间：2026-09-05 10:00:00\n\n正文\n"])
    const stats = computeStats(dir)
    expect(stats.duration.count).toBe(0)
    expect(stats.skipped).toBe(0)
    expect(stats.byOwner).toEqual({})
    expect(stats.byMonth).toEqual({})
  })

  it("吞吐按完成月/负责人/范围汇总，按月键为 YYYY-MM", () => {
    const dir = makeDir()
    writeArchive(dir, "20260905", [
      "## 20260820-张三-八月任务\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-08-20 10:00:00\n\n正文\n",
      "## 20260901-张三-九月任务\n\n> 负责人：张三　状态：已完成　范围：docs　完成时间：2026-09-01 10:00:00\n\n正文\n",
    ])
    const stats = computeStats(dir)
    expect(stats.byMonth).toEqual({ "2026-08": 1, "2026-09": 1 })
    expect(stats.byOwner).toEqual({ 张三: 2 })
    expect(stats.byScope).toEqual({ core: 1, docs: 1 })
  })

  it("范围多值拆段各计（core+docs 计入 core 与 docs 双桶）", () => {
    const dir = makeDir()
    writeArchive(dir, "20260905", [
      "## 20260905-张三-复合范围\n\n> 负责人：张三　状态：已完成　范围：core+docs　完成时间：2026-09-05 10:00:00\n\n正文\n",
      "## 20260905-李四-单范围\n\n> 负责人：李四　状态：已完成　范围：docs　完成时间：2026-09-05 09:00:00\n\n正文\n",
    ])
    const stats = computeStats(dir)
    expect(stats.byScope).toEqual({ core: 1, docs: 2 })
  })

  it("滞留时长 = 统计日 − 创建日，不含已完结状态", () => {
    freezeToday("2026-09-05")
    const dir = makeDir()
    writeTask(dir, "20260901-张三-滞留任务", { owner: "张三", status: "待办", created: "20260901", updated: "20260901", completed: "", depends_on: "[]", scope: "core" })
    writeTask(dir, "20260902-李四-已完成的活跃", { owner: "李四", status: "已完成", created: "20260902", updated: "20260902", completed: "2026-09-02 10:00:00", depends_on: "[]", scope: "core" })
    const stats = computeStats(dir)
    expect(stats.active.count).toBe(1)
    expect(stats.active.avgStay).toBe(4)
    expect(stats.active.maxStay).toBe(4)
    // 已完结但未归档的活跃任务仍计入周期（有 created/completed）
    expect(stats.duration.count).toBe(1)
  })

  it("搁置不计入活跃滞留，单列 held 计数（状态分布仍计入）", () => {
    freezeToday("2026-09-30")
    const dir = makeDir()
    writeTask(dir, "20260901-张三-在做的", { owner: "张三", status: "进行中", created: "20260901", updated: "20260901", completed: "", depends_on: "[]", scope: "core" })
    writeTask(dir, "20260801-李四-搁置很久", { owner: "李四", status: "搁置", created: "20260801", updated: "20260801", completed: "", depends_on: "[]", scope: "core" })
    const stats = computeStats(dir)
    // 活跃样本只剩进行中那一条，滞留按它算（30 天），不被 60 天的搁置项拉高
    expect(stats.active.count).toBe(1)
    expect(stats.active.held).toBe(1)
    expect(stats.active.maxStay).toBe(29)
    // 状态分布不受口径影响，搁置照常计数
    expect(stats.summary.byStatus).toEqual({ 进行中: 1, 搁置: 1 })
  })

  it("created 晚于 completed 的异常行跳过", () => {
    const dir = makeDir()
    writeArchive(dir, "20260905", ["## 20260910-张三-日期异常\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-09-05 10:00:00\n\n正文\n"])
    const stats = computeStats(dir)
    expect(stats.skipped).toBe(1)
    expect(stats.duration.count).toBe(0)
  })

  it("批次从正文解析并汇总，缺省归未分批（兼容全角/半角冒号）", () => {
    const dir = makeDir()
    writeTask(dir, "20260901-张三-批一", { owner: "张三", status: "待办", created: "20260901", updated: "20260901", completed: "", depends_on: "[]", scope: "core" }, "> 批次：第 1 批（共 2 批）\n\n正文")
    writeTask(dir, "20260902-李四-批二", { owner: "李四", status: "待办", created: "20260902", updated: "20260902", completed: "", depends_on: "[]", scope: "core" }, "> 批次: 第 2 批（共 2 批）\n\n正文")
    writeTask(dir, "20260903-王五-无批次", { owner: "王五", status: "待办", created: "20260903", updated: "20260903", completed: "", depends_on: "[]", scope: "core" })
    const stats = computeStats(dir)
    expect(stats.summary.byBatch).toEqual({ 第1批: 1, 第2批: 1, 未分批: 1 })
    expect(stats.summary.byScope).toEqual({ core: 3 })
  })

  it("过滤参数（owner/scope/status/since/until）联动统计", () => {
    const dir = makeDir()
    writeArchive(dir, "20260905", [
      "## 20260901-张三-任务甲\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-09-01 10:00:00\n\n正文\n",
      "## 20260902-李四-任务乙\n\n> 负责人：李四　状态：已完成　范围：docs　完成时间：2026-09-02 10:00:00\n\n正文\n",
    ])
    expect(computeStats(dir, { owner: ["张三"] }).duration.count).toBe(1)
    expect(computeStats(dir, { scope: ["docs"] }).duration.count).toBe(1)
    expect(computeStats(dir, { since: "2026-09-02" }).duration.count).toBe(1)
    expect(computeStats(dir, { status: ["待办"] }).duration.count).toBe(0)
  })

  // 缺陷 10：view 默认 all 保持历史口径（含归档），显式传 active / archived 可分别取数
  it("view 默认 all 含归档；active 排除归档、archived 只看归档", () => {
    const dir = makeDir()
    writeArchive(dir, "20260905", ["## 20260905-张三-归档完成\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-09-05 10:00:00\n\n正文\n"])
    writeTask(dir, "20260901-李四-活跃未完成", { owner: "李四", status: "待办", created: "20260901", updated: "20260901", completed: "", depends_on: "[]", scope: "core" })
    // 默认 all：含归档，周期样本 1 个
    expect(computeStats(dir).duration.count).toBe(1)
    // active：排除归档，周期样本归零；滞留样本仍统计活跃未完成任务
    const activeOnly = computeStats(dir, {}, "active")
    expect(activeOnly.duration.count).toBe(0)
    expect(activeOnly.active.count).toBe(1)
    // archived：只取归档
    expect(computeStats(dir, {}, "archived").duration.count).toBe(1)
  })
})

describe("computeStatsFromRows（工作区合计）", () => {
  it("与按同一任务目录查询后的统计结果一致", () => {
    const dir = makeDir()
    writeArchive(dir, "20260910", ["## 20260801-李四-跨月任务\n\n> 负责人：李四　状态：已完成　范围：core　完成时间：2026-09-10 18:00:00\n\n正文\n"])
    const rows = queryTasks(dir, "all", {}).rows
    expect(computeStatsFromRows(rows, "all")).toEqual(computeStats(dir, {}, "all"))
  })

  it("多仓行合并后计数相加，平均值按合并样本计算", () => {
    const a = makeDir()
    const b = makeDir()
    writeArchive(a, "20260905", ["## 20260905-张三-同日完成\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-09-05 10:00:00\n\n正文\n"])
    writeArchive(b, "20260910", ["## 20260801-李四-跨月任务\n\n> 负责人：李四　状态：已完成　范围：core　完成时间：2026-09-10 18:00:00\n\n正文\n"])
    const rows = [...queryTasks(a, "all", {}).rows, ...queryTasks(b, "all", {}).rows]
    const stats = computeStatsFromRows(rows, "all")
    expect(stats.duration.count).toBe(2)
    expect(stats.duration.avg).toBe(20)
    expect(stats.duration.max).toBe(40)
  })
})

describe("stats JSON 输出", () => {
  it("统一信封包裹统计字段，字段保持原位与语义不变（--format json 契约）", () => {
    freezeToday("2026-09-05")
    const dir = makeDir()
    writeArchive(dir, "20260905", ["## 20260901-张三-任务甲\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-09-05 10:00:00\n\n正文\n"])
    writeTask(dir, "20260901-李四-滞留任务", { owner: "李四", status: "待办", created: "20260901", updated: "20260901", completed: "", depends_on: "[]", scope: "core" })
    const stats = computeStats(dir)
    const parsed = JSON.parse(toJsonText(jsonEnvelope({ command: "task stats", data: stats }))) as Record<string, unknown>
    expect(parsed.schemaVersion).toBe(JSON_ENVELOPE_VERSION)
    expect(parsed.command).toBe("task stats")
    expect(parsed.code).toBe(200)
    expect(parsed.message).toBe("成功")
    expect(parsed.issues).toEqual([])
    const data = parsed.data as Record<string, unknown>
    expect(data.duration).toEqual(stats.duration)
    expect(data.active).toEqual(stats.active)
    expect(data.byMonth).toEqual(stats.byMonth)
    expect(data.byOwner).toEqual(stats.byOwner)
    expect(data.byScope).toEqual(stats.byScope)
    expect(data.summary).toEqual(stats.summary)
    expect(data.view).toBe("all")
    expect(data.skipped).toBe(stats.skipped)
  })
})

describe("renderStats", () => {
  it("输出周期/滞留/吞吐关键行", () => {
    freezeToday("2026-09-05")
    const dir = makeDir()
    writeArchive(dir, "20260905", ["## 20260904-张三-昨日完成\n\n> 负责人：张三　状态：已完成　范围：core　完成时间：2026-09-05 10:00:00\n\n正文\n"])
    writeTask(dir, "20260901-李四-滞留任务", { owner: "李四", status: "进行中", created: "20260901", updated: "20260901", completed: "", depends_on: "[]", scope: "core" })
    const lines = renderStats(computeStats(dir))
    const text = lines.join("\n")
    expect(text).toContain("已完成样本：1 个")
    expect(text).toContain("统计口径：含归档")
    expect(text).toContain("平均周期：1 天")
    expect(text).toContain("≤1 天　1 个")
    expect(text).toContain("活跃任务：1 个")
    expect(text).toContain("平均滞留 4 天")
    expect(text).toContain("按完成月：2026-09 1")
    // 汇总块与看板统一：状态 / 负责人 / 范围 / 批次四类维度（覆盖视图内全部行）
    expect(text).toContain("按状态：进行中 1　已完成 1")
    expect(text).toContain("按负责人：")
    expect(text).toContain("按范围：core 2")
    expect(text).toContain("按批次：未分批 2")
  })
})
