// 任务级提交测试共用夹具：模板仓库复制、任务档与归档造数
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tempDir } from "../helpers"
import { stampVerified } from "../../task/verify-stamp"

// 模板仓库只初始化一次，其余用例复制目录后在独立仓库里执行 Git 操作，避免每例 git init / add / commit
let repoTemplate: string | null = null
function ensureRepoTemplate(): string {
  if (repoTemplate) return repoTemplate
  const dir = tempDir("fxts-tk-commit-template-")
  const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
  git(["init", "-q"])
  git(["config", "user.name", "测试"])
  git(["config", "user.email", "test@example.com"])
  writeFileSync(join(dir, "README.md"), "base\n")
  git(["add", "."])
  git(["commit", "-q", "-m", "初始"])
  repoTemplate = dir
  return dir
}

export function makeRepo(): { dir: string; taskDir: string } {
  const dir = tempDir("fxts-tk-commit-")
  cpSync(ensureRepoTemplate(), dir, { recursive: true })
  const taskDir = join(dir, ".tasks")
  mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
  return { dir, taskDir }
}

export function writeTask(taskDir: string, name: string, files: string[], status = "进行中", plan?: string): void {
  const body = [
    "---",
    "owner: 测试",
    `status: ${status}`,
    "created: 20261201",
    "updated: 20261201",
    "completed: ''",
    "depends_on: []",
    "scope: cli",
    "---",
    "",
    `# ${name}`,
    "",
    ...(plan ? [`> 计划：${plan}`, ""] : []),
    "## 影响范围",
    "",
    `- 文件：${files.join("、")}`,
    "",
  ].join("\n")
  writeFileSync(join(taskDir, "active", "202612", `${name}.md`), body)
}

// 验收戳：以登记文件生成，等价于 task verify 全部通过
export function stamp(dir: string, taskDir: string, key: string, files: string[]): void {
  stampVerified(dir, key, files, taskDir)
}

// 完成态归档块：带负责人 / 状态 / 计划位置与计划哈希，供结束汇报扫描
export function archiveDone(taskDir: string, name: string, current: number, total: number, plan: string, files: string[]): void {
  const active = join(taskDir, "active", "202612", `${name}.md`)
  rmSync(active)
  mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
  const body = [
    `## ${name}`,
    "",
    "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00",
    `> 计划位置：第 ${current} 个（共 ${total} 个）；前置：无；后继：无`,
    `> 计划：${plan}`,
    "",
    `# ${name}`,
    "",
    `- 文件：${files.join("、")}`,
    "",
  ].join("\n")
  const file = join(taskDir, "archive", "202612", "20261201.md")
  const previous = existsSync(file) ? readFileSync(file, "utf8").trimEnd() : "# 20261201 归档"
  writeFileSync(file, `${previous}\n\n---\n\n${body}\n`, "utf8")
}

// 归档：把 active 任务移到 archive 块，模拟真实收尾顺序（归档后提交）
export function archiveTask(taskDir: string, name: string): void {
  const active = join(taskDir, "active", "202612", `${name}.md`)
  const content = readFileSync(active, "utf8")
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim()
  rmSync(active)
  mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
  writeFileSync(
    join(taskDir, "archive", "202612", "20261201.md"),
    `# 20261201 归档\n\n## ${name}\n\n> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00\n\n${body}\n`,
  )
}
