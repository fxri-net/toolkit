// 技能版本递增：两处版本声明同源改写、多根目录、两处不一致的显式取舍、写回前 lint 校验、命令层表同步
import { execFileSync } from "node:child_process"
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { Command } from "commander"
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { registerSkillsCommands } from "../../commands/skill"
import { bumpSkillVersions, syncSkillTables } from "../../skill/bump"
import { bumpVersion, isValidVersion } from "../../skill/versioning"
import { resolveReleaseBaseline } from "../../version/baseline"
import { tempDir } from "../helpers"

let root = ""
let second = ""

interface SkillFixture {
  version?: string
  bodyVersion?: string | null
  license?: boolean
}

// 写一份带两处版本声明的最小合规技能
function writeSkill(dir: string, name: string, options: SkillFixture = {}): string {
  const version = options.version ?? "1.0.0"
  const body = options.bodyVersion === null ? null : (options.bodyVersion ?? version)
  const skillDir = join(dir, name)
  mkdirSync(skillDir, { recursive: true })
  const lines = ["---", `name: ${name}`, "description: 测试技能：版本递增夹具，只用于验证两处版本声明同步与基准幂等，不参与真实路由与任何交付场景，也不写入真实仓库，只在临时目录运行。用于：测试对象、测试结论、分诊取用、域定义核对、references 可达性、敏感信息扫描。不用于：真实的技能编写与文档写作。"]
  if (options.license !== false) lines.push("license: MIT")
  lines.push("metadata:", `  version: "${version}"`, "  tier: core", "  author: fxri", "  source: https://github.com/fxri-net/toolkit", "---", "", `# ${name}`, "")
  if (body !== null) lines.push(`> 本技能版本 ${body}（测试）`, "")
  writeFileSync(join(skillDir, "SKILL.md"), lines.join("\n"), "utf8")
  return skillDir
}

// 把临时目录初始化为 git 仓库并提交当前内容，供基线幂等用例使用
function commitAll(dir: string, message: string): void {
  const run = (...args: string[]) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd: dir, stdio: "pipe" })
  run("init")
  run("add", ".")
  run("commit", "-m", message)
}

// 读取某技能的两处版本
function versions(name: string, dir = root): { frontmatter: string; body: string } {
  const content = readFileSync(join(dir, name, "SKILL.md"), "utf8")
  const frontmatter = /^[ \t]+version:[ \t]*"([^"]+)"/m.exec(content)?.[1] ?? ""
  const body = /^> 本技能版本 ([^\s（(]+)/m.exec(content)?.[1] ?? ""
  return { frontmatter, body }
}

beforeEach(() => {
  root = tempDir("fxts-tk-bump-")
  second = tempDir("fxts-tk-bump-second-")
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(second, { recursive: true, force: true })
})

describe("bumpVersion", () => {
  it("按类型递增并丢弃预发布后缀", () => {
    expect(bumpVersion("1.2.3", "patch")).toBe("1.2.4")
    expect(bumpVersion("1.2.3", "minor")).toBe("1.3.0")
    expect(bumpVersion("1.2.3", "major")).toBe("2.0.0")
    expect(bumpVersion("1.2.3-beta.1", "patch")).toBe("1.2.4")
  })

  it("非法版本返回 null", () => {
    expect(bumpVersion("1.2", "patch")).toBeNull()
    expect(bumpVersion("x.y.z", "patch")).toBeNull()
  })
})

