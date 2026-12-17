// 单一事实源引用解析：链接、行内代码与裸文本共用同一套路径判活口径
// 链接严格相对索引所在目录；裸路径按显式相对、项目根与公约目录的顺序兼容既有写法
import { existsSync } from "node:fs"
import { isAbsolute, resolve } from "node:path"

export type SourceRefKind = "link" | "code" | "bare"

export interface SourceRef {
  kind: SourceRefKind
  // 单元格中的原始路径，保留给告警展示
  raw: string
  // 去掉锚点、查询串与 Markdown 尖括号后的路径
  target: string
}

const MARKDOWN_LINK_RE = /\[[^\]\n]*\]\(\s*(<[^>\n]+>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)\n]*\)))?\s*\)/g
const INLINE_CODE_RE = /`([^`\n]+)`/g
const REMOTE_TEXT_RE = /(?:[a-z][a-z0-9+.-]:)?\/\/[^\s`、，；]+|\bmailto:[^\s`、，；]+|\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/gi
const TEMPLATE_TEXT_RE = /[^\s`+、，；]*(?:<[^>\n]+>|\$\{[^}\n]+\}|\{\{[^}\n]+\}\})[^\s`+、，；]*/g
// 只提取明确像文件或相对路径的 token，避免把 v1.0、C-88 等版本号与编号当文件；文件名允许中文等 Unicode 字符
const BARE_PATH_RE = /(?:\.{1,2}\/)?(?:[\p{L}\p{N}_@~.*-]+\/)+(?:[\p{L}\p{N}_@~.*-]+)?|[\p{L}\p{N}_@~.-]+\.[\p{L}][\p{L}\p{N}]{0,11}/gu
const FILE_EXTENSION_RE = /\.[\p{L}][\p{L}\p{N}]{0,11}$/u

function cleanTarget(raw: string): string {
  let target = raw.trim()
  if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1).trim()
  target = target.replace(/\\/g, "/").split("#")[0]?.split("?")[0] ?? ""
  try {
    return decodeURIComponent(target)
  } catch {
    // 孤立百分号不是有效编码，按原路径检查并保留真实死链
    return target
  }
}

// 远端、绝对路径、页内锚点与通配符不属于本项目内可判活的单一事实源
function isSkippedTarget(target: string): boolean {
  if (target === "" || target.startsWith("#") || target.startsWith("//") || target.startsWith("~/")) return true
  // 未填写的模板路径不是本机事实源；已填的普通相对路径仍须判活
  if (/<[^>\n]+>|\$\{[^}\n]+\}|\{\{[^}\n]+\}\}/.test(target)) return true
  if (/^[a-z][a-z0-9+.-]:/i.test(target)) return true
  if (/^[A-Za-z]:[\\/]/.test(target) || isAbsolute(target) || target.includes("*")) return true
  return false
}

function parseMarkdownLinks(cell: string): SourceRef[] {
  const refs: SourceRef[] = []
  for (const matched of cell.matchAll(MARKDOWN_LINK_RE)) {
    const raw = (matched[1] ?? "").trim()
    const target = cleanTarget(raw)
    if (!isSkippedTarget(target)) refs.push({ kind: "link", raw, target })
  }
  return refs
}

export function parseSourceRefs(cell: string): SourceRef[] {
  const refs = parseMarkdownLinks(cell)
  for (const matched of cell.matchAll(INLINE_CODE_RE)) {
    const raw = (matched[1] ?? "").trim()
    if (!raw) continue
    const target = cleanTarget(raw)
    if (!isSkippedTarget(target)) refs.push({ kind: "code", raw, target })
  }

  // 链接与行内代码整体占位，显示文字和代码内容不能再次作为裸路径
  const withoutLinksAndCode = cell
    .replace(MARKDOWN_LINK_RE, (matched) => " ".repeat(matched.length))
    .replace(INLINE_CODE_RE, (matched) => " ".repeat(matched.length))
    .replace(REMOTE_TEXT_RE, (matched) => " ".repeat(matched.length))
    .replace(TEMPLATE_TEXT_RE, (matched) => " ".repeat(matched.length))
  for (const matched of withoutLinksAndCode.matchAll(BARE_PATH_RE)) {
    const raw = matched[0]
    const target = cleanTarget(raw)
    if (!isSkippedTarget(target)) refs.push({ kind: "bare", raw, target })
  }
  return refs
}

function candidatePaths(ref: SourceRef, dir: string, repoRoot: string): string[] {
  const target = ref.target
  if (ref.kind === "link" || target.startsWith("./") || target.startsWith("../")) return [resolve(dir, target)]
  if (target.includes("/")) return [resolve(repoRoot, target), resolve(dir, target)]
  return [resolve(dir, target), resolve(repoRoot, target)]
}

export function resolveSourceRef(ref: SourceRef, dir: string, repoRoot: string): string | null {
  return candidatePaths(ref, dir, repoRoot).find((candidate) => existsSync(candidate)) ?? null
}

// 显式链接即使目标缺失也返回其绝对路径，供归属一致性核对；不做存在性筛选
export function linkedSourcePaths(cell: string, dir: string): string[] {
  return parseMarkdownLinks(cell).map((ref) => resolve(dir, ref.target))
}

// 返回需要告警的缺失来源：同一目标的不同写法只报一次；无扩展名裸路径仅在能解析到现存目录时才纳入
export function findMissingSourceRefs(cell: string, dir: string, repoRoot: string): SourceRef[] {
  const missing: SourceRef[] = []
  const seen = new Set<string>()
  for (const ref of parseSourceRefs(cell)) {
    if (resolveSourceRef(ref, dir, repoRoot)) continue
    const explicitRelative = ref.target.startsWith("./") || ref.target.startsWith("../")
    const looksLikePath = FILE_EXTENSION_RE.test(ref.target) || ref.target.includes("/") || explicitRelative || ref.target.endsWith("/")
    if (ref.kind !== "link" && !looksLikePath) continue
    // 以首选解析位置去重；不同相对基准下的同名文件仍是两个不同来源
    const key = candidatePaths(ref, dir, repoRoot)[0] ?? ref.target
    if (seen.has(key)) continue
    seen.add(key)
    missing.push(ref)
  }
  return missing
}
