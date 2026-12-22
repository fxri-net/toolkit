// 配置文件读取：三层加载——全局层 ~/.toolkitrc.json（个人跨项目偏好）、项目层自 process.cwd() 向上查找最近的
// .toolkitrc.json（团队共享）、本地层自 process.cwd() 向上查找最近的 .toolkitrc.local.json（个人按项目、默认不入库）。
// 合并统一为深合并：对象逐层合并，数组与标量整体替换，null / undefined 视为未写。
// 覆盖链：CLI --flag > 环境变量 > 本地层 > 项目层 > 全局层 > 默认值。各能力域按需取自己的配置段。
// 结构示例：
// {
//   "task":         { "dir": ".toolkit/task", "checkWarnings": true },
//   "redact":       { "enabled": true, "disable": [], "rules": [] },
//   "updateCheck":  { "enabled": true },
//   "skill":        { "autoLink": true, "autoLinkReplaceForeign": true }
// }
import { existsSync } from "node:fs"
import { join, dirname, resolve } from "node:path"
import { homedir } from "node:os"
import { readTextFile } from "./read-text"
import { formatJsonText } from "./json-format"
import { normalizePathForCompare, canonicalPath } from "./git-ignore"
import { writeFileAtomic } from "./write-atomic"
import { ENV_CHECK_WARN, ENV_NO_UPDATE_CHECK, ENV_REDACT } from "./env"
import { DEFAULT_TASK_DIR } from "./task/defaults"

// 项目配置文件名：团队共享，随 git 分发
export const CONFIG_PROJECT_FILE = ".toolkitrc.json"
// 本地配置文件名：个人私有，默认被 git 忽略（导出供 config status 提示 home 下的同名文件不参与查找）
export const CONFIG_LOCAL_FILE = ".toolkitrc.local.json"

// 旧段名 / 旧键路径 → 新路径：读取时自动迁移，init 与 upgrade 重写文件；前缀统一为单数能力域
// 同一目标按「较新的旧名在前」排序：先迁入新值，更旧的旧名与之内容不同时按冲突交人工、--prune-legacy 保留新值
export const CONFIG_LEGACY_SECTIONS: Readonly<Record<string, string>> = {
  tasks: "task",
  skillInstall: "skill.install",
  skillsInstall: "skill.install",
  skillDelivery: "skill.delivery",
  skillsDelivery: "skill.delivery",
  projectSkill: "skill.install.project",
  projectSkills: "skill.install.project",
  skills: "skill",
}

// 旧键路径 → 新键路径：键级迁移与段级迁移共用同一套路径读写
export const CONFIG_LEGACY_KEYS: Readonly<Record<string, string>> = {
  "skills.autoLink": "skill.autoLink",
  "skills.autoLinkReplaceForeign": "skill.autoLinkReplaceForeign",
  "check.warnings": "task.checkWarnings",
  "check.includeCheckbox": "task.includeCheckbox",
  "check.pendingMarkers": "task.pendingMarkers",
  "docs.nav.dir": "docs.dir",
  "docs.nav.maxPageChars": "docs.pages.maxChars",
  "docs.nav.pageSizeExclude": "docs.pages.exclude",
  "docs.dist.dir": "docs.dist.outDir",
  "usage.skills.exclude": "usage.skill.exclude",
  "usage.skills.include": "usage.skill.include",
  "usage.skills.mode": "usage.skill.mode",
}

// 读取兼容的键级旧键：业务读取实现会兼容旧键，config status 须与行为一致地显示“读取兼容生效”
export const CONFIG_READ_COMPAT_KEYS: ReadonlySet<string> = new Set([
  "usage.skills.exclude",
  "usage.skills.include",
  "usage.skills.mode",
])

// 旧段名命中记录：结构化返回给 config status，加载期不逐命令告警

// 展示键清单（钉死四项）与其期望类型：类型非法的键按未写处理；该清单 ⊇ 环境变量覆盖组目标键（不变式）
const DISPLAY_KEY_TYPES: ReadonlyArray<{ key: string; type: "string" | "boolean" }> = [
  { key: "task.dir", type: "string" },
  { key: "redact.enabled", type: "boolean" },
  { key: "updateCheck.enabled", type: "boolean" },
  { key: "task.checkWarnings", type: "boolean" },
]