describe("bumpSkillVersions", () => {
  it("两处版本同时改写，其他内容不动", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    const [result] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"] })
    expect(result).toMatchObject({ name: "fxri-alpha", from: "1.0.0", to: "1.0.1" })
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "1.0.1", body: "1.0.1" })
  })

  it("--all 批量递增全部技能", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    writeSkill(root, "fxri-beta", { version: "2.1.0" })
    const results = bumpSkillVersions({ skillsDirs: [root], all: true, type: "minor" })
    expect(results.map((item) => `${item.name}:${item.to}`)).toEqual(["fxri-alpha:1.1.0", "fxri-beta:2.2.0"])
  })

  it("--set 直接设定版本", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], set: "0.3.0" })
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "0.3.0", body: "0.3.0" })
  })

  it("--dry-run 不写盘，但仍按待写内容校验", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    const results = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], dryRun: true })
    expect(results[0]?.to).toBe("1.0.1")
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "1.0.0", body: "1.0.0" })
  })

  it("多根目录统一解析与批量递增", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    writeSkill(second, "fxri-beta", { version: "2.0.0" })
    const results = bumpSkillVersions({ skillsDirs: [root, second], all: true })
    expect(results.map((item) => item.name)).toEqual(["fxri-alpha", "fxri-beta"])
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "1.0.1", body: "1.0.1" })
    expect(versions("fxri-beta", second)).toEqual({ frontmatter: "2.0.1", body: "2.0.1" })
  })

  it("跨根同名技能直接报错", () => {
    writeSkill(root, "fxri-alpha")
    writeSkill(second, "fxri-alpha")
    expect(() => bumpSkillVersions({ skillsDirs: [root, second], all: true })).toThrow("技能名重复")
  })

  it("正文缺版本声明时报错，不静默只改 frontmatter", () => {
    writeSkill(root, "fxri-alpha", { bodyVersion: null })
    expect(() => bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"] })).toThrow("正文缺少")
  })

  it("两处版本不一致时默认报错，--from 指定源头后可写回", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0", bodyVersion: "0.9.0" })
    expect(() => bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"] })).toThrow("两处版本不一致")
    const [result] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], from: "body" })
    expect(result).toMatchObject({ from: "0.9.0", to: "0.9.1" })
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "0.9.1", body: "0.9.1" })
  })

  it("技能根为链接别名时，写回前校验按真实路径命中", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0", bodyVersion: "0.9.0" })
    // CI runner 的临时目录常是别名（macOS /var → /private/var、Windows 短名 / 长名），真实路径与别名须同一口径
    const alias = join(second, "alias-root")
    symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir")
    const [result] = bumpSkillVersions({ skillsDirs: [alias], names: ["fxri-alpha"], from: "body" })
    expect(result).toMatchObject({ from: "0.9.0", to: "0.9.1" })
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "0.9.1", body: "0.9.1" })
  })

  it("写回前 lint 未通过时整体中止且不写盘", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0", license: false })
    expect(() => bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"] })).toThrow("递增后校验未通过")
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "1.0.0", body: "1.0.0" })
  })

  it("非法入参直接报错：技能不存在 / 目录不存在 / --all 与名单并存 / 未声明版本", () => {
    writeSkill(root, "fxri-alpha")
    const noversion = join(root, "fxri-noversion")
    mkdirSync(noversion)
    writeFileSync(join(noversion, "SKILL.md"), "---\nname: fxri-noversion\n---\n", "utf8")
    expect(() => bumpSkillVersions({ skillsDirs: [root], names: ["missing"] })).toThrow("未找到技能")
    expect(() => bumpSkillVersions({ skillsDirs: [join(root, "nope")], all: true })).toThrow("未找到技能目录")
    expect(() => bumpSkillVersions({ skillsDirs: [root], all: true, names: ["fxri-alpha"] })).toThrow("不能同时使用")
    expect(() => bumpSkillVersions({ skillsDirs: [root], names: ["fxri-noversion"] })).toThrow("未声明")
  })

  it("批量递增把多个非法技能一次列出", () => {
    writeSkill(root, "fxri-missing-a", { bodyVersion: null })
    writeSkill(root, "fxri-missing-b", { bodyVersion: null })
    let message = ""
    try {
      bumpSkillVersions({ skillsDirs: [root], all: true })
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain("fxri-missing-a")
    expect(message).toContain("fxri-missing-b")
  })

  it("内容未变时不递增", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    commitAll(root, "init")
    const [result] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], base: "HEAD" })
    expect(result?.skipped).toBe("内容未变")
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "1.0.0", body: "1.0.0" })
  })

  it("内容变化后只递增一次，已相对基线递增过时跳过", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    commitAll(root, "init")
    const file = join(root, "fxri-alpha", "SKILL.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n补充说明。\n`, "utf8")
    const [first] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], base: "HEAD" })
    expect(first).toMatchObject({ from: "1.0.0", to: "1.0.1" })
    const [second] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], base: "HEAD" })
    expect(second?.skipped).toBe("已相对基线递增过")
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "1.0.1", body: "1.0.1" })
  })

  it("非 git 目录使用基线时照常递增", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    const [result] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], base: "HEAD" })
    expect(result).toMatchObject({ from: "1.0.0", to: "1.0.1" })
  })

  it("基线 ref 不存在时照常递增", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    commitAll(root, "init")
    const [result] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], base: "no-such-ref" })
    expect(result).toMatchObject({ from: "1.0.0", to: "1.0.1" })
  })

  it("未跟踪的资产文件也算内容变化", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    commitAll(root, "init")
    mkdirSync(join(root, "fxri-alpha", "assets"), { recursive: true })
    writeFileSync(join(root, "fxri-alpha", "assets", "extra.txt"), "补充资产。\n", "utf8")
    const [result] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], base: "HEAD" })
    expect(result).toMatchObject({ from: "1.0.0", to: "1.0.1" })
  })

  it("--set 与当前版本相同时跳过", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    const [result] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], set: "1.0.0" })
    expect(result?.skipped).toBe("已是目标版本")
    expect(versions("fxri-alpha")).toEqual({ frontmatter: "1.0.0", body: "1.0.0" })
  })

  it("--force 跳过幂等判断", () => {
    writeSkill(root, "fxri-alpha", { version: "1.0.0" })
    commitAll(root, "init")
    const file = join(root, "fxri-alpha", "SKILL.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n补充说明。\n`, "utf8")
    bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], base: "HEAD" })
    const [forced] = bumpSkillVersions({ skillsDirs: [root], names: ["fxri-alpha"], base: "HEAD", force: true })
    expect(forced).toMatchObject({ from: "1.0.1", to: "1.0.2" })
  })

  it("isValidVersion 只接受三段式", () => {
    expect(isValidVersion("1.2.3")).toBe(true)
    expect(isValidVersion("1.2.3-beta.1")).toBe(true)
    expect(isValidVersion("1.2")).toBe(false)
  })

  it("发布基线优先取可达稳定标签，无标签且无上游时显式不可用", () => {
    writeSkill(root, "fxri-alpha")
    commitAll(root, "init")
    const none = resolveReleaseBaseline(root)
    expect(none).toMatchObject({ ref: null, source: "none" })
    expect(none.warnings.join("")).toContain("发布基线不可用")
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", "tag", "v1.0.0"], { cwd: root, stdio: "pipe" })
    expect(resolveReleaseBaseline(root)).toMatchObject({ ref: "v1.0.0", source: "tag" })
  })
})

