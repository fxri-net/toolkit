// 运行时产物命名契约：目录按生命周期分层，实体文件统一日期前缀；
// 新增产物必须先在本模块登记 kind，并通过构造器生成路径，调用方不得自拼 .toolkit/cache|backup。
import { createHash, randomBytes } from "node:crypto"
import { join } from "node:path"
import { compactDate } from "./date"

// 生命周期：cache 可随时删除；backup 可恢复；history 为执行期过程档案；state 为不参与清理的账本
export type ArtifactLifecycle = "cache" | "backup" | "history" | "state"

// 落点作用域：project 落项目根，user 落用户主目录
export type ArtifactScope = "project" | "user"

// 命名形态：entity 日期前缀实体；singleton 固定名单例；content-key 以内容哈希为键
export type ArtifactShape = "entity" | "singleton" | "content-key"

export interface ArtifactKindSpec {
  // 生命周期，决定 clean 类别
  lifecycle: ArtifactLifecycle
  // 作用域
  scope: ArtifactScope
  // 相对 `.toolkit` 的目录
  dir: string
  // 命名形态
  shape: ArtifactShape
  // 实体默认扩展名
  ext?: string
  // 实体是否带 HHmmss（过程档案需要，缓存按天足够）
  withTime?: boolean
  // 单例固定文件名
  singleton?: string
}

// 发布说明载体默认路径：配置键默认值复用，避免在 config-keys 直拼缓存路径
export const RELEASE_NOTES_DEFAULT = ".toolkit/cache/release/release-notes.md"

// kind 闭集：新增产物必须先登记，并同步文档与测试
const KIND_SPECS = {
  plan: { lifecycle: "cache", scope: "project", dir: "cache/plan", shape: "entity", ext: "md" },
  "plan-shown": { lifecycle: "cache", scope: "project", dir: "cache/plan", shape: "entity", ext: "shown" },
  "plan-note": { lifecycle: "cache", scope: "project", dir: "cache/plan", shape: "entity", ext: "note" },
  report: { lifecycle: "cache", scope: "project", dir: "cache/report", shape: "entity", ext: "json" },
  verify: { lifecycle: "cache", scope: "project", dir: "cache/verify", shape: "entity", ext: "json" },
  "version-intent": { lifecycle: "cache", scope: "project", dir: "cache/release", shape: "singleton", singleton: "version-intent.json" },
  "release-notes": { lifecycle: "cache", scope: "project", dir: "cache/release", shape: "singleton", singleton: "release-notes.md" },
  history: { lifecycle: "history", scope: "project", dir: "backup/history", shape: "entity", ext: "md", withTime: true },
  migration: { lifecycle: "backup", scope: "project", dir: "backup/migration", shape: "entity", withTime: true },
  "rule-target": { lifecycle: "backup", scope: "user", dir: "backup/rules", shape: "entity", withTime: true },
  "full-run-reason": { lifecycle: "cache", scope: "project", dir: "cache/verify", shape: "singleton", singleton: "full-run-reason.md" },
  "full-run-attempts": { lifecycle: "cache", scope: "project", dir: "cache/verify", shape: "singleton", singleton: "full-run-attempts.json" },
  "skill-source": { lifecycle: "cache", scope: "user", dir: "cache/skill-sources", shape: "content-key" },
  "update-check": { lifecycle: "cache", scope: "user", dir: "cache", shape: "singleton", singleton: "update-check.json" },
  "version-notice": { lifecycle: "cache", scope: "user", dir: "cache", shape: "singleton", singleton: "version-notice.json" },
  deprecations: { lifecycle: "cache", scope: "user", dir: "cache", shape: "singleton", singleton: "deprecations.json" },
  "rules-selection": { lifecycle: "cache", scope: "user", dir: "cache", shape: "singleton", singleton: "rules-selection.json" },
  "setup-selection": { lifecycle: "cache", scope: "user", dir: "cache", shape: "singleton", singleton: "setup-selection.json" },
} as const satisfies Record<string, ArtifactKindSpec>

// 对外登记表：统一按完整规格类型暴露，避免可选字段在字面量联合上不可见
export const ARTIFACT_KINDS: Record<keyof typeof KIND_SPECS, ArtifactKindSpec> = KIND_SPECS

export type ArtifactKind = keyof typeof KIND_SPECS

// 实体命名：`<YYYYMMDD>[-<HHmmss>]-<12hex>.<ext>`
const ENTITY_NAME_RE = /^\d{8}(-\d{6})?-[0-9a-f]{12}\.[a-z0-9]+$/


const pad2 = (value: number): string => String(value).padStart(2, "0")

// 本地时间 HHmmss
export function compactTime(at = new Date()): string {
  return `${pad2(at.getHours())}${pad2(at.getMinutes())}${pad2(at.getSeconds())}`
}

// 内容哈希前 12 位：实体令牌统一取对象内容的 sha256
export function hash12(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12)
}

// 项目 `.toolkit` 根、缓存根与备份根：供清理扫描等少数需要遍历整层的入口使用
export function toolkitRoot(root: string): string {
  return join(root, ".toolkit")
}

export function cacheRoot(root: string): string {
  return join(root, ".toolkit", "cache")
}

export function backupRoot(root: string): string {
  return join(root, ".toolkit", "backup")
}

