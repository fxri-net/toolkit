// 归档块解析与归一化单测：normalizeCompleted 补位、分隔符清理、孤儿块扫描、漂移迁移与排序
import { describe, it, expect } from "vitest"
import { writeFileSync, readFileSync, mkdirSync, rmSync, existsSync, readdirSync, utimesSync } from "node:fs"
import { join } from "node:path"
import { normalizeCompleted, parseArchiveBlocks, renderBlock, scanOrphanBlocks, normalizeMetadataBlockquote } from "../../task/archive-block"
import { checkArchive, fixArchive } from "../../task/normalize"
import { archiveTasks } from "../../task/archive"
import { stampVerified } from "../../task/verify-stamp"
import { acquireArchiveLock, releaseArchiveLock } from "../../task/lock"
import { tempDir } from "../helpers"

// 建临时任务目录
function makeDir(): string {
  const dir = tempDir("fxts-tk-tasks-")
  mkdirSync(join(dir, "archive"), { recursive: true })
  return dir
}

describe("元数据引用块归一", () => {
  it("删除空引用行并归一旧来源写法，正文里的引用行保留", () => {
    const body = [
      "> 计划位置：第 2 个（共 3 个）",
      ">",
      "> 延续 20261201-唐启云-前序（见 archive/202612/20261201.md）",
      "",
      "## 背景",
      "",
      "正文 > 引用保留",
    ].join("\n")
    const out = normalizeMetadataBlockquote(body)
    expect(out).not.toContain("\n>\n")
    expect(out).toContain("> 来源任务：20261201-唐启云-前序（见 archive/202612/20261201.md）")
    expect(out).toContain("正文 > 引用保留")
  })

  it("归档检查报出旧写法，--fix 归一", () => {
    const dir = makeDir()
    mkdirSync(join(dir, "archive", "202612"), { recursive: true })
    const file = join(dir, "archive", "202612", "20261201.md")
    writeFileSync(
      file,
      [
        "# 20261201 归档",
        "",
        "> 本文件由 toolkit 生成，勿手改（更新请运行 `toolkit task archive`）。",
        "",
        "## 20261201-唐启云-示例",
        "",
        "> 负责人：唐启云　状态：已完成　范围：common　完成时间：2026-12-01 10:00:00",
        "",
        "> 计划位置：第 2 个（共 3 个）",
        ">",
        "> 延续 20261201-唐启云-前序（见 archive/202612/20261201.md）",
        "> 计划：abcdef123456",
        "",
        "## 背景",
        "",
        "正文",
        "",
      ].join("\n"),
      "utf8",
    )
    expect(checkArchive(dir).some((issue) => issue.message.includes("元数据引用块"))).toBe(true)
    fixArchive(dir)
    const fixed = readFileSync(file, "utf8")
    expect(fixed).not.toContain("\n>\n")
    expect(fixed).toContain("> 来源任务：20261201-唐启云-前序（见 archive/202612/20261201.md）")
    // 裸计划标识按块标题日期补全为 `YYYYMMDD-<hash>`
    expect(fixed).toContain("> 计划：20261201-abcdef123456")
    rmSync(dir, { recursive: true, force: true })
  })

  it("裸计划标识按块标题日期补全，并按固定顺序重排", () => {
    const body = ["> 计划：abcdef123456", "> 计划位置：第 1 个（共 1 个）"].join("\n")
    expect(normalizeMetadataBlockquote(body, "20261202-唐启云-示例")).toBe(
      ["> 计划位置：第 1 个（共 1 个）", "> 计划：20261202-abcdef123456"].join("\n"),
    )
    expect(normalizeMetadataBlockquote(body)).toBe(
      ["> 计划位置：第 1 个（共 1 个）", "> 计划：abcdef123456"].join("\n"),
    )
  })

  it("来源字段改名、默认省略延续，并按固定顺序排列", () => {
    const body = [
      "> 计划：20261202-abcdef123456",
      "> 需求来源：用户原句「执行」",
      "> 来源链：扩展 20261201-唐启云-前序（见 archive/202612/20261201.md）",
      "> 计划位置：第 1 个（共 1 个）",
      "> 用户原话：执行\n> 意图判定：执行",
    ].join("\n")
    expect(normalizeMetadataBlockquote(body)).toBe(
      [
        "> 来源任务：扩展 20261201-唐启云-前序（见 archive/202612/20261201.md）",
        "> 计划位置：第 1 个（共 1 个）",
        "> 计划：20261202-abcdef123456",
        "> 需求来源：用户原句「执行」",
        "> 用户原话：执行\n> 意图判定：执行",
      ].join("\n"),
    )
    expect(normalizeMetadataBlockquote("> 来源任务：延续 20261201-唐启云-前序（见 archive/202612/20261201.md）")).toBe(
      "> 来源任务：20261201-唐启云-前序（见 archive/202612/20261201.md）",
    )
  })
})

