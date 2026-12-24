// 技能规范校验：合规放行、结构错误、预算两档、references、敏感信息、目标解析与版本递增
import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { lintSkills, type SkillLintReport } from "../../skill/lint"
import { tempDir } from "../helpers"

interface SkillOptions {
  version?: string
  bodyVersion?: string | null
  tier?: string | null
  license?: string | null
  author?: string | null
  source?: string | null
  nameInFrontmatter?: string
  description?: string
  // 命名族元数据：null 表示不写该行
  type?: string | null
  scope?: string | null
  triggers?: string | null
  extraBody?: string
  referenceBody?: string
  extraReferences?: Record<string, string>
}

const fixtures: string[] = []

// 建临时检查根
function makeRoot(): string {
  const root = tempDir("fxts-tk-lint-")
  fixtures.push(root)
  return root
}

// 写一个结构完整的技能；各字段可按需置空，用于覆盖必填校验
function writeSkill(root: string, name: string, options: SkillOptions = {}): string {
  const dir = join(root, name)
  mkdirSync(join(dir, "references"), { recursive: true })
  const version = options.version ?? "1.0.0"
  const bodyVersion = options.bodyVersion === null ? null : (options.bodyVersion ?? version)
  const lines = ["---", `name: ${options.nameInFrontmatter ?? name}`, `description: ${options.description ?? "测试技能：覆盖技能校验的各类夹具，供结构与字段断言与版本递增断言使用，不参与真实路由，也不承诺任何实际能力与流程。用于：测试对象、测试结论、分诊取用、域定义核对、references 可达性、敏感信息扫描。不用于：真实的技能编写与文档写作。"}`]
  if (options.license !== null) lines.push(`license: ${options.license ?? "MIT"}`)
  lines.push("metadata:", `  version: "${version}"`)
  if (options.tier !== null) lines.push(`  tier: ${options.tier ?? "core"}`)
  if (options.author !== null) lines.push(`  author: ${options.author ?? "fxri"}`)
  if (options.source !== null) lines.push(`  source: ${options.source ?? "https://github.com/fxri-net/toolkit"}`)
  if (options.type !== null) lines.push(`  type: ${options.type ?? "practice"}`)
  if (options.scope !== null) lines.push(`  scope: ${options.scope ?? "general"}`)
  if (options.triggers !== null) lines.push(`  triggers: ${options.triggers ?? "[测试对象, 测试结论, 分诊取用, 域定义, references, 敏感信息]"}`)
  lines.push("---", "", `# ${name}`, "")
  if (bodyVersion !== null) lines.push(`> 本技能版本 ${bodyVersion}（测试）`, "")
  lines.push("## 参考", "", "- 指南：`references/guide.md`", "")
  if (options.extraBody) lines.push(options.extraBody, "")
  writeFileSync(join(dir, "SKILL.md"), lines.join("\n"), "utf8")
  writeFileSync(join(dir, "references", "guide.md"), options.referenceBody ?? "# 指南\n", "utf8")
  for (const [rel, content] of Object.entries(options.extraReferences ?? {})) {
    const file = join(dir, rel)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content, "utf8")
  }
  return dir
}

// 按问题码取条目，便于断言具体违规
function codes(report: SkillLintReport): string[] {
  return report.issues.map((issue) => issue.code)
}

