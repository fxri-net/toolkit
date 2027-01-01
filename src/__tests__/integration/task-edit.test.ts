// 任务建档与改字段：模板落盘、命名规则、终态 completed 约束与正文保留
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createTask, defaultOwner, findActiveTask, taskSlug, updateTask } from "../../task/edit"
import { resetToolkitConfigCache } from "../../config"
import { tempDir } from "../helpers"

let dir = ""

// 带四行摘要的搁置节（模拟搁置档正文）
const HELD_SECTION = ["## 搁置", "", "- 搁置原因：等待上游契约", "- 重启条件：契约冻结", "- 进度锚点：方案已定稿", "- 搁置日期：2026-11-21", "", ""].join("\n")

// 在正文首个二级标题前插入搁置节并置为搁置态
function markHeld(key: string): void {
  const file = findActiveTask(dir, key)
  writeFileSync(file, readFileSync(file, "utf8").replace("## 背景", `${HELD_SECTION}## 背景`), "utf8")
  updateTask({ dir, key, status: "搁置", now: new Date("2026-11-21T10:00:00") })
}

beforeEach(() => {
  dir = tempDir("fxts-tk-task-edit-")
  resetToolkitConfigCache()
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe("默认负责人", () => {
  it("优先取 git user.name，缺失时回落系统用户名", () => {
    expect(defaultOwner().length).toBeGreaterThan(0)
  })
})

describe("createTask：按模板建档", () => {
  it("生成 {YYYYMMDD}-{owner}-{slug}.md 并写入 frontmatter 与骨架", () => {
    const now = new Date("2026-11-21T10:00:00")
    const result = createTask({ dir, title: "命令分组与低频下沉", owner: "测试员", scope: "cli", dependsOn: ["上游任务"], now })
    expect(result.file.endsWith(join("active", "202611", "20261121-测试员-命令分组与低频下沉.md"))).toBe(true)
    expect(existsSync(result.file)).toBe(true)
    const content = readFileSync(result.file, "utf8")
    expect(content).toContain("owner: 测试员")
    expect(content).toContain("status: 待办")
    expect(content).toContain("completed: ''")
    expect(content).toContain('depends_on: ["上游任务"]')
    expect(content).toContain("scope: cli")
    expect(content).toContain("# 命令分组与低频下沉")
    expect(content).toContain("> 需求来源：（待补）")
    expect(content).toContain("> 用户原话：（待补）")
    expect(content).toContain("> 意图判定：（待补）")
    expect(content).toContain("## 实施方案")
    expect(content).toContain("## 完成情况")
  })

  it("与已归档块同名时拒绝建档并提示改名", () => {
    const now = new Date("2026-11-21T10:00:00")
    const month = join(dir, "archive", "202611")
    mkdirSync(month, { recursive: true })
    writeFileSync(
      join(month, "20261121.md"),
      "## 20261121-测试员-命令分组与低频下沉\n\n> 负责人：测试员　状态：已完成　范围：cli　完成时间：2026-11-21 08:00:00\n\n历史正文\n",
      "utf8",
    )
    expect(() => createTask({ dir, title: "命令分组与低频下沉", owner: "测试员", scope: "cli", now })).toThrow("与已归档块同名")
    expect(existsSync(join(dir, "active", "202611", "20261121-测试员-命令分组与低频下沉.md"))).toBe(false)
  })

  it("与已归档块同名但计划标识不同时允许建档", () => {
    const now = new Date("2026-11-21T10:00:00")
    const month = join(dir, "archive", "202611")
    mkdirSync(month, { recursive: true })
    writeFileSync(
      join(month, "20261121.md"),
      "## 20261121-测试员-命令分组与低频下沉\n\n> 负责人：测试员　状态：已完成　范围：cli　完成时间：2026-11-21 08:00:00\n\n# 命令分组与低频下沉\n\n> 计划：20261121-aaaa11111111\n\n历史正文\n",
      "utf8",
    )
    const result = createTask({
      dir,
      title: "命令分组与低频下沉",
      owner: "测试员",
      scope: "cli",
      planId: "20261121-bbbb22222222",
      now,
    })
    expect(existsSync(result.file)).toBe(true)
  })

  it("--plan 纯文案自动补计划位置前缀，计划哈希可正常写入", () => {
    const now = new Date("2026-11-21T10:00:00")
    const result = createTask({
      dir,
      title: "带计划的任务",
      owner: "测试员",
      scope: "cli",
      plan: "第 1 个（共 2 个）；前置：无；后继：无",
      planId: "20261121-abcdef123456",
      now,
    })
    const content = readFileSync(result.file, "utf8")
    expect(content).toContain("> 计划位置：第 1 个（共 2 个）；前置：无；后继：无")
    expect(content).toContain("> 计划：20261121-abcdef123456")

    // 已带「> 计划位置：」前缀原样保留；只带「计划位置：」时补引用符
    const kept = createTask({ dir, title: "带前缀计划", owner: "测试员", scope: "cli", plan: "> 计划位置：第 3 个（共 3 个）；前置：无；后继：无", now })
    expect(readFileSync(kept.file, "utf8")).toContain("> 计划位置：第 3 个（共 3 个）；前置：无；后继：无")
    const prefixed = createTask({ dir, title: "缺引用符计划", owner: "测试员", scope: "cli", plan: "计划位置：第 4 个（共 4 个）；前置：无；后继：无", now })
    expect(readFileSync(prefixed.file, "utf8")).toContain("> 计划位置：第 4 个（共 4 个）；前置：无；后继：无")
  })

  it("同名任务已存在时报错，--dry-run 不落盘", () => {
    createTask({ dir, title: "重复任务", owner: "测试员", scope: "cli" })
    expect(() => createTask({ dir, title: "重复任务", owner: "测试员", scope: "cli" })).toThrow("已存在")
    const preview = createTask({ dir, title: "预演任务", owner: "测试员", scope: "cli", dryRun: true })
    expect(existsSync(preview.file)).toBe(false)
  })

  it("负责人名含路径分隔符时拒绝建档，不写到任务目录之外", () => {
    const now = new Date("2026-11-21T10:00:00")
    expect(() => createTask({ dir, title: "越界负责人", owner: "../escape", scope: "cli", now })).toThrow(/负责人名非法/)
    expect(existsSync(join(dir, "active"))).toBe(false)
  })

  it("简述规则：去非法字符、空白折叠、截断 24 字符", () => {
    expect(taskSlug("  A/B: C  ")).toBe("A-B-C")
    expect(taskSlug("一二三四五六七八九十一二三四五六七八九十一二三四五")).toHaveLength(24)
  })

  it("超长标题建档时返回截断告警，空或全非法标题仍拒绝", () => {
    const now = new Date("2026-11-21T10:00:00")
    const result = createTask({ dir, title: "一二三四五六七八九十一二三四五六七八九十一二三四五", owner: "测试员", scope: "cli", now })
    expect(result.warning).toContain("已截断")
    expect(result.file.endsWith("20261121-测试员-一二三四五六七八九十一二三四五六七八九十一二三四.md")).toBe(true)
    expect(() => createTask({ dir, title: "///", owner: "测试员", scope: "cli", now })).toThrow(/无法生成合法简述/)
  })

  it("owner 含连字符可建档，尾点 owner 被拒绝", () => {
    const now = new Date("2026-11-21T10:00:00")
    const result = createTask({ dir, title: "连字符负责人", owner: "zhang-san", scope: "cli", now })
    expect(result.file.endsWith("20261121-zhang-san-连字符负责人.md")).toBe(true)
    expect(() => createTask({ dir, title: "非法负责人尾点", owner: "zhang.", scope: "cli", now })).toThrow(/负责人名非法/)
  })
})

describe("updateTask：改字段与状态约束", () => {
  it("终态必须提供 completed，非终态清空 completed", () => {
    const created = createTask({ dir, title: "更新目标", owner: "测试员", scope: "cli", now: new Date("2026-11-21T10:00:00") })
    expect(() => updateTask({ dir, key: "更新目标", status: "已完成", now: new Date("2026-11-21T11:00:00") })).toThrow("--completed")
    updateTask({
      dir,
      key: "更新目标",
      status: "已完成",
      completed: "2026-11-21 11:00:00",
      userMessage: "执行",
      intent: "执行",
      now: new Date("2026-11-21T11:00:00"),
    })
    let content = readFileSync(created.file, "utf8")
    expect(content).toContain("status: 已完成")
    expect(content).toContain('completed: "2026-11-21 11:00:00"')
    expect(content).toContain("updated: 20261121")
    expect(content).toContain("> 用户原话：执行")
    expect(content).toContain("> 意图判定：执行")

    updateTask({ dir, key: "更新目标", status: "待办", now: new Date("2026-11-21T12:00:00") })
    content = readFileSync(created.file, "utf8")
    expect(content).toContain("status: 待办")
    expect(content).toContain("completed: ''")
    // 正文原样保留
    expect(content).toContain("## 完成情况")
  })

  it("关键字命中多个文件时报错", () => {
    createTask({ dir, title: "同名一", owner: "甲", scope: "cli" })
    createTask({ dir, title: "同名一", owner: "乙", scope: "cli" })
    expect(() => findActiveTask(dir, "同名一")).toThrow("多个文件")
  })

  it("非法状态报错", () => {
    createTask({ dir, title: "非法状态", owner: "测试员", scope: "cli" })
    expect(() => updateTask({ dir, key: "非法状态", status: "不存在的状态" })).toThrow("非法状态")
  })

  it("转已完成必须有用户原话与意图判定；--user-message / --intent 写入且可替换", () => {
    const created = createTask({ dir, title: "授权目标", owner: "测试员", scope: "cli", now: new Date("2026-11-21T10:00:00") })
    expect(() =>
      updateTask({ dir, key: "授权目标", status: "已完成", completed: "2026-11-21 11:00:00", now: new Date("2026-11-21T11:00:00") }),
    ).toThrow("用户原话与意图判定")

    updateTask({ dir, key: "授权目标", userMessage: "全部开始，按计划执行", intent: "执行", now: new Date("2026-11-21T11:00:00") })
    let content = readFileSync(created.file, "utf8")
    expect(content).toContain("> 用户原话：全部开始，按计划执行")
    expect(content).toContain("> 意图判定：执行")

    updateTask({ dir, key: "授权目标", userMessage: "无需执行（仅评估/记录）", intent: "无需执行", now: new Date("2026-11-21T11:05:00") })
    content = readFileSync(created.file, "utf8")
    expect(content).toContain("> 用户原话：无需执行（仅评估/记录）")
    expect(content).toContain("> 意图判定：无需执行")
    expect(content).not.toContain("全部开始，按计划执行")
  })
})

describe("updateTask：从搁置转出时删除搁置节", () => {
  // 写实门禁：转进行中前把模板占位替换为真实内容
  const fillTask = (file: string): void => {
    const content = readFileSync(file, "utf8")
      .replace("（补充需求来源与现状）", "背景")
      .replace("> 用户原话：（待补）", "> 用户原话：执行")
      .replace("> 意图判定：（待补）", "> 意图判定：执行")
      .replace(/（待补）/g, "已补")
      .replace(/<!--[\s\S]*?-->/g, "")
    writeFileSync(file, content, "utf8")
  }

  it("转待办删除整节，其余正文保留且不留连续空行", () => {
    const created = createTask({ dir, title: "唤醒目标", owner: "测试员", scope: "cli", now: new Date("2026-11-21T10:00:00") })
    markHeld("唤醒目标")
    updateTask({ dir, key: "唤醒目标", status: "待办", now: new Date("2026-11-21T11:00:00") })
    const content = readFileSync(created.file, "utf8")
    expect(content).not.toContain("## 搁置")
    expect(content).toContain("## 背景")
    expect(content).toContain("## 完成情况")
    expect(content).not.toContain("\n\n\n")
  })

  it("转已完成同样删节", () => {
    const created = createTask({ dir, title: "唤醒完成", owner: "测试员", scope: "cli", now: new Date("2026-11-21T10:00:00") })
    markHeld("唤醒完成")
    updateTask({ dir, key: "唤醒完成", status: "已完成", completed: "2026-11-21 11:00:00", userMessage: "执行", intent: "执行", now: new Date("2026-11-21T11:00:00") })
    expect(readFileSync(created.file, "utf8")).not.toContain("## 搁置")
  })

  it("转进行中同样删节", () => {
    const created = createTask({ dir, title: "唤醒进行中", owner: "测试员", scope: "cli", planId: "20261202-abcdef123456", now: new Date("2026-11-21T10:00:00") })
    markHeld("唤醒进行中")
    fillTask(created.file)
    updateTask({ dir, key: "唤醒进行中", status: "进行中", planId: "20261202-abcdef123456", now: new Date("2026-11-21T11:00:00") })
    const content = readFileSync(created.file, "utf8")
    expect(content).not.toContain("## 搁置")
    expect(content).toContain("## 背景")
    expect(content).toContain("status: 进行中")
  })

  it("同一批给出状态与用户原话时先写凭据再做写实校验", () => {
    const created = createTask({ dir, title: "同批凭据", owner: "测试员", scope: "cli", planId: "20261202-abcdef123456", now: new Date("2026-11-21T10:00:00") })
    // 保留用户原话 / 意图判定占位，其余骨架填实，验证凭据在同批更新里先生效
    const content = readFileSync(created.file, "utf8")
      .replace("（补充需求来源与现状）", "背景")
      .replace(/（待补）/g, "已补")
      .replace(/<!--[\s\S]*?-->/g, "")
    writeFileSync(created.file, content, "utf8")
    updateTask({
      dir,
      key: "同批凭据",
      status: "进行中",
      planId: "20261202-abcdef123456",
      userMessage: "开始执行",
      intent: "执行",
      now: new Date("2026-11-21T11:00:00"),
    })
    const updated = readFileSync(created.file, "utf8")
    expect(updated).toContain("status: 进行中")
    expect(updated).toContain("> 用户原话：开始执行")
    expect(updated).toContain("> 意图判定：执行")
  })

  it("转已放弃保留搁置节作终结理由", () => {
    const created = createTask({ dir, title: "搁置终止", owner: "测试员", scope: "cli", now: new Date("2026-11-21T10:00:00") })
    markHeld("搁置终止")
    updateTask({ dir, key: "搁置终止", status: "已放弃", completed: "2026-11-21 11:00:00", now: new Date("2026-11-21T11:00:00") })
    expect(readFileSync(created.file, "utf8")).toContain("## 搁置")
  })

  it("建档产物不含模板说明注释", () => {
    const created = createTask({ dir, title: "模板注释", owner: "测试员", scope: "cli", now: new Date("2026-11-21T10:00:00") })
    const content = readFileSync(created.file, "utf8")
    expect(content).not.toContain("status 为搁置时")
    expect(content).toContain("## 背景")
  })

  it("非搁置档的残留搁置节不被改写", () => {
    const created = createTask({ dir, title: "残留搁置节", owner: "测试员", scope: "cli", planId: "20261202-abcdef123456", now: new Date("2026-11-21T10:00:00") })
    writeFileSync(created.file, readFileSync(created.file, "utf8").replace("## 背景", `${HELD_SECTION}## 背景`), "utf8")
    fillTask(created.file)
    updateTask({ dir, key: "残留搁置节", status: "进行中", planId: "20261202-abcdef123456", now: new Date("2026-11-21T11:00:00") })
    expect(readFileSync(created.file, "utf8")).toContain("## 搁置")
  })
})

describe("updateTask：开工凭据结构门禁", () => {
  it("转进行中要求意图判定为执行；AI 判定为执行后放行", () => {
    const created = createTask({ dir, title: "开工凭据门禁", owner: "测试员", scope: "cli", planId: "20261202-abcdef123456", now: new Date("2026-11-21T10:00:00") })
    const content = readFileSync(created.file, "utf8")
      .replace("（补充需求来源与现状）", "背景")
      .replace("> 用户原话：（待补）", "> 用户原话：方案可以，定稿")
      .replace("> 意图判定：（待补）", "> 意图判定：讨论")
      .replace(/（待补）/g, "已补")
      .replace(/<!--[\s\S]*?-->/g, "")
    writeFileSync(created.file, content, "utf8")
    expect(() =>
      updateTask({ dir, key: "开工凭据门禁", status: "进行中", planId: "20261202-abcdef123456", now: new Date("2026-11-21T11:00:00") }),
    ).toThrow("意图判定为「执行」")
    updateTask({
      dir,
      key: "开工凭据门禁",
      status: "进行中",
      planId: "20261202-abcdef123456",
      userMessage: "方案可以，定稿",
      intent: "执行",
      now: new Date("2026-11-21T11:00:00"),
    })
    expect(readFileSync(created.file, "utf8")).toContain("status: 进行中")
  })
})
