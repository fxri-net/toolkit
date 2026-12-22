// 配置单一入口：键元数据、三层写入往返、旧段名迁移与命令注册表不变量
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { getConfigPath, inspectConfigLayers, resetToolkitConfigCache, rewriteLegacySections, setHomeDirForTest } from "../../config"
import { configKeyNames, getConfigKey, isConfigLayer, parseConfigValue, suggestConfigKeys } from "../../config-keys"
import { configFileForLayer, configLayerInRepo, readConfigKey, readConfigKeys, unsetConfigKey, writeConfigKey } from "../../config-edit"
import { writeProjectSkillsConfig, writeUpdateCheckSourceNotify } from "../../skill/config"
import { COMMAND_REGISTRY, commandMigrationRows, removedCommandHint } from "../../command-registry"
import { tempDir } from "../helpers"

// 临时 home 与项目目录：三层配置都只落在临时路径
let home = ""
let project = ""
const originalCwd = process.cwd()

beforeEach(() => {
  home = tempDir("fxts-tk-cfg-entry-home-")
  project = tempDir("fxts-tk-cfg-entry-proj-")
  // 项目根判定依赖 .git 或 .tasks，这里放一个空 .git 目录
  mkdirSync(join(project, ".git"), { recursive: true })
  setHomeDirForTest(home)
  process.chdir(project)
  resetToolkitConfigCache()
})

afterEach(() => {
  process.chdir(originalCwd)
  setHomeDirForTest(undefined)
  resetToolkitConfigCache()
  rmSync(home, { recursive: true, force: true })
  rmSync(project, { recursive: true, force: true })
})

describe("配置键元数据", () => {
  it("键路径唯一，且默认层落在可写层内", () => {
    const names = configKeyNames()
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) {
      const spec = getConfigKey(name)
      expect(spec?.writableLayers).toContain(spec?.defaultLayer)
    }
  })

  it("层级约束：usage 仅全局层、skill.install.project 仅项目层、workspace.agent 仅全局 / 本地层", () => {
    expect(getConfigKey("usage.enabled")?.writableLayers).toEqual(["global"])
    expect(getConfigKey("skill.install.project.mode")?.writableLayers).toEqual(["project"])
    expect(getConfigKey("skill.install.mode")?.writableLayers).toEqual(["global"])
    expect(getConfigKey("workspace.agent")?.writableLayers).toEqual(["global", "local"])
  })

  it("用户主目录不作为项目根：项目层 / 本地层写入被拒绝", () => {
    process.chdir(home)
    expect(() => writeConfigKey("project", "task.dir", "home-tasks")).toThrow(/用户主目录不作为项目根/)
    expect(() => writeConfigKey("local", "redact.enabled", true)).toThrow(/用户主目录不作为项目根/)
    expect(() => unsetConfigKey("project", "task.dir")).toThrow(/用户主目录不作为项目根/)
  })

  it("取值解析：布尔 / 整数 / 枚举 / 字符串数组", () => {
    expect(parseConfigValue(getConfigKey("task.checkWarnings")!, "false").value).toBe(false)
    expect(parseConfigValue(getConfigKey("usage.storage.retentionDays")!, "30").value).toBe(30)
    expect(parseConfigValue(getConfigKey("usage.storage.retentionDays")!, "0").error).toContain("不小于")
    expect(parseConfigValue(getConfigKey("usage.storage.retentionDays")!, "0x10").error).toContain("整数")
    expect(parseConfigValue(getConfigKey("usage.storage.retentionDays")!, "1e3").error).toContain("整数")
    expect(parseConfigValue(getConfigKey("usage.storage.retentionDays")!, "1.5").error).toContain("整数")
    expect(parseConfigValue(getConfigKey("skill.delivery.default")!, "gated").value).toBe("gated")
    expect(parseConfigValue(getConfigKey("skill.delivery.default")!, "half").error).toContain("full / gated / off")
    expect(parseConfigValue(getConfigKey("redact.disable")!, "手机号，邮箱").value).toEqual(["手机号", "邮箱"])
    expect(parseConfigValue(getConfigKey("redact.disable")!, "").value).toEqual([])
  })

  it("默认值元数据与展示口径一致", () => {
    expect(getConfigKey("task.dir")?.default).toBe(".toolkit/task")
    expect(getConfigKey("task.checkWarnings")?.default).toBe(true)
    // 与 checkWarnings 同族的两个校验开关也须在可写键表内，否则 config set 报未知配置键
    expect(getConfigKey("task.includeCheckbox")?.default).toBe(true)
    expect(getConfigKey("task.pendingMarkers")?.default).toBe(true)
    expect(getConfigKey("usage.storage.maxFileBytes")?.default).toBe(8 * 1024 * 1024)
    // 没有简单默认值的键不登记 default，展示回落「未配置」
    expect(getConfigKey("skill.install.targets")?.default).toBeUndefined()
  })

  it("未知键给最接近的候选", () => {
    expect(suggestConfigKeys("task.checkWarning")).toContain("task.checkWarnings")
    expect(suggestConfigKeys("usage.storage.rotaton")).toContain("usage.storage.rotation")
    expect(suggestConfigKeys("zzz")).toEqual([])
  })

  it("层参数只认三层名称", () => {
    expect(isConfigLayer("global")).toBe(true)
    expect(isConfigLayer("workspace")).toBe(false)
    expect(isConfigLayer(undefined)).toBe(false)
  })
})