describe("normalizeCompleted", () => {
  it("定宽补位与纯日期补 00:00", () => {
    expect(normalizeCompleted("2026-9-3")).toBe("2026-09-03 00:00:00")
    expect(normalizeCompleted("2026-09-03")).toBe("2026-09-03 00:00:00")
    expect(normalizeCompleted("2026-09-03T8:05:22")).toBe("2026-09-03 08:05:22")
    expect(normalizeCompleted("2026-09-03 08:05:00")).toBe("2026-09-03 08:05:00")
    // 单数字分钟与单数字小时同样补零（手工编辑归档时的常见写法）
    expect(normalizeCompleted("2026-1-2 3:4")).toBe("2026-01-02 03:04:00")
    expect(normalizeCompleted("2026-09-03T8:5:22")).toBe("2026-09-03 08:05:22")
    expect(normalizeCompleted("乱写的")).toBe("乱写的")
  })
})

describe("parseArchiveBlocks", () => {
  const src = [
    "# 20260903 归档",
    "",
    "## 20260903-唐启云-a",
    "",
    "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
    "",
    "a 正文",
    "",
    "---",
    "",
    "---",
    "",
    "## 20260903-唐启云-b",
    "",
    "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 09:00:00",
    "",
    "b 正文",
    "",
    "---",
    "",
  ].join("\n")

  it("块尾分隔符不残留（A8）", () => {
    const { blocks } = parseArchiveBlocks(src)
    expect(blocks).toHaveLength(2)
    expect(blocks[0]!.body).not.toMatch(/^---/)
    expect(blocks[0]!.body).not.toMatch(/---\s*$/)
    expect(blocks[0]!.body).toContain("a 正文")
  })

  it("疑似任务块扫描（A5）", () => {
    const withOrphan = src.replace(
      "b 正文",
      "b 正文\n\n## 20260903-唐启云-orphan\n\n> 负责人：唐启云　状态：已完成　范围：x\n\n无完成时间的孤儿块",
    )
    const orphans = scanOrphanBlocks(parseArchiveBlocks(withOrphan).blocks)
    expect(orphans).toEqual(["20260903-唐启云-orphan"])
  })

  it("以 `---` 为唯一权威边界：正文内部 `## ` 小节不被误切（B5）", () => {
    const withSection = [
      "# 20260903 归档",
      "",
      "## 20260903-唐启云-a",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "# a 标题",
      "",
      "## 目标",
      "",
      "a 正文",
      "",
      "---",
      "",
      "## 20260903-唐启云-b",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 09:00:00",
      "",
      "## 执行记录",
      "",
      "b 正文",
      "",
    ].join("\n")
    const { header, blocks } = parseArchiveBlocks(withSection)
    expect(header).toBe("# 20260903 归档")
    expect(blocks.map((b) => b.title)).toEqual(["20260903-唐启云-a", "20260903-唐启云-b"])
    expect(blocks[0]?.body).toContain("## 目标")
    expect(blocks[0]?.body).toContain("a 正文")
    expect(blocks[1]?.body).toContain("## 执行记录")
    expect(blocks[1]?.body).toContain("b 正文")
    // 正文小节不得被扫成疑似任务块
    expect(scanOrphanBlocks(blocks)).toEqual([])
  })

  it("块缺元数据行时仍按 `---` 解析为独立块（标题/元数据降为校验项）（B5）", () => {
    const noMeta = [
      "# 20260903 归档",
      "",
      "## 20260903-唐启云-a",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "a 正文",
      "",
      "---",
      "",
      "## 20260903-唐启云-noMeta",
      "",
      "无元数据行的块正文",
      "",
    ].join("\n")
    const { blocks } = parseArchiveBlocks(noMeta)
    expect(blocks.map((b) => b.title)).toEqual(["20260903-唐启云-a", "20260903-唐启云-noMeta"])
    expect(blocks[1]?.metaLine).toBeNull()
    expect(blocks[1]?.completed).toBe("")
    expect(blocks[1]?.body).toBe("无元数据行的块正文")
  })
})

