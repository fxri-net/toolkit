// config status 只读体检单测：三层命中与来源层、环境变量层与能力旁路、忽略提示、降级项渲染与 JSON 契约
// 期望值直接取真实实现导出的常量（CONFIG_DISPLAY_KEYS / CONFIG_ENV_OVERRIDES 等），不在测试内重写派生逻辑
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { configStatus, foldHomeInText, CONFIG_KNOWN_SECTIONS } from "../../config-status"
import { CONFIG_DISPLAY_KEYS, CONFIG_ENV_OVERRIDES, CONFIG_ENV_BYPASS, CONFIG_LOCAL_FILE, setHomeDirForTest } from "../../config"
import { toPosix } from "../../git-ignore"
import { tempDir } from "../helpers"

// 会被本文件读到的环境变量：逐条保存 / 清空 / 还原，避免宿主机环境串味
const ENV_KEYS = ["CI", "FX_TOOLKIT_REDACT", "FX_TOOLKIT_NO_UPDATE_CHECK", "FX_TOOLKIT_CHECK_WARN"]
const savedEnv: Record<string, string | undefined> = {}
const dirs: string[] = []
// home 临时目录：用例内需向其写全局层配置文件，故提到文件级共享
let home = ""

// 用例目录一律落在注入的 home 之下：项目层查找止于 home，避免向上命中真实用户的 ~/.toolkitrc.json
function makeDir(prefix: string): string {
  const dir = mkdtempSync(join(home, prefix))
  dirs.push(dir)
  return dir
}

