// 版本增量检查测试共用夹具：模板仓库、提交与脚本运行封装
import { execFileSync, spawnSync } from "node:child_process"
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { tempDir } from "../helpers"

const script = join(process.cwd(), "scripts", "check-version-deltas.mjs")
const dirs: string[] = []

// 复用已初始化并配置好身份的模板仓库，避免每个用例各起 git init / config 子进程
let gitTemplate: string | null = null
export function ensureGitTemplate(): string {
  if (gitTemplate) return gitTemplate
  const dir = tempDir("fxts-tk-version-deltas-template-")
  git(dir, "init")
  gitTemplate = dir
  return dir
}

// 造一个假仓库并写入文件
export function fakeRepo(files: Record<string, string>): string {
  const dir = tempDir("fxts-tk-version-deltas-")
  dirs.push(dir)
  cpSync(ensureGitTemplate(), dir, { recursive: true })
  for (const [rel, content] of Object.entries(files)) {
    const path = join(dir, rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content, "utf8")
  }
  commit(dir, "初始")
  return dir
}

// 执行 git 命令，避免依赖本机 user.name / user.email
export function git(dir: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: "pipe",
  })
}

// 提交当前全部改动
export function commit(dir: string, message: string): void {
  git(dir, "add", ".")
  git(dir, "commit", "-m", message)
}

// 运行检查脚本
export function run(dir: string, ...args: string[]): { status: number; output: string } {
  try {
    const output = execFileSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8", stdio: "pipe" })
    return { status: 0, output }
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string }
    return { status: e.status ?? 1, output: `${e.stdout ?? ""}${e.stderr ?? ""}` }
  }
}

// 运行检查脚本并保留 stderr：用于断言探测失败不向终端泄漏 git fatal
export function runCaptured(dir: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" })
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
}

// 带环境变量运行：用于验证版本检查不受 VERIFY_DIFF_BASE 影响
export function runEnv(dir: string, env: Record<string, string>, ...args: string[]): { status: number; output: string } {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } })
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` }
}

// 最小技能：两处版本声明一致
export function skill(version: string, extra = ""): string {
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
export function theme(version: string): Record<string, string> {
  return {
    "src/docs/theme.ts": `export const THEME_VERSION = "${version}"\n`,
    "templates/docs-theme/custom.css": `/* fxri-docs-theme: ${version} */\n:root {}\n`,
    "docs/.vitepress/theme/custom.css": `/* fxri-docs-theme: ${version} */\n:root {}\n`,
    "docs/cli/docs-theme.md": `主题版本 \`/* fxri-docs-theme: ${version} */\`\n`,
  }
}

// 清理本文件创建的临时仓库目录
export function cleanupVersionDeltaDirs(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}