describe("checkArchive / fixArchive（漂移迁移 A2 + 排序）", () => {
  it("只读检出排序与漂移，--fix 迁移到对应日期文件且修复后归一化 0 漂移", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const content = [
      "# 20260903 归档",
      "",
      "## 20260903-唐启云-early",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 09:00:00",
      "",
      "early 正文",
      "",
      "---",
      "",
      "## 20260903-唐启云-drift",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-05 08:00:00",
      "",
      "drift 正文",
      "",
      "---",
      "",
      "## 20260903-唐启云-late",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "late 正文",
      "",
    ].join("\n")
    writeFileSync(join(month, "20260903.md"), content, "utf8")

    const before = checkArchive(dir)
    expect(before.some((i) => i.message.includes("未按完成时间降序") && i.fixable)).toBe(true)
    const drift = before.find((i) => i.message.includes("与归档文件日期 20260903 不一致"))
    expect(drift?.message).toContain("迁移到 20260905.md")
    expect(drift?.fixable).toBe(true)

    const res = fixArchive(dir)
    expect(res.fixed).toBeGreaterThan(0)

    // 漂移块迁到 20260905.md
    expect(existsSync(join(month, "20260905.md"))).toBe(true)
    const after = checkArchive(dir)
    expect(after.some((i) => i.message.includes("不一致"))).toBe(false)
    expect(after.some((i) => i.message.includes("未按完成时间降序"))).toBe(false)

    // 20260903.md 内按降序且无重复分隔符
    const text = readFileSync(join(month, "20260903.md"), "utf8")
    const titlePos = text.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("## "))
    expect(titlePos).toEqual(["## 20260903-唐启云-late", "## 20260903-唐启云-early"])
    expect(text).not.toContain("---\n\n---")
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("orphan 仅报告不自动修复", () => {
  it("checkArchive 报告孤儿块，fix 后仍在", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const content = [
      "# 20260903 归档",
      "",
      "## 20260903-唐启云-a",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "a 正文",
      "",
      "## 20260903-唐启云-orphan",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x",
      "",
      "无完成时间",
      "",
    ].join("\n")
    writeFileSync(join(month, "20260903.md"), content, "utf8")
    expect(checkArchive(dir).some((i) => i.message.includes("疑似任务块"))).toBe(true)
    fixArchive(dir)
    expect(checkArchive(dir).some((i) => i.message.includes("疑似任务块"))).toBe(true)
    expect(readdirSync(month).includes("20260903.md")).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("同一归档文件内的重复任务块", () => {
  it("checkArchive 报重复块且标记为不可自动修复", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const block = [
      "## 20260903-唐启云-dup",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "正文",
      "",
      "---",
      "",
    ].join("\n")
    writeFileSync(join(month, "20260903.md"), ["# 20260903 归档", "", block, block].join("\n"), "utf8")
    const issues = checkArchive(dir)
    expect(issues.some((issue) => issue.message.includes("重复") && !issue.fixable)).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("同名不同计划共存不算重复块，也不阻断格式归一", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const makeBlock = (plan: string, time: string): string =>
      [
        "## 20260903-唐启云-dup",
        "",
        `> 负责人：唐启云　状态：已完成　范围：x　完成时间：${time}`,
        "",
        `> 计划：20260903-${plan}`,
        "",
        "正文",
        "",
        "---",
        "",
      ].join("\n")
    writeFileSync(
      join(month, "20260903.md"),
      ["# 20260903 归档", "", makeBlock("aaaa11111111", "2026-09-03 10:00:00"), makeBlock("bbbb22222222", "2026-09-03 09:00:00")].join("\n"),
      "utf8",
    )
    const issues = checkArchive(dir)
    expect(issues.some((issue) => issue.message.includes("重复"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("归档文件格式规范化", () => {
  it("多余空行可检出并由 --fix 重写为规范格式", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const content = [
      "# 20260903 归档",
      "",
      "> 本文件由 toolkit 生成，勿手改（更新请运行 `toolkit task archive`）。",
      "",
      "",
      "",
      "## 20260903-唐启云-a",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "a 正文",
      "",
    ].join("\n")
    writeFileSync(join(month, "20260903.md"), content, "utf8")

    const before = checkArchive(dir)
    expect(before.some((issue) => issue.message.includes("格式非规范") && issue.fixable)).toBe(true)

    fixArchive(dir)
    const text = readFileSync(join(month, "20260903.md"), "utf8")
    expect(text).not.toContain("\n\n\n")
    expect(checkArchive(dir).some((issue) => issue.message.includes("格式非规范"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("标题后缺空行被识别并修复", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const content = [
      "# 20260903 归档",
      "",
      "## 20260903-唐启云-a",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "## 过程摘要",
      "本记录由 1 次相邻整合累积而成：",
      "1. 并入终态：20260903-唐启云-b → 20260903-唐启云-a",
      "",
    ].join("\n")
    writeFileSync(join(month, "20260903.md"), content, "utf8")

    expect(checkArchive(dir).some((issue) => issue.message.includes("标题后缺空行") && issue.fixable)).toBe(true)

    fixArchive(dir)
    const text = readFileSync(join(month, "20260903.md"), "utf8")
    expect(text).toContain("## 过程摘要\n\n本记录由 1 次相邻整合累积而成：")
    expect(checkArchive(dir).some((issue) => issue.message.includes("格式非规范"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("元数据补全保留原状态（F7）", () => {
  it("缺负责人但带 状态/范围 的块修复后状态不变", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const content = [
      "# 20260903 归档",
      "",
      "## 20260903-唐启云-giveup",
      "",
      "> 状态：已放弃　范围：内容　完成时间：2026-09-03 10:00:00",
      "",
      "正文",
      "",
    ].join("\n")
    writeFileSync(join(month, "20260903.md"), content, "utf8")
    fixArchive(dir)
    const text = readFileSync(join(month, "20260903.md"), "utf8")
    expect(text).toContain("状态：已放弃")
    expect(text).not.toContain("状态：已完成")
    expect(text).toContain("负责人：唐启云")
    expect(text).toContain("范围：内容")
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("月份目录不一致（E9/K4）", () => {
  it("checkArchive 检出放错月份目录的归档文件", () => {
    const dir = makeDir()
    mkdirSync(join(dir, "archive", "202608"), { recursive: true })
    writeFileSync(
      join(dir, "archive", "202608", "20260903.md"),
      "# 20260903 归档\n\n## 20260903-唐启云-a\n\n> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00\n\na\n",
      "utf8",
    )
    expect(checkArchive(dir).some((i) => i.message.includes("月份目录"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("--fix 把放错月份目录的文件移到正确月份目录（K4）", () => {
    const dir = makeDir()
    mkdirSync(join(dir, "archive", "202608"), { recursive: true })
    const content =
      "# 20260903 归档\n\n## 20260903-唐启云-a\n\n> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00\n\na\n"
    writeFileSync(join(dir, "archive", "202608", "20260903.md"), content, "utf8")
    const res = fixArchive(dir)
    expect(res.fixed).toBeGreaterThan(0)
    expect(existsSync(join(dir, "archive", "202609", "20260903.md"))).toBe(true)
    expect(existsSync(join(dir, "archive", "202608", "20260903.md"))).toBe(false)
    expect(checkArchive(dir).some((i) => i.message.includes("月份目录"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("archiveTasks 锁与 header（E1/E2）", () => {
  // 建含已完成 active 任务的任务目录
  function withDone(): { dir: string; date: string } {
    const dir = makeDir()
    mkdirSync(join(dir, "active", "202609"), { recursive: true })
    writeFileSync(
      join(dir, "active", "202609", "20260904-唐启云-done.md"),
      "---\nowner: 唐启云\nstatus: 已完成\ncreated: 20260904\nupdated: 20260904\ncompleted: '2026-09-04 09:00:00'\ndepends_on: []\nscope: 测\n---\n\n# done\n\n> 用户原话：执行\n> 意图判定：执行\n",
      "utf8",
    )
    // 归档契约：归档前须持有验收戳；本组用例只关心锁与 header，按无交付物盖戳
    stampVerified(dir, "20260904-唐启云-done", [], dir)
    return { dir, date: "2026-09-04" }
  }

  it("归档合并保留自定义 header（E1）", () => {
    const { dir } = withDone()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    writeFileSync(
      join(month, "20260904.md"),
      "# custom 头部\n\n> 手工引言，归档时不可覆盖。\n\n## 20260904-唐启云-old\n\n> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-04 08:00:00\n\nold\n",
      "utf8",
    )
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    const text = readFileSync(join(month, "20260904.md"), "utf8")
    expect(text.startsWith("# custom 头部")).toBe(true)
    expect(text).toContain("手工引言")
    expect(text).toContain("## 20260904-唐启云-done")
    rmSync(dir, { recursive: true, force: true })
  })

  // 建带计划标识的已完成任务；plan 为空串时不写计划行
  function withPlan(name: string, plan: string, body = "新正文"): string {
    const dir = makeDir()
    mkdirSync(join(dir, "active", "202609"), { recursive: true })
    const planLine = plan ? `> 计划：${plan}\n` : ""
    writeFileSync(
      join(dir, "active", "202609", `${name}.md`),
      `---\nowner: 唐启云\nstatus: 已完成\ncreated: 20260904\nupdated: 20260904\ncompleted: '2026-09-04 09:00:00'\ndepends_on: []\nscope: 测\n---\n\n# 任务\n\n> 计划位置：待排期\n${planLine}> 用户原话：执行\n> 意图判定：执行\n\n## 背景\n\n${body}\n`,
      "utf8",
    )
    stampVerified(dir, name, [], dir)
    return dir
  }

  // 预置归档块：plan 为空串时不写计划行
  function seedArchive(dir: string, title: string, plan: string, body: string, date = "20260904"): string {
    const month = join(dir, "archive", date.slice(0, 6))
    mkdirSync(month, { recursive: true })
    const planLine = plan ? `> 计划：${plan}\n` : ""
    const file = join(month, `${date}.md`)
    writeFileSync(
      file,
      `## ${title}\n\n> 负责人：唐启云　状态：已完成　范围：测　完成时间：${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)} 08:00:00\n\n# 任务\n\n> 计划位置：已归档\n${planLine}\n${body}\n`,
      "utf8",
    )
    return file
  }

  it("同名不同计划按身份键共存，旧块逐字保留", () => {
    const name = "20260904-唐启云-回归验收"
    const dir = withPlan(name, "20260904-bbbb22222222")
    const file = seedArchive(dir, name, "20260904-aaaa11111111", "旧一轮正文")
    const oldBlock = readFileSync(file, "utf8").trim()
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    expect(res.blocked).toEqual([])
    const text = readFileSync(file, "utf8")
    // 旧块逐字保留，新块按完成时间置顶共存
    expect(text).toContain(oldBlock)
    expect(text.startsWith(`## ${name}\n\n> 负责人：唐启云　状态：已完成　范围：测　完成时间：2026-09-04 09:00:00`)).toBe(true)
    expect(parseArchiveBlocks(text).blocks.map((b) => b.title)).toEqual([name, name])
    expect(res.warnings.some((w) => w.includes("同名块按身份键共存"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("显式 --task 同名不同计划同样共存归档", () => {
    const name = "20260904-唐启云-回归验收"
    const dir = withPlan(name, "20260904-bbbb22222222")
    const file = seedArchive(dir, name, "20260904-aaaa11111111", "旧一轮正文")
    const oldBlock = readFileSync(file, "utf8").trim()
    const res = archiveTasks(dir, true, { task: name, cwd: dir })
    expect(res.archived).toBe(1)
    const text = readFileSync(file, "utf8")
    expect(text).toContain(oldBlock)
    expect(parseArchiveBlocks(text).blocks).toHaveLength(2)
    rmSync(dir, { recursive: true, force: true })
  })

  it("同名一方缺计划标识时拒绝覆盖（身份不明）", () => {
    const name = "20260904-唐启云-回归验收"
    const dir = withPlan(name, "20260904-bbbb22222222")
    const file = seedArchive(dir, name, "", "旧一轮正文")
    const before = readFileSync(file, "utf8")
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(0)
    expect(res.blocked).toContain(name)
    expect(readFileSync(file, "utf8")).toBe(before)
    rmSync(dir, { recursive: true, force: true })
  })

  it("同名块同一计划同一文件允许幂等替换", () => {
    const name = "20260904-唐启云-回归验收"
    const dir = withPlan(name, "20260904-aaaa11111111", "补充后的新正文")
    seedArchive(dir, name, "20260904-aaaa11111111", "旧正文")
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    const text = readFileSync(join(dir, "archive", "202609", "20260904.md"), "utf8")
    expect(text).toContain("补充后的新正文")
    expect(text).not.toContain("旧正文")
    rmSync(dir, { recursive: true, force: true })
  })

  it("同名块落在另一归档文件时拒绝覆盖", () => {
    const name = "20260904-唐启云-回归验收"
    const dir = withPlan(name, "20260904-aaaa11111111")
    const other = seedArchive(dir, name, "20260904-aaaa11111111", "另一文件旧块", "20260905")
    const before = readFileSync(other, "utf8")
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(0)
    expect(res.blocked).toContain(name)
    expect(readFileSync(other, "utf8")).toBe(before)
    rmSync(dir, { recursive: true, force: true })
  })

  it("双方都缺计划标识且正文不同时拒绝覆盖", () => {
    const name = "20260904-唐启云-无计划任务"
    const dir = withPlan(name, "", "新正文")
    const file = seedArchive(dir, name, "", "旧正文")
    const before = readFileSync(file, "utf8")
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(0)
    expect(res.blocked).toContain(name)
    expect(readFileSync(file, "utf8")).toBe(before)
    rmSync(dir, { recursive: true, force: true })
  })

  it("双方都缺计划标识但渲染内容一致时按幂等重归档放行", () => {
    const name = "20260904-唐启云-无计划任务"
    const dir = withPlan(name, "")
    const first = archiveTasks(dir, true, { cwd: dir })
    expect(first.archived).toBe(1)
    const file = join(dir, "archive", "202609", "20260904.md")
    const snapshot = readFileSync(file, "utf8")
    // 同内容重建同名任务档后再次归档：块内容一致，视为同一任务幂等替换
    mkdirSync(join(dir, "active", "202609"), { recursive: true })
    writeFileSync(
      join(dir, "active", "202609", `${name}.md`),
      `---\nowner: 唐启云\nstatus: 已完成\ncreated: 20260904\nupdated: 20260904\ncompleted: '2026-09-04 09:00:00'\ndepends_on: []\nscope: 测\n---\n\n# 任务\n\n> 计划位置：待排期\n> 用户原话：执行\n> 意图判定：执行\n\n## 背景\n\n新正文\n`,
      "utf8",
    )
    stampVerified(dir, name, [], dir)
    const second = archiveTasks(dir, true, { cwd: dir })
    expect(second.archived).toBe(1)
    expect(readFileSync(file, "utf8")).toBe(snapshot)
    rmSync(dir, { recursive: true, force: true })
  })

  it("陈旧归档锁自动接管（E2）", () => {
    const { dir } = withDone()
    const lock = join(dir, ".archive.lock")
    writeFileSync(lock, "stale", "utf8")
    const old = new Date(Date.now() - 11 * 60 * 1000)
    utimesSync(lock, old, old)
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    expect(existsSync(lock)).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("并发新鲜锁仍跳过（E2）", () => {
    const { dir } = withDone()
    writeFileSync(join(dir, ".archive.lock"), "fresh", "utf8")
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(0)
    expect(res.warnings.some((w) => w.includes("归档锁"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("持有进程仍存活且未超绝对上限时，超兜底阈值的锁文件不被接管", () => {
    const { dir } = withDone()
    const lock = join(dir, ".archive.lock")
    // 锁记录本进程（存活），mtime 超过 10 分钟兜底阈值但未达绝对上限：验证识别到持有者时不再按时间误抢
    writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: Date.now() - 11 * 60 * 1000 }), "utf8")
    const old = new Date(Date.now() - 11 * 60 * 1000)
    utimesSync(lock, old, old)
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(0)
    expect(existsSync(lock)).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("持有进程看似存活但锁龄超过绝对上限时强制接管（兜底 pid 复用）", () => {
    const { dir } = withDone()
    const lock = join(dir, ".archive.lock")
    // pid 取本进程（必然存活）模拟 pid 被无关进程占用的残留锁，锁龄超 30 分钟绝对上限应被强制接管
    writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: Date.now() - 60 * 60 * 1000 }), "utf8")
    const old = new Date(Date.now() - 60 * 60 * 1000)
    utimesSync(lock, old, old)
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    expect(existsSync(lock)).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("持有进程已消失时，锁被接管", () => {
    const { dir } = withDone()
    // 取一个必然不存在的 pid，模拟上次进程异常退出的残留锁
    writeFileSync(join(dir, ".archive.lock"), JSON.stringify({ pid: 999999999, startedAt: Date.now() }), "utf8")
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    expect(existsSync(join(dir, ".archive.lock"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("归档锁持有者校验", () => {
  it("获取锁写入 pid 与启动时间，正常释放后锁文件消失", () => {
    const dir = makeDir()
    const fd = acquireArchiveLock(dir)
    expect(fd).not.toBeNull()
    const raw = JSON.parse(readFileSync(join(dir, ".archive.lock"), "utf8"))
    expect(raw.pid).toBe(process.pid)
    expect(typeof raw.startedAt).toBe("number")
    releaseArchiveLock(dir, fd as number)
    expect(existsSync(join(dir, ".archive.lock"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("锁已被他人接管时，释放不误删对方的锁", () => {
    const dir = makeDir()
    const fd = acquireArchiveLock(dir)
    expect(fd).not.toBeNull()
    const lock = join(dir, ".archive.lock")
    writeFileSync(lock, JSON.stringify({ pid: process.pid + 1, startedAt: 1 }), "utf8")
    releaseArchiveLock(dir, fd as number)
    expect(existsSync(lock)).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("未来时间检测", () => {
  const HOUR = 60 * 60 * 1000

  // 以本地时区把时间戳渲染为 YYYY-MM-DD HH:mm:ss 墙上串：渲染与解析同轴，期望值不随运行环境时区漂移
  function wallString(ts: number): string {
    const d = new Date(ts)
    const p = (n: number) => String(n).padStart(2, "0")
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  }

  // 建含指定完成时间的归档块，归档文件日期与完成时间同日（避免叠加日期漂移告警）
  function withArchiveAt(completed: string): string {
    const dir = makeDir()
    const compact = completed.slice(0, 10).replace(/-/g, "")
    const month = join(dir, "archive", compact.slice(0, 6))
    mkdirSync(month, { recursive: true })
    writeFileSync(
      join(month, `${compact}.md`),
      `# ${compact} 归档\n\n## ${compact}-唐启云-a\n\n> 负责人：唐启云　状态：已完成　范围：x　完成时间：${completed}\n\na\n`,
      "utf8",
    )
    return dir
  }

  // 建含远期未来完成时间的归档块（固定 2099 年，不随执行时间漂移）
  function withFutureArchive(): string {
    const dir = makeDir()
    const month = join(dir, "archive", "209901")
    mkdirSync(month, { recursive: true })
    writeFileSync(
      join(month, "20990101.md"),
      "# 20990101 归档\n\n## 20990101-唐启云-a\n\n> 负责人：唐启云　状态：已完成　范围：x　完成时间：2099-01-01 00:00:00\n\na\n",
      "utf8",
    )
    return dir
  }

  it("checkArchive 检出未来时间且标记不可自动修复，fix 后保留原值", () => {
    const dir = withFutureArchive()
    const hits = checkArchive(dir).filter((i) => i.message.includes("晚于当前系统时间"))
    expect(hits).toHaveLength(1)
    expect(hits[0]?.fixable).toBe(false)
    fixArchive(dir)
    // 未来时间不可自动修复：fix 后仍被检出，等待人工核实
    expect(checkArchive(dir).some((i) => i.message.includes("晚于当前系统时间"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("archiveTasks 归档未来时间任务产生软告警", () => {
    const dir = makeDir()
    mkdirSync(join(dir, "active", "209901"), { recursive: true })
    writeFileSync(
      join(dir, "active", "209901", "20990101-唐启云-future.md"),
      "---\nowner: 唐启云\nstatus: 已完成\ncreated: 20990101\nupdated: 20990101\ncompleted: '2099-01-01 00:00:00'\ndepends_on: []\nscope: 测\n---\n\n# future\n\n> 用户原话：执行\n> 意图判定：执行\n",
      "utf8",
    )
    stampVerified(dir, "20990101-唐启云-future", [], dir)
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    expect(res.warnings.some((w) => w.includes("晚于当前系统时间"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("checkArchive 对容差内完成时间（UTC+8 偏移量级）不误报", () => {
    const dir = withArchiveAt(wallString(Date.now() + 8 * HOUR))
    expect(checkArchive(dir).some((i) => i.message.includes("晚于当前系统时间"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("archiveTasks 对容差内完成时间不产生未来时间软告警", () => {
    const dir = makeDir()
    const completed = wallString(Date.now() + 8 * HOUR)
    const compact = completed.slice(0, 10).replace(/-/g, "")
    mkdirSync(join(dir, "active", compact.slice(0, 6)), { recursive: true })
    writeFileSync(
      join(dir, "active", compact.slice(0, 6), `${compact}-唐启云-tolerant.md`),
      `---\nowner: 唐启云\nstatus: 已完成\ncreated: ${compact}\nupdated: ${compact}\ncompleted: '${completed}'\ndepends_on: []\nscope: 测\n---\n\n# tolerant\n\n> 用户原话：执行\n> 意图判定：执行\n`,
      "utf8",
    )
    stampVerified(dir, `${compact}-唐启云-tolerant`, [], dir)
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    expect(res.warnings.some((w) => w.includes("晚于当前系统时间"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("完成时间无法识别（缺陷 2）", () => {
  it("checkArchive 报不可识别且不可自动修复；fix 不迁移、不生成垃圾路径归档", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    writeFileSync(
      join(month, "20260903.md"),
      "# 20260903 归档\n\n## 20260903-唐启云-bad\n\n> 负责人：唐启云　状态：已完成　范围：x　完成时间：乱写的\n\nbad 正文\n",
      "utf8",
    )

    const hit = checkArchive(dir).find((i) => i.message.includes("无法识别为日期或日期+时间"))
    expect(hit).toBeTruthy()
    expect(hit?.fixable).toBe(false)

    const res = fixArchive(dir)
    expect(res.issues.some((i) => i.message.includes("无法识别，未迁移"))).toBe(true)
    // 归档目录不得新增任何文件（尤其不得出现以自由文本命名的垃圾归档路径）
    expect(readdirSync(month)).toEqual(["20260903.md"])
    expect(existsSync(join(dir, "archive", "乱写的.md"))).toBe(false)
    // 原块保留原位等待人工确认
    expect(readFileSync(join(month, "20260903.md"), "utf8")).toContain("20260903-唐启云-bad")
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("换行风格回归", () => {
  // 建已完成 active 任务，正文行尾写死 CRLF（模拟 Windows 编辑器写入）
  function withCrlfBody(): string {
    const dir = makeDir()
    mkdirSync(join(dir, "active", "202609"), { recursive: true })
    const fm = "---\nowner: 唐启云\nstatus: 已完成\ncreated: 20260904\nupdated: 20260904\ncompleted: '2026-09-04 09:00:00'\ndepends_on: []\nscope: 测\n---\n\n# done\n\n> 用户原话：执行\n> 意图判定：执行\n\n正文第一行\n\n正文第二行\n"
    writeFileSync(join(dir, "active", "202609", "20260904-唐启云-crlf.md"), fm.replace(/\n/g, "\r\n"), "utf8")
    // 归档契约：归档前须持有验收戳；本用例只关心行尾归一，按无交付物盖戳
    stampVerified(dir, "20260904-唐启云-crlf", [], dir)
    return dir
  }

  it("归档 CRLF 源文件不产生双重 CR（写入 LF 风格归档）", () => {
    const dir = withCrlfBody()
    const res = archiveTasks(dir, true, { cwd: dir })
    expect(res.archived).toBe(1)
    const text = readFileSync(join(dir, "archive", "202609", "20260904.md"), "utf8")
    // LF 风格归档文件中不允许出现任何 CR（正文 CRLF 已被归一，写盘仅按 eol 转换一次）
    expect(text).not.toMatch(/\r/)
    expect(text).toContain("正文第一行")
    rmSync(dir, { recursive: true, force: true })
  })

  it("解析已污染的双重 CR 归档文件，渲染后剥离孤立 CR", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    // 历史污染样本：块分隔与正文行尾均为 \r\r\n
    const polluted = "# 20260904 归档\r\r\n\r\r\n## 20260904-唐启云-a\r\r\n\r\r\n> 负责人：唐启云　状态：已完成　范围：测　完成时间：2026-09-04 08:00:00\r\r\n\r\r\n正文行\r\r\n"
    writeFileSync(join(month, "20260904.md"), polluted, "utf8")
    const { header, blocks } = parseArchiveBlocks(readFileSync(join(month, "20260904.md"), "utf8"))
    expect(header).toBe("# 20260904 归档")
    expect(blocks).toHaveLength(1)
    // 渲染结果不应再携带孤立 CR，写回后即为干净行尾
    expect(renderBlock(blocks[0]!)).not.toMatch(/\r/)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("git 冲突标记归一（多写者同天归档）", () => {
  // 构造双方各追加一个任务块（含块间 `---` 一并纳入冲突区）的冲突归档文件，模拟 pull 产生的 3-way 冲突
  const conflicted = [
    "# 20260903 归档",
    "",
    "> 本文件由 toolkit 生成，勿手改（更新请运行 `toolkit task archive`）。",
    "",
    "<<<<<<< HEAD",
    "## 20260903-唐启云-mine",
    "",
    "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
    "",
    "mine 正文",
    "",
    "---",
    "",
    "=======",
    "## 20260903-唐启云-yours",
    "",
    "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 11:00:00",
    "",
    "yours 正文",
    "",
    "---",
    "",
    ">>>>>>> feature",
    "## 20260903-唐启云-base",
    "",
    "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 09:00:00",
    "",
    "base 正文",
    "",
  ].join("\n")

  it("checkArchive 检出冲突标记且标记可自动修复", () => {
    const dir = makeDir()
    mkdirSync(join(dir, "archive", "202609"), { recursive: true })
    writeFileSync(join(dir, "archive", "202609", "20260903.md"), conflicted, "utf8")
    const hits = checkArchive(dir).filter((i) => i.message.includes("git 冲突标记"))
    expect(hits).toHaveLength(1)
    expect(hits[0]?.fixable).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("--fix 取并集去重并按完成时间降序，标记无残留", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    writeFileSync(join(month, "20260903.md"), conflicted, "utf8")

    const res = fixArchive(dir)
    expect(res.fixed).toBeGreaterThan(0)

    const text = readFileSync(join(month, "20260903.md"), "utf8")
    // 全部冲突标记与 base 段不得残留
    expect(text).not.toContain("<<<<<<<")
    expect(text).not.toContain(">>>>>>>")
    expect(text).not.toMatch(/^={7,}\s*$/m)
    expect(text).not.toContain("|||||||")
    // 文件头保留，三块并集按完成时间降序
    expect(text.startsWith("# 20260903 归档")).toBe(true)
    const titles = text
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.startsWith("## "))
    expect(titles).toEqual(["## 20260903-唐启云-yours", "## 20260903-唐启云-mine", "## 20260903-唐启云-base"])
    expect(text).not.toContain("---\n\n---")
    // 修复后不再检出冲突
    expect(checkArchive(dir).some((i) => i.message.includes("git 冲突标记"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("diff3 风格（含 base 段）丢弃 base 段且无残留", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const diff3 = [
      "# 20260903 归档",
      "",
      "<<<<<<< HEAD",
      "## 20260903-唐启云-a",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "a 正文",
      "",
      "||||||| merged common ancestors",
      "## 20260903-唐启云-old",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 08:00:00",
      "",
      "old 正文",
      "",
      "=======",
      "## 20260903-唐启云-b",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 11:00:00",
      "",
      "b 正文",
      "",
      ">>>>>>> feature",
      "",
    ].join("\n")
    writeFileSync(join(month, "20260903.md"), diff3, "utf8")

    fixArchive(dir)
    const text = readFileSync(join(month, "20260903.md"), "utf8")
    expect(text).not.toContain("|||||||")
    expect(text).not.toContain("20260903-唐启云-old")
    expect(text).toContain("20260903-唐启云-a")
    expect(text).toContain("20260903-唐启云-b")
    rmSync(dir, { recursive: true, force: true })
  })

  it("正文单独出现的 `=======` 分隔线不被误判为冲突", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    const content = [
      "# 20260903 归档",
      "",
      "## 20260903-唐启云-a",
      "",
      "> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00",
      "",
      "正文上半",
      "",
      "=======",
      "",
      "正文下半",
      "",
    ].join("\n")
    writeFileSync(join(month, "20260903.md"), content, "utf8")
    expect(checkArchive(dir).some((i) => i.message.includes("git 冲突标记"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("范围形态归一与人工提示", () => {
  it("顿号分隔范围 check 报可修、--fix 归一为半角加号", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    writeFileSync(
      join(month, "20260905.md"),
      "# 20260905 归档\n\n## 20260905-张三-复合\n\n> 负责人：张三　状态：已完成　范围：core、docs　完成时间：2026-09-05 10:00:00\n\n正文\n",
      "utf8",
    )
    const hits = checkArchive(dir).filter((i) => i.message.includes("顿号"))
    expect(hits).toHaveLength(1)
    expect(hits[0]?.fixable).toBe(true)
    const res = fixArchive(dir)
    expect(res.fixed).toBeGreaterThan(0)
    const text = readFileSync(join(month, "20260905.md"), "utf8")
    expect(text).toContain("范围：core+docs")
    // 修复后不再检出
    expect(checkArchive(dir).some((i) => i.message.includes("顿号"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("括号注释范围仅提示人工、--fix 不自动删留", () => {
    const dir = makeDir()
    const month = join(dir, "archive", "202609")
    mkdirSync(month, { recursive: true })
    writeFileSync(
      join(month, "20260905.md"),
      "# 20260905 归档\n\n## 20260905-张三-带注\n\n> 负责人：张三　状态：已完成　范围：pub-facade(注释)　完成时间：2026-09-05 10:00:00\n\n正文\n",
      "utf8",
    )
    const hits = checkArchive(dir).filter((i) => i.message.includes("括号"))
    expect(hits).toHaveLength(1)
    expect(hits[0]?.fixable).toBe(false)
    const res = fixArchive(dir)
    expect(res.fixed).toBe(0)
    expect(res.issues.some((i) => i.message.includes("括号"))).toBe(true)
    expect(readFileSync(join(month, "20260905.md"), "utf8")).toContain("范围：pub-facade(注释)")
    rmSync(dir, { recursive: true, force: true })
  })
})