beforeEach(() => {
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key]
    delete process.env[key]
  }
  // home 指向独立临时目录：全局层不读到真实用户 ~/.toolkitrc.json
  home = tempDir("fxts-tk-cfgst-home-")
  setHomeDirForTest(home)
})

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
  setHomeDirForTest(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

// 建项目现场：root 放项目层配置、sub 作查找起点（可另放本地层配置）
function makeProject(files: { root?: object; sub?: object }): { root: string; start: string } {
  const root = makeDir("fxts-tk-cfgst-root-")
  if (files.root) writeFileSync(join(root, ".toolkitrc.json"), JSON.stringify(files.root), "utf8")
  let start = root
  if (files.sub) {
    start = join(root, "sub")
    mkdirSync(start, { recursive: true })
    writeFileSync(join(start, ".toolkitrc.local.json"), JSON.stringify(files.sub), "utf8")
  }
  return { root, start }
}

describe("旧段名迁移提示按层给命令", () => {
  it("全局层只给 upgrade --layers global，项目层给 task init", () => {
    writeFileSync(join(home, ".toolkitrc.json"), JSON.stringify({ skillsInstall: { mode: "package" } }), "utf8")
    const { start } = makeProject({ root: { tasks: { dir: "legacy" } } })
    const report = configStatus(start)
    const globalItem = report.items.find((item) => item.message.includes("skillsInstall"))
    const projectItem = report.items.find((item) => item.message.includes("「tasks」"))
    expect(globalItem?.message).toContain("toolkit upgrade --layers global")
    expect(globalItem?.message).not.toContain("toolkit task init")
    expect(projectItem?.message).toContain("toolkit task init")
  })
})

describe("configStatus 读取兼容旧键提示", () => {
  it("usage.skills 旧键显示读取兼容生效而非不再生效", () => {
    writeFileSync(join(home, ".toolkitrc.json"), JSON.stringify({ usage: { skills: { mode: "all" } } }), "utf8")
    const start = makeDir("fxts-tk-cfgst-usage-")
    const report = configStatus(start)
    const item = report.items.find((entry) => entry.message.includes("usage.skills.mode"))
    expect(item?.level).toBe("info")
    expect(item?.message).toContain("读取兼容")
    expect(item?.message).not.toContain("不再生效")
  })
})

describe("configStatus 三层现场", () => {
  it("三层全空：给正结论、来源全默认、无待处理项", () => {
    const start = makeDir("fxts-tk-cfgst-empty-")
    const report = configStatus(start)
    expect(report.summary).toContain("三层均无配置文件")
    expect(report.cwd).toBe(start)
    expect(report.levels.map((l) => l.layer)).toEqual(["全局层", "项目层", "本地层"])
    expect(report.levels.every((l) => l.present === false && l.file === null)).toBe(true)
    expect(report.displayKeys.map((d) => d.source)).toEqual([null, null, null, null])
    expect(report.items).toEqual([])
    expect(report.warnings).toBe(0)
  })

  it("命中项目层与本地层：来源下沉到叶子键粒度", () => {
    const { start } = makeProject({
      root: { task: { dir: "proj-tasks" }, redact: { enabled: true } },
      sub: { redact: { enabled: false } },
    })
    const report = configStatus(start)
    expect(report.summary).toContain("共命中 2 层：项目层、本地层")
    const source = (key: string) => report.displayKeys.find((d) => d.key === key)?.source
    // 同一段各子键来源可不同：redact.enabled 落地在本地层、未被本地覆盖的键仍指项目层
    expect(source("task.dir")).toBe("项目层")
    expect(source("redact.enabled")).toBe("本地层")
    expect(source("updateCheck.enabled")).toBeNull()
    expect(source("task.checkWarnings")).toBeNull()
  })

  it("其余已配置段：只列展示键之外仍有字段的段", () => {
    const { start } = makeProject({ sub: { redact: { disable: ["phone"] }, task: { dir: "t", checkWarnings: false } } })
    const local = configStatus(start).levels.find((l) => l.layer === "本地层")
    expect(local?.sections).toEqual(["redact", "task"])
    // task 段两个字段都是展示键，已在来源里可见；redact 段余下 disable，须单列
    expect(local?.otherSections).toEqual(["redact"])
  })
})

describe("configStatus 环境变量层与能力旁路", () => {
  it("非空即命中，覆盖组与旁路组分别呈现", () => {
    process.env.FX_TOOLKIT_CHECK_WARN = "1"
    process.env.CI = "1"
    const report = configStatus(makeDir("fxts-tk-cfgst-env-"))
    expect(report.env).toEqual([{ env: "FX_TOOLKIT_CHECK_WARN", key: "task.checkWarnings" }])
    expect(report.bypass).toEqual([{ env: "CI", key: "skill.autoLink" }])
  })

  it("命中只判非空，与是否开启无关", () => {
    process.env.FX_TOOLKIT_REDACT = ""
    process.env.CI = ""
    const report = configStatus(makeDir("fxts-tk-cfgst-env0-"))
    expect(report.env).toEqual([])
    expect(report.bypass).toEqual([])
  })

  it("关闭态取值仍计入 env[]：命中 = 已设置且非空，不代表开启", () => {
    process.env.FX_TOOLKIT_CHECK_WARN = "0"
    process.env.FX_TOOLKIT_NO_UPDATE_CHECK = "1"
    const report = configStatus(makeDir("fxts-tk-cfgst-envoff-"))
    // 键序跟随 CONFIG_ENV_OVERRIDES（FX_TOOLKIT_NO_UPDATE_CHECK 在 FX_TOOLKIT_CHECK_WARN 之前）
    expect(report.env).toEqual([
      { env: "FX_TOOLKIT_NO_UPDATE_CHECK", key: "updateCheck.enabled" },
      { env: "FX_TOOLKIT_CHECK_WARN", key: "task.checkWarnings" },
    ])
  })
})

describe("configStatus 本地层忽略提示", () => {
  it("非 git 仓库：忽略判定不适用，且不被 task.checkWarnings:false 静音", () => {
    const { start } = makeProject({ sub: { task: { checkWarnings: false } } })
    const report = configStatus(start)
    const item = report.items.find((i) => i.scope === "本地层")
    expect(item?.level).toBe("info")
    expect(item?.message).toContain("未检测到 git 仓库")
    expect(report.summary).toContain("未检测到 git 仓库")
    expect(report.warnings).toBe(0)
  })
})

describe("configStatus 降级项渲染", () => {
  it("本地文件为目录：层级记为命中但告警文件读取失败", () => {
    const root = makeDir("fxts-tk-cfgst-iodir-")
    mkdirSync(join(root, ".toolkitrc.local.json"))
    const report = configStatus(root)
    const local = report.levels.find((l) => l.layer === "本地层")
    // file 非空即 present（定位到了文件路径），解析失败另在 items 报降级
    expect(local?.present).toBe(true)
    expect(local?.file).not.toBeNull()
    const item = report.items.find((i) => i.message.includes("文件读取失败"))
    expect(item?.level).toBe("warn")
    expect(item?.scope).toBe("配置")
  })

  it("JSON 非法：告警 JSON 解析失败", () => {
    const root = makeDir("fxts-tk-cfgst-badjson-")
    writeFileSync(join(root, ".toolkitrc.local.json"), "{ 非法", "utf8")
    const report = configStatus(root)
    expect(report.items.some((i) => i.message.includes("JSON 解析失败"))).toBe(true)
  })

  it("段值非对象：告警配置段须为对象", () => {
    const root = makeDir("fxts-tk-cfgst-badsec-")
    writeFileSync(join(root, ".toolkitrc.local.json"), JSON.stringify({ task: "oops" }), "utf8")
    const report = configStatus(root)
    const item = report.items.find((i) => i.message.includes("配置段须为对象"))
    expect(item?.level).toBe("warn")
    expect(item?.message).toContain("task")
    expect(item?.message).toContain("toolkit config unset")
  })

  it("全局层段值非对象：告警配置段须为对象", () => {
    writeFileSync(join(home, ".toolkitrc.json"), JSON.stringify({ task: "oops" }), "utf8")
    const report = configStatus(makeDir("fxts-tk-cfgst-global-"))
    const item = report.items.find((i) => i.message.includes("配置段须为对象"))
    expect(item?.level).toBe("warn")
    expect(item?.message).toContain("task")
    expect(report.warnings).toBeGreaterThanOrEqual(1)
  })

  it("项目层段值非对象：告警配置段须为对象", () => {
    const { start } = makeProject({ root: { task: "oops" } })
    const report = configStatus(start)
    const item = report.items.find((i) => i.message.includes("配置段须为对象"))
    expect(item?.level).toBe("warn")
    expect(item?.message).toContain("task")
    expect(report.warnings).toBeGreaterThanOrEqual(1)
  })
})

describe("configStatus 提示项与文本折叠", () => {
  it("未知段名：给 info 提示、不计入 warnings；已知段名不提示", () => {
    // usage 只读全局层，故已知段用例落在全局配置文件
    writeFileSync(join(home, ".toolkitrc.json"), JSON.stringify({ usage: { enabled: false } }), "utf8")
    const { start } = makeProject({
      sub: {
        redct: { enabled: false },
        skills: { autoLink: false },
        skillInstall: { selection: {} },
        projectSkill: { selection: [] },
        changelogDoc: { title: "更新日志" },
      },
    })
    const report = configStatus(start)
    const unknown = report.items.filter((i) => i.message.includes("疑似拼写错误"))
    // 仅 redct 属未知段；usage / skills / skillInstall / projectSkill / changelogDoc 均为已知段
    expect(unknown).toHaveLength(1)
    expect(unknown[0]!.level).toBe("info")
    expect(unknown[0]!.scope).toBe("配置")
    expect(unknown[0]!.message).toContain("redct")
    expect(unknown[0]!.message).toContain("可用段名：")
    expect(unknown[0]!.message).toContain([...CONFIG_KNOWN_SECTIONS].sort().join(" / "))
    expect(report.warnings).toBe(0)
  })

  it("已知段名清单与 docs/config.md 字段总览逐项一致", () => {
    const doc = readFileSync(join(process.cwd(), "docs", "config.md"), "utf8")
    // 文档内有多段 JSON 示例，字段总览以含 skillProfiles 的那一段为准（示例块带 // 注释、不可解析）
    const blocks = [...doc.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1] as string)
    const overview = blocks.find((block) => block.includes('"skillProfiles"'))
    expect(overview, "docs/config.md 缺少字段总览 JSON 块").toBeTruthy()
    expect(Object.keys(JSON.parse(overview as string))).toEqual([...CONFIG_KNOWN_SECTIONS])
  })

  it("home 边界：home 下存在本地配置文件时给 info 提示，不计入 warnings", () => {
    writeFileSync(join(home, CONFIG_LOCAL_FILE), JSON.stringify({ task: { dir: "x" } }), "utf8")
    const report = configStatus(makeDir("fxts-tk-cfgst-homebound-"))
    const item = report.items.find((i) => i.message.includes("止于 home"))
    expect(item?.level).toBe("info")
    expect(item?.scope).toBe("本地层")
    expect(item?.message).toContain(CONFIG_LOCAL_FILE)
    expect(report.warnings).toBe(0)
  })

  it("文本折叠：体检项文案内嵌的 home 路径折叠为 ~，JSON 报告保留绝对路径", () => {
    // home 下写非法 JSON：降级项 message 内嵌该文件的绝对路径
    writeFileSync(join(home, ".toolkitrc.json"), "{ 非法", "utf8")
    const report = configStatus(makeDir("fxts-tk-cfgst-fold-"))
    const item = report.items.find((i) => i.message.includes("JSON 解析失败"))
    expect(item).toBeDefined()
    // JSON 报告保留绝对路径（供脚本定位，分隔符经 toPosix 归一后比较）
    expect(toPosix(item!.message)).toContain(toPosix(home))
    // 文本模式折叠为 ~/…：精确相等，避免弱断言
    expect(foldHomeInText(item!.message)).toBe("忽略配置文件「~/.toolkitrc.json」：JSON 解析失败，已按未配置处理（修正该文件 JSON 语法后重试）")
    expect(foldHomeInText(item!.message)).not.toContain(home)
  })

  it("文本折叠：同前缀目录（home 后接非分隔符）不被误折", () => {
    const sibling = `${toPosix(home)}2/other.json`
    expect(foldHomeInText(sibling)).toBe(sibling)
  })
})

describe("configStatus 报告契约", () => {
  it("JSON 顶层字段集合固定（只增不减）", () => {
    const report = configStatus(makeDir("fxts-tk-cfgst-contract-"))
    expect(Object.keys(report).sort()).toEqual([
      "bypass",
      "cwd",
      "displayKeys",
      "env",
      "items",
      "levels",
      "summary",
      "warnings",
    ])
  })

  it("展示键键序与 CONFIG_DISPLAY_KEYS 一致，且覆盖环境变量覆盖组目标键", () => {
    const report = configStatus(makeDir("fxts-tk-cfgst-keys-"))
    expect(report.displayKeys.map((d) => d.key)).toEqual([...CONFIG_DISPLAY_KEYS])
    // 不变式：覆盖组目标键必须都在展示键内（旁路组为能力开关，不属配置键，不纳入）
    for (const item of CONFIG_ENV_OVERRIDES) expect(CONFIG_DISPLAY_KEYS).toContain(item.key)
    expect(CONFIG_ENV_BYPASS.length).toBeGreaterThan(0)
  })
})