// 配置降级告警去重集合：同一进程内同一个「文件 + 键」只提示一次（getConfigSection 有多个落点调用，不去重会刷屏）
const warnedConfigFallbacks = new Set<string>()

// 三层名称：全局层 / 项目层 / 本地层
export type ConfigLayerName = "全局层" | "项目层" | "本地层"

// 降级记录：file 为来源文件绝对路径（空串表无来源文件，即整文件级降级），key 为配置键路径（空串表整文件级）
export interface ConfigFallback {
  file: string
  key: string
  detail: string
}

// 旧段名 / 旧键路径命中记录：只作诊断展示（config status），加载期不再打印，避免每条命令重复提示
// applied 为 true 表加载期已按新路径生效（旧段名自动迁移或读取兼容旧键）；false 表不生效、须迁移（旧键路径直接报错）
export interface ConfigLegacySection {
  layer: ConfigLayerName
  file: string
  from: string
  to: string
  duplicated: boolean
  applied: boolean
}

// 单层加载结果：file 为命中的配置文件绝对路径（未命中为 null），hit 表文件存在且解析成功，sections 为该层写出的段名
export interface ConfigLayerRecord {
  layer: ConfigLayerName
  file: string | null
  hit: boolean
  sections: string[]
  config: Record<string, unknown> | null
  legacy: ConfigLegacySection[]
}

// 三层加载结果：merged 为最终合并结果（供各能力域取段），fallbacks 为结构化降级记录（供 CLI 打印与 config status 取数）
export interface ConfigLayers {
  global: ConfigLayerRecord
  project: ConfigLayerRecord
  local: ConfigLayerRecord
  merged: Record<string, unknown> | null
  fallbacks: ConfigFallback[]
  legacy: ConfigLegacySection[]
}

// config status 展示键清单：从类型表派生，保证两者不会漂移
export const CONFIG_DISPLAY_KEYS: readonly string[] = DISPLAY_KEY_TYPES.map((item) => item.key)

// 环境变量覆盖组：环境变量名 → 目标配置键；优先级高于三层文件，作 config status 与文档的共同真源
export const CONFIG_ENV_OVERRIDES: ReadonlyArray<{ env: string; key: string }> = [
  { env: ENV_REDACT, key: "redact.enabled" },
  { env: ENV_NO_UPDATE_CHECK, key: "updateCheck.enabled" },
  { env: ENV_CHECK_WARN, key: "task.checkWarnings" },
]

// 能力旁路组：非配置键覆盖（CI 下跳过 skill.autoLink 自愈），须与覆盖组分开呈现，避免被当作配置覆盖排查
export const CONFIG_ENV_BYPASS: ReadonlyArray<{ env: string; key: string }> = [{ env: "CI", key: "skill.autoLink" }]

// 缓存：undefined=尚未加载；命中后为三层加载结果，无参 loadToolkitConfig 与 getConfigSection 共用
let cached: ConfigLayers | undefined

// 全局配置目录注入点（仅测试用）：生产保持 os.homedir()，测试指向临时目录避免读到真实用户配置
let homeOverride: string | undefined

// 取带缓存的三层加载结果：首次加载后打印降级告警；查找起点恒为 process.cwd()
function cachedLayers(): ConfigLayers {
  if (!cached) {
    cached = computeLayers(resolve(process.cwd()))
    printFallbacks(cached.fallbacks)
  }
  return cached
}

