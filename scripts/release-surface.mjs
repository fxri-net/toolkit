// 发布面单源：按 package.json 的 files 清单、dist 源码与公开文档站推导发布物边界；
// 变更集只登记发布面变化，开发侧脚本、CI、任务区与仓库规则不进入变更集；主日志「本仓变化」段由发布说明综合阶段另写。
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const packageJson = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
const packageFiles = Array.isArray(packageJson.files) ? packageJson.files : []

// 发布包清单中的用户可感知内容：dist 由 src 构建、公开文档站 docs 另列；法务与版本日志不单独要求变更集
const EXTRA_SURFACE_PREFIXES = ["src/", "docs/"]
const NON_CAPABILITY_PACKAGE_FILES = new Set([
  "CHANGELOG.md",
  "LICENSE",
  "TRADEMARK.md",
  "NOTICE",
  "THIRD-PARTY-NOTICES.md",
])

// 辅助面：任务档、变更集、变更日志镜像、测试与锁文件，既非发布面也非开发能力
const NEUTRAL_FILES = new Set(["CHANGELOG.md", "docs/changelog.md", "package.json", "pnpm-lock.yaml"])
const NEUTRAL_PREFIXES = [".toolkit/task/", ".tasks/", ".changeset/", "docs/changelog/"]
const CHANGESET_RE = /^\.changeset\/.+\.md$/

function normalize(path) {
  return String(path).replace(/\\/g, "/")
}

function packageEntriesToRules(entries) {
  const rules = []
  for (const raw of entries) {
    const entry = String(raw).replace(/\\/g, "/").replace(/\/+$/, "")
    if (!entry || NON_CAPABILITY_PACKAGE_FILES.has(entry)) continue
    if (/\.[^/]+$/.test(entry)) rules.push({ file: entry })
    else rules.push({ prefix: `${entry}/` })
  }
  return rules
}

const rules = [
  ...packageEntriesToRules(packageFiles),
  ...EXTRA_SURFACE_PREFIXES.map((prefix) => ({ prefix })),
]

/**
 * 判断路径是否属于随发布物交付的发布面。
 * @param {string} path 仓库根相对路径
 * @return {boolean} true 表示发布面路径
 */
export function isReleaseSurfacePath(path) {
  const normalized = normalize(path)
  if (normalized.includes("__tests__/")) return false
  if (normalized === "docs/changelog.md" || normalized.startsWith("docs/changelog/")) return false
  return rules.some((rule) => (rule.file ? normalized === rule.file : normalized.startsWith(rule.prefix)))
}

function isNeutralChange(path) {
  const normalized = normalize(path)
  if (normalized.includes("__tests__/")) return true
  if (NEUTRAL_FILES.has(normalized)) return true
  return NEUTRAL_PREFIXES.some((prefix) => normalized.startsWith(prefix))
}

export function isChangesetFile(path) {
  return CHANGESET_RE.test(normalize(path))
}

/**
 * 包清单版本惰性口径：剔除 version 字段后再比较；解析失败按原文，不把坏 JSON 当惰性。
 * @param {string} content package.json 内容
 * @return {string} 去掉版本号后的内容
 */
export function normalizePackageVersionNeutral(content) {
  try {
    const parsed = JSON.parse(content)
    delete parsed.version
    return JSON.stringify(parsed)
  } catch {
    return content
  }
}

/**
 * 判断 package.json 是否仅版本号变化：依赖 / 脚本 / 导出等字段变化不算惰性。
 * @param {string|null} before 变更前内容
 * @param {string|null} after 变更后内容
 * @return {boolean} true 表示仅版本号变化
 */
export function isVersionOnlyPackageChange(before, after) {
  if (before === null || before === undefined || after === null || after === undefined) return false
  return normalizePackageVersionNeutral(before) === normalizePackageVersionNeutral(after)
}

/**
 * 是否有发布面改动：变更集只随发布面变化登记。
 * @param {string[]} changed 改动文件（仓库根相对）
 * @return {boolean} true 表示至少一项发布面改动
 */
export function hasReleaseSurfaceChange(changed) {
  return changed.some(isReleaseSurfacePath)
}

/**
 * 反向门：存在变更集改动但没有任何发布面改动时，判定为不应建变更集。
 * @param {string[]} changed 改动文件（仓库根相对）
 * @param {string[]} [deleted] 已删除文件（仓库根相对）；删除的变更集不算新增变更集
 * @return {boolean} true 表示变更集不应存在
 */
export function unneededChangeNote(changed, deleted = []) {
  const removed = new Set(deleted.map(normalize))
  if (!changed.some((path) => isChangesetFile(path) && !removed.has(normalize(path)))) return false
  return !hasReleaseSurfaceChange(changed)
}

/**
 * 列出混合任务中的开发侧改动：既非发布面也非任务区 / 测试 / 日志等辅助面。
 * @param {string[]} changed 改动文件（仓库根相对）
 * @return {string[]} 开发侧文件清单
 */
export function devOnlyChanges(changed) {
  return changed.filter((path) => !isReleaseSurfacePath(path) && !isNeutralChange(path))
}
