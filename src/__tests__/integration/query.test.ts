// 过滤与视图单测：owner/scope 多值、单值、状态与日期组合
import { describe, it, expect } from "vitest"
import { writeFileSync, mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { orderRows, queryTasks } from "../../task/query"
import type { TaskRow } from "../../task/types"
import { tempDir } from "../helpers"

function makeDir(): string {
  const dir = tempDir("fxts-tk-query-")
  mkdirSync(join(dir, "active", "202609"), { recursive: true })
  const put = (name: string, owner: string, scope: string) =>
    writeFileSync(
      join(dir, "active", "202609", name),
      `---\nowner: ${owner}\nstatus: 待办\ncreated: 20260903\nupdated: 20260903\ncompleted: ''\ndepends_on: []\nscope: ${scope}\n---\n\n# ${name}\n`,
      "utf8",
    )
  put("20260903-唐启云-a.md", "唐启云", "admin")
  put("20260903-李四-b.md", "李四", "admin")
  put("20260903-王五-c.md", "王五", "工程化")
  return dir
}

describe("queryTasks 过滤", () => {
  it("多目录合并视图新目录优先，且同状态同时间按文件路径稳定 tie-break", () => {
    const fresh = tempDir("fxts-tk-query-fresh-")
    const legacy = tempDir("fxts-tk-query-legacy-")
    for (const dir of [fresh, legacy]) mkdirSync(join(dir, "active", "202609"), { recursive: true })
    const put = (root: string, name: string, title: string) =>
      writeFileSync(
        join(root, "active", "202609", name),
        `---\nowner: 唐启云\nstatus: 待办\ncreated: 20260903\nupdated: 20260903\ncompleted: ''\ndepends_on: []\nscope: x\n---\n\n# ${title}\n`,
        "utf8",
      )
    put(fresh, "20260903-唐启云-同名.md", "新版权威")
    put(legacy, "20260903-唐启云-同名.md", "旧版重复")
    put(legacy, "20260903-唐启云-旧独有.md", "旧独有")
    const rows = queryTasks([fresh, legacy], "active", {}).rows
    expect(rows.map((row) => row.title).sort()).toEqual(["新版权威", "旧独有"].sort())
    expect(rows.some((row) => row.title === "旧版重复")).toBe(false)
    const tied: TaskRow[] = [
      { view: "待完成", title: "乙", status: "待办", owner: "甲", scope: "x", created: "20260903", updated: "20260903", completed: "", depends: [], file: "active/202609/b.md", batch: "未分批" },
      { view: "待完成", title: "甲", status: "待办", owner: "甲", scope: "x", created: "20260903", updated: "20260903", completed: "", depends: [], file: "active/202609/a.md", batch: "未分批" },
    ]
    expect(orderRows(tied).map((row) => row.file)).toEqual(["active/202609/a.md", "active/202609/b.md"])
    rmSync(fresh, { recursive: true, force: true })
    rmSync(legacy, { recursive: true, force: true })
  })

  it("owner 多值与单值（F12）", () => {
    const dir = makeDir()
    expect(queryTasks(dir, "all", { owner: ["唐启云", "李四"] }).rows).toHaveLength(2)
    expect(queryTasks(dir, "all", { owner: "唐启云" }).rows).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
  })

  it("scope 多值与组合过滤", () => {
    const dir = makeDir()
    expect(queryTasks(dir, "all", { scope: ["admin", "工程化"] }).rows).toHaveLength(3)
    expect(queryTasks(dir, "all", { scope: ["admin"], status: ["待办"] }).rows).toHaveLength(2)
    expect(queryTasks(dir, "all", { owner: "王五", scope: "工程化" }).rows).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
  })

  it("scope 加号复合值按任一段命中（存储多值口径，active 与归档同逻辑）", () => {
    const dir = tempDir("fxts-tk-query-")
    mkdirSync(join(dir, "active", "202609"), { recursive: true })
    mkdirSync(join(dir, "archive", "202609"), { recursive: true })
    const put = (name: string, scope: string) =>
      writeFileSync(
        join(dir, "active", "202609", name),
        `---\nowner: 唐启云\nstatus: 待办\ncreated: 20260903\nupdated: 20260903\ncompleted: ''\ndepends_on: []\nscope: ${scope}\n---\n\n# ${name}\n`,
        "utf8",
      )
    put("20260903-唐启云-active复合.md", "web+server")
    put("20260903-唐启云-active单值.md", "cli")
    writeFileSync(
      join(dir, "archive", "202609", "20260905.md"),
      "# 20260905 归档\n\n## 20260905-唐启云-archived复合\n\n> 负责人：唐启云　状态：已完成　范围：web+server　完成时间：2026-09-05 10:00\n\n正文\n",
      "utf8",
    )
    // 过滤值命中复合范围的任一段即中，不再要求整串相等
    expect(queryTasks(dir, "all", { scope: ["web"] }).rows).toHaveLength(2)
    expect(queryTasks(dir, "all", { scope: ["server", "cli"] }).rows).toHaveLength(3)
    expect(queryTasks(dir, "all", { scope: ["docs"] }).rows).toHaveLength(0)
    expect(queryTasks(dir, "active", { scope: ["web"] }).rows).toHaveLength(1)
    expect(queryTasks(dir, "archived", { scope: ["server"] }).rows).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("STATUS_ORDER 分组顺序", () => {
  it("搁置排在阻塞之后、已完成之前（不被当成未知状态兜到底部）", () => {
    const row = (status: string): TaskRow => ({
      view: "待完成",
      title: status,
      status,
      owner: "唐启云",
      scope: "-",
      created: "20260903",
      updated: "20260903",
      completed: "",
      depends: [],
      file: `active/202609/${status}.md`,
    })
    const ordered = orderRows(["已完成", "搁置", "待办", "阻塞", "进行中"].map(row))
    expect(ordered.map((r) => r.status)).toEqual(["待办", "进行中", "阻塞", "搁置", "已完成"])
  })
})
