// CheckIssue.line 行号定位：frontmatter 键问题指向键所在行、正文问题指向命中行、文件级问题不带行号
import { describe, it, expect } from "vitest"
import { mkdirSync, rmSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { makeTaskDir, tempDir, writeActiveTask } from "../helpers"
import { parsePlanRows, planHash, planIdFor, renderPlanTable, writePlanTemp } from "../../task/plan"
import { validateTasks } from "../../task/validate"

describe("CheckIssue.line 行号定位", () => {
  it("frontmatter 键问题指向该键所在行，正文问题指向实际命中行", () => {
    const dir = makeTaskDir("fxts-tk-line-")
    // writeActiveTask 的字段顺序固定：completed 为第 6 行；正文首个非空行（复选框）为第 13 行
    writeActiveTask(dir, "20260903-唐启云-行号.md", { completed: "2000/01/01", body: "- [ ] 收尾项" })
    const issues = validateTasks(dir, dir).issues
    expect(issues.find((i) => i.message.includes("格式非法"))?.line).toBe(6)
    expect(issues.find((i) => i.message.includes("未勾选待办项"))?.line).toBe(13)
    rmSync(dir, { recursive: true, force: true })
  })

  it("多个未勾选复选框与待办标记一次全部列出", () => {
    const dir = makeTaskDir("fxts-tk-line-")
    writeActiveTask(dir, "20260903-唐启云-多处.md", { body: "- [ ] 甲\n- [ ] 乙\n\n- 待办：丙\n- TODO：丁" })
    const issues = validateTasks(dir, dir).issues
    expect(issues.filter((i) => i.message.includes("未勾选待办项"))).toHaveLength(2)
    expect(issues.filter((i) => i.message.includes("未闭合待办标记"))).toHaveLength(2)
    rmSync(dir, { recursive: true, force: true })
  })

  it("同日多任务可各自使用不同计划标识，不再要求共享哈希", () => {
    const dir = makeTaskDir("fxts-tk-plan-")
    writeActiveTask(dir, "20260903-唐启云-甲.md", { body: "## 背景\n\n> 计划：20260903-abc123def456" })
    writeActiveTask(dir, "20260903-唐启云-乙.md", { body: "## 背景\n\n> 计划：20260903-abc123def456" })
    expect(validateTasks(dir, dir).issues.some((i) => i.level === "error" && i.message.includes("计划哈希"))).toBe(false)
    writeActiveTask(dir, "20260903-唐启云-乙.md", { body: "## 背景\n\n> 计划：20260903-def456abc123" })
    expect(validateTasks(dir, dir).issues.some((i) => i.level === "error" && i.message.includes("计划哈希"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("批次与搁置状态不再参与计划归属判定", () => {
    const dir = makeTaskDir("fxts-tk-plan-")
    writeActiveTask(dir, "20260903-唐启云-甲.md", {
      body: "## 背景\n\n> 批次：第 1 批（共 2 批）\n> 计划：20260903-abc123def456",
    })
    writeActiveTask(dir, "20260903-唐启云-乙.md", {
      body: "## 背景\n\n> 批次：第 2 批（共 2 批）\n> 计划：20260903-def456abc123",
    })
    expect(validateTasks(dir, dir).issues.some((i) => i.level === "error" && i.message.includes("计划哈希"))).toBe(false)
    writeActiveTask(dir, "20260903-唐启云-丙.md", { status: "搁置", body: "## 背景\n\n> 计划：20260903-9876543210ab" })
    expect(validateTasks(dir, dir).issues.some((i) => i.level === "error" && i.message.includes("计划哈希"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("单任务或存量任务缺计划哈希只告警", () => {
    const dir = makeTaskDir("fxts-tk-plan-")
    writeActiveTask(dir, "20260903-唐启云-甲.md", { body: "## 背景" })
    const single = validateTasks(dir, dir).issues
    expect(single.some((i) => i.level === "warn" && i.message.includes("缺少「> 计划"))).toBe(true)
    expect(single.some((i) => i.level === "error" && i.message.includes("计划哈希"))).toBe(false)
    writeActiveTask(dir, "20260903-唐启云-乙.md", { body: "## 背景" })
    const both = validateTasks(dir, dir).issues
    expect(both.filter((i) => i.level === "warn" && i.message.includes("缺少「> 计划"))).toHaveLength(2)
    expect(both.some((i) => i.level === "error" && i.message.includes("计划哈希"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("多需求项计划缺需求项声明时报 error，补齐后通过", () => {
    const root = tempDir("fxts-tk-req-")
    writeFileSync(join(root, "package.json"), "{}\n")
    const taskDir = join(root, ".tasks")
    mkdirSync(join(taskDir, "active"), { recursive: true })
    mkdirSync(join(taskDir, "archive"), { recursive: true })
    const table = renderPlanTable(
      parsePlanRows(["R1|任务甲|原句|任务|已授权|待执行", "R2|任务乙|原句|任务|已授权|待执行"]),
    )
    const hash = planHash(table)
    writePlanTemp(root, hash, table)
    const id = planIdFor(root, hash)
    const body = `> 计划：${id}`
    writeActiveTask(taskDir, "20260903-唐启云-任务甲.md", { status: "进行中", title: "任务甲", body })
    writeActiveTask(taskDir, "20260903-唐启云-任务乙.md", { status: "进行中", title: "任务乙", body })
    expect(validateTasks(taskDir, root).issues.some((i) => i.check === "plan-requirement")).toBe(true)
    writeActiveTask(taskDir, "20260903-唐启云-任务甲.md", {
      status: "进行中",
      title: "任务甲",
      body: `${body}\n> 需求项：R1 完成任务甲`,
    })
    writeActiveTask(taskDir, "20260903-唐启云-任务乙.md", {
      status: "进行中",
      title: "任务乙",
      body: `${body}\n> 需求项：R2 完成任务乙`,
    })
    expect(validateTasks(taskDir, root).issues.some((i) => i.check === "plan-requirement")).toBe(false)
    rmSync(root, { recursive: true, force: true })
  })

  it("文件级问题（active 根目录直放）不带行号", () => {
    const dir = makeTaskDir("fxts-tk-line-")
    const name = "20260903-唐启云-根目录.md"
    renameSync(writeActiveTask(dir, name), join(dir, "active", name))
    const hit = validateTasks(dir, dir).issues.find((i) => i.message.includes("应放入"))
    expect(hit).toBeTruthy()
    expect(hit?.line).toBeUndefined()
    rmSync(dir, { recursive: true, force: true })
  })

  it("影响范围缺少规范面结论时报 error", () => {
    const dir = makeTaskDir("fxts-tk-face-")
    writeActiveTask(dir, "20260903-唐启云-规范面.md", { body: "## 影响范围\n\n- 代码：src/a.ts" })
    const hit = validateTasks(dir, dir).issues.find((i) => i.message.includes("规范面"))
    expect(hit?.level).toBe("error")
    rmSync(dir, { recursive: true, force: true })
  })

  it("影响范围带规范面结论时不告警", () => {
    const dir = makeTaskDir("fxts-tk-face-")
    writeActiveTask(dir, "20260903-唐启云-规范面.md", {
      body: "## 影响范围\n\n- 规范面：能力自身 已覆盖；文档 无触达；技能 无触达；变更集 patch；规则锚点 无触达；概念 无触达；载体 无触达",
    })
    expect(validateTasks(dir, dir).issues.some((i) => i.message.includes("规范面"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("规范面缺失提示按项目适用面裁剪", () => {
    const dir = makeTaskDir("fxts-tk-face-scope-")
    writeActiveTask(dir, "20260903-唐启云-裁剪.md", { body: "## 影响范围\n\n- 代码：src/a.ts" })
    const bare = validateTasks(dir, dir).issues.find((i) => i.message.includes("规范面"))?.message ?? ""
    expect(bare).toContain("能力自身")
    expect(bare).not.toContain("变更集")
    expect(bare).not.toContain("载体")
    mkdirSync(join(dir, ".changeset"), { recursive: true })
    mkdirSync(join(dir, ".toolkit", "charter"), { recursive: true })
    const full = validateTasks(dir, dir).issues.find((i) => i.message.includes("规范面"))?.message ?? ""
    expect(full).toContain("变更集")
    expect(full).toContain("载体")
    rmSync(dir, { recursive: true, force: true })
  })

  it("规范面写载体已同步但未登记载体文件时报 error", () => {
    const dir = makeTaskDir("fxts-tk-face-")
    writeActiveTask(dir, "20260903-唐启云-载体.md", {
      body: "## 影响范围\n\n- 文件：src/a.ts\n\n- 规范面：载体 已同步",
    })
    const hit = validateTasks(dir, dir).issues.find((i) => i.message.includes("载体已同步"))
    expect(hit?.level).toBe("error")
    rmSync(dir, { recursive: true, force: true })
  })

  it("登记 .toolkit/charter/ 后不再报载体错误", () => {
    const dir = makeTaskDir("fxts-tk-face-")
    writeActiveTask(dir, "20260903-唐启云-载体.md", {
      body: "## 影响范围\n\n- 文件：src/a.ts、.toolkit/charter/index.md\n\n- 规范面：载体 已同步",
    })
    expect(validateTasks(dir, dir).issues.some((i) => i.message.includes("载体已同步"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("自定义任务区同样识别 .toolkit/charter/ 公约", () => {
    const dir = makeTaskDir("fxts-tk-face-")
    writeActiveTask(dir, "20260903-唐启云-载体.md", {
      body: "## 影响范围\n\n- 文件：tasks/web/.toolkit/charter/index.md\n\n- 规范面：载体 已同步",
    })
    expect(validateTasks(dir, dir).issues.some((i) => i.message.includes("载体已同步"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("意图判定非法或多条时报 error", () => {
    const dir = makeTaskDir("fxts-tk-intent-")
    writeActiveTask(dir, "20260903-唐启云-甲.md", {
      body: "> 计划：20260903-abcdef123456\n\n> 用户原话：x\n> 意图判定：执行吧",
    })
    expect(validateTasks(dir, dir).issues.some((i) => i.level === "error" && i.message.includes("意图判定非法"))).toBe(true)
    writeActiveTask(dir, "20260903-唐启云-乙.md", {
      body: "> 计划：20260903-abcdef123456\n\n> 用户原话：x\n> 意图判定：执行\n> 意图判定：无需执行",
    })
    expect(validateTasks(dir, dir).issues.some((i) => i.message.includes("多条意图判定"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("进行中不能用意图判定：无需执行，已完成可以", () => {
    const dir = makeTaskDir("fxts-tk-intent-")
    writeActiveTask(dir, "20260903-唐启云-甲.md", {
      status: "进行中",
      body: "> 计划：20260903-abcdef123456\n\n> 用户原话：无需执行（仅评估/记录）\n> 意图判定：无需执行",
    })
    expect(validateTasks(dir, dir).issues.some((i) => i.message.includes("不能用意图判定：无需执行"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })

    const doneDir = makeTaskDir("fxts-tk-intent-")
    writeActiveTask(doneDir, "20260903-唐启云-乙.md", {
      status: "已完成",
      completed: "2026-09-03 10:00:00",
      body: "> 计划：20260903-abcdef123456\n\n> 用户原话：无需执行（仅评估/记录）\n> 意图判定：无需执行",
    })
    expect(validateTasks(doneDir, doneDir).issues.some((i) => i.message.includes("不能用意图判定：无需执行"))).toBe(false)
    rmSync(doneDir, { recursive: true, force: true })
  })
})
