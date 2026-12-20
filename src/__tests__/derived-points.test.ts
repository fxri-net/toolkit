import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { GENERATORS, collectHints, devOnlyChanges, missingChangeNote, unneededChangeNote } from "../../scripts/derived-points.mjs"
import { tempDir } from "./helpers"

// 被测脚本以 process.cwd() 为仓库根；假现场用临时目录里的小生成器替代真生成器
const script = join(process.cwd(), "scripts", "check-derived.mjs")
const fixtures: string[] = []

type Mode = "ok" | "drift" | "writable"

// 假生成器三种现场：一致（ok）、检查必失败（drift）、写模式落盘后一致（writable）
function createFixture(mode: Mode): { root: string; targets: string[] } {
  const root = tempDir("fxts-tk-derived-")
  fixtures.push(root)
  const targets: string[] = []
  for (const generator of GENERATORS) {
    const file = join(root, generator.script)
    mkdirSync(dirname(file), { recursive: true })
    const target = join(root, "targets", `${generator.id}.txt`)
    targets.push(target)
    const lines = [
      'import { existsSync, mkdirSync, writeFileSync } from "node:fs"',
      'import { dirname } from "node:path"',
      'const check = process.argv.includes("--check")',
      `const mode = ${JSON.stringify(mode)}`,
      `const target = ${JSON.stringify(target)}`,
      'if (mode === "ok") process.exit(0)',
      'if (mode === "drift") {',
      '  if (check) { console.error("生成段已漂移"); process.exit(1) }',
      "  process.exit(0)",
      "}",
      "if (check) process.exit(existsSync(target) ? 0 : 1)",
      "mkdirSync(dirname(target), { recursive: true })",
      'writeFileSync(target, "synced\\n")',
      "",
    ]
    writeFileSync(file, lines.join("\n"), "utf8")
  }
  return { root, targets }
}

function run(root: string, args: string[] = []) {
  return spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" })
}