// 技能表版本同步：两种首列写法、缺失行/文件、预演与幂等
function writeTable(name: string, rows: string[]): string {
  const file = join(root, name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, ["| 技能 | 版本 | 用途 |", "| --- | --- | --- |", ...rows, ""].join("\n"), "utf8")
  return file
}

describe("syncSkillTables", () => {
  it("两种首列写法都同步版本列，保留其他单元格", () => {
    const file = writeTable("skills-table.md", ["| `fxri-alpha` | 1.0.0 | 示例 |", "| [fxri-beta](./x/SKILL.md) | 2.0.0 | 示例 |"])
    const [result] = syncSkillTables([file], [
      { name: "fxri-alpha", version: "1.0.1" },
      { name: "fxri-beta", version: "2.0.1" },
    ])
    expect(result?.updated).toEqual(["fxri-alpha", "fxri-beta"])
    expect(result?.missing).toEqual([])
    const text = readFileSync(file, "utf8")
    expect(text).toContain("| `fxri-alpha` | 1.0.1 | 示例 |")
    expect(text).toContain("| [fxri-beta](./x/SKILL.md) | 2.0.1 | 示例 |")
  })

  it("缺失技能行与缺失文件都只记录，不抛错", () => {
    const file = writeTable("min.md", ["| `fxri-alpha` | 1.0.0 | 示例 |"])
    const results = syncSkillTables([file, join(root, "missing.md")], [
      { name: "fxri-alpha", version: "1.0.1" },
      { name: "fxri-beta", version: "2.0.1" },
    ])
    expect(results[0]?.missing).toEqual(["fxri-beta"])
    expect(results[1]?.skipped).toBe("文件不存在")
  })

  it("dryRun 不写盘；重复同步幂等", () => {
    const file = writeTable("dry.md", ["| `fxri-alpha` | 1.0.0 | 示例 |"])
    syncSkillTables([file], [{ name: "fxri-alpha", version: "1.0.1" }], { dryRun: true })
    expect(readFileSync(file, "utf8")).toContain("| `fxri-alpha` | 1.0.0 | 示例 |")
    syncSkillTables([file], [{ name: "fxri-alpha", version: "1.0.1" }])
    const [again] = syncSkillTables([file], [{ name: "fxri-alpha", version: "1.0.1" }])
    expect(again?.updated).toEqual([])
  })

  it("首列是技能名但第二列不是版本的表整表跳过", () => {
    const file = join(root, "not-skill-table.md")
    writeFileSync(file, ["| 名称 | 说明 |", "| --- | --- |", "| fxri-alpha | 示例 |", ""].join("\n"), "utf8")
    const [result] = syncSkillTables([file], [{ name: "fxri-alpha", version: "1.0.1" }])
    expect(result?.updated).toEqual([])
    expect(readFileSync(file, "utf8")).toContain("| fxri-alpha | 示例 |")
  })

  it("版本列不在第二列时按表头定位改写", () => {
    const file = join(root, "version-third.md")
    writeFileSync(file, ["| 技能 | 用途 | 版本 |", "| --- | --- | --- |", "| `fxri-alpha` | 示例 | 1.0.0 |", ""].join("\n"), "utf8")
    const [result] = syncSkillTables([file], [{ name: "fxri-alpha", version: "1.0.1" }])
    expect(result?.updated).toEqual(["fxri-alpha"])
    expect(readFileSync(file, "utf8")).toContain("| `fxri-alpha` | 示例 | 1.0.1 |")
  })
})