describe("三层写入往返", () => {
  it("set / get / unset：来源层随写入位置变化", () => {
    writeConfigKey("global", "task.checkWarnings", false)
    expect(readConfigKey("task.checkWarnings").value).toBe(false)
    expect(readConfigKey("task.checkWarnings").source).toBe("global")

    writeConfigKey("project", "task.dir", "team-tasks")
    const projectState = readConfigKey("task.dir")
    expect(projectState.value).toBe("team-tasks")
    expect(projectState.source).toBe("project")

    writeConfigKey("local", "task.dir", "mine")
    expect(readConfigKey("task.dir").source).toBe("local")

    expect(unsetConfigKey("local", "task.dir").removed).toBe(true)
    expect(readConfigKey("task.dir").value).toBe("team-tasks")
    // 未写时删除不改文件
    expect(unsetConfigKey("local", "task.dir").removed).toBe(false)
  })

  it("嵌套键只改目标叶子，保留同段其它字段", () => {
    writeConfigKey("global", "usage.enabled", true)
    writeConfigKey("global", "usage.storage.dir", "~/usage-data")
    const raw = JSON.parse(readFileSync(configFileForLayer("global"), "utf8")) as Record<string, Record<string, unknown>>
    expect(raw.usage?.enabled).toBe(true)
    expect((raw.usage?.storage as Record<string, unknown>).dir).toBe("~/usage-data")
  })

  it("删除后回收空对象与空段，不留空壳", () => {
    writeConfigKey("global", "usage.storage.dir", "/tmp/x")
    unsetConfigKey("global", "usage.storage.dir")
    const raw = JSON.parse(readFileSync(configFileForLayer("global"), "utf8")) as Record<string, unknown>
    expect(raw.usage).toBeUndefined()
  })

  it("项目层与本地层落到项目根，全局层落到 home", () => {
    writeConfigKey("project", "task.dir", "team")
    writeConfigKey("local", "redact.enabled", false)
    expect(existsSync(join(project, ".toolkitrc.json"))).toBe(true)
    expect(existsSync(join(project, ".toolkitrc.local.json"))).toBe(true)
    writeConfigKey("global", "task.checkWarnings", true)
    expect(existsSync(join(home, ".toolkitrc.json"))).toBe(true)
  })
})

