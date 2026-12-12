// 版本增量检查：跳级、内容与版本不联动、同批次重复递增、镜像不一致
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tempDir } from "./helpers"

const script = join(process.cwd(), "scripts", "check-version-deltas.mjs")
const dirs: string[] = []

// 造一个假仓库并写入文件
function fakeRepo(files: Record<string, string>): string {
  const dir = tempDir("fxts-tk-version-deltas-")
  dirs.push(dir)
  for (const [rel, content] of Object.entries(files)) {
    const path = join(dir, rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content, "utf8")
  }
  git(dir, "init")
  commit(dir, "初始")
  return dir
}

// 执行 git 命令，避免依赖本机 user.name / user.email
function git(dir: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: "pipe",
  })
}

// 提交当前全部改动
function commit(dir: string, message: string): void {
  git(dir, "add", ".")
  git(dir, "commit", "-m", message)
}

// 运行检查脚本
function run(dir: string, ...args: string[]): { status: number; output: string } {
  try {
    const output = execFileSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" })
    return { status: 0, output }
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string }
    return { status: e.status ?? 1, output: `${e.stdout ?? ""}${e.stderr ?? ""}` }
  }
}

// 运行检查脚本并保留 stderr：用于断言探测失败不向终端泄漏 git fatal
function runCaptured(dir: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" })
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
}