afterEach(() => {
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("派生点自检：生成物", () => {
  it("生成物与源头不一致时退出 1，并给出同步命令", () => {
    const { root } = createFixture("drift")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("派生点未同步")
    expect(result.stderr).toContain(`node ${GENERATORS[0]!.script}`)
    expect(result.stderr).toContain("生成段已漂移")
  })

  it("生成物一致时退出 0 并给出结论", () => {
    const { root } = createFixture("ok")
    const result = run(root)
    expect(result.status).toBe(0)
    expect(result.stdout).toContain(`${GENERATORS.length} 项生成物一致`)
  })

  it("--fix 先写后验，补齐生成物后通过", () => {
    const { root, targets } = createFixture("writable")
    expect(targets.every((target) => !existsSync(target))).toBe(true)
    const result = run(root, ["--fix"])
    expect(result.status).toBe(0)
    expect(targets.every((target) => existsSync(target))).toBe(true)
  })
})

describe("派生点清单：人工确认项", () => {
  it("技能正文改动提示版本、版本表与快照同步", () => {
    const hints = collectHints(["skills/fxri-plan-task/references/task-spec.md"], [])
    expect(hints.map((hint) => hint.id)).toContain("skill-version")
  })

  it("概念目录改动提示参考实现与概念页同步", () => {
    const hints = collectHints(["concepts/catalog.json"], [])
    expect(hints.map((hint) => hint.id)).toContain("concept-reference")
  })

  it("新增文档页提示导航与索引登记", () => {
    const hints = collectHints(["docs/index.md"], ["docs/guide/new.md"])
    expect(hints.map((hint) => hint.id)).toContain("docs-page")
  })

  it("同类改动只提示一次", () => {
    const hints = collectHints(["skills/a/SKILL.md", "skills/b/SKILL.md"], [])
    expect(hints.filter((hint) => hint.id === "skill-version")).toHaveLength(1)
  })

  it("触及用户可见面且无变更说明时判定缺失", () => {
    expect(missingChangeNote(["src/commands/docs.ts"])).toBe(true)
    expect(missingChangeNote(["src/commands/docs.ts", ".changeset/demo.md"])).toBe(false)
    expect(missingChangeNote(["README.md"])).toBe(true)
    expect(missingChangeNote(["SPEC.md"])).toBe(true)
    expect(missingChangeNote(["docs/guide/tasks.md"])).toBe(true)
  })

  it("仅测试、仓库脚本与生成日志不要求变更说明", () => {
    expect(missingChangeNote(["src/__tests__/a.test.ts"])).toBe(false)
    expect(missingChangeNote(["scripts/verify.mjs"])).toBe(false)
    expect(missingChangeNote(["docs/changelog.md"])).toBe(false)
    expect(missingChangeNote(["docs/changelog/1.x.md"])).toBe(false)
  })

  it("发布面由包清单推导：包含 schemas，不包含仓库脚本", () => {
    expect(missingChangeNote(["schemas/agents.json"])).toBe(true)
    expect(missingChangeNote(["src/commands/status.ts"])).toBe(true)
    expect(missingChangeNote(["scripts/check-derived.mjs"])).toBe(false)
  })

  it("反向门：只有开发侧或测试改动时不应新增变更集", () => {
    expect(unneededChangeNote([".changeset/demo.md", "scripts/verify.mjs"])).toBe(true)
    expect(unneededChangeNote([".changeset/demo.md", "src/__tests__/a.test.ts"])).toBe(true)
    expect(unneededChangeNote([".changeset/demo.md", "src/commands/status.ts"])).toBe(false)
    expect(unneededChangeNote(["scripts/verify.mjs"])).toBe(false)
  })

  it("反向门排除删除的变更集：发版消费变更集后不误报", () => {
    expect(unneededChangeNote([".changeset/demo.md", "CHANGELOG.md"], [".changeset/demo.md"])).toBe(false)
    expect(unneededChangeNote([".changeset/demo.md", "scripts/verify.mjs"], [".changeset/demo.md"])).toBe(false)
    expect(unneededChangeNote([".changeset/demo.md", "scripts/verify.mjs", ".changeset/new.md"], [".changeset/demo.md"])).toBe(true)
  })

  it("缺变更说明判定排除删除的变更集", () => {
    expect(missingChangeNote(["src/commands/status.ts", ".changeset/demo.md"], [".changeset/demo.md"])).toBe(true)
    expect(missingChangeNote(["CHANGELOG.md", ".changeset/demo.md"], [".changeset/demo.md"])).toBe(false)
  })

  it("列出混合任务中的开发侧改动", () => {
    const changes = devOnlyChanges([
      "scripts/verify.mjs",
      "src/commands/status.ts",
      "src/__tests__/a.test.ts",
      ".changeset/demo.md",
      ".toolkit/task/archive/202612/20261219.md",
      "CHANGELOG.md",
      "docs/changelog.md",
    ])
    expect(changes).toEqual(["scripts/verify.mjs"])
  })

  it("使用 changesets 的自检现场触及用户可见面无变更说明时退出 1", () => {
    const { root } = createFixture("ok")
    spawnSync("git", ["init"], { cwd: root, encoding: "utf8" })
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    mkdirSync(join(root, "docs"), { recursive: true })
    writeFileSync(join(root, "docs", "index.md"), "示例\n", "utf8")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未附变更说明")
  })

  it("仅开发侧改动附变更集时自检退出 1", () => {
    const { root } = createFixture("ok")
    spawnSync("git", ["init"], { cwd: root, encoding: "utf8" })
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 优化：示例\n', "utf8")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("仅开发侧或测试改动不应新增变更集")
  })

  it("未使用 changesets 的自检现场不因缺变更说明阻断", () => {
    const { root } = createFixture("ok")
    spawnSync("git", ["init"], { cwd: root, encoding: "utf8" })
    mkdirSync(join(root, "docs"), { recursive: true })
    writeFileSync(join(root, "docs", "index.md"), "示例\n", "utf8")
    const result = run(root)
    expect(result.status).toBe(0)
  })
})

// 初始化临时 git 仓库并提交当前内容，返回基线提交
function initRepoWithBase(root: string): string {
  const git = (args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" })
  git(["init"])
  git(["config", "user.email", "test@example.com"])
  git(["config", "user.name", "test"])
  git(["add", "."])
  git(["commit", "-m", "base"])
  return (git(["rev-parse", "HEAD"]).stdout ?? "").trim()
}

// 提交当前全部改动并返回提交哈希
function commitAll(root: string, message: string): string {
  const git = (args: string[], env?: Record<string, string>) => spawnSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, ...env } })
  git(["add", "-A"])
  git(["commit", "-m", message])
  return (git(["rev-parse", "HEAD"]).stdout ?? "").trim()
}

// 创建带固定日期的稳定发布标签，保证最近可达标签按创建时间可区分
function tagStable(root: string, tag: string, date: string): void {
  spawnSync("git", ["tag", "-a", tag, "-m", tag], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GIT_COMMITTER_DATE: date },
  })
}

// 带一个已发布稳定标签的仓库：便于验证发布基线口径
function releaseFixture(): { root: string; base: string } {
  const { root } = createFixture("ok")
  mkdirSync(join(root, ".changeset"), { recursive: true })
  writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.0" }), "utf8")
  mkdirSync(join(root, "docs"), { recursive: true })
  writeFileSync(join(root, "docs", "index.md"), "# Demo\n", "utf8")
  const base = initRepoWithBase(root)
  tagStable(root, "v1.0.0", "2026-01-01T00:00:00Z")
  return { root, base }
}

