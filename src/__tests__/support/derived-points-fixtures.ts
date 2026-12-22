// 派生点自检测试共用夹具：假生成器现场、运行封装与临时 git 仓库
import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { GENERATORS } from "../../../scripts/derived-points.mjs"
import { tempDir } from "../helpers"
import { commitWorktree, initGitDir, tagAt } from "./git-fixtures"

// 被测脚本以 process.cwd() 为仓库根；假现场用临时目录里的小生成器替代真生成器
const script = join(process.cwd(), "scripts", "check-derived.mjs")
const fixtures: string[] = []

type Mode = "ok" | "drift" | "writable"

// 假生成器三种现场：一致（ok）、检查必失败（drift）、写模式落盘后一致（writable）
export function createFixture(mode: Mode): { root: string; targets: string[] } {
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

export function run(root: string, args: string[] = []) {
  return spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" })
}

export function cleanupDerivedFixtures(): void {
  for (const dir of fixtures.splice(0)) rmSync(dir, { recursive: true, force: true })
}

// 初始化临时 git 仓库并提交当前内容，返回基线提交
export function initRepoWithBase(root: string): string {
  initGitDir(root)
  return commitWorktree(root, "base")
}

// 提交当前全部改动并返回提交哈希
export function commitAll(root: string, message: string): string {
  return commitWorktree(root, message)
}

// 创建带固定日期的稳定发布标签，保证最近可达标签按创建时间可区分
export function tagStable(root: string, tag: string, date: string): void {
  tagAt(root, tag, date)
}

// 带一个已发布稳定标签的仓库：便于验证发布基线口径
export function releaseFixture(): { root: string; base: string } {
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