function git(root: string, args: string[]): string {
  const result = spawnSync("git", ["-c", "commit.gpgsign=false", "-c", "user.email=test@example.com", "-c", "user.name=test", ...args], {
    cwd: root,
    encoding: "utf8",
  })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} 失败：${result.stderr}`)
  return result.stdout
}

// 建一个已提交技能的仓库，返回检查根（仓库内 skills/）
function makeRepo(): string {
  const root = tempDir("fxts-tk-lint-git-")
  fixtures.push(root)
  git(root, ["init"])
  const skills = join(root, "skills")
  writeSkill(skills, "fxri-alpha")
  git(root, ["add", "."])
  git(root, ["commit", "-m", "init"])
  return skills
}

afterEach(() => {
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("结构与字段", () => {
  it("合规技能零问题", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha")
    const report = lintSkills({ dirs: [root] })
    expect(report.issues).toEqual([])
    expect(report.summary).toMatchObject({ skills: 1, errors: 0, warnings: 0, base: null, baseSkipped: null })
    expect(report.files).toHaveLength(1)
  })

  it("description 超长或缺边界按错误处理", () => {
    const long = makeRoot()
    writeSkill(long, "fxri-alpha", { description: `${"域".repeat(401)}不适用于：无。` })
    expect(codes(lintSkills({ dirs: [long] }))).toContain("description-length")
    const missing = makeRoot()
    writeSkill(missing, "fxri-beta", { description: "测试技能：只有能力描述，没有边界说明。" })
    expect(codes(lintSkills({ dirs: [missing] }))).toContain("description-boundary")
  })

  it("description 边界写法不统一时只提示", () => {
    const noColon = makeRoot()
    writeSkill(noColon, "fxri-alpha", { description: "测试技能：覆盖技能校验夹具，供断言使用。不适用于普通只读查询。" })
    const noColonReport = lintSkills({ dirs: [noColon] })
    expect(codes(noColonReport)).toContain("description-boundary-style")
    expect(noColonReport.summary.errors).toBe(0)
    const misplaced = makeRoot()
    writeSkill(misplaced, "fxri-beta", { description: "测试技能：覆盖技能校验夹具。不适用于：无。补充一句收尾说明。" })
    expect(codes(lintSkills({ dirs: [misplaced] }))).toContain("description-boundary-style")
    const sentence = makeRoot()
    writeSkill(sentence, "fxri-gamma", { description: "测试技能：覆盖技能校验夹具。本技能不适用于真实路由。" })
    expect(codes(lintSkills({ dirs: [sentence] }))).not.toContain("description-boundary-style")
  })

  it("description 引用其它技能、依赖全局索引或非第三人称按错误处理", () => {
    const cross = makeRoot()
    writeSkill(cross, "fxri-alpha", { description: "测试技能：覆盖技能校验夹具。参考 fxri-plan-task 的做法。不适用于：无。" })
    expect(codes(lintSkills({ dirs: [cross] }))).toContain("description-cross-skill")
    const globalIndex = makeRoot()
    writeSkill(globalIndex, "fxri-beta", { description: "测试技能：覆盖技能校验夹具。拿不准时按 skill route 判断。不适用于：无。" })
    expect(codes(lintSkills({ dirs: [globalIndex] }))).toContain("description-global-index")
    const person = makeRoot()
    writeSkill(person, "fxri-gamma", { description: "测试技能：覆盖技能校验夹具，告诉你什么时候该用。不适用于：无。" })
    expect(codes(lintSkills({ dirs: [person] }))).toContain("description-person")
  })

  it("版本两处不一致与正文缺声明按错误处理", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { bodyVersion: "0.9.0" })
    expect(codes(lintSkills({ dirs: [root] }))).toContain("version-mismatch")
    const missing = makeRoot()
    writeSkill(missing, "fxri-beta", { bodyVersion: null })
    expect(codes(lintSkills({ dirs: [missing] }))).toContain("body-version-missing")
  })

  it("必填字段、非法层级、目录命名与 name 一致性", () => {
    const root = makeRoot()
    writeSkill(root, "Bad_Name", { license: null, tier: "weird", nameInFrontmatter: "other" })
    const found = codes(lintSkills({ dirs: [root] }))
    expect(found).toContain("dir-name")
    expect(found).toContain("field-missing")
    expect(found).toContain("tier-invalid")
    expect(found).toContain("name-mismatch")
  })

  it("非法版本号报错", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { version: "1.0", bodyVersion: "1.0" })
    expect(codes(lintSkills({ dirs: [root] }))).toContain("version-format")
  })

  it("自定义前缀与空前缀", () => {
    const root = makeRoot()
    writeSkill(root, "plain-name")
    expect(codes(lintSkills({ dirs: [root] }))).toContain("dir-name")
    expect(codes(lintSkills({ dirs: [root], prefix: "" }))).toEqual([])
  })
})

describe("入口篇幅", () => {
  it("超过字符告警线只告警", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { extraBody: "字".repeat(8100) })
    const report = lintSkills({ dirs: [root] })
    expect(report.issues.map((issue) => [issue.code, issue.level])).toEqual([["budget-warn", "warn"]])
    expect(report.summary.warnings).toBe(1)
  })

  it("超过字符硬上限报错，且 --budget 同步收紧字符线", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { extraBody: "字".repeat(12100) })
    expect(codes(lintSkills({ dirs: [root] }))).toContain("budget-exceeded")
    const tight = makeRoot()
    writeSkill(tight, "fxri-alpha")
    expect(codes(lintSkills({ dirs: [tight], budget: 100 }))).toContain("budget-exceeded")
  })

  it("同一字符数不同行数结果一致：行数不作判据", () => {
    // 两份正文均为 4000 字符：一份单行、一份 400 行，行数差异不影响预算判定
    const oneLine = makeRoot()
    writeSkill(oneLine, "fxri-alpha", { extraBody: "x".repeat(4000) })
    const manyLines = makeRoot()
    writeSkill(manyLines, "fxri-alpha", { extraBody: `${"x".repeat(9)}\n`.repeat(400) })
    expect(codes(lintSkills({ dirs: [oneLine] })).filter((code) => code.startsWith("budget"))).toEqual([])
    expect(codes(lintSkills({ dirs: [manyLines] })).filter((code) => code.startsWith("budget"))).toEqual([])
  })
})

describe("references", () => {
  it("缺失引用与越界引用按错误处理，未引用文件只告警", () => {
    const root = makeRoot()
    const dir = writeSkill(root, "fxri-alpha", {
      extraBody: "- 外部：`../../outside/references/x.md`",
      extraReferences: { "references/orphan.md": "# 孤立\n" },
    })
    unlinkSync(join(dir, "references", "guide.md"))
    const report = lintSkills({ dirs: [root] })
    expect(codes(report)).toContain("reference-invalid")
    expect(codes(report)).toContain("reference-unused")
    expect(report.issues.find((issue) => issue.code === "reference-unused")?.level).toBe("error")
    expect(report.summary.errors).toBeGreaterThan(0)
  })

  it("同一检查根内的跨技能引用可达，且仍须未安装兜底", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", {
      extraBody: "- 细则：`fxri-beta/references/guide.md`（兄弟路径不存在时读技能源目录）",
    })
    writeSkill(root, "fxri-beta")
    expect(codes(lintSkills({ dirs: [root] }))).toEqual([])
  })

  it("裸技能名引用缺兜底报错，通用兜底句覆盖全部兄弟技能", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { extraBody: "先加载 `fxri-beta` 路由。" })
    expect(codes(lintSkills({ dirs: [root] }))).toContain("offline-sibling-fallback")

    const generic = makeRoot()
    writeSkill(generic, "fxri-alpha", {
      extraBody: "文中引用的兄弟技能未安装时，读技能源目录下同名文件。\n\n先加载 `fxri-beta` 路由，再按 `fxri-gamma` 复核。",
    })
    expect(codes(lintSkills({ dirs: [generic] }))).not.toContain("offline-sibling-fallback")
  })

  it("多个兄弟技能只兜底其中一个仍报缺失", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", {
      extraBody: "见 `fxri-beta`（未安装时读技能源目录）；另见 `fxri-gamma`。",
    })
    const report = lintSkills({ dirs: [root] })
    const issue = report.issues.find((item) => item.code === "offline-sibling-fallback")
    expect(issue?.message).toContain("fxri-gamma")
  })

  it("CSS 自定义属性不误判为兄弟技能引用", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { extraBody: "样式变量 `--fxri-shell` 与 `--fxri-frame`。" })
    expect(codes(lintSkills({ dirs: [root] }))).not.toContain("offline-sibling-fallback")
  })

  it("有族表时未登记族名不误判为兄弟技能引用", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { extraBody: "偏好写入 `fxri-site-width`。" })
    writeFileSync(join(root, "namespaces.json"), JSON.stringify({ families: { alpha: { skills: ["fxri-alpha"] } } }), "utf8")
    expect(codes(lintSkills({ dirs: [root] }))).not.toContain("offline-sibling-fallback")
  })
})

describe("敏感信息", () => {
  it("私钥、令牌与机器路径命中即错误，通用示例路径放行", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", {
      extraBody: [
        "-----BEGIN RSA PRIVATE KEY-----",
        "token: ghp_abcdefghijklmnopqrstuvwxyz0123456789",
        "路径：/home/alice/work/project",
        "示例：/home/user/demo 与 C:\\Users\\<name>\\demo",
      ].join("\n"),
    })
    const report = lintSkills({ dirs: [root] })
    expect(codes(report)).toEqual(expect.arrayContaining(["secret-private-key", "secret-token", "machine-path"]))
    expect(report.summary.errors).toBe(3)
  })

  it("--ignore 跳过误报技能", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { extraBody: "路径：/Users/alice/work" })
    const report = lintSkills({ dirs: [root], ignore: ["fxri-alpha"] })
    expect(report.summary).toMatchObject({ skills: 0, ignored: 1, errors: 0 })
  })
})

// 声明技能族表：启用本包命名门禁与本仓模式检查（对应本包 skills/ 目录）
function markAsPackageRoot(root: string): void {
  writeFileSync(join(root, "namespaces.json"), JSON.stringify({ families: { alpha: { skills: ["fxri-alpha"] } } }), "utf8")
}

describe("通用技能不写本仓专有实现", () => {
  it("开发命令与源码路径命中即错误，生成物豁免", () => {
    const root = makeRoot()
    markAsPackageRoot(root)
    writeSkill(root, "fxri-alpha", { extraBody: "运行 `pnpm verify --full`，见 `src/gate/registry.ts` 与 `scripts/verify.mjs`。" })
    const report = lintSkills({ dirs: [root] })
    expect(codes(report)).toEqual(expect.arrayContaining(["repo-command", "repo-path"]))
    expect(report.issues.filter((issue) => issue.code === "repo-command").length).toBeGreaterThan(0)

    const generated = makeRoot()
    markAsPackageRoot(generated)
    writeSkill(generated, "fxri-beta", {
      extraReferences: { "references/skill-dirs.generated.md": "由 toolkit 生成，勿手改（生成器：`scripts/generate-skill-dirs.mjs`）" },
    })
    expect(codes(lintSkills({ dirs: [generated] }))).not.toContain("repo-path")
  })

  it("外部技能目录不套本仓模式，通用检查照常生效", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", {
      extraBody: "运行 `pnpm build`，见 `scripts/build.mjs` 与 `src/app/main.ts`，行为由 `plan.ts` 决定。",
    })
    const report = lintSkills({ dirs: [root] })
    expect(codes(report)).not.toContain("repo-command")
    expect(codes(report)).not.toContain("repo-path")
    expect(codes(report)).not.toContain("repo-file")

    const sensitive = makeRoot()
    writeSkill(sensitive, "fxri-beta", { extraBody: "token: ghp_abcdefghijklmnopqrstuvwxyz0123456789" })
    expect(codes(lintSkills({ dirs: [sensitive] }))).toContain("secret-token")
  })

  it("示例产物目录不误判为本仓专有实现", () => {
    const root = makeRoot()
    markAsPackageRoot(root)
    writeSkill(root, "fxri-alpha", { extraBody: "示例：`demo-cli inspect --dir ./src/api/base`" })
    expect(codes(lintSkills({ dirs: [root] }))).not.toContain("repo-path")
  })

  it("裸源码文件名按分发面白名单判定", () => {
    const bad = makeRoot()
    markAsPackageRoot(bad)
    writeSkill(bad, "fxri-alpha", { extraBody: "行为由 `plan.ts` 决定。" })
    expect(codes(lintSkills({ dirs: [bad] }))).toContain("repo-file")

    const template = makeRoot()
    markAsPackageRoot(template)
    writeSkill(template, "fxri-beta", { extraBody: "主题文件 `theme/width-init.ts` 与 `components/WidthToggle.vue` 写入用户站点。" })
    expect(codes(lintSkills({ dirs: [template] }))).not.toContain("repo-file")

    const entry = makeRoot()
    markAsPackageRoot(entry)
    writeSkill(entry, "fxri-gamma", { extraBody: "CLI 入口脚本如 `dist/cli.js`。" })
    expect(codes(lintSkills({ dirs: [entry] }))).not.toContain("repo-file")

    const ext = makeRoot()
    markAsPackageRoot(ext)
    writeSkill(ext, "fxri-delta", { extraBody: "常规源码与文档扩展名：`.ts` / `.md`。" })
    expect(codes(lintSkills({ dirs: [ext] }))).not.toContain("repo-file")
  })
})

describe("任务区路径按角色引用", () => {
  it("`.tasks` 字面未声明默认值时错误，声明默认或角色写法放行", () => {
    const bad = makeRoot()
    writeSkill(bad, "fxri-alpha", { extraBody: "写入 `.tasks/other.md`。" })
    expect(codes(lintSkills({ dirs: [bad] }))).toContain("task-dir-literal")

    const declared = makeRoot()
    writeSkill(declared, "fxri-beta", { extraBody: "任务区（默认 `.tasks`，可用 `task.dir` 改）。" })
    expect(codes(lintSkills({ dirs: [declared] }))).not.toContain("task-dir-literal")

    const role = makeRoot()
    writeSkill(role, "fxri-gamma", { extraBody: "读取 `<任务区>/other.md`。" })
    expect(codes(lintSkills({ dirs: [role] }))).not.toContain("task-dir-literal")
  })
})

describe("平台与远端数量由项目声明", () => {
  it("入口与 references 出现计数写法即错误，改为全部平台 / 全部远端后放行", () => {
    for (const term of ["双平台", "三平台", "三端", "四端", "四处 CI"]) {
      const root = makeRoot()
      writeSkill(root, "fxri-alpha", { extraBody: `发布前确认${term}均通过。` })
      expect(codes(lintSkills({ dirs: [root] }))).toContain("platform-count")
    }
    const reference = makeRoot()
    writeSkill(reference, "fxri-beta", { referenceBody: "# 指南\n\n推送三端后等待流水线。\n" })
    expect(codes(lintSkills({ dirs: [reference] }))).toContain("platform-count")

    const ok = makeRoot()
    writeSkill(ok, "fxri-gamma", { extraBody: "发布前确认项目声明的全部 CI 平台均通过，推送全部远端。" })
    expect(codes(lintSkills({ dirs: [ok] }))).not.toContain("platform-count")
  })
})

describe("目标解析", () => {
  it("目录缺失、无技能与同名技能均按错误处理", () => {
    const missing = join(makeRoot(), "nope")
    expect(codes(lintSkills({ dirs: [missing] }))).toContain("target-missing")
    const empty = makeRoot()
    expect(codes(lintSkills({ dirs: [empty] }))).toContain("no-skills")
    const first = makeRoot()
    const second = makeRoot()
    writeSkill(first, "fxri-alpha")
    writeSkill(second, "fxri-alpha")
    expect(codes(lintSkills({ dirs: [first, second] }))).toContain("duplicate-name")
  })

  it("同一目录重复传入只检查一次", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha")
    const report = lintSkills({ dirs: [root, root] })
    expect(report.summary.skills).toBe(1)
    expect(report.issues).toEqual([])
  })
})

describe("命名族与元数据（仅本包 skills/ 生效）", () => {
  // 写族表：families 为族名 → 技能名数组
  function writeNamespaces(root: string, families: Record<string, string[]>): void {
    const table = Object.fromEntries(Object.entries(families).map(([family, skills]) => [family, { semantics: family, skills }]))
    writeFileSync(join(root, "namespaces.json"), `${JSON.stringify({ formatVersion: 1, families: table }, null, 2)}\n`, "utf8")
  }

  it("族表齐全时合规放行", () => {
    const root = makeRoot()
    writeNamespaces(root, { plan: ["fxri-plan-alpha"] })
    writeSkill(root, "fxri-plan-alpha")
    expect(codes(lintSkills({ dirs: [root] }))).toEqual([])
  })

  it("族不在表内按错误处理", () => {
    const root = makeRoot()
    writeNamespaces(root, { plan: [] })
    writeSkill(root, "fxri-code-alpha")
    expect(codes(lintSkills({ dirs: [root] }))).toContain("namespace-family")
  })

  it("缺少主题段按错误处理", () => {
    const root = makeRoot()
    writeNamespaces(root, { plan: ["fxri-plan"] })
    writeSkill(root, "fxri-plan")
    expect(codes(lintSkills({ dirs: [root] }))).toContain("namespace-topic")
  })

  it("metadata 三件缺失各按错误处理", () => {
    const root = makeRoot()
    writeNamespaces(root, { plan: ["fxri-plan-alpha"] })
    writeSkill(root, "fxri-plan-alpha", { type: null, scope: null, triggers: null })
    const found = codes(lintSkills({ dirs: [root] }))
    expect(found).toEqual(expect.arrayContaining(["metadata-type", "metadata-scope", "metadata-triggers"]))
  })

  it("触发词数量按错误处理", () => {
    const few = makeRoot()
    writeNamespaces(few, { plan: ["fxri-plan-alpha"] })
    writeSkill(few, "fxri-plan-alpha", { triggers: "[测试对象, 测试结论]" })
    expect(codes(lintSkills({ dirs: [few] }))).toContain("metadata-triggers-count")
  })

  it("族内技能数与表不一致按错误处理", () => {
    const root = makeRoot()
    writeNamespaces(root, { plan: ["fxri-plan-alpha", "fxri-plan-beta"] })
    writeSkill(root, "fxri-plan-alpha")
    expect(codes(lintSkills({ dirs: [root] }))).toContain("namespace-count")
  })

  it("同一技能归属两个族按错误处理", () => {
    const root = makeRoot()
    writeNamespaces(root, { plan: ["fxri-plan-alpha"], release: ["fxri-plan-alpha"] })
    writeSkill(root, "fxri-plan-alpha")
    expect(codes(lintSkills({ dirs: [root] }))).toContain("namespace-duplicate")
  })

  it("外部目录没有族表时不启用命名门禁", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha")
    expect(codes(lintSkills({ dirs: [root] }))).toEqual([])
  })
})

describe("版本递增（--base）", () => {
  it("内容变更未递增时报错，递增后通过", () => {
    const skills = makeRepo()
    const entry = join(skills, "fxri-alpha", "SKILL.md")
    const original = `---\nname: fxri-alpha\ndescription: 测试技能：覆盖技能校验的各类夹具，供结构与字段断言与版本递增断言使用，不参与真实路由，也不承诺任何实际能力与流程。用于：测试对象、测试结论、分诊取用、域定义核对、references 可达性、敏感信息扫描。不用于：真实的技能编写与文档写作。\nlicense: MIT\nmetadata:\n  version: "1.0.0"\n  tier: core\n  author: fxri\n  source: https://github.com/fxri-net/toolkit\n  type: practice\n  scope: general\n  triggers: [测试对象, 测试结论, 分诊取用, 域定义, references, 敏感信息]\n---\n\n# fxri-alpha\n\n> 本技能版本 1.0.0（测试）\n\n## 参考\n\n- 指南：\`references/guide.md\`\n\n- 新增内容\n`
    writeFileSync(entry, original, "utf8")
    expect(codes(lintSkills({ dirs: [skills], base: "HEAD" }))).toContain("version-not-bumped")
    writeFileSync(entry, original.replaceAll('"1.0.0"', '"1.0.1"').replace("本技能版本 1.0.0", "本技能版本 1.0.1"), "utf8")
    expect(codes(lintSkills({ dirs: [skills], base: "HEAD" }))).toEqual([])
  })

  it("仅行尾变化不算内容变更", () => {
    const skills = makeRepo()
    const entry = join(skills, "fxri-alpha", "SKILL.md")
    const lf = `---\nname: fxri-alpha\ndescription: 测试技能：覆盖技能校验的各类夹具，供结构与字段断言与版本递增断言使用，不参与真实路由，也不承诺任何实际能力与流程。用于：测试对象、测试结论、分诊取用、域定义核对、references 可达性、敏感信息扫描。不用于：真实的技能编写与文档写作。\nlicense: MIT\nmetadata:\n  version: "1.0.0"\n  tier: core\n  author: fxri\n  source: https://github.com/fxri-net/toolkit\n  type: practice\n  scope: general\n  triggers: [测试对象, 测试结论, 分诊取用, 域定义, references, 敏感信息]\n---\n\n# fxri-alpha\n\n> 本技能版本 1.0.0（测试）\n\n## 参考\n\n- 指南：\`references/guide.md\`\n`
    writeFileSync(entry, lf.replaceAll("\n", "\r\n"), "utf8")
    expect(codes(lintSkills({ dirs: [skills], base: "HEAD" }))).toEqual([])
  })

  it("新增技能不要求递增", () => {
    const skills = makeRepo()
    writeSkill(skills, "fxri-new")
    expect(codes(lintSkills({ dirs: [skills], base: "HEAD" }))).toEqual([])
  })

  it("非 git 仓库与基准缺失时给出跳过原因", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha")
    const outside = lintSkills({ dirs: [root], base: "HEAD" })
    expect(outside.summary.baseSkipped).toContain("不在 git 仓库内")
    const skills = makeRepo()
    const missing = lintSkills({ dirs: [skills], base: "no-such-ref" })
    expect(missing.summary.baseSkipped).toContain("基准提交 no-such-ref 不存在")
  })

  it("浅克隆缺基准提交时明确跳过", () => {
    const source = tempDir("fxts-tk-lint-src-")
    fixtures.push(source)
    git(source, ["init"])
    writeSkill(join(source, "skills"), "fxri-alpha")
    git(source, ["add", "."])
    git(source, ["commit", "-m", "init"])
    const clone = tempDir("fxts-tk-lint-clone-")
    fixtures.push(clone)
    git(dirname(clone), ["clone", "--depth", "1", "--no-local", source, clone])
    const report = lintSkills({ dirs: [join(clone, "skills")], base: "HEAD~1" })
    expect(report.summary.baseSkipped).toContain("浅克隆")
  })
})