// 命令级用例：真实注册 skill 命令后按 argv 执行，验证「跳过分支也同步技能表」只在命令层成立
async function runBump(args: string[]): Promise<void> {
  const program = new Command()
  registerSkillsCommands(program)
  await program.parseAsync(["node", "toolkit", "skill", ...args])
}

// 在工作区里静默执行命令：只断言落盘产物，屏蔽正常输出
async function runBumpQuiet(ws: string, args: string[]): Promise<void> {
  const prev = process.cwd()
  const log = vi.spyOn(console, "log").mockImplementation(() => {})
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
  process.exitCode = 0
  process.chdir(ws)
  try {
    await runBump(args)
  } finally {
    process.chdir(prev)
    log.mockRestore()
    warn.mockRestore()
  }
}

// 工作区里的两张默认技能表：缺省同步路径为 skills/README.md 与 docs/guide/skills.md
function writeWorkspaceTables(ws: string, row: string): void {
  for (const rel of ["skills/README.md", "docs/guide/skills.md"]) {
    const file = join(ws, rel)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, ["| 技能 | 版本 | 用途 |", "| --- | --- | --- |", row, ""].join("\n"), "utf8")
  }
}

// 读技能表里某技能行的版本单元格
function tableVersion(ws: string, rel = "skills/README.md"): string {
  return /\|\s*`fxri-alpha`\s*\|\s*([^|]+?)\s*\|/.exec(readFileSync(join(ws, rel), "utf8"))?.[1] ?? ""
}

