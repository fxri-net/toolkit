// 技能版本递增：只改 SKILL.md 的 frontmatter metadata.version 与正文首部「本技能版本」两处
// 支持多根目录；写回前用目标内容跑一遍 lint（内存校验，不落盘），任一失败即整体中止
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { lintSkills } from "./lint"
import { realPath } from "./source/paths"
import {
  bumpVersion,
  readBodyVersionFromContent,
  readFrontmatterVersionFromContent,
  type BumpType,
} from "./versioning"

export interface BumpOptions {
  // 技能真源根目录（可多个，monorepo 多根）
  skillsDirs: string[]
  names?: string[]
  all?: boolean
  type?: BumpType
  // 直接设定版本，与 type 互斥
  set?: string
  // 两处版本不一致时的取值源头；缺省直接报错，不静默猜测
  from?: "frontmatter" | "body"
  dryRun?: boolean
  // 幂等基线：已相对该基线递增过或内容未变时不再递增；缺省不启用
  base?: string
  // 强制递增：跳过内容与基线判断
  force?: boolean
}

export interface BumpResult {
  name: string
  from: string
  to: string
  file: string
  // 未写入原因：已相对基线递增过 / 内容未变 / 已是目标版本
  skipped?: string
}

const SKILL_ENTRY = "SKILL.md"

// 单个技能条目：名称、所属根与入口文件
interface SkillEntry {
  name: string
  root: string
  file: string
  content: string
}

// 改写 frontmatter 版本行：保持引号与缩进，替换值本身
function writeFrontmatterVersion(content: string, next: string): string | null {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)
  if (!frontmatter) return null
  const block = frontmatter[1] ?? ""
  const line = /^([ \t]+version:[ \t]*")([^"\r\n]*)(")/m
  if (!line.test(block)) return null
  const nextBlock = block.replace(line, (_all, head: string, _old: string, tail: string) => `${head}${next}${tail}`)
  const openLength = /^---\r?\n/.exec(content)?.[0].length ?? 4
  const start = openLength
  const end = start + block.length
  return content.slice(0, start) + nextBlock + content.slice(end)
}

// 改写正文首部版本声明
function writeBodyVersion(content: string, next: string): string {
  return content.replace(/^(> 本技能版本 )([^\s（(]+)/m, (_all, head: string) => `${head}${next}`)
}

// 收集多根下的技能：同名技能会互相覆盖产物，直接拒绝
function collectSkills(dirs: string[]): Map<string, SkillEntry> {
  const out = new Map<string, SkillEntry>()
  for (const dir of dirs) {
    if (!existsSync(dir)) throw new Error(`未找到技能目录：${dir}`)
    const names = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, SKILL_ENTRY)))
      .map((entry) => entry.name)
      .sort()
    if (names.length === 0) throw new Error(`技能目录下没有可递增的技能：${dir}`)
    for (const name of names) {
      const seen = out.get(name)
      if (seen) throw new Error(`技能名重复：${name}（${seen.root} / ${dir}）`)
      const file = join(dir, name, SKILL_ENTRY)
      out.set(name, { name, root: dir, file, content: readTextFile(file) })
    }
  }
  return out
}

// 表格版本同步结果：updated 为已改写技能的版本行，missing 为本表未找到的技能
export interface TableSyncResult {
  file: string
  updated: string[]
  missing: string[]
  skipped?: string
}