// 离线自包含（C-49）：远端链接须标注可选、相对链接须随包、兄弟引用须有兜底
describe("离线自包含", () => {
  it("未标注可选的远端链接报错，标注可选或 frontmatter source 行放行", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha", { extraBody: "攻略见 https://example.com/guide。" })
    expect(codes(lintSkills({ dirs: [root] }))).toContain("offline-remote-link")

    const optional = makeRoot()
    writeSkill(optional, "fxri-alpha", { extraBody: "攻略见 [FAQ](https://example.com/faq)，在线说明为可选补充。" })
    expect(codes(lintSkills({ dirs: [optional] }))).not.toContain("offline-remote-link")
  })

  it("相对链接指向包外未随包分发的文件时报错，写入 files 白名单后放行", () => {
    const skills = makeRepo()
    const repo = dirname(skills)
    mkdirSync(join(repo, "docs"), { recursive: true })
    writeFileSync(join(repo, "docs", "extra.md"), "# 额外\n", "utf8")
    writeSkill(skills, "fxri-beta", { extraBody: "细则见 [extra](../../docs/extra.md)。" })
    writeFileSync(join(repo, "package.json"), JSON.stringify({ files: ["skills"] }), "utf8")
    expect(codes(lintSkills({ dirs: [skills] }))).toContain("offline-link-unpackaged")

    writeFileSync(join(repo, "package.json"), JSON.stringify({ files: ["skills", "docs"] }), "utf8")
    expect(codes(lintSkills({ dirs: [skills] }))).not.toContain("offline-link-unpackaged")
  })

  it("检查根内的相对链接放行，目标不存在时报缺失", () => {
    const root = makeRoot()
    writeSkill(root, "fxri-alpha")
    writeSkill(root, "fxri-beta", { extraBody: "同类技能见 [alpha](../fxri-alpha/SKILL.md)。" })
    expect(codes(lintSkills({ dirs: [root] }))).not.toContain("offline-link-missing")

    const missing = makeRoot()
    writeSkill(missing, "fxri-alpha", { extraBody: "示例见 [gone](./assets/gone.md)。" })
    expect(codes(lintSkills({ dirs: [missing] }))).toContain("offline-link-missing")
  })

  it("兄弟技能引用缺兜底时报错，补兜底后不再报该码", () => {
    const bare = makeRoot()
    writeSkill(bare, "fxri-alpha", { extraBody: "口径见 `../fxri-other/references/spec.md`。" })
    expect(codes(lintSkills({ dirs: [bare] }))).toContain("offline-sibling-fallback")

    // 目标不存在本身归 references 可达性，本检查只判兜底句
    const fallback = makeRoot()
    writeSkill(fallback, "fxri-alpha", {
      extraBody: "口径见 `../fxri-other/references/spec.md`；兄弟路径不存在时读技能源目录。",
    })
    expect(codes(lintSkills({ dirs: [fallback] }))).not.toContain("offline-sibling-fallback")
  })
})