// 旧版备份根：backup/<时间戳>/manifest.json；只读兼容，不再写入
export function legacyBackupRoot(root: string): string {
  return join(root, ".toolkit", "backup")
}

// 产物根目录：项目面取项目根，用户面取用户主目录；拼接 `.toolkit/<kind.dir>`
export function artifactDir(root: string, kind: ArtifactKind): string {
  return join(root, ".toolkit", ARTIFACT_KINDS[kind].dir)
}

// 实体文件名：缓存按天、过程档案精确到秒
export function entityName(kind: ArtifactKind, token: string, at = new Date()): string {
  const spec = ARTIFACT_KINDS[kind]
  if (spec.shape !== "entity" || !spec.ext) throw new Error(`kind ${kind} 不是实体产物`)
  if (!/^[0-9a-f]{12}$/.test(token)) throw new Error(`实体令牌须为 12 位小写十六进制：${token}`)
  const date = compactDate(at)
  const name = spec.withTime ? `${date}-${compactTime(at)}-${token}.${spec.ext}` : `${date}-${token}.${spec.ext}`
  if (!ENTITY_NAME_RE.test(name)) throw new Error(`实体文件名不合契约：${name}`)
  return name
}

// 实体路径：目录 + 实体文件名
export function entityPath(root: string, kind: ArtifactKind, token: string, at = new Date()): string {
  return join(artifactDir(root, kind), entityName(kind, token, at))
}

// 实体目录路径：如迁移备份 `<YYYYMMDD>-<HHmmss>-<12hex>/`
export function entityDirPath(root: string, kind: ArtifactKind, token: string, at = new Date()): string {
  const spec = ARTIFACT_KINDS[kind]
  if (spec.shape !== "entity" || spec.ext) throw new Error(`kind ${kind} 不是实体目录产物`)
  if (!/^[0-9a-f]{12}$/.test(token)) throw new Error(`实体令牌须为 12 位小写十六进制：${token}`)
  return join(artifactDir(root, kind), `${compactDate(at)}-${compactTime(at)}-${token}`)
}

// 以既有缓存键（`<YYYYMMDD>-<12hex>`）命名的实体文件名
export function entityNameFromKey(key: string, ext: string): string {
  if (!/^\d{8}-[0-9a-f]{12}$/.test(key)) throw new Error(`缓存键须为 YYYYMMDD-12hex：${key}`)
  const name = `${key}.${ext}`
  if (!ENTITY_NAME_RE.test(name)) throw new Error(`实体文件名不合契约：${name}`)
  return name
}

// 单例路径：固定文件名，如 latest / update-check.json
export function singletonPath(root: string, kind: ArtifactKind): string {
  const spec = ARTIFACT_KINDS[kind]
  if (spec.shape !== "singleton" || !spec.singleton) throw new Error(`kind ${kind} 不是单例产物`)
  return join(artifactDir(root, kind), spec.singleton)
}

// 内容键目录：以内容哈希为键的缓存，如 skill-sources/<12hex>
export function contentKeyDir(root: string, kind: ArtifactKind, token: string): string {
  const spec = ARTIFACT_KINDS[kind]
  if (spec.shape !== "content-key") throw new Error(`kind ${kind} 不是内容键产物`)
  if (!/^[0-9a-f]{12,16}$/.test(token)) throw new Error(`内容键须为 12–16 位小写十六进制：${token}`)
  return join(artifactDir(root, kind), token)
}

// 临时文件：`.tmp-<kind>-<随机 12 位>`，由 sweep / clean 回收
export function tempPath(dir: string, kind: ArtifactKind): string {
  return join(dir, `.tmp-${kind}-${randomBytes(6).toString("hex")}`)
}

// 是否为合契约的实体文件名
export function isEntityName(name: string): boolean {
  return ENTITY_NAME_RE.test(name)
}

// 是否为旧版历史过程档条目（含目录形态），供清理有限兼容识别
export function isLegacyHistoryEntry(name: string): boolean {
  return name.startsWith("history-redo-")
}

// 记录类 JSON 的统一元数据头
export interface ArtifactMeta {
  schemaVersion: "1.0"
  kind: ArtifactKind
  createdAt: string
  source: string
}

// 记录类 JSON 元数据：kind 取登记值，source 写触发命令
export function artifactMeta(kind: ArtifactKind, source: string, createdAt = new Date()): ArtifactMeta {
  return { schemaVersion: "1.0", kind, createdAt: createdAt.toISOString(), source }
}

// 过程档案 Markdown 首行元数据：类型 / 创建时间 / 来源 / 清理方式
export function artifactMdHeader(kind: ArtifactKind, source: string, createdAt = new Date()): string {
  const spec = ARTIFACT_KINDS[kind]
  const time = `${compactDate(createdAt).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")} ${compactTime(createdAt).replace(/(\d{2})(\d{2})(\d{2})/, "$1:$2:$3")}`
  return `> 类型：${kind}　创建：${time}　来源：${source}　清理：${spec.lifecycle}`
}

// 已登记 kind 清单：供文档同步测试与清理分类使用
export function artifactKinds(): ArtifactKind[] {
  return Object.keys(ARTIFACT_KINDS) as ArtifactKind[]
}