// 技能表首列取技能名：`name` 或 [name](path) 两种写法
function rowSkillName(cell: string): string | null {
  const trimmed = cell.trim()
  const link = /^\[([^\]]+)\]\([^)]*\)$/.exec(trimmed)
  if (link) return (link[1] ?? "").trim()
  const code = /^`([^`]+)`$/.exec(trimmed)
  if (code) return (code[1] ?? "").trim()
  return null
}

// 表格单元格拆分：去首尾竖线与空白
function cellsOf(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim())
}

// 分隔行判据：全部单元格形如 --- / :--- / ---:
function isSeparator(line: string): boolean {
  const cells = cellsOf(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell))
}

// 同步技能表版本列：按表头定位技能列与版本列，只改命中技能名的行，保留行尾与单元格间距
export function syncSkillTables(files: string[], skills: Array<{ name: string; version: string }>, options: { dryRun?: boolean } = {}): TableSyncResult[] {
  const versionByName = new Map(skills.map((item) => [item.name, item.version]))
  const results: TableSyncResult[] = []
  for (const file of files) {
    if (!existsSync(file)) {
      results.push({ file, updated: [], missing: [...versionByName.keys()], skipped: "文件不存在" })
      continue
    }
    const raw = readTextFile(file)
    const newline = raw.includes("\r\n") ? "\r\n" : "\n"
    const found = new Set<string>()
    const updated: string[] = []
    let skillCol = -1
    let versionCol = -1
    const lines = raw.split(/\r?\n/).map((line) => {
      if (!line.trim().startsWith("|")) {
        skillCol = -1
        versionCol = -1
        return line
      }
      if (isSeparator(line)) return line
      if (skillCol < 0) {
        // 首行视为表头：必须同时有技能列与版本列，否则整表跳过
        const header = cellsOf(line)
        const skillIndex = header.findIndex((cell) => /技能|^name$|^skill$/i.test(cell))
        const versionIndex = header.findIndex((cell) => /版本|version/i.test(cell))
        skillCol = skillIndex >= 0 && versionIndex >= 0 && versionIndex !== skillIndex ? skillIndex : -1
        versionCol = skillCol >= 0 ? versionIndex : -1
        return line
      }
      const parts = line.split("|")
      const name = rowSkillName(cellsOf(line)[skillCol] ?? "")
      const next = name ? versionByName.get(name) : undefined
      if (!name || !next) return line
      found.add(name)
      const cellIndex = versionCol + 1
      const cell = parts[cellIndex] ?? ""
      const trimmed = cell.trim()
      if (trimmed === "" || trimmed === next) return line
      // 保留单元格前后空白，只替换中间值
      const start = cell.indexOf(trimmed)
      parts[cellIndex] = cell.slice(0, start) + next + cell.slice(start + trimmed.length)
      updated.push(name)
      return parts.join("|")
    })
    const missing = [...versionByName.keys()].filter((name) => !found.has(name))
    if (!options.dryRun && updated.length > 0) writeFileAtomic(file, lines.join(newline))
    results.push({ file, updated, missing })
  }
  return results
}

// git 命令输出：失败返回 null，由调用方按「无法判断」处理
function gitOutput(args: string[], cwd: string): string | null {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  if (result.status !== 0) return null
  return (result.stdout ?? "").replace(/\r\n/g, "\n")
}

// 技能目录所在 git 根：外部目录或非 git 仓库返回 null
function gitRootFor(dir: string): string | null {
  const root = gitOutput(["rev-parse", "--show-toplevel"], dir)?.trim()
  return root ? root : null
}

// 仓库内相对路径统一正斜杠，供 git 路径参数使用
function posixRelative(root: string, file: string): string {
  return relative(root, file).split("\\").join("/")
}

// 技能目录相对基线的改动路径：包含未跟踪文件
function changedSkillPaths(root: string, base: string, dir: string): string[] {
  const diff = gitOutput(["diff", "--name-only", base, "--", dir], root) ?? ""
  const untracked = gitOutput(["ls-files", "--others", "--exclude-standard", "--", dir], root) ?? ""
  return `${diff}\n${untracked}`.split("\n").filter(Boolean)
}

// 递增技能版本：逐项校验、可选预演；任一失败即抛错，不写半截
export function bumpSkillVersions(options: BumpOptions): BumpResult[] {
  // 技能根按真实路径归一：与 lint 的 target.dir 同口径，避免链接别名（macOS /var、Windows 短名）导致覆盖键失配
  const dirs = [...new Set(options.skillsDirs.map((dir) => realPath(dir)))]
  if (dirs.length === 0) throw new Error("未指定技能目录")
  const available = collectSkills(dirs)
  if (!options.all && (!options.names || options.names.length === 0)) throw new Error("请指定技能名，或使用 --all 批量递增")
  if (options.all && options.names && options.names.length > 0) throw new Error("--all 与显式技能名不能同时使用")
  const targets = (options.all ? [...available.keys()] : options.names!).slice().sort()
  const missing = targets.filter((name) => !available.has(name))
  if (missing.length > 0) throw new Error(`未找到技能：${missing.join("、")}`)

  const results: BumpResult[] = []
  // 先全部计算并校验，再统一写盘：避免中途失败留下部分已改文件；非法技能全部收集后一次抛出
  const pending: Array<{ entry: SkillEntry; content: string }> = []
  const problems: string[] = []
  for (const name of targets) {
    const entry = available.get(name)!
    const frontmatter = readFrontmatterVersionFromContent(entry.content)
    const body = readBodyVersionFromContent(entry.content)
    if (!frontmatter) {
      problems.push(`技能 ${name} 的 frontmatter 未声明 metadata.version，无法递增`)
      continue
    }
    if (!body) {
      problems.push(`技能 ${name} 的正文缺少「本技能版本」声明，请先补齐两处版本声明或运行 toolkit skill lint`)
      continue
    }
    if (frontmatter !== body && options.from === undefined) {
      problems.push(
        `技能 ${name} 的两处版本不一致（frontmatter ${frontmatter} / 正文 ${body}）；请先运行 toolkit skill lint，或用 --from frontmatter|body 指定源头`,
      )
      continue
    }
    const source = options.from === "body" ? body : frontmatter
    // 幂等：显式 --set 只跳过同值；递增模式下已相对基线递增过或内容未变时不再 +1
    if (options.set) {
      if (options.set.trim() === source) {
        results.push({ name, from: source, to: source, file: entry.file, skipped: "已是目标版本" })
        continue
      }
    } else if (options.base && !options.force) {
      const repo = gitRootFor(entry.root)
      if (repo) {
        const tracked = gitOutput(["show", `${options.base}:${posixRelative(repo, entry.file)}`], repo)
        if (tracked !== null) {
          const baseVersion = readFrontmatterVersionFromContent(tracked)
          if (baseVersion && frontmatter !== baseVersion) {
            results.push({ name, from: source, to: source, file: entry.file, skipped: "已相对基线递增过" })
            continue
          }
          const changed = changedSkillPaths(repo, options.base, posixRelative(repo, join(entry.root, name)))
          if (changed.length === 0) {
            results.push({ name, from: source, to: source, file: entry.file, skipped: "内容未变" })
            continue
          }
        }
      }
    }
    const to = options.set ? options.set.trim() : bumpVersion(source, options.type ?? "patch")
    if (!to) {
      problems.push(`技能 ${name} 的当前版本不合法：${source}`)
      continue
    }
    const withFrontmatter = writeFrontmatterVersion(entry.content, to)
    if (withFrontmatter === null) {
      problems.push(`技能 ${name} 未能定位 frontmatter 的 version 行`)
      continue
    }
    pending.push({ entry, content: writeBodyVersion(withFrontmatter, to) })
    results.push({ name, from: source, to, file: entry.file })
  }
  if (problems.length > 0) {
    throw new Error(`技能版本递增预检未通过，未写入任何文件：\n${problems.map((item) => `- ${item}`).join("\n")}`)
  }

  // 写回前按待写内容跑 lint：错误即中止，保证落盘结果能通过同一套规范
  const contents = new Map(pending.map((item) => [item.entry.file, item.content]))
  const report = lintSkills({ dirs, skills: targets, contents })
  const errors = report.issues.filter((issue) => issue.level === "error")
  if (errors.length > 0) {
    const details = errors.map((issue) => `- ${issue.file}${issue.line === undefined ? "" : `:${issue.line}`} [${issue.code}] ${issue.message}`)
    throw new Error(`递增后校验未通过，未写入任何文件：\n${details.join("\n")}`)
  }

  if (!options.dryRun) for (const item of pending) writeFileAtomic(item.entry.file, item.content)
  return results
}