// 带环境变量运行：用于验证版本检查不受 VERIFY_DIFF_BASE 影响
function runEnv(dir: string, env: Record<string, string>, ...args: string[]): { status: number; output: string } {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } })
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` }
}

// 最小技能：两处版本声明一致
function skill(version: string, extra = ""): string {
  return [
    "---",
    "name: fxri-alpha",
    "description: 测试技能：域定义；进入后按分诊取用；无对应条款直接退出；唯一不覆盖：无。",
    "license: MIT",
    "metadata:",
    `  version: "${version}"`,
    "  tier: core",
    "  author: fxri",
    "  source: https://github.com/fxri-net/toolkit",
    "---",
    "",
    "# fxri-alpha",
    "",
    `> 本技能版本 ${version}（测试）`,
    "",
    extra,
  ].join("\n")
}

// 主题三件套：源码常量、模板、站点与文档登记
function theme(version: string): Record<string, string> {
  return {
    "src/docs/theme.ts": `export const THEME_VERSION = "${version}"\n`,
    "templates/docs-theme/custom.css": `/* fxri-docs-theme: ${version} */\n:root {}\n`,
    "docs/.vitepress/theme/custom.css": `/* fxri-docs-theme: ${version} */\n:root {}\n`,
    "docs/cli/docs-theme.md": `主题版本 \`/* fxri-docs-theme: ${version} */\`\n`,
  }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("版本增量检查", () => {
  it("技能版本跨级递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.3", "补充说明。\n"), "utf8")
    commit(dir, "跨级")
    const result = run(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("跨级递增：1.0.0 → 1.0.3")
  })

  it("内容有改动但版本未递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.0", "补充说明。\n"), "utf8")
    commit(dir, "只改内容")
    const result = run(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("内容有改动但版本未递增：1.0.0")
  })

  it("内容未变却递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.1"), "utf8")
    commit(dir, "只改版本")
    const result = run(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("内容未变却递增：1.0.0 → 1.0.1")
  })

  it("两段式批次面同批次重复递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', ...theme("2.7") })
    for (const [file, content] of Object.entries(theme("2.8"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "主题 2.8")
    for (const [file, content] of Object.entries(theme("2.9"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "主题 2.9")
    const result = run(dir, "--range", "HEAD~2..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("批次内跨级：2.7 → 2.9")
  })

  it("包版本跨级递增报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n' })
    writeFileSync(join(dir, "package.json"), '{"version":"2.0.3"}\n', "utf8")
    commit(dir, "包版本跨级")
    const result = run(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("批次内跨级：2.0.0 → 2.0.3")
  })

  it("技能表版本与 frontmatter 不一致报错", () => {
    const dir = fakeRepo({
      "package.json": '{"version":"2.0.0"}\n',
      "skills/fxri-alpha/SKILL.md": skill("1.0.1"),
      "skills/README.md": ["| 技能 | 版本 | 用途 |", "| --- | --- | --- |", "| `fxri-alpha` | 1.0.0 | 示例 |", ""].join("\n"),
    })
    const result = run(dir, "--base", "HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("技能表")
    expect(result.output).toContain("fxri-alpha 版本 1.0.0 ≠ 1.0.1")
  })

  it("工作区改规则正文但未更新锚点时报错", () => {
    const dir = fakeRepo({
      "package.json": '{"version":"2.0.0"}\n',
      "templates/rules/core.md": "> 规则更新时间 2026-01-01 00:00\n\n内容甲\n",
    })
    writeFileSync(join(dir, "templates/rules/core.md"), "> 规则更新时间 2026-01-01 00:00\n\n内容乙\n", "utf8")
    const result = run(dir, "--base", "HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("内容有改动但锚点未更新")
  })

  it("工作区只刷新锚点而正文未变时报错", () => {
    const dir = fakeRepo({
      "package.json": '{"version":"2.0.0"}\n',
      "templates/rules/core.md": "> 规则更新时间 2026-01-01 00:00\n\n内容甲\n",
    })
    writeFileSync(join(dir, "templates/rules/core.md"), "> 规则更新时间 2026-01-02 00:00\n\n内容甲\n", "utf8")
    const result = run(dir, "--base", "HEAD")
    expect(result.status).toBe(1)
    expect(result.output).toContain("内容未变却刷新锚点")
  })

  it("区间内新增规则模块：检查通过且 stderr 无 git fatal", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n' })
    mkdirSync(join(dir, "templates/rules"), { recursive: true })
    writeFileSync(join(dir, "templates/rules/core.md"), "> 规则更新时间 2026-01-01 00:00\n\n内容甲\n", "utf8")
    commit(dir, "新增规则模块")
    const result = runCaptured(dir, "--range", "HEAD~1..HEAD")
    expect(result.status).toBe(0)
    expect(result.stderr).not.toContain("fatal:")
  })

  it("--last-tag 以最近标签为基线：单步递增通过、跳级报错", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    git(dir, "tag", "v2.0.0")
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.1", "补充甲。\n"), "utf8")
    commit(dir, "单步递增")
    expect(run(dir, "--last-tag").status).toBe(0)
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.5", "补充乙。\n"), "utf8")
    commit(dir, "跳级递增")
    const result = run(dir, "--last-tag")
    expect(result.status).toBe(1)
    expect(result.output).toContain("跨级")
  }, 120000)

  it("默认取发布标签：两段式面两次内容变更只升一次版本，且不受 VERIFY_DIFF_BASE 影响", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', ...theme("2.7") })
    git(dir, "tag", "v2.0.0")
    for (const [file, content] of Object.entries(theme("2.8"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "第一次")
    for (const [file, content] of Object.entries(theme("2.8"))) writeFileSync(join(dir, file), `${content}\n`, "utf8")
    commit(dir, "第二次")
    const result = runEnv(dir, { VERIFY_DIFF_BASE: "HEAD~1" })
    expect(result.status).toBe(0)
    expect(result.output).toContain("发布基线 v2.0.0")
  })

  it("发布基线不可用：告警并跳过批次判定，--strict 失败", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', "skills/fxri-alpha/SKILL.md": skill("1.0.0") })
    writeFileSync(join(dir, "skills/fxri-alpha/SKILL.md"), skill("1.0.1", "补充说明。\n"), "utf8")
    commit(dir, "无标签仓库")
    const loose = runCaptured(dir)
    expect(loose.status).toBe(0)
    expect(`${loose.stdout}${loose.stderr}`).toContain("发布基线不可用")
    expect(run(dir, "--strict").status).toBe(1)
  })

  it("陈旧分支按同线最高发布版本拦截", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n', ...theme("2.0") })
    git(dir, "tag", "v2.0.0")
    for (const [file, content] of Object.entries(theme("2.5"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "主线版本")
    git(dir, "tag", "v2.0.5")
    git(dir, "checkout", "-b", "old", "v2.0.0")
    for (const [file, content] of Object.entries(theme("2.1"))) writeFileSync(join(dir, file), content, "utf8")
    commit(dir, "旧分支版本")
    const result = run(dir)
    expect(result.status).toBe(1)
    expect(result.output).toContain("低于同线最高发布版本 2.5")
  })

  it("新增技能无基线时不阻断", () => {
    const dir = fakeRepo({ "package.json": '{"version":"2.0.0"}\n' })
    git(dir, "tag", "v2.0.0")
    mkdirSync(join(dir, "skills", "fxri-new"), { recursive: true })
    writeFileSync(join(dir, "skills/fxri-new/SKILL.md"), skill("0.1.0"), "utf8")
    commit(dir, "新增技能")
    const result = run(dir)
    expect(result.status).toBe(0)
  })
})
