// completed 完成时间校验：未来时间（晚于系统时间）应软告警，过去时间不误报；跨时区容差边界单独校验
import { describe, it, expect } from "vitest"
import { writeFileSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { validateTasks } from "../../task/validate"
import { isBeyondTzFuture, MAX_UTC_OFFSET_MS } from "../../date"
import { tempDir } from "../helpers"

const HOUR = 60 * 60 * 1000

// 以本地时区把时间戳渲染为 YYYY-MM-DD HH:mm:ss 墙上串：渲染与解析同轴，期望值不随运行环境时区漂移
function wallString(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

const warnTexts = (dir: string) => validateTasks(dir, dir).issues.filter((i) => i.level === "warn").map((i) => i.message)

// 建指定 completed 值的已完成任务（文件名与 created 用 20990101，避免与当前日期耦合）
function withCompleted(completed: string): string {
  const dir = tempDir("fxts-tk-completed-")
  mkdirSync(join(dir, "active", "209901"), { recursive: true })
  writeFileSync(
    join(dir, "active", "209901", "20990101-唐启云-时间校验.md"),
    `---\nowner: 唐启云\nstatus: 已完成\ncreated: 20990101\nupdated: 20990101\ncompleted: '${completed}'\ndepends_on: []\nscope: x\n---\n\n# t\n`,
    "utf8",
  )
  return dir
}

describe("搁置状态校验", () => {
  it("搁置属合法状态且不要求 completed", () => {
    const dir = tempDir("fxts-tk-held-")
    mkdirSync(join(dir, "active", "209901"), { recursive: true })
    writeFileSync(
      join(dir, "active", "209901", "20990101-唐启云-搁置校验.md"),
      "---\nowner: 唐启云\nstatus: 搁置\ncreated: 20990101\nupdated: 20990101\ncompleted: ''\ndepends_on: []\nscope: x\n---\n\n# t\n\n## 搁置\n\n- 搁置原因：本阶段不投入\n- 重启条件：季度复盘再定\n- 进度锚点：方案已定稿，未开工\n- 搁置日期：2026-01-01\n",
      "utf8",
    )
    const { issues } = validateTasks(dir, dir)
    expect(issues.filter((i) => i.level === "error")).toEqual([])
    expect(issues.some((i) => i.message.includes("缺少 completed"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("completed 未来时间检测", () => {
  it("completed 晚于当前系统时间告警（时间源错误检测）", () => {
    const dir = withCompleted("2099-01-01 00:00:00")
    expect(warnTexts(dir).some((m) => m.includes("晚于当前系统时间"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("过去时间不触发未来时间告警", () => {
    const dir = withCompleted("2000-01-01 12:30:00")
    expect(warnTexts(dir).some((m) => m.includes("晚于当前系统时间"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("只有时分的时间判为格式非法并提示改为秒", () => {
    const dir = withCompleted("2000-01-01 12:30")
    expect(warnTexts(dir).some((m) => m.includes("格式非法") && m.includes("HH:mm:ss"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("授权一致性校验", () => {
  // 建已完成任务：正文可带用户原话与意图判定行
  function withAuth(body: string): string {
    const dir = tempDir("fxts-tk-auth-")
    mkdirSync(join(dir, "active", "209901"), { recursive: true })
    writeFileSync(
      join(dir, "active", "209901", "20990101-唐启云-授权校验.md"),
      `---\nowner: 唐启云\nstatus: 已完成\ncreated: 20990101\nupdated: 20990101\ncompleted: '2026-01-01 10:00:00'\ndepends_on: []\nscope: x\n---\n\n# t\n\n${body}\n`,
      "utf8",
    )
    return dir
  }
  const authIssues = (dir: string) => validateTasks(dir, dir).issues.filter((i) => i.message.includes("用户原话") || i.message.includes("意图判定"))

  it("已完成但缺少用户原话与意图判定时判 error", () => {
    const dir = withAuth("> 需求来源：用户原句「方案可以」——仅落档与复核，未进入执行")
    expect(authIssues(dir).some((i) => i.level === "error")).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("补记用户原话后通过", () => {
    const dir = withAuth("> 需求来源：用户原句「方案可以」\n> 用户原话：执行\n> 意图判定：执行")
    expect(authIssues(dir)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("无需执行（仅评估/记录）视为有效", () => {
    const dir = withAuth("> 需求来源：用户原句「方案可以」\n> 用户原话：无需执行（仅评估/记录）\n> 意图判定：无需执行")
    expect(authIssues(dir)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("待补占位与代码块里的用户原话都不算有效", () => {
    const pending = withAuth("> 需求来源：用户原句「方案可以」\n> 用户原话：（待补）\n> 意图判定：（待补）")
    expect(authIssues(pending).some((i) => i.level === "error")).toBe(true)
    rmSync(pending, { recursive: true, force: true })

    const fenced = withAuth("> 需求来源：用户原句「方案可以」\n\n```\n> 用户原话：执行\n> 意图判定：执行\n```")
    expect(authIssues(fenced).some((i) => i.level === "error")).toBe(true)
    rmSync(fenced, { recursive: true, force: true })
  })
})

describe("进行中用户原话与意图判定校验", () => {
  // 进行中任务：只需 status 与正文，不要求 completed
  function withInProgress(body: string): string {
    const dir = tempDir("fxts-tk-auth-progress-")
    mkdirSync(join(dir, "active", "209901"), { recursive: true })
    writeFileSync(
      join(dir, "active", "209901", "20990101-唐启云-进行中校验.md"),
      `---\nowner: 唐启云\nstatus: 进行中\ncreated: 20990101\nupdated: 20990101\ncompleted: ''\ndepends_on: []\nscope: x\n---\n\n# t\n\n${body}\n`,
      "utf8",
    )
    return dir
  }
  const authIssues = (dir: string) => validateTasks(dir, dir).issues.filter((i) => i.message.includes("用户原话") || i.message.includes("意图判定"))

  it("语义由 AI 判定：意图为执行即通过", () => {
    const dir = withInProgress("> 用户原话：方案可以，定稿\n> 意图判定：执行")
    expect(authIssues(dir)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("意图为讨论时不能转进行中", () => {
    const dir = withInProgress("> 用户原话：先讨论一下\n> 意图判定：讨论")
    expect(authIssues(dir).some((i) => i.level === "error")).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("明确执行凭据通过", () => {
    const dir = withInProgress("> 用户原话：执行，按计划推进\n> 意图判定：执行")
    expect(authIssues(dir)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("无需执行不能用于进行中", () => {
    const dir = withInProgress("> 用户原话：无需执行（仅评估/记录）\n> 意图判定：无需执行")
    expect(authIssues(dir).some((i) => i.level === "error")).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("多条凭据行判 error", () => {
    const dir = withInProgress("> 用户原话：执行\n> 意图判定：执行\n> 用户原话：继续\n> 意图判定：执行")
    expect(authIssues(dir).some((i) => i.message.includes("多条用户原话"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("isBeyondTzFuture 跨时区容差边界", () => {
  // 固定基准取本地整分时刻，避免渲染截断秒导致取整误差
  const now = new Date(2026, 5, 15, 12, 0, 0, 0).getTime()

  it("容差内不判为未来（UTC+8 墙上时间在 UTC 环境下的偏移量级）", () => {
    expect(isBeyondTzFuture(wallString(now + 13 * HOUR), now)).toBe(false)
    expect(isBeyondTzFuture(wallString(now + MAX_UTC_OFFSET_MS), now)).toBe(false)
  })

  it("超出容差判为未来", () => {
    expect(isBeyondTzFuture(wallString(now + 15 * HOUR), now)).toBe(true)
  })

  it("错填日期（超前 14 小时以上）仍被捕获", () => {
    expect(isBeyondTzFuture(wallString(now + 48 * HOUR), now)).toBe(true)
  })

  it("过去时间判为非未来", () => {
    expect(isBeyondTzFuture(wallString(now - 30 * HOUR), now)).toBe(false)
  })
})

describe("completed 零点整检测", () => {
  it("completed 恰为 00:00 告警（疑似只填日期被补零）", () => {
    const dir = withCompleted("2000-01-01 00:00:00")
    expect(warnTexts(dir).some((m) => m.includes("恰为零点整"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("带秒的零点值同样告警", () => {
    const dir = withCompleted("2000-01-01 00:00:00")
    expect(warnTexts(dir).some((m) => m.includes("恰为零点整"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("非零点时间不触发零点告警", () => {
    const dir = withCompleted("2000-01-01 00:01:00")
    expect(warnTexts(dir).some((m) => m.includes("恰为零点整"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})
