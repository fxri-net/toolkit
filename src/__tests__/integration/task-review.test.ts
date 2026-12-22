// 任务取证模块测试：四类证据的结构化输出与只读边界
import { describe, it, expect } from "vitest"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { reviewTasks } from "../../task/review"
import { validateTasks } from "../../task/validate"
import { makeTaskDir, writeActiveTask, writeArchiveFile } from "../helpers"

describe("task review 取证", () => {
  it("空任务区返回四类空证据", () => {
    const dir = makeTaskDir()
    const r = reviewTasks(dir, dir)
    expect(r.duplicates).toEqual([])
    expect(r.issues).toEqual([])
    expect(r.plans).toEqual([])
    expect(r.surfaces).toEqual([])
  })

  it("active 与 archive 标题归一相同给重复候选，不重复提示同一组", () => {
    const dir = makeTaskDir()
    writeActiveTask(dir, "20260903-唐启云-取证下沉-CLI.md", { title: "取证下沉 CLI" })
    writeArchiveFile(dir, "2026-08-31", [{ title: "20260830-唐启云-取证下沉-CLI", completed: "2026-08-31 10:00:00" }])
    const r = reviewTasks(dir, dir)
    expect(r.duplicates).toHaveLength(1)
    expect(r.duplicates[0]).toMatchObject({ view: "已归档" })
    expect(r.duplicates[0]!.a).toContain("取证下沉")
  })

  it("不同标题不产生重复候选", () => {
    const dir = makeTaskDir()
    writeActiveTask(dir, "20260903-唐启云-甲.md", { title: "甲任务" })
    writeArchiveFile(dir, "2026-08-31", [{ title: "20260830-唐启云-乙", completed: "2026-08-31 10:00:00" }])
    expect(reviewTasks(dir, dir).duplicates).toEqual([])
  })

  it("触达面按关键词命中 active 正文，路径相对任务目录，且按稳定键排序", () => {
    const dir = makeTaskDir()
    writeActiveTask(dir, "20260903-唐启云-乙.md", { title: "乙", body: "关键词：规范面" })
    writeActiveTask(dir, "20260903-唐启云-甲.md", { title: "甲", body: "关键词：规范面" })
    writeActiveTask(dir, "20260903-唐启云-丙.md", { title: "丙", body: "无关内容" })
    const r = reviewTasks(dir, dir, ["规范面", "不存在"])
    expect(r.surfaces[0]!.files).toHaveLength(2)
    expect(r.surfaces[0]!.files.every((f) => !f.includes(":\\") && !f.startsWith("/"))).toBe(true)
    expect(r.surfaces[0]!.files).toEqual([...r.surfaces[0]!.files].sort((a, b) => a.localeCompare(b, "zh")))
    expect(r.surfaces[1]!.files).toEqual([])
  })

  it("计划取证：登记了未知哈希标 known=false，未登记的计划标识为空", () => {
    const dir = makeTaskDir()
    writeActiveTask(dir, "20260903-唐启云-有计划.md", { title: "有计划", body: "> 计划：20260903-abcdef" })
    writeActiveTask(dir, "20260903-唐启云-无计划.md", { title: "无计划" })
    const r = reviewTasks(dir, dir)
    const withPlan = r.plans.find((p) => p.file.includes("有计划"))
    const without = r.plans.find((p) => p.file.includes("无计划"))
    expect(withPlan).toMatchObject({ hash: "abcdef", known: false })
    expect(without).toMatchObject({ hash: null, known: false })
    expect(r.plans.every((p) => !p.file.includes(":\\"))).toBe(true)
  })

  it("校验证据复用 validateTasks：缺规范面行产生 warn，不重复实现判定", () => {
    const dir = makeTaskDir()
    const file = writeActiveTask(dir, "20260903-唐启云-缺规范面.md", {
      title: "缺规范面",
      status: "进行中",
      body: "## 影响范围\n\n- 代码：src/a.ts",
    })
    const r = reviewTasks(dir, dir)
    expect(r.issues.some((i) => i.message.includes("规范面"))).toBe(true)
    // 取证只读：文件内容不得被改写
    expect(readFileSync(file, "utf8")).toContain("缺规范面")
  })

  it("变更集面结论按闭集校验：缺面、缺路径、未登记、理由为空均报 changeset-face", () => {
    const dir = makeTaskDir()
    mkdirSync(join(dir, ".changeset"), { recursive: true })
    writeFileSync(join(dir, ".changeset", "a.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 修改：示例\n', "utf8")
    const faces = (line: string) => `## 影响范围\n\n- 文件：src/a.ts\n- 规范面：${line}`
    writeActiveTask(dir, "20260903-唐启云-缺变更集.md", { title: "缺变更集", body: faces("能力自身 已同步") })
    writeActiveTask(dir, "20260903-唐启云-缺路径.md", { title: "缺路径", body: faces("能力自身 已同步；变更集 已同步") })
    writeActiveTask(dir, "20260903-唐启云-未登记.md", { title: "未登记", body: faces("能力自身 已同步；变更集 已同步：.changeset/a.md") })
    writeActiveTask(dir, "20260903-唐启云-无理由.md", { title: "无理由", body: faces("能力自身 已同步；变更集 不建") })
    writeActiveTask(dir, "20260903-唐启云-合规.md", {
      title: "合规",
      body: "## 影响范围\n\n- 文件：src/a.ts、.changeset/a.md\n- 规范面：能力自身 已同步；变更集 已同步：.changeset/a.md",
    })
    const hits = (name: string) => validateTasks(dir, dir).issues.filter((i) => i.check === "changeset-face" && i.file.includes(name))
    expect(hits("缺变更集")).toHaveLength(1)
    expect(hits("缺变更集")[0]?.message).toContain("缺少「变更集」面结论")
    expect(hits("缺路径")[0]?.message).toContain("未给出 .changeset 文件路径")
    expect(hits("未登记")[0]?.message).toContain("未登记到「- 文件：」")
    expect(hits("无理由")[0]?.message).toContain("理由为空")
    expect(hits("合规")).toHaveLength(0)
  })

  it("项目存在公约时要求影响范围记录项目公约留痕，无公约项目跳过", () => {
    const dir = makeTaskDir()
    mkdirSync(join(dir, ".toolkit", "charter"), { recursive: true })
    const face = "## 影响范围\n\n- 文件：src/a.ts\n- 规范面：能力自身 已同步；文档 无触达（不改）；技能 无触达（不改）；变更集 无触达（不改）；规则锚点 无触达；概念 无触达；载体 无触达"
    writeActiveTask(dir, "20260903-唐启云-缺公约留痕.md", { title: "缺公约留痕", body: face })
    writeActiveTask(dir, "20260903-唐启云-有公约留痕.md", {
      title: "有公约留痕",
      body: `${face}\n- 项目公约：已读 .toolkit/charter 生效链；无命中（仅测试）`,
    })
    const hits = (name: string) => validateTasks(dir, dir).issues.filter((i) => i.check === "charter-trace" && i.file.includes(name))
    expect(hits("缺公约留痕")).toHaveLength(1)
    expect(hits("有公约留痕")).toHaveLength(0)
    const noCharter = makeTaskDir()
    writeActiveTask(noCharter, "20260903-唐启云-无公约.md", { title: "无公约", body: face })
    expect(validateTasks(noCharter, noCharter).issues.filter((i) => i.check === "charter-trace")).toHaveLength(0)
  })

  it("未使用 changesets 的项目不要求变更集面结论", () => {
    const dir = makeTaskDir()
    const faces = "## 影响范围\n\n- 文件：src/a.ts\n- 规范面：能力自身 已同步；文档 无触达"
    writeActiveTask(dir, "20260903-唐启云-未用变更集.md", { title: "未用变更集", body: faces })
    expect(validateTasks(dir, dir).issues.filter((i) => i.check === "changeset-face")).toHaveLength(0)
  })

  it("取证全程不写盘：目录内文件集合前后一致", () => {
    const dir = makeTaskDir()
    writeActiveTask(dir, "20260903-唐启云-甲.md", { title: "甲" })
    const before = readFileSync(join(dir, "active", "202609", "20260903-唐启云-甲.md"), "utf8")
    reviewTasks(dir, dir, ["甲"])
    const after = readFileSync(join(dir, "active", "202609", "20260903-唐启云-甲.md"), "utf8")
    expect(after).toBe(before)
    expect(existsSync(join(dir, "review.json"))).toBe(false)
  })
})