describe("查找起点与批量读取", () => {
  it("传入目录参数时读写落在该目录", () => {
    const other = tempDir("fxts-tk-cfg-other-")
    try {
      mkdirSync(join(other, ".git"), { recursive: true })
      writeConfigKey("project", "task.dir", "other-tasks", other)
      expect(readConfigKey("task.dir", other).value).toBe("other-tasks")
      expect(configFileForLayer("project", other)).toBe(join(other, ".toolkitrc.json"))
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  })

  it("批量读取只加载一次三层配置", () => {
    let calls = 0
    const loader = (dir: string) => {
      calls += 1
      return inspectConfigLayers(dir)
    }
    const states = readConfigKeys(["task.dir", "task.checkWarnings"], project, loader)
    expect(calls).toBe(1)
    expect(Object.keys(states)).toEqual(["task.dir", "task.checkWarnings"])
  })

  it("项目根判定：有项目标志为真，都没有为假", () => {
    expect(configLayerInRepo(project)).toBe(true)
    const plain = tempDir("fxts-tk-cfg-plain-")
    try {
      expect(configLayerInRepo(plain)).toBe(false)
    } finally {
      rmSync(plain, { recursive: true, force: true })
    }
  })
})

describe("旧段名迁移", () => {
  it("读取时按新段名生效并提示，init 重写把文件改成新段名", () => {
    const file = join(project, ".toolkitrc.json")
    writeFileSync(file, `${JSON.stringify({ tasks: { dir: "legacy-tasks" }, skillsInstall: { mode: "package" } }, null, 2)}\n`, "utf8")
    const layers = inspectConfigLayers(project)
    expect((layers.merged?.task as Record<string, unknown>).dir).toBe("legacy-tasks")
    expect((getConfigPath(layers.merged, "skill.install") as Record<string, unknown>).mode).toBe("package")
    expect(layers.merged?.tasks).toBeUndefined()

    expect(rewriteLegacySections(file).renamed.sort()).toEqual(["skillsInstall", "tasks"])
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
    expect(raw.tasks).toBeUndefined()
    expect(raw.skillsInstall).toBeUndefined()
    expect((raw.task as Record<string, unknown>).dir).toBe("legacy-tasks")
    expect((getConfigPath(raw, "skill.install") as Record<string, unknown>).mode).toBe("package")
    // 原子重写，不再生成同级 .bak
    expect(existsSync(`${file}.bak`)).toBe(false)
  })

  it("新旧段并存时以新段名为准，旧段不再生效", () => {
    writeFileSync(
      join(project, ".toolkitrc.json"),
      `${JSON.stringify({ task: { dir: "new-tasks" }, tasks: { dir: "old-tasks" } })}\n`,
      "utf8",
    )
    const merged = inspectConfigLayers(project).merged
    expect((merged?.task as Record<string, unknown>).dir).toBe("new-tasks")
    expect(merged?.tasks).toBeUndefined()
  })

  it("JSON 非法时标记 invalid，不改写文件", () => {
    const file = join(project, ".toolkitrc.json")
    writeFileSync(file, "{ 非法", "utf8")
    const result = rewriteLegacySections(file)
    expect(result.renamed).toEqual([])
    expect(result.invalid).toBe(true)
    expect(readFileSync(file, "utf8")).toBe("{ 非法")
  })
})

describe("旧段名迁移提示", () => {
  it("全局层记录命中信息，加载期不打印告警", () => {
    writeFileSync(join(home, ".toolkitrc.json"), `${JSON.stringify({ skillsInstall: { mode: "package" } })}\n`, "utf8")
    resetToolkitConfigCache()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const layers = inspectConfigLayers(project)
      expect(layers.legacy).toEqual([
        {
          layer: "全局层",
          file: join(home, ".toolkitrc.json"),
          from: "skillsInstall",
          to: "skill.install",
          duplicated: false,
          applied: true,
        },
      ])
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it("项目层记录旧段名与来源文件", () => {
    writeFileSync(join(project, ".toolkitrc.json"), `${JSON.stringify({ tasks: { dir: "legacy" } })}\n`, "utf8")
    resetToolkitConfigCache()
    const layers = inspectConfigLayers(project)
    expect(layers.legacy).toEqual([
      { layer: "项目层", file: join(project, ".toolkitrc.json"), from: "tasks", to: "task", duplicated: false, applied: true },
    ])
  })

  it("键级旧名只登记不搬：applied=false，旧键仍在内存而新键未写", () => {
    writeFileSync(join(project, ".toolkitrc.json"), `${JSON.stringify({ check: { warnings: false } })}\n`, "utf8")
    resetToolkitConfigCache()
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const layers = inspectConfigLayers(project)
      expect(layers.legacy).toEqual([
        {
          layer: "项目层",
          file: join(project, ".toolkitrc.json"),
          from: "check.warnings",
          to: "task.checkWarnings",
          duplicated: false,
          applied: false,
        },
      ])
      // 键级旧名不搬：业务读新键取默认值，旧键留待 upgrade 重写
      expect(getConfigPath(layers.merged, "check.warnings")).toBe(false)
      expect(getConfigPath(layers.merged, "task.checkWarnings")).toBeUndefined()
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it("usage.skills 旧键登记为读取兼容待迁移", () => {
    writeFileSync(join(project, ".toolkitrc.json"), `${JSON.stringify({ usage: { skills: { mode: "all" } } })}\n`, "utf8")
    resetToolkitConfigCache()
    expect(inspectConfigLayers(project).legacy).toEqual([
      {
        layer: "项目层",
        file: join(project, ".toolkitrc.json"),
        from: "usage.skills.mode",
        to: "usage.skill.mode",
        duplicated: false,
        applied: true,
      },
    ])
  })

  it("同一文件同一旧段名只记录一次", () => {
    writeFileSync(join(project, ".toolkitrc.json"), `${JSON.stringify({ tasks: { dir: "legacy" } })}\n`, "utf8")
    resetToolkitConfigCache()
    expect(inspectConfigLayers(project).legacy).toHaveLength(1)
    expect(inspectConfigLayers(project).legacy).toHaveLength(1)
  })
})

describe("命令注册表", () => {
  it("路径唯一，阶段合法，弃用目标非空", () => {
    const paths = COMMAND_REGISTRY.map((entry) => entry.path)
    expect(new Set(paths).size).toBe(paths.length)
    for (const entry of COMMAND_REGISTRY) {
      expect(["current", "planned"]).toContain(entry.stage)
      if (entry.deprecatesTo) expect(entry.deprecatesTo.trim()).not.toBe("")
    }
  })

  it("迁移对照表由注册表派生，且每条都带目标", () => {
    const rows = commandMigrationRows()
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.from).not.toBe("")
      expect(row.to).not.toBe("")
    }
    expect(rows.some((row) => row.from === "tasks" && row.to === "task")).toBe(true)
  })

  it("已移除命令给替代写法，未命中不误报", () => {
    expect(removedCommandHint(["usage", "rule"])).toContain("rule compose --module usage")
    expect(removedCommandHint(["usage", "rule", "--format", "json"])).toContain("rule compose")
    expect(removedCommandHint(["usage", "stats"])).toBeNull()
    expect(removedCommandHint(["tasks"])).toBeNull()
  })
})

describe("项目层更新提示写入", () => {
  it("无 git 的项目目录按项目配置定位，不再要求 git 根", () => {
    const plain = tempDir("fxts-tk-update-notify-")
    try {
      const file = writeUpdateCheckSourceNotify("play", "daily", "project", plain)
      expect(file).toBe(join(plain, ".toolkitrc.json"))
      expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ updateCheck: { sources: { play: { notify: "daily" } } } })
    } finally {
      rmSync(plain, { recursive: true, force: true })
    }
  })

  it("用户主目录拒绝写入项目层提示", () => {
    expect(() => writeUpdateCheckSourceNotify("play", "daily", "project", home)).toThrow(/用户主目录不作为项目根/)
  })

  it("用户主目录拒绝写入项目面技能配置", () => {
    expect(() => writeProjectSkillsConfig({}, home)).toThrow(/用户主目录不作为项目根/)
  })
})