// 现算三层加载结果：按 startDir 逐层定位与读取、校验段级与展示键类型、按分层粒度合并，全程不写缓存
function computeLayers(startDir: string): ConfigLayers {
  const fallbacks: ConfigFallback[] = []
  const globalRecord = readLayer("全局层", join(getHomeDir(), ".toolkitrc.json"), fallbacks)
  // 项目层自 startDir 向上查找最近的 .toolkitrc.json，止于 home：home 下的仓库仍能命中其父级项目配置，
  // 但全局层 ~/.toolkitrc.json 不会被误当项目层读取（否则同一文件被两层重复读取，测试与真实用户配置互相污染）
  const projectRecord = readLayer("项目层", findUpward(CONFIG_PROJECT_FILE, startDir, { stopAtHome: true }), fallbacks)
  const localRecord = readLayer("本地层", findUpward(CONFIG_LOCAL_FILE, startDir, { stopAtHome: true }), fallbacks)
  const base = deepMergeConfig(globalRecord.config, projectRecord.config)
  const merged = deepMergeConfig(base, localRecord.config)
  return {
    global: globalRecord,
    project: projectRecord,
    local: localRecord,
    merged,
    fallbacks,
    legacy: [...globalRecord.legacy, ...projectRecord.legacy, ...localRecord.legacy],
  }
}

// 值类型描述：null 与数组单列，其余用 typeof（告警文案用，避免落成无信息的 object）
function describeType(value: unknown): string {
  if (value === null) return "null"
  if (Array.isArray(value)) return "数组"
  return typeof value
}

