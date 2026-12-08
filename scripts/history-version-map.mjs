// 历史整理版本映射：压缩重写后为区间内每个终态提交生成固定技能版本，避免运行时相对递减
// 只读：沿重写后的提交区间逐提交与父提交比较，内容有变化建议上一提交 +1，无变化保持
// 必须作用于重写后的历史：分组含跨位置并入的提交时，原始提交树不代表重写后的相邻状态
// 内容比对覆盖整个技能目录（SKILL.md 去版本行后比较，references 等按 blob 比较），与版本增量检查器同口径
import { execFileSync } from "node:child_process"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"

const defaultRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)

function option(name) {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

const root = option("--cwd") ?? defaultRoot
const base = option("--base") ?? "origin/main"
const head = option("--head") ?? "HEAD"

function git(gitArgs) {
  try {
    return execFileSync("git", gitArgs, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).replace(/\r\n/g, "\n")
  } catch {
    return null
  }
}

const skillFileCache = new Map()
const skillEntriesCache = new Map()

// 技能目录列表：只取子目录，排除 README、namespaces.json 等文件
function skillNames(commit) {
  const output = git(["ls-tree", "-d", "--name-only", `${commit}:skills`])
  return output ? output.split("\n").map((line) => line.trim()).filter(Boolean) : []
}

function skillFile(commit, name) {
  const key = `${commit}:${name}`
  if (!skillFileCache.has(key)) skillFileCache.set(key, git(["show", `${commit}:skills/${name}/SKILL.md`]))
  return skillFileCache.get(key)
}

// 技能目录下的全部文件及 blob 哈希：用于按整目录比较内容
function skillEntries(commit, name) {
  const key = `${commit}:${name}`
  if (skillEntriesCache.has(key)) return skillEntriesCache.get(key)
  const output = git(["ls-tree", "-r", `${commit}:skills/${name}`])
  const entries = output
    ? output
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [meta, path] = line.split("\t")
          return { path, hash: meta.split(/\s+/)[2] }
        })
    : []
  skillEntriesCache.set(key, entries)
  return entries
}

function versionOf(text) {
  return text ? (/version:\s*"([^"]+)"/.exec(text)?.[1] ?? null) : null
}

// 去掉版本行后比较内容：只有正文或元数据变化才需要递增
function stripVersion(text) {
  return text ? text.replace(/^\s*version:\s*"[^"]*"/m, "").replace(/本技能版本\s*[0-9.]+/g, "") : ""
}

// 技能内容是否变化：SKILL.md 去掉版本行后比较，其余文件按 blob 哈希比较
function skillContentChanged(previous, commit, name) {
  const before = skillEntries(previous, name)
  const after = skillEntries(commit, name)
  if (before.length !== after.length) return true
  const beforeMap = new Map(before.map((entry) => [entry.path, entry.hash]))
  for (const entry of after) {
    if (!beforeMap.has(entry.path)) return true
    if (entry.path === "SKILL.md") {
      if (stripVersion(skillFile(previous, name) ?? "") !== stripVersion(skillFile(commit, name) ?? "")) return true
    } else if (beforeMap.get(entry.path) !== entry.hash) {
      return true
    }
  }
  return false
}

function increment(version) {
  if (!version) return null
  const parts = version.split(".").map(Number)
  if (parts.some((part) => !Number.isFinite(part))) return null
  if (parts.length >= 3) return `${parts[0]}.${parts[1]}.${parts[2] + 1}`
  return `${parts[0]}.${parts[1] + 1}`
}

const commits = (git(["rev-list", "--reverse", `${base}..${head}`]) ?? "").split("\n").filter(Boolean)
if (commits.length === 0) {
  console.error(`区间内没有提交：${base}..${head}`)
  process.exit(2)
}

const result = []
const suggestedChain = new Map()
for (const commit of commits) {
  const parent = git(["rev-parse", `${commit}^`])?.trim()
  if (!parent) continue
  const skills = {}
  for (const name of skillNames(commit)) {
    const before = skillFile(parent, name)
    const current = skillFile(commit, name)
    if (current === null) continue
    const beforeVersion = versionOf(before)
    const currentVersion = versionOf(current)
    // 首提交以父提交版本为种子，后续提交沿用上一提交的建议值；内容变化才 +1
    // 本提交新增的技能没有父版本可比，直接沿用当前版本；内容变化与否按整目录判断
    const exists = before !== null
    const changed = exists && skillContentChanged(parent, commit, name)
    const seed = exists ? (suggestedChain.has(name) ? suggestedChain.get(name) : beforeVersion) : null
    const suggested = (seed ? (changed ? increment(seed) : seed) : null) ?? currentVersion
    suggestedChain.set(name, suggested)
    skills[name] = { current: currentVersion, suggested }
  }
  result.push({ commit, skills })
}

console.log(JSON.stringify(result, null, 2))