describe("skill bump 命令：表同步覆盖跳过分支", () => {
  it("--set 与当前版本相同时不动版本行，仍把技能表收敛到当前版本", async () => {
    const ws = tempDir("fxts-tk-bump-cli-set-")
    try {
      writeSkill(join(ws, "skills"), "fxri-alpha", { version: "1.0.0" })
      writeWorkspaceTables(ws, "| `fxri-alpha` | 0.9.0 | 示例 |")
      await runBumpQuiet(ws, ["bump", "fxri-alpha", "--set", "1.0.0"])
      expect(process.exitCode).toBe(0)
      expect(versions("fxri-alpha", join(ws, "skills"))).toEqual({ frontmatter: "1.0.0", body: "1.0.0" })
      expect(tableVersion(ws)).toBe("1.0.0")
      expect(tableVersion(ws, "docs/guide/skills.md")).toBe("1.0.0")
    } finally {
      rmSync(ws, { recursive: true, force: true })
    }
  })

  it("内容未变被跳过时仍校准技能表", async () => {
    const ws = tempDir("fxts-tk-bump-cli-stale-")
    try {
      writeSkill(join(ws, "skills"), "fxri-alpha", { version: "1.0.0" })
      writeWorkspaceTables(ws, "| `fxri-alpha` | 0.9.0 | 示例 |")
      commitAll(ws, "init")
      await runBumpQuiet(ws, ["bump", "fxri-alpha"])
      expect(process.exitCode).toBe(0)
      expect(versions("fxri-alpha", join(ws, "skills"))).toEqual({ frontmatter: "1.0.0", body: "1.0.0" })
      expect(tableVersion(ws)).toBe("1.0.0")
    } finally {
      rmSync(ws, { recursive: true, force: true })
    }
  })

  it("正常递增时版本行与技能表同时改写", async () => {
    const ws = tempDir("fxts-tk-bump-cli-normal-")
    try {
      writeSkill(join(ws, "skills"), "fxri-alpha", { version: "1.0.0" })
      writeWorkspaceTables(ws, "| `fxri-alpha` | 1.0.0 | 示例 |")
      await runBumpQuiet(ws, ["bump", "fxri-alpha"])
      expect(process.exitCode).toBe(0)
      expect(versions("fxri-alpha", join(ws, "skills"))).toEqual({ frontmatter: "1.0.1", body: "1.0.1" })
      expect(tableVersion(ws)).toBe("1.0.1")
    } finally {
      rmSync(ws, { recursive: true, force: true })
    }
  })

  it("实际递增输出当前会话重读提示，预演不输出", async () => {
    const ws = tempDir("fxts-tk-bump-cli-reload-")
    const prev = process.cwd()
    const logs: string[] = []
    const log = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "))
    })
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      writeSkill(join(ws, "skills"), "fxri-alpha", { version: "1.0.0" })
      writeWorkspaceTables(ws, "| `fxri-alpha` | 1.0.0 | 示例 |")
      process.exitCode = 0
      process.chdir(ws)
      await runBump(["bump", "fxri-alpha", "--dry-run"])
      expect(logs.some((line) => line.includes("请重读"))).toBe(false)
      logs.length = 0
      await runBump(["bump", "fxri-alpha"])
      expect(logs.some((line) => line.includes("请重读") && line.includes("fxri-alpha") && line.includes("skill status --session"))).toBe(true)
    } finally {
      process.chdir(prev)
      log.mockRestore()
      warn.mockRestore()
      rmSync(ws, { recursive: true, force: true })
    }
  })
})