// 向上逐级查找最近的指定文件名：返回绝对路径，未找到返回 null
// stopAtHome 为真时遇 home 目录即截断（本意是挡 ~/.toolkitrc.local.json 被当本地层命中）；
// home 不在父链上时该边界不触发，退化为查到盘根为止
// home 与目录链两侧均取磁盘真实形态再比对：Windows 下 home 可能是 8.3 短名而目录链是长名，不归一会在 home 之下漏截断
// 仅比较用归一，返回的候选路径仍保持原始书写形态，不影响后续读取与展示
function findUpward(fileName: string, startDir: string, options: { stopAtHome: boolean }): string | null {
  // 同时止于注入 home 与真实 home：测试把 home 注入到临时目录时，用例目录仍可能落在真实 home 之下
  // （如系统临时目录在 ~/AppData/Local/Temp），只比较注入 home 会继续向上命中真实 ~/.toolkitrc.json
  const homes = options.stopAtHome
    ? new Set([
        normalizePathForCompare(canonicalPath(getHomeDir())),
        normalizePathForCompare(canonicalPath(homedir())),
      ])
    : null
  let dir = resolve(startDir)
  for (;;) {
    if (homes?.has(normalizePathForCompare(canonicalPath(dir)))) return null
    const candidate = join(dir, fileName)
    if (existsSync(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

// 取某个能力域的配置段（对象）：不存在返回 undefined
// 段值非对象已在 readLayer 的统一校验中告警并剔除，此处只需取对象段，不再重复告警
export function getConfigSection(name: string): Record<string, unknown> | undefined {
  const merged = cachedLayers().merged
  // 只取自有属性段，避免从原型链读到注入的配置段（纵深防御，与 deepMergeConfig 的键过滤互补）
  if (!merged || !Object.hasOwn(merged, name)) return undefined
  const section = merged[name]
  return isPlainObject(section) ? section : undefined
}

// 当前生效的用户 home：测试注入优先，生产为 os.homedir()；供配置读取与 skills 分发等需要 home 的能力统一复用
export function getHomeDir(): string {
  return homeOverride ?? homedir()
}

// 判定某文件是否即全局配置文件：非全局层写入不得落到该文件（用户主目录下项目层回落会与全局层同址）
export function isGlobalConfigPath(file: string): boolean {
  const target = normalizePathForCompare(canonicalPath(resolve(file)))
  const global = normalizePathForCompare(canonicalPath(join(getHomeDir(), ".toolkitrc.json")))
  return target === global
}

// 现算三层加载结果且不打印降级告警：供 config status 取结构化降级记录自行渲染
// 不走进程级缓存（缓存起点固定 process.cwd()，--cwd 指定他目录时会取到陈旧结果），也不经告警去重集（否则取不到明细）
export function inspectConfigLayers(startDir?: string): ConfigLayers {
  return computeLayers(resolve(startDir ?? process.cwd()))
}

// 判是否普通对象：null 与数组均不算配置段 / 字段对象
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// 判是否可采纳的叶子值：null 与 undefined 均视为未写（合并与来源判定共用同一判定，避免两处口径漂移）
function isUsableLeaf(value: unknown): boolean {
  return value !== undefined && value !== null
}

// 深合并危险键：JSON.parse 会把 __proto__ 保留为自有键，赋值时会触发原型 setter；constructor / prototype 同样可能污染派生对象
const UNSAFE_MERGE_KEYS = new Set(["__proto__", "constructor", "prototype"])

// 判是否为深合并允许写入的键：危险键一律跳过，避免配置段注入到对象原型链
function isSafeConfigKey(key: string): boolean {
  return !UNSAFE_MERGE_KEYS.has(key)
}

// 配置路径拆分：点分路径 → 逐级字段名
function splitConfigPath(path: string): string[] {
  return path.split(".").filter((part) => part !== "")
}

// 按路径取嵌套值：任一级缺失或非对象返回 undefined
export function getConfigPath(config: Record<string, unknown> | null, path: string): unknown {
  let current: unknown = config
  for (const part of splitConfigPath(path)) {
    if (!isPlainObject(current)) return undefined
    current = current[part]
  }
  return current
}

// 按路径写嵌套值：中间层缺失时补对象，已有非对象中间层整体替换
export function setConfigPath(config: Record<string, unknown>, path: string, value: unknown): void {
  const parts = splitConfigPath(path)
  let current: Record<string, unknown> = config
  for (const part of parts.slice(0, -1)) {
    if (!isPlainObject(current[part])) current[part] = {}
    current = current[part] as Record<string, unknown>
  }
  current[parts[parts.length - 1] as string] = value
}

// 按路径删叶子值：末级删除后中间层变空对象时一并清理，避免留下空段
export function deleteConfigPath(config: Record<string, unknown>, path: string): void {
  const parts = splitConfigPath(path)
  const parents: Array<{ node: Record<string, unknown>; part: string }> = []
  let current: Record<string, unknown> = config
  for (const part of parts.slice(0, -1)) {
    const next = current[part]
    if (!isPlainObject(next)) return
    parents.push({ node: current, part })
    current = next
  }
  delete current[parts[parts.length - 1] as string]
  for (let index = parents.length - 1; index >= 0; index -= 1) {
    const { node, part } = parents[index] as { node: Record<string, unknown>; part: string }
    const child = node[part]
    if (isPlainObject(child) && Object.keys(child).length === 0) delete node[part]
  }
}

// 按路径判有效叶子：路径末端非 null / undefined 即视为已写
export function hasUsablePath(config: Record<string, unknown> | null, path: string): boolean {
  return isUsableLeaf(getConfigPath(config, path))
}

// 深合并：对象逐层合并，数组与标量整体替换；overlay 的 null / undefined 视为未写，不覆盖下层
export function deepMergeConfig(
  base: Record<string, unknown> | null,
  overlay: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!overlay) return base
  const merged: Record<string, unknown> = base ? { ...base } : {}
  for (const [key, value] of Object.entries(overlay)) {
    if (!isSafeConfigKey(key) || !isUsableLeaf(value)) continue
    const previous = merged[key]
    merged[key] = isPlainObject(value) && isPlainObject(previous) ? deepMergeConfig(previous, value) ?? {} : value
  }
  return Object.keys(merged).length > 0 ? merged : null
}

// 加载配置：无参走进程级缓存（起点 process.cwd()）；传 startDir 时按该起点现算且不写缓存
// 三层深合并；三层均无配置返回 null
export function loadToolkitConfig(startDir?: string): Record<string, unknown> | null {
  if (startDir === undefined) return cachedLayers().merged
  const layers = computeLayers(resolve(startDir))
  printFallbacks(layers.fallbacks)
  return layers.merged
}

// 打印降级告警：结构化记录逐个过 warnConfigFallback（含进程级去重），CLI 场景统一从此出口走 stderr
function printFallbacks(fallbacks: ConfigFallback[]): void {
  for (const item of fallbacks) warnConfigFallback(item.file, item.key, item.detail)
}

// 读取并解析单个配置文件：文件不存在返回 null（不告警）；读盘异常与 JSON 非法分别归因，顶层非对象同样降级
// 只推入结构化降级记录、不打印，使 config status 能取到明细且不被进程级去重集吞掉
function readConfigFile(filePath: string, fallbacks: ConfigFallback[]): Record<string, unknown> | null {
  if (!existsSync(filePath)) return null
  let raw: string
  try {
    // 读盘即剥离 BOM，否则配置会被静默跳过
    raw = readTextFile(filePath)
  } catch (err) {
    fallbacks.push({ file: filePath, key: "", detail: `文件读取失败：${err instanceof Error ? err.message : String(err)}` })
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    fallbacks.push({ file: filePath, key: "", detail: "JSON 解析失败" })
    return null
  }
  if (!isPlainObject(parsed)) {
    fallbacks.push({ file: filePath, key: "", detail: `顶层须为对象（实际：${describeType(parsed)}）` })
    return null
  }
  return parsed
}

// 读取单层：定位到的文件不存在按未命中；解析成功后先迁旧段名、再校段级、最后校展示键类型，归档段名与配置
function readLayer(layer: ConfigLayerName, filePath: string | null, fallbacks: ConfigFallback[]): ConfigLayerRecord {
  if (!filePath || !existsSync(filePath)) return { layer, file: null, hit: false, sections: [], config: null, legacy: [] }
  const config = readConfigFile(filePath, fallbacks)
  if (!config) return { layer, file: filePath, hit: false, sections: [], config: null, legacy: [] }
  const legacy = normalizeLegacySections(layer, filePath, config)
  validateSections(filePath, config, fallbacks)
  validateDisplayKeys(filePath, config, fallbacks)
  return { layer, file: filePath, hit: true, sections: Object.keys(config), config, legacy }
}

// 旧路径搬迁：新路径优先——新路径未写有效值时整体搬入；两者都是对象时深合并（新路径字段优先），否则保留新路径
// 搬完删除旧路径（末级变空对象时一并回收）；返回是否与新路径并存过
function assignLegacyValue(config: Record<string, unknown>, legacy: string, canonical: string): boolean {
  const legacyValue = getConfigPath(config, legacy)
  const canonicalValue = getConfigPath(config, canonical)
  const duplicated = isUsableLeaf(canonicalValue)
  if (!duplicated) setConfigPath(config, canonical, legacyValue)
  else if (isPlainObject(legacyValue) && isPlainObject(canonicalValue)) setConfigPath(config, canonical, deepMergeConfig(legacyValue, canonicalValue))
  deleteConfigPath(config, legacy)
  return duplicated
}

// 旧段名迁移：新路径未写有效值时把旧值搬过去继续生效；新旧并存时保留新路径、删除旧路径
// 只改内存中的解析结果，不改文件——重写文件由 init / upgrade 显式执行，避免只读命令产生写入
// 键级旧路径不在加载期迁移：改名的键直接报迁移错误（见各域读取实现），这里只登记给 config status
function normalizeLegacySections(layer: ConfigLayerName, filePath: string, config: Record<string, unknown>): ConfigLegacySection[] {
  const hits: ConfigLegacySection[] = []
  for (const [legacy, canonical] of Object.entries(CONFIG_LEGACY_SECTIONS)) {
    if (!isUsableLeaf(getConfigPath(config, legacy))) continue
    hits.push({ layer, file: filePath, from: legacy, to: canonical, duplicated: assignLegacyValue(config, legacy, canonical), applied: true })
  }
  for (const [legacy, canonical] of Object.entries(CONFIG_LEGACY_KEYS)) {
    if (!hasUsablePath(config, legacy)) continue
    hits.push({ layer, file: filePath, from: legacy, to: canonical, duplicated: hasUsablePath(config, canonical), applied: CONFIG_READ_COMPAT_KEYS.has(legacy) })
  }
  return hits
}

// 按读取期同款规则把配置里的旧段名迁到新形态（原地改写）：供 upgrade 检测在新形态上判误放层与闸门键
export function migrateLegacySectionsInPlace(config: Record<string, unknown>): void {
  for (const [legacy, canonical] of Object.entries(CONFIG_LEGACY_SECTIONS)) {
    if (legacy === canonical || !isUsableLeaf(getConfigPath(config, legacy))) continue
    assignLegacyValue(config, legacy, canonical)
  }
}

// 旧段名 / 旧键路径重写结果：renamed 为被改名的旧路径；invalid 表文件存在但解析失败 / 顶层非对象，调用方应报「未改写」而非「已是当前写法」
export interface LegacyRewriteResult {
  renamed: string[]
  invalid: boolean
}

// 重写单个配置文件里的旧段名与旧键路径：文件不存在返回空结果；解析失败标记 invalid，供 init 给出准确报告
// 供 init / upgrade 兑现「旧写法自动迁移」，原子写入、写后重置缓存；dryRun 只计算改写结果
export function rewriteLegacySections(file: string, options: { dryRun?: boolean } = {}): LegacyRewriteResult {
  if (!existsSync(file)) return { renamed: [], invalid: false }
  let parsed: unknown
  try {
    parsed = JSON.parse(readTextFile(file))
  } catch {
    return { renamed: [], invalid: true }
  }
  if (!isPlainObject(parsed)) return { renamed: [], invalid: true }
  const renamed: string[] = []
  for (const [legacy, canonical] of Object.entries(CONFIG_LEGACY_SECTIONS)) {
    if (!isUsableLeaf(getConfigPath(parsed, legacy))) continue
    assignLegacyValue(parsed, legacy, canonical)
    renamed.push(legacy)
  }
  for (const [legacy, canonical] of Object.entries(CONFIG_LEGACY_KEYS)) {
    if (!hasUsablePath(parsed, legacy)) continue
    assignLegacyValue(parsed, legacy, canonical)
    renamed.push(legacy)
  }
  if (renamed.length === 0) return { renamed: [], invalid: false }
  if (options.dryRun) return { renamed, invalid: false }
  writeFileAtomic(file, formatJsonText(parsed))
  resetToolkitConfigCache()
  return { renamed, invalid: false }
}

// 项目配置文件定位：自 startDir 向上查找（止于 home），与本地层共用同一查找口径
export function resolveProjectConfigPath(startDir: string = process.cwd()): string | null {
  return findUpward(CONFIG_PROJECT_FILE, resolve(startDir), { stopAtHome: true })
}

// 失效配置缓存：库形态长驻进程 / 测试中修改配置文件后调用，使下次读取重新加载
export function resetToolkitConfigCache(): void {
  cached = undefined
  // 告警去重集合同步清空，使重新加载后的降级问题仍能提示
  warnedConfigFallbacks.clear()
}

// 叶子键来源层：按深合并语义判定——自本地层向上找第一个写了有效值的层
// 嵌套键按完整路径判定，段内某一字段写了即由该层命中，未写的字段继续向下一层取
export function resolveLeafSource(layers: ConfigLayers, key: string): ConfigLayerName | null {
  if (hasUsablePath(layers.local.config, key)) return "本地层"
  if (hasUsablePath(layers.project.config, key)) return "项目层"
  if (hasUsablePath(layers.global.config, key)) return "全局层"
  return null
}

// 本地配置文件定位：自 startDir 向上查找（止于 home），供 tasks check 与 config status 共用同一来源
// 定位与忽略判定同源——两处都从此函数取路径，避免各自向上查找导致「定位到的文件」与「判定的文件」漂移
export function resolveLocalConfigPath(startDir: string = process.cwd()): string | null {
  return findUpward(CONFIG_LOCAL_FILE, resolve(startDir), { stopAtHome: true })
}

// 解析任务目录三档：CLI --dir 显式传参 > 配置 task.dir > 默认 .toolkit/task
// 支持任务区放项目外（绝对路径或 ../ 相对路径），配合独立文档仓库或共享任务根管理任务
// 返回值附带 configured 标记：未显式配置时才启用旧默认 `.tasks` 的只读兼容
// ⚠️ task.dir 原样透传，相对路径由调用方按项目根解析（非配置文件所在目录、也非 process.cwd()）；类型非法与空串的告警在加载时的类型校验统一给出
export function resolveTaskDirSetting(cliValue?: string): { dir: string; configured: boolean } {
  if (cliValue) return { dir: cliValue, configured: true }
  // 类型不符与空串均已在展示键校验中降级剔除，此处只会取到有效非空字符串或 undefined
  const dir = getConfigSection("task")?.dir
  return typeof dir === "string" ? { dir, configured: true } : { dir: DEFAULT_TASK_DIR, configured: false }
}

// 指定起点的三档解析：批量命令按各仓自己的配置取任务目录，避免沿用执行目录的配置
// 相对路径同样由调用方按该起点的项目根解析
export function resolveTaskDirSettingFor(startDir: string, cliValue?: string): { dir: string; configured: boolean } {
  if (cliValue) return { dir: cliValue, configured: true }
  const section = loadToolkitConfig(startDir)?.task
  const dir = isPlainObject(section) ? section.dir : undefined
  return typeof dir === "string" ? { dir, configured: true } : { dir: DEFAULT_TASK_DIR, configured: false }
}

// 兼容旧调用：只取目录值（不暴露是否显式配置）
export function resolveTaskDir(cliValue?: string): string {
  return resolveTaskDirSetting(cliValue).dir
}

// 指定起点只取目录值
export function resolveTaskDirFor(startDir: string, cliValue?: string): string {
  return resolveTaskDirSettingFor(startDir, cliValue).dir
}

// 全局配置目录注入（仅测试用）：生产保持 os.homedir()
export function setHomeDirForTest(dir: string | undefined): void {
  homeOverride = dir
}

// 展示键类型校验：路径任一级缺失或非对象视为未写（段级降级已在 validateSections 处理）、叶子为 null / undefined 视为未写
// 类型不符推入结构化降级记录并删除该叶子（按未写降级）；字符串类型另将空串一并视为不可采纳，与「须为非空字符串」文案一致
function validateDisplayKeys(filePath: string, config: Record<string, unknown>, fallbacks: ConfigFallback[]): void {
  for (const { key, type } of DISPLAY_KEY_TYPES) {
    const value = getConfigPath(config, key)
    if (!isUsableLeaf(value)) continue
    if (typeof value === type && !(type === "string" && value === "")) continue
    const expected = type === "string" ? "须为非空字符串" : "须为布尔值"
    const actual = value === "" ? "空字符串" : describeType(value)
    fallbacks.push({ file: filePath, key, detail: `${expected}（实际：${actual}）` })
    deleteConfigPath(config, key)
  }
}

// 数组型配置段：作用域策略需要按规则数组书写，其余段仍须为对象
const ARRAY_SECTIONS = new Set(["policies"])

// 段级校验：配置段须为普通对象（白名单内的数组段除外），非对象一律告警并按未写处理，从配置中剔除该段
// 前移到读取路径使三层（全局 / 项目 / 本地）降级口径统一——否则全局 / 项目层的段级问题只在运行时惰性告警，
// 走 inspectConfigLayers 的 config status 取不到，同一现场两种口径
function validateSections(filePath: string, config: Record<string, unknown>, fallbacks: ConfigFallback[]): void {
  for (const [name, value] of Object.entries(config)) {
    if (isPlainObject(value)) continue
    if (ARRAY_SECTIONS.has(name) && Array.isArray(value)) continue
    fallbacks.push({ file: filePath, key: name, detail: `配置段须为对象（实际：${describeType(value)}）` })
    delete config[name]
  }
}

// 配置降级告警：显式配置却无法采纳时提示（走 stderr，stdout 留给机器可读输出）
// 去重键含来源文件，使同一键在两个文件各写错一次能各报一次、且文案可定位到具体文件
function warnConfigFallback(file: string, key: string, detail: string): void {
  const dedupKey = `${file}\u0000${key}`
  if (warnedConfigFallbacks.has(dedupKey)) return
  warnedConfigFallbacks.add(dedupKey)
  if (key === "") {
    console.warn(`⚠️ 忽略配置文件「${file}」：${detail}，已按未配置处理；修正该文件 JSON 语法后重试，无法定位时运行 toolkit config status 查看三层来源`)
    return
  }
  console.warn(
    `⚠️ 忽略配置项「${key}」${file ? `（${file}）` : ""}：${detail}，已按未配置处理（在 ${file || "配置文件"} 修正或删除该键；已登记的键也可运行 toolkit config unset ${key} --layer <global|project|local>）`,
  )
}