describe("派生点自检：diff 范围改动面", () => {
  it("--base 按 diff 范围判定：仅开发侧改动附变更集时退出 1", () => {
    const { root } = createFixture("ok")
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    const base = initRepoWithBase(root)
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 优化：示例\n', "utf8")
    writeFileSync(join(root, "scripts", "dev.mjs"), "// dev\n", "utf8")
    spawnSync("git", ["add", "."], { cwd: root, encoding: "utf8" })
    spawnSync("git", ["commit", "-m", "dev only"], { cwd: root, encoding: "utf8" })
    const result = run(root, ["--base", base])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("仅开发侧或测试改动不应新增变更集")
  })

  it("--base 按 diff 范围判定：发布面改动附变更集时通过", () => {
    const { root } = createFixture("ok")
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    const base = initRepoWithBase(root)
    mkdirSync(join(root, "docs"), { recursive: true })
    writeFileSync(join(root, "docs", "index.md"), "示例\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 优化：示例\n', "utf8")
    spawnSync("git", ["add", "."], { cwd: root, encoding: "utf8" })
    spawnSync("git", ["commit", "-m", "release change"], { cwd: root, encoding: "utf8" })
    const result = run(root, ["--base", base])
    expect(result.status).toBe(0)
  })

  it("--base 按 diff 范围判定：删除变更集不误报反向门", () => {
    const { root } = createFixture("ok")
    mkdirSync(join(root, ".changeset"), { recursive: true })
    writeFileSync(join(root, ".changeset", "config.json"), "{}\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 优化：示例\n', "utf8")
    writeFileSync(join(root, "CHANGELOG.md"), "# 日志\n", "utf8")
    const base = initRepoWithBase(root)
    rmSync(join(root, ".changeset", "demo.md"))
    writeFileSync(join(root, "CHANGELOG.md"), "# 日志\n\n## 1.0.0\n", "utf8")
    spawnSync("git", ["add", "."], { cwd: root, encoding: "utf8" })
    spawnSync("git", ["commit", "-m", "release"], { cwd: root, encoding: "utf8" })
    const result = run(root, ["--base", base])
    expect(result.status).toBe(0)
  })

  it("--base 指定的基线不可用时退出 2", () => {
    const { root } = createFixture("ok")
    initRepoWithBase(root)
    const result = run(root, ["--base", "no-such-ref"])
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("--base 指定的基线不可用")
  })

  it("无稳定标签且无上游时告警并回退工作区改动面", () => {
    const { root } = createFixture("ok")
    initRepoWithBase(root)
    const result = run(root)
    expect(result.status).toBe(0)
    expect(result.stderr).toContain("发布基线不可用")
    expect(result.stderr).toContain("变更说明门回退为仅检查工作区改动")
  })
})

describe("变更说明门：发布基线与惰性面", () => {
  it("标签后发布面改动无变更集时退出 1", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n", "utf8")
    commitAll(root, "docs change")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未附变更说明")
  })

  it("同一发布批次多次推送可共用待发布变更集", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 新增：示例\n', "utf8")
    commitAll(root, "feature with changeset")
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n\n补充说明\n", "utf8")
    commitAll(root, "follow-up without touching changeset")
    const result = run(root)
    expect(result.status).toBe(0)
  })

  it("版本提交打上发布标签后不要求新增变更集", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 新增：示例\n', "utf8")
    commitAll(root, "feature with changeset")
    rmSync(join(root, ".changeset", "demo.md"))
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.1" }), "utf8")
    writeFileSync(join(root, "CHANGELOG.md"), "# 日志\n\n## 1.0.1\n", "utf8")
    commitAll(root, "release 1.0.1")
    tagStable(root, "v1.0.1", "2026-01-02T00:00:00Z")
    const result = run(root)
    expect(result.status).toBe(0)
  })

  it("版本提交相对上一提交：package.json 仅版本号变化属惰性面", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "docs", "feature.md"), "# 新功能\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 新增：示例\n', "utf8")
    const featureCommit = commitAll(root, "feature with changeset")
    rmSync(join(root, ".changeset", "demo.md"))
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.1" }), "utf8")
    writeFileSync(join(root, "CHANGELOG.md"), "# 日志\n\n## 1.0.1\n", "utf8")
    commitAll(root, "release 1.0.1")
    const result = run(root, ["--base", featureCommit])
    expect(result.status).toBe(0)
  })

  it("package.json 仅版本号变化不要求变更集，依赖变化仍退出 1", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.1" }), "utf8")
    commitAll(root, "bump version only")
    expect(run(root).status).toBe(0)
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "demo", version: "1.0.2", dependencies: { a: "1" } }), "utf8")
    commitAll(root, "bump version with dependency")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("未附变更说明")
  })

  it("发布基线下仅开发侧改动附变更集仍触发反向门", () => {
    const { root } = releaseFixture()
    writeFileSync(join(root, "scripts", "dev.mjs"), "// dev\n", "utf8")
    writeFileSync(join(root, ".changeset", "demo.md"), '---\n"@fxri/toolkit": patch\n---\n\n- 新增：示例\n', "utf8")
    commitAll(root, "dev only with changeset")
    const result = run(root)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("仅开发侧或测试改动不应新增变更集")
  })
})
