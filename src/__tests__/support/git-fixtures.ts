// 临时 git 仓库夹具：模板仓库只初始化一次，用例复制 .git 后用单次 fast-import 造提交，
// 避免每个用例多次启动 git init / config / add / commit 子进程
import { execFileSync, spawnSync } from "node:child_process"
import { cpSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { tempDir } from "../helpers"

// 用例提交：files 为相对路径到内容（null 表示删除），date 为提交时间（ISO 字符串）
export interface FixtureCommit {
  files: Record<string, string | null>
  message: string
  date?: string
}

let repoTemplate: string | null = null

// 模板仓库只初始化一次：身份与换行转换写入 .git/config，复制后即可复用
export function gitTemplate(): string {
  if (repoTemplate) return repoTemplate
  const dir = tempDir("fxts-tk-git-template-")
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: "pipe" })
  git("init", "-q", "-b", "main")
  git("config", "user.name", "t")
  git("config", "user.email", "t@t")
  git("config", "core.autocrlf", "false")
  repoTemplate = dir
  return dir
}

// ISO 时间 → fast-import 身份时间：秒级 epoch + 原时区偏移
function importTime(date: string | undefined): string {
  if (!date) return "1767225600 +0000"
  const ms = Date.parse(date)
  if (Number.isNaN(ms)) throw new Error(`无效的提交时间：${date}`)
  const matched = /([+-])(\d{2}):(\d{2})$/.exec(date)
  const offset = matched ? `${matched[1]}${matched[2]}${matched[3]}` : "+0000"
  return `${Math.floor(ms / 1000)} ${offset}`
}

// 用单次 git fast-import 造出完整提交历史；sync 为真时同步索引与工作区，供 status / 暂存测试使用
export function repoFromCommits(commits: FixtureCommit[], options: { prefix?: string; sync?: boolean } = {}): string {
  const dir = tempDir(options.prefix ?? "fxts-tk-repo-")
  cpSync(join(gitTemplate(), ".git"), join(dir, ".git"), { recursive: true })
  const lines: string[] = []
  let nextMark = 1
  let previousCommit = ""
  for (const commit of commits) {
    const changes: string[] = []
    for (const [path, content] of Object.entries(commit.files)) {
      if (content === null) {
        if (!previousCommit) throw new Error("首个提交不能删除文件")
        changes.push(`D ${path}`)
        continue
      }
      const blob = Buffer.from(content, "utf8")
      const blobMark = nextMark++
      lines.push("blob", `mark :${blobMark}`, `data ${blob.length}`, content)
      changes.push(`M 100644 :${blobMark} ${path}`)
    }
    const commitMark = nextMark++
    const time = importTime(commit.date)
    const message = Buffer.from(commit.message, "utf8")
    lines.push(
      "commit refs/heads/main",
      `mark :${commitMark}`,
      `author t <t@t> ${time}`,
      `committer t <t@t> ${time}`,
      `data ${message.length}`,
      commit.message,
    )
    if (previousCommit) lines.push(`from ${previousCommit}`)
    lines.push(...changes, "")
    previousCommit = `:${commitMark}`
  }
  const result = spawnSync("git", ["fast-import", "--quiet"], {
    cwd: dir,
    input: lines.join("\n"),
    encoding: "utf8",
  })
  if (result.status !== 0) throw new Error(`git fast-import 失败：${result.stderr ?? ""}`)
  if (options.sync !== false) {
    execFileSync("git", ["reset", "--hard", "--quiet", "HEAD"], { cwd: dir, encoding: "utf8", stdio: "pipe" })
  }
  return dir
}

// 拷贝模板 .git 到已有目录（用于先写工作区文件再提交的现场）
export function initGitDir(dir: string): void {
  cpSync(join(gitTemplate(), ".git"), join(dir, ".git"), { recursive: true })
}

// 读取当前分支 HEAD 提交哈希，避免额外起 rev-parse 子进程
export function headCommit(dir: string): string {
  return readFileSync(join(dir, ".git", "refs", "heads", "main"), "utf8").trim()
}

// 在既有仓库提交当前工作区改动，返回新提交哈希；身份与换行配置来自模板
export function commitWorktree(dir: string, message: string): string {
  const git = (...args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" })
  git("add", "-A")
  const result = git("commit", "-q", "-m", message)
  if (result.status !== 0) throw new Error(`git commit 失败：${result.stderr ?? ""}`)
  return headCommit(dir)
}

// 在既有仓库创建带固定日期的稳定标签（附注标签保证 creatordate 可控）
export function tagAt(dir: string, tag: string, date: string): void {
  const result = spawnSync("git", ["tag", "-a", tag, "-m", tag], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, GIT_COMMITTER_DATE: date },
  })
  if (result.status !== 0) throw new Error(`git tag 失败：${result.stderr ?? ""}`)
}
