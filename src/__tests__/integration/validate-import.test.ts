// active 校验与导入单测：依赖引用归一、元数据/命名软告警、复选框开关、冲突序号与截断告警、自定义列映射、扩展字段透传
import { describe, it, expect, afterEach } from "vitest"
import { writeFileSync, mkdirSync, rmSync, readFileSync, existsSync } from "node:fs"
import { join } from "node:path"
import { validateTasks } from "../../task/validate"
import { importTasks } from "../../task/import"
import { parseTaskName } from "../../task/name"
import { resetToolkitConfigCache } from "../../config"
import { todayCompact } from "../../date"
import { tempDir } from "../helpers"

const cwd = process.cwd()

afterEach(() => {
  process.chdir(cwd)
  resetToolkitConfigCache()
})

function taskDir(): string {
  return tempDir("fxts-tk-active-")
}

// 写 active 文件（202609 子目录）；正文标题按文件名简述回填，夹具自身满足「简述源出标题」
function putFile(dir: string, name: string, content: string): void {
  const p = join(dir, "active", "202609", name)
  mkdirSync(join(dir, "active", "202609"), { recursive: true })
  const brief = parseTaskName(name)?.brief
  writeFileSync(p, brief ? content.replace(/^# 标题$/m, `# ${brief}`) : content, "utf8")
}

// 默认合法文件内容
function valid(extra = "", body = ""): string {
  return `---\nowner: 唐启云\nstatus: 待办\ncreated: 20260903\nupdated: 20260903\ncompleted: ''\ndepends_on: []\nscope: 测\n---\n\n# 标题\n> 计划：20260903-abcdef123456\n${body}${extra}`
}

const warnTexts = (dir: string) => validateTasks(dir, dir).issues.filter((i) => i.level === "warn").map((i) => i.message)
const errTexts = (dir: string) => validateTasks(dir, dir).issues.filter((i) => i.level === "error").map((i) => i.message)

describe("validateTasks 依赖与命名校验", () => {
  it("合法文件 0 问题", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid())
    expect(validateTasks(dir, dir).issues).toHaveLength(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it("词标记只认行首子项形态，代码块与引用块不告警", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid("", "正文提到待办与待核对，但不是行首子项\n\n```\n- 待办：代码块内\n```\n\n> - 待确认：引用块内\n"))
    expect(warnTexts(dir).some((m) => m.includes("未闭合待办标记"))).toBe(false)
    putFile(dir, "20260903-唐启云-b.md", valid("", "- 待办：补齐文档\n"))
    expect(warnTexts(dir).some((m) => m.includes("未闭合待办标记"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("scope 取值须在端清单内或为 common，载体缺失时跳过", () => {
    const dir = taskDir()
    mkdirSync(join(dir, ".toolkit", "charter"), { recursive: true })
    writeFileSync(
      join(dir, ".toolkit", "charter", "index.md"),
      "<!-- toolkit-charter: v1.0 -->\n\n## 一、端清单\n\n| 端名 | 说明 |\n| --- | --- |\n| toolkit | 工具 |\n",
      "utf8",
    )
    putFile(dir, "20260903-唐启云-ok.md", valid().replace("scope: 测", "scope: toolkit"))
    putFile(dir, "20260903-唐启云-common.md", valid().replace("scope: 测", "scope: common"))
    putFile(dir, "20260903-唐启云-bad.md", valid().replace("scope: 测", "scope: src/cli.ts"))
    const invalid = warnTexts(dir).filter((m) => m.includes("不在端清单内"))
    expect(invalid).toHaveLength(1)
    expect(invalid[0]).toContain("src/cli.ts")

    const noCarrier = taskDir()
    putFile(noCarrier, "20260903-唐启云-bad.md", valid().replace("scope: 测", "scope: src/cli.ts"))
    expect(warnTexts(noCarrier).some((m) => m.includes("不在端清单内"))).toBe(false)

    // 载体存在但端清单为空表：视为未声明端名，同样跳过校验
    const emptyList = taskDir()
    mkdirSync(join(emptyList, ".toolkit", "charter"), { recursive: true })
    writeFileSync(
      join(emptyList, ".toolkit", "charter", "index.md"),
      "<!-- toolkit-charter: v1.0 -->\n\n## 一、端清单\n\n| 端名 | 说明 |\n| --- | --- |\n",
      "utf8",
    )
    putFile(emptyList, "20260903-唐启云-bad.md", valid().replace("scope: 测", "scope: src/cli.ts"))
    expect(warnTexts(emptyList).some((m) => m.includes("不在端清单内"))).toBe(false)
    rmSync(emptyList, { recursive: true, force: true })
    rmSync(dir, { recursive: true, force: true })
    rmSync(noCarrier, { recursive: true, force: true })
  })

  it("依赖引用带 .md 后缀仍能命中（A1）", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid().replace("depends_on: []", "depends_on: [20260903-唐启云-b.md]"))
    putFile(dir, "20260903-唐启云-b.md", valid())
    expect(validateTasks(dir, dir).issues).toHaveLength(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it(".md 后缀成环可检出", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-x.md", valid().replace("depends_on: []", "depends_on: [20260903-唐启云-y.md]"))
    putFile(dir, "20260903-唐启云-y.md", valid().replace("depends_on: []", "depends_on: [20260903-唐启云-x.md]"))
    expect(warnTexts(dir).some((m) => m.includes("循环依赖"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("多个独立环一次全部检出", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid().replace("depends_on: []", "depends_on: [20260903-唐启云-b.md]"))
    putFile(dir, "20260903-唐启云-b.md", valid().replace("depends_on: []", "depends_on: [20260903-唐启云-a.md]"))
    putFile(dir, "20260903-唐启云-c.md", valid().replace("depends_on: []", "depends_on: [20260903-唐启云-d.md]"))
    putFile(dir, "20260903-唐启云-d.md", valid().replace("depends_on: []", "depends_on: [20260903-唐启云-c.md]"))
    expect(warnTexts(dir).filter((m) => m.includes("循环依赖"))).toHaveLength(2)
    rmSync(dir, { recursive: true, force: true })
  })

  it("缺 owner/created、文件名与 created 不一致给出软告警（A3）", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid())
    putFile(dir, "zz-任务.md", "---\nstatus: 待办\ncreated: 20260903\nupdated: 20260903\ncompleted: ''\ndepends_on: []\nscope: 测\n---\n\n# 标题\n")
    putFile(dir, "20260902-唐启云-b.md", valid().replace("created: 20260903", "created: 20260905"))
    const warns = warnTexts(dir)
    expect(warns.some((m) => m.includes("缺少 owner") && m.includes("toolkit task update"))).toBe(true)
    expect(warns.some((m) => m.includes("文件名不符合规范") && m.includes("建议重命名为"))).toBe(true)
    expect(warns.some((m) => m.includes("与 created") && m.includes("重命名为"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("active 根目录直放任务文件软告警（F1）", () => {
    const dir = taskDir()
    mkdirSync(join(dir, "active"), { recursive: true })
    writeFileSync(join(dir, "active", "20260903-唐启云-root.md"), valid(), "utf8")
    expect(warnTexts(dir).some((m) => m.includes("月份子目录"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("created/completed 非真实日期软告警（E5）", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid().replace("created: 20260903", "created: 20261399"))
    putFile(dir, "20260903-唐启云-b.md", valid().replace("completed: ''", "completed: '2026-02-31 08:00:00'"))
    const warns = warnTexts(dir)
    expect(warns.some((m) => m.includes("created「20261399」日期不存在"))).toBe(true)
    expect(warns.some((m) => m.includes("completed「2026-02-31 08:00:00」日期不存在"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("scope 含顿号/逗号/括号/路径分隔符软告警，加号多值与干净单值不报", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-d.md", valid().replace("scope: 测", "scope: a、b"))
    putFile(dir, "20260903-唐启云-e.md", valid().replace("scope: 测", "scope: x(注释)"))
    putFile(dir, "20260903-唐启云-f.md", valid().replace("scope: 测", "scope: a,b"))
    putFile(dir, "20260903-唐启云-g.md", valid().replace("scope: 测", "scope: web+server"))
    putFile(dir, "20260903-唐启云-i.md", valid().replace("scope: 测", "scope: web/ui"))
    putFile(dir, "20260903-唐启云-j.md", valid().replace("scope: 测", "scope: a b"))
    putFile(dir, "20260903-唐启云-h.md", valid())
    const warns = warnTexts(dir)
    expect(warns.some((m) => m.includes("scope「a、b」") && m.includes("半角加号"))).toBe(true)
    expect(warns.some((m) => m.includes("scope「x(注释)」") && m.includes("移入正文"))).toBe(true)
    expect(warns.some((m) => m.includes("scope「a,b」") && m.includes("半角加号"))).toBe(true)
    expect(warns.some((m) => m.includes("scope「web/ui」") && m.includes("含路径分隔符"))).toBe(true)
    expect(warns.some((m) => m.includes("scope「a b」") && m.includes("含空格"))).toBe(true)
    expect(warns.filter((m) => m.includes("scope「web+server」") || m.includes("scope「测」"))).toHaveLength(0)
    rmSync(dir, { recursive: true, force: true })
  })

  it("task.pendingMarkers=false 关闭词标记扫描（E8）", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-m.md", valid("", "\n待办：收尾项\n"))
    // 默认开：词标记「待办」会告警
    expect(warnTexts(dir).some((m) => m.includes("未闭合待办标记"))).toBe(true)

    // 配置关闭：词标记不再告警
    const cfgDir = tempDir("fxts-tk-cfg-pm-")
    writeFileSync(join(cfgDir, ".toolkitrc.json"), JSON.stringify({ task: { pendingMarkers: false } }), "utf8")
    process.chdir(cfgDir)
    resetToolkitConfigCache()
    expect(warnTexts(dir).some((m) => m.includes("未闭合待办标记"))).toBe(false)
    process.chdir(cwd)
    resetToolkitConfigCache()
    rmSync(dir, { recursive: true, force: true })
    rmSync(cfgDir, { recursive: true, force: true })
  })

  it("- [ ] 默认作为未闭合待办扫描，配置关闭后不报（A6）", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-box.md", valid("", "\n- [ ] 待勾选\n"))
    expect(warnTexts(dir).some((m) => m.includes("未勾选"))).toBe(true)

    // 关闭复选框扫描：进入带 .toolkitrc.json 的临时目录再校验
    const cfgDir = tempDir("fxts-tk-cfg-")
    writeFileSync(join(cfgDir, ".toolkitrc.json"), JSON.stringify({ task: { includeCheckbox: false } }), "utf8")
    process.chdir(cfgDir)
    resetToolkitConfigCache()
    expect(warnTexts(dir).some((m) => m.includes("未勾选"))).toBe(false)
    process.chdir(cwd)
    resetToolkitConfigCache()
    rmSync(dir, { recursive: true, force: true })
    rmSync(cfgDir, { recursive: true, force: true })
  })

  it("frontmatter 未知自定义字段软告警（本工具只读已知字段）", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid().replace("scope: 测", "scope: 测\npriority: 高"))
    expect(warnTexts(dir).some((m) => m.includes("未知字段「priority」"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("validateTasks 新增校验（缺陷 16、17）", () => {
  // 缺陷 16：updated 早于 created 属时间线矛盾，硬性错误（两者均为合法 YYYYMMDD 时才比对）
  it("updated 早于 created 报 error", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid().replace("updated: 20260903", "updated: 20260901"))
    expect(errTexts(dir).some((m) => m.includes("早于 created"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("updated 合法（等于 / 晚于 created）不报错", () => {
    const dir = taskDir()
    putFile(dir, "20260903-唐启云-a.md", valid().replace("updated: 20260903", "updated: 20260909"))
    expect(errTexts(dir).some((m) => m.includes("早于 created"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  // 缺陷 17：validate 复用 normalize 的归档检查，归档问题经 tasks check 以 warn 暴露（与 normalize 同源）
  it("归档块问题经 validateTasks 以 warn 暴露（错月目录）", () => {
    const dir = taskDir()
    mkdirSync(join(dir, "archive", "202608"), { recursive: true })
    writeFileSync(
      join(dir, "archive", "202608", "20260903.md"),
      "# 20260903 归档\n\n## 20260903-唐启云-a\n\n> 负责人：唐启云　状态：已完成　范围：x　完成时间：2026-09-03 10:00:00\n\n正文\n",
      "utf8",
    )
    expect(warnTexts(dir).some((m) => m.includes("月份目录"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("importTasks 写入与映射", () => {
  it("冲突序号从 -1 起、超长标题截断告警（A7）", async () => {
    const dir = tempDir("fxts-tk-import-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    const longTitle = "这个标题真的非常非常长用来验证文件名会被截断的情况发生"
    writeFileSync(csv, `任务名,负责人,状态,创建日期\n同名任务,甲,待办,20260903\n同名任务,甲,待办,20260903\n${longTitle},乙,待办,20260903\n`, "utf8")
    const res = await importTasks(csv, dir, {})
    expect(res.created).toBe(3)
    expect(res.warnings.some((w) => w.includes("截断"))).toBe(true)
    const files = ["20260903-甲-同名任务.md", "20260903-甲-同名任务-1.md"]
    for (const f of files) expect(existsSync(join(dir, "active", "202609", f))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("导入文件超过体积上限时拒绝，不进入解析", async () => {
    const dir = tempDir("fxts-tk-import-size-")
    mkdirSync(join(dir, "active"), { recursive: true })
    const csv = join(dir, "big.csv")
    writeFileSync(csv, `任务名\n${"x".repeat(21 * 1024 * 1024)}`, "utf8")
    await expect(importTasks(csv, dir, {})).rejects.toThrow(/导入文件过大/)
    expect(existsSync(join(dir, "active", "202609"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("导入行数超过上限时拒绝", async () => {
    const dir = tempDir("fxts-tk-import-rows-")
    mkdirSync(join(dir, "active"), { recursive: true })
    const csv = join(dir, "many.csv")
    const rows = Array.from({ length: 20001 }, (_, index) => `任务${index},甲,待办,20260903`)
    writeFileSync(csv, ["任务名,负责人,状态,创建日期", ...rows].join("\n"), "utf8")
    await expect(importTasks(csv, dir, {})).rejects.toThrow(/导入行数过多/)
    rmSync(dir, { recursive: true, force: true })
  })

  it("负责人含路径分隔符时告警并记为未标注，不写到任务目录之外", async () => {
    const dir = tempDir("fxts-tk-import-owner-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,创建日期\n越界负责人,../escape,待办,20260903\n", "utf8")
    const res = await importTasks(csv, dir, {})
    expect(res.warnings.some((w) => w.includes("负责人"))).toBe(true)
    expect(existsSync(join(dir, "active", "202609", "20260903-未标注-越界负责人.md"))).toBe(true)
    expect(existsSync(join(dir, "active", "escape-越界负责人.md"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("纯日期 completed 落盘补 00:00（A4）", async () => {
    const dir = tempDir("fxts-tk-import2-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "标题,负责人,状态,完成时间,创建日期\n补全时间,甲,已完成,2026-09-03,20260903\n", "utf8")
    await importTasks(csv, dir, {})
    const text = readFileSync(join(dir, "active", "202609", "20260903-甲-补全时间.md"), "utf8")
    expect(text).toContain("completed: '2026-09-03 00:00:00'")
    rmSync(dir, { recursive: true, force: true })
  })

  it("来源含更新日期时按原值写入；缺省回退当天（缺陷 20）", async () => {
    const dir = tempDir("fxts-tk-import-upd-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    // 含更新日期列：按来源真实时间写入，不被导入抹平为当天
    const csv1 = join(dir, "with-updated.csv")
    writeFileSync(csv1, "任务名,负责人,状态,创建日期,更新日期\n带回填,甲,待办,20260903,20260910\n", "utf8")
    await importTasks(csv1, dir, {})
    expect(readFileSync(join(dir, "active", "202609", "20260903-甲-带回填.md"), "utf8")).toContain("updated: 20260910")
    // 缺更新日期列：回退当天，保证 frontmatter 字段完整
    const csv2 = join(dir, "no-updated.csv")
    writeFileSync(csv2, "任务名,负责人,状态,创建日期\n无回填,甲,待办,20260903\n", "utf8")
    await importTasks(csv2, dir, {})
    expect(readFileSync(join(dir, "active", "202609", "20260903-甲-无回填.md"), "utf8")).toContain(`updated: ${todayCompact()}`)
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档块正文不含重复 H1 标题（缺陷 21）", async () => {
    const dir = tempDir("fxts-tk-import-h1-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,完成时间,备注\n去重任务,甲,已完成,2026-09-03 10:00:00,补充说明\n", "utf8")
    await importTasks(csv, dir, { target: "archive" })
    const text = readFileSync(join(dir, "archive", "202609", "20260903.md"), "utf8")
    // 块标题由 renderBlock 以 `## 标题` 渲染，正文不再前置 `# 标题`，避免重复
    expect(text.match(/^## 去重任务$/gm) ?? []).toHaveLength(1)
    expect(text).not.toMatch(/^# 去重任务$/m)
    // 备注仍作为正文保留
    expect(text).toContain("补充说明")
    rmSync(dir, { recursive: true, force: true })
  })

  it("英文大写自定义列映射生效（C5）", async () => {
    const dir = tempDir("fxts-tk-import3-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "MyTitle,负责人,状态,Deadline,创建日期\n大写映射任务,甲,待办,2026-09-02 08:00:00,20260903\n", "utf8")
    const res = await importTasks(csv, dir, { importColumns: { MyTitle: "title", Deadline: "completed" } })
    expect(res.created).toBe(1)
    const text = readFileSync(join(dir, "active", "202609", "20260903-甲-大写映射任务.md"), "utf8")
    expect(text).toContain("# 大写映射任务")
    expect(text).toContain("completed: '2026-09-02 08:00:00'")
    rmSync(dir, { recursive: true, force: true })
  })

  it("导入范围含顿号/括号给单值提示（入口防线，不自动转换）", async () => {
    const dir = tempDir("fxts-tk-import4-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,范围,创建日期\n模块任务,甲,待办,service-job、admin-facade,20260903\n注释放错位,甲,待办,pub-facade(注释),20260903\n", "utf8")
    const res = await importTasks(csv, dir, {})
    expect(res.warnings.some((w) => w.includes("按单值写入"))).toBe(true)
    // 只提示不改值：原样落盘，交由 check 口径约束
    expect(readFileSync(join(dir, "active", "202609", "20260903-甲-模块任务.md"), "utf8")).toContain("scope: service-job、admin-facade")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档导入的状态取自数据，不硬编码已完成", async () => {
    const dir = tempDir("fxts-tk-import-arch1-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,完成时间\n放弃任务,甲,已放弃,2026-09-03 10:00:00\n", "utf8")
    const res = await importTasks(csv, dir, { target: "archive" })
    expect(res.created).toBe(1)
    const text = readFileSync(join(dir, "archive", "202609", "20260903.md"), "utf8")
    expect(text).toContain("状态：已放弃")
    rmSync(dir, { recursive: true, force: true })
  })

  it("重复导入同名归档任务不产生重复块（幂等）", async () => {
    const dir = tempDir("fxts-tk-import-arch2-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,完成时间\n重复任务,甲,已完成,2026-09-03 10:00:00\n", "utf8")
    await importTasks(csv, dir, { target: "archive" })
    await importTasks(csv, dir, { target: "archive" })
    const text = readFileSync(join(dir, "archive", "202609", "20260903.md"), "utf8")
    expect(text.match(/^## 重复任务$/gm) ?? []).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档导入按目标日期分组写入：同日多记录一次落盘仍保持去重与降序", async () => {
    const dir = tempDir("fxts-tk-import-arch3-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(
      csv,
      "任务名,负责人,状态,完成时间\n" +
        "同日早,甲,已完成,2026-09-03 09:00:00\n" +
        "同日中,甲,已完成,2026-09-03 11:00:00\n" +
        "同名覆盖,甲,已完成,2026-09-03 08:00:00\n" +
        "同名覆盖,乙,已完成,2026-09-03 12:00:00\n" +
        "隔日任务,甲,已完成,2026-09-02 10:00:00\n",
      "utf8",
    )
    const res = await importTasks(csv, dir, { target: "archive" })
    expect(res.created).toBe(5)
    const sameDay = readFileSync(join(dir, "archive", "202609", "20260903.md"), "utf8")
    // 同日多记录合并为一个文件，块集合仍按完成时间降序
    expect(sameDay.indexOf("## 同名覆盖")).toBeLessThan(sameDay.indexOf("## 同日中"))
    expect(sameDay.indexOf("## 同日中")).toBeLessThan(sameDay.indexOf("## 同日早"))
    // 同日同名以记录中的最后一条为准（乙覆盖甲），且只留一个块
    expect(sameDay).toContain("负责人：乙")
    expect(sameDay.match(/^## 同名覆盖$/gm) ?? []).toHaveLength(1)
    // 不同完成日期各自落到对应日期文件
    expect(readFileSync(join(dir, "archive", "202609", "20260902.md"), "utf8")).toContain("## 隔日任务")
    rmSync(dir, { recursive: true, force: true })
  })

  it("自定义列映射到非标准字段时透传为 frontmatter 扩展字段，且排在已知字段之后", async () => {
    const dir = tempDir("fxts-tk-import-extra1-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,创建日期,Priority\n透传任务,甲,待办,20260903,高\n", "utf8")
    const res = await importTasks(csv, dir, { importColumns: { Priority: "priority" } })
    expect(res.created).toBe(1)
    expect(res.warnings).toHaveLength(0)
    const text = readFileSync(join(dir, "active", "202609", "20260903-甲-透传任务.md"), "utf8")
    expect(text).toContain("priority: 高")
    expect(text.indexOf("scope: -")).toBeLessThan(text.indexOf("priority: 高"))
    rmSync(dir, { recursive: true, force: true })
  })

  it("扩展字段列名非法或值含换行时不写入 frontmatter 并告警", async () => {
    const dir = tempDir("fxts-tk-import-extra2-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,创建日期,Bad Key,Note\n非法列任务,甲,待办,20260903,值,\"第一行\n第二行\"\n", "utf8")
    const res = await importTasks(csv, dir, { importColumns: { "Bad Key": "bad key", Note: "note" } })
    expect(res.created).toBe(1)
    expect(res.warnings.some((w) => w.includes("自定义列名「bad key」非法"))).toBe(true)
    expect(res.warnings.some((w) => w.includes("自定义列「note」值含换行"))).toBe(true)
    const text = readFileSync(join(dir, "active", "202609", "20260903-甲-非法列任务.md"), "utf8")
    expect(text).not.toContain("bad key")
    expect(text).not.toContain("note:")
    rmSync(dir, { recursive: true, force: true })
  })

  it("archive 目标无 frontmatter 承载位：扩展字段不落盘并显式告警", async () => {
    const dir = tempDir("fxts-tk-import-extra3-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,完成时间,Priority\n归档透传任务,甲,已完成,2026-09-03 10:00:00,高\n", "utf8")
    const res = await importTasks(csv, dir, { target: "archive", importColumns: { Priority: "priority" } })
    expect(res.created).toBe(1)
    expect(res.warnings.some((w) => w.includes("在 archive 目标无承载位置"))).toBe(true)
    expect(readFileSync(join(dir, "archive", "202609", "20260903.md"), "utf8")).not.toContain("priority")
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("import --target archive 的放弃理由告警", () => {
  it("多条缺理由记录合并为一条告警", async () => {
    const dir = tempDir("fxts-tk-import-abandon-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,完成时间\n放弃甲,甲,已放弃,2026-09-03 10:00:00\n放弃乙,甲,已放弃,2026-09-03 11:00:00\n", "utf8")
    const res = await importTasks(csv, dir, { target: "archive" })
    const hits = res.warnings.filter((w) => w.includes("放弃原因"))
    expect(hits).toHaveLength(1)
    expect(hits[0]).toContain("2 条")
    rmSync(dir, { recursive: true, force: true })
  })

  it("备注带放弃原因时不告警，理由随正文进归档块", async () => {
    const dir = tempDir("fxts-tk-import-abandon2-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,完成时间,备注\n放弃甲,甲,已放弃,2026-09-03 10:00:00,> 放弃原因：成本高于收益\n", "utf8")
    const res = await importTasks(csv, dir, { target: "archive" })
    expect(res.warnings.some((w) => w.includes("放弃原因"))).toBe(false)
    expect(readFileSync(join(dir, "archive", "202609", "20260903.md"), "utf8")).toContain("> 放弃原因：成本高于收益")
    rmSync(dir, { recursive: true, force: true })
  })

  it("JSON 来源无正文列时告警文案说明数据缺失", async () => {
    const dir = tempDir("fxts-tk-import-abandon3-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const json = join(dir, "in.json")
    writeFileSync(
      json,
      JSON.stringify({ schemaVersion: 1, summary: {}, items: [{ title: "放弃甲", owner: "甲", status: "已放弃", completed: "2026-09-03 10:00:00" }] }),
      "utf8",
    )
    const res = await importTasks(json, dir, { target: "archive" })
    expect(res.warnings.some((w) => w.includes("来源未提供正文"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})

describe("import 已完成任务的用户原话告警", () => {
  it("缺用户原话与意图判定时汇总告警", async () => {
    const dir = tempDir("fxts-tk-import-auth-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,完成时间\n完成甲,甲,已完成,2026-09-03 10:00:00\n", "utf8")
    const res = await importTasks(csv, dir, { target: "archive" })
    expect(res.warnings.some((w) => w.includes("缺有效用户原话 / 意图判定"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("备注带用户原话与意图判定时不告警", async () => {
    const dir = tempDir("fxts-tk-import-auth2-")
    mkdirSync(join(dir, "active"), { recursive: true })
    mkdirSync(join(dir, "archive"), { recursive: true })
    const csv = join(dir, "in.csv")
    writeFileSync(csv, "任务名,负责人,状态,完成时间,备注\n完成甲,甲,已完成,2026-09-03 10:00:00,\"> 用户原话：执行\n> 意图判定：执行\"\n", "utf8")
    const res = await importTasks(csv, dir, { target: "archive" })
    expect(res.warnings.some((w) => w.includes("缺有效用户原话 / 意图判定"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })
})
