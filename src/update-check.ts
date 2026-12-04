// 升级检查：父进程同步读缓存并提示，缓存不新鲜时派生分离子进程联网刷新（参考 update-notifier 的成熟设计）
// 设计原则：父进程零网络、不阻塞进程退出；任何失败（离线/内网/超时）静默忽略并记负缓存；默认开启且可关闭
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { spawn } from "node:child_process"
import { fetchLatestVersion, versionGt } from "./version"
import { getConfigSection, getHomeDir, inspectConfigLayers } from "./config"
import { resolveCacheEntry } from "./cache"
import { singletonPath } from "./runtime-artifacts"
import { readTextFile } from "./read-text"
import { writeFileAtomic } from "./write-atomic"
import { line, notifyFrequencyText, termText } from "./term-style"
import { ENV_DEBUG_UPDATE_CHECK, ENV_NO_UPDATE_CHECK } from "./env"

// 成功检查有效期：24 小时内不重复请求 registry
export const CHECK_TTL = 24 * 60 * 60 * 1000
// 失败重试间隔：查询失败后 1 小时内不重试，避免离线环境每条命令都联网
export const FAIL_TTL = 60 * 60 * 1000
// 每日 / 每周提示窗口
const DAY = 24 * 60 * 60 * 1000
const WEEK = 7 * DAY
// 内部 worker 参数：子进程以 `cli.js <该参数>` 启动，只刷新缓存、不执行用户命令
export const UPDATE_CHECK_WORKER_ARG = "--fxri-update-check-worker"

// 展示频率：always 每条命令都提示；daily / weekly 按窗口限频；off 不展示但仍可刷新缓存
export type NotifyFrequency = "always" | "daily" | "weekly" | "off"
// 提示通道：CLI 本体 / 本包内置技能 / 第三方来源技能
export type UpdateChannel = "cli" | "builtin" | "external"

// registry 来源：用于状态展示，避免用户只看到地址却不知道来自哪一层
export type RegistrySource = "config" | "npm_config_registry" | "npmrc-project" | "npmrc-home" | "default"

// registry 解析结果：value 为有效地址，source 为来源层
export interface RegistryInfo {
  value: string
  source: RegistrySource
}

// 缓存记录：lastCheckedAt 为最近一次成功检查；lastFailedAt 为最近一次失败；notifiedAt 按通道 / 来源记录展示时间
// dismissed 记录「用户已尝试修复到的最新版本」：同版本不再重复提示，来源版本变化后自动恢复
interface UpdateCache {
  latest: string
  lastCheckedAt?: number
  lastFailedAt?: number
  notifiedAt: Record<string, number>
  dismissed?: Record<string, string>
  dismissedCliVersion?: string
}

// 是否为普通对象：配置段读取共用的窄化判据
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

// 缓存文件路径：~/.toolkit/cache/update-check.json；旧版 {tmpdir}/.toolkit-update-check.json 惰性迁移
function cacheFile(): string {
  return resolveCacheEntry(singletonPath(getHomeDir(), "update-check"), join(tmpdir(), ".toolkit-update-check.json"), "file")
}

// 旧缓存结构：兼容读取 { ts, ok, latest } 并静默迁移
function parseCache(raw: unknown): UpdateCache | null {
  if (!isRecord(raw)) return null
  const latest = typeof raw.latest === "string" ? raw.latest : ""
  const ts = typeof raw.ts === "number" ? raw.ts : undefined
  const lastCheckedAt =
    typeof raw.lastCheckedAt === "number" ? raw.lastCheckedAt : raw.ok === true && ts !== undefined ? ts : undefined
  const lastFailedAt =
    typeof raw.lastFailedAt === "number" ? raw.lastFailedAt : raw.ok === false && ts !== undefined ? ts : undefined
  const notifiedAt = isRecord(raw.notifiedAt)
    ? Object.fromEntries(Object.entries(raw.notifiedAt).filter(([, value]) => typeof value === "number")) as Record<string, number>
    : {}
  const dismissed = isRecord(raw.dismissed)
    ? Object.fromEntries(Object.entries(raw.dismissed).filter(([, value]) => typeof value === "string")) as Record<string, string>
    : {}
  const dismissedCliVersion = typeof raw.dismissedCliVersion === "string" ? raw.dismissedCliVersion : undefined
  if (!latest && lastCheckedAt === undefined && lastFailedAt === undefined) return null
  return { latest, lastCheckedAt, lastFailedAt, notifiedAt, dismissed, dismissedCliVersion }
}

// 读取缓存：损坏或不存在一律按无缓存处理，不阻塞主流程
function readCache(): UpdateCache | null {
  const file = cacheFile()
  try {
    if (!existsSync(file)) return null
    // 与 config.ts / skills.ts 同口径：走 readTextFile 剥 BOM，避免带 BOM 缓存被误判为损坏
    return parseCache(JSON.parse(readTextFile(file)))
  } catch {
    return null
  }
}

// 写入缓存：失败静默（只读文件系统等场景不影响主流程）
function writeCache(cache: UpdateCache): void {
  try {
    mkdirSync(dirname(cacheFile()), { recursive: true })
    writeFileAtomic(cacheFile(), JSON.stringify(cache))
  } catch {
    // 缓存写入失败忽略
  }
}

// 是否需要后台刷新：成功检查过期且没有新鲜失败记录时刷新
function needsRefresh(cache: UpdateCache | null): boolean {
  if (!cache) return true
  const now = Date.now()
  if (cache.lastFailedAt !== undefined && now - cache.lastFailedAt < FAIL_TTL) return false
  if (cache.lastCheckedAt !== undefined && now - cache.lastCheckedAt < CHECK_TTL) return false
  return true
}

// 关闭判定：FX_TOOLKIT_NO_UPDATE_CHECK 环境变量为真值，或配置文件 updateCheck.enabled === false
function isDisabled(): boolean {
  const v = process.env[ENV_NO_UPDATE_CHECK]
  if (v !== undefined && v !== "") {
    // 与 soft-switch 同口径：0/false/off/no 视为「未关闭」，其余视为关闭
    return !["0", "false", "off", "no"].includes(v.trim().toLowerCase())
  }
  const section = getConfigSection("updateCheck")
  return section?.enabled === false
}

// 版本检查是否启用：供 skills status 展示「已关闭」状态
export function isUpdateCheckEnabled(): boolean {
  return !isDisabled()
}

// CI 判定：0/false/off/no 视为非 CI，与软开关口径一致；供升级提示与 skills.autoLink 共用
export function isCiEnv(): boolean {
  const v = process.env.CI
  if (v === undefined || v === "") return false
  return !["0", "false", "off", "no"].includes(v.trim().toLowerCase())
}

// 频率取值归一：非法值告警并回落上一级默认
function normalizeNotify(value: unknown, fallback: NotifyFrequency, label: string): NotifyFrequency {
  if (value === undefined) return fallback
  if (value === "always" || value === "daily" || value === "weekly" || value === "off") return value
  const allowed = Object.values(notifyFrequencyText).join(" / ")
  console.warn(
    `⚠️ ${label} 取值「${String(value)}」不支持，仅支持 ${allowed}，已回落 ${termText(notifyFrequencyText, fallback)}（在 ~/.toolkitrc.json 把该键改为 ${allowed} 之一）`,
  )
  return fallback
}

// 读取指定通道的展示频率：来源 > 通道 > 全局默认
export function resolveNotify(channel: UpdateChannel, source?: string): NotifyFrequency {
  const section = getConfigSection("updateCheck")
  const global = normalizeNotify(section?.notify, "always", "updateCheck.notify")
  const channels = isRecord(section?.channels) ? section.channels : {}
  if (channel === "external" && source) {
    const sources = isRecord(section?.sources) ? section.sources : {}
    const sourceEntry = isRecord(sources[source]) ? sources[source] : undefined
    if (sourceEntry?.notify !== undefined) return normalizeNotify(sourceEntry.notify, global, `updateCheck.sources.${source}.notify`)
  }
  const key = channel === "cli" ? "cli" : channel === "builtin" ? "builtinSkills" : "externalSkills"
  const channelEntry = isRecord(channels[key]) ? channels[key] : undefined
  if (channelEntry?.notify !== undefined) {
    // builtinSkills 的 inherit 表示继承全局频率，是否提示另由 shouldShowUpdateHint 判断
    if (channelEntry.notify === "inherit") return global
    return normalizeNotify(channelEntry.notify, global, `updateCheck.channels.${key}.notify`)
  }
  return global
}

// builtinSkills 是否使用 inherit（默认）：CLI 已落后时由 CLI 提示覆盖，避免重复
function builtinInherit(): boolean {
  const section = getConfigSection("updateCheck")
  const channels = isRecord(section?.channels) ? section.channels : {}
  const entry = isRecord(channels.builtinSkills) ? channels.builtinSkills : undefined
  return entry?.notify === undefined || entry.notify === "inherit"
}

// 读取 .npmrc 的 registry= 行：不存在或非法返回 undefined
function readNpmrcRegistry(file: string): string | undefined {
  try {
    if (!existsSync(file)) return undefined
    for (const line of readTextFile(file).split(/\r?\n/)) {
      const match = line.match(/^\s*registry\s*=\s*(.+?)\s*$/)
      if (match?.[1]) return match[1].replace(/^["']|["']$/g, "")
    }
  } catch {
    // .npmrc 不可读按未命中处理
  }
  return undefined
}

// 读取 .npmrc 中与 registry host 匹配的 _authToken
function readNpmrcToken(file: string, host: string): string | undefined {
  try {
    if (!existsSync(file)) return undefined
    for (const line of readTextFile(file).split(/\r?\n/)) {
      const match = line.match(/^\s*\/\/([^/]+)\/:_authToken\s*=\s*(.+?)\s*$/)
      if (match?.[1] === host && match[2]) return match[2].replace(/^["']|["']$/g, "")
    }
  } catch {
    // .npmrc 不可读按未命中处理
  }
  return undefined
}

// 是否为合法 http(s) 地址
function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

// 默认可信 registry：官方 npm 源；内网 / 本地地址由用户在全局层自行追加
const DEFAULT_TRUSTED_REGISTRIES = ["registry.npmjs.org"]

// 读取可信 registry 名单：只认全局层与本地层（个人可控）；项目层写入的名单一律忽略并告警
// 返回 null 表示未配置（使用默认名单），空数组表示显式配置为「不信任任何来源」
function readTrustedRegistries(): string[] | null {
  const layers = inspectConfigLayers()
  const projectConfig = layers.project.config
  const projectSection = projectConfig && isRecord(projectConfig.updateCheck) ? projectConfig.updateCheck : undefined
  if (projectSection?.trustedRegistries !== undefined) {
    console.warn(
      "⚠️ 项目层 updateCheck.trustedRegistries 已忽略：可信名单只能由全局层 / 本地层配置（运行 toolkit config unset updateCheck.trustedRegistries --layer project 清除，改在全局层配置）",
    )
  }
  const entries: string[] = []
  let configured = false
  for (const layer of ["global", "local"] as const) {
    const section = layer === "global" ? layers.global.config?.updateCheck : layers.local.config?.updateCheck
    const list = isRecord(section) ? section.trustedRegistries : undefined
    if (list === undefined) continue
    configured = true
    if (!Array.isArray(list)) {
      console.warn(
        `⚠️ ${layer === "global" ? "全局层" : "本地层"} updateCheck.trustedRegistries 须为字符串数组，已忽略（运行 toolkit config set updateCheck.trustedRegistries <逗号分隔> --layer ${layer} 重设，或 toolkit config unset updateCheck.trustedRegistries --layer ${layer} 清除）`,
      )
      continue
    }
    for (const item of list) {
      if (typeof item !== "string" || !item.trim()) {
        console.warn(
          `⚠️ updateCheck.trustedRegistries 含非法条目「${String(item)}」，已忽略（从名单删除该项，或运行 toolkit config set updateCheck.trustedRegistries <合法名单> --layer ${layer} 重设）`,
        )
        continue
      }
      entries.push(item.trim())
    }
  }
  return configured ? [...new Set(entries)] : null
}

// 名单匹配：`*` 全信任；带协议的条目按规范化前缀匹配；纯 host 按 host / hostname 匹配
function matchesTrusted(registry: string, entry: string): boolean {
  if (entry === "*") return true
  let url: URL
  try {
    url = new URL(registry)
  } catch {
    return false
  }
  if (entry.includes("://")) {
    try {
      return normalizeRegistry(registry).startsWith(normalizeRegistry(new URL(entry).toString()))
    } catch {
      return false
    }
  }
  const value = entry.toLowerCase()
  return url.host.toLowerCase() === value || url.hostname.toLowerCase() === value
}

// 剥离 URL 中的账号密码：命中时告警，返回清理后的地址
function stripUserinfo(value: string, label: string): string | null {
  try {
    const url = new URL(value)
    if (url.username || url.password) {
      console.warn(`⚠️ ${label} 含账号密码，已忽略并使用匿名地址（在配置中改为不含凭据的 URL，如 https://registry.npmjs.org/）`)
      url.username = ""
      url.password = ""
    }
    return url.toString()
  } catch {
    return null
  }
}

// 规范化 registry 地址：保证末尾有斜杠，便于拼接包路径
function normalizeRegistry(value: string): string {
  return value.endsWith("/") ? value : `${value}/`
}

// 采纳一层 registry 取值：剥离账号密码，http / https 都接受；明文 http 告警但不再丢弃
function acceptRegistry(value: string | undefined, label: string): string | null {
  if (!value?.trim()) return null
  const cleaned = stripUserinfo(value.trim(), label)
  if (!cleaned) {
    console.warn(`⚠️ ${label} 取值「${value.trim()}」不是合法地址，已回落下一级`)
    return null
  }
  if (!isHttpUrl(cleaned)) {
    console.warn(`⚠️ ${label} 只接受 http(s) 地址，已回落下一级：${value.trim()}`)
    return null
  }
  if (new URL(cleaned).protocol === "http:") {
    console.warn(`⚠️ ${label} 使用明文 HTTP：${value.trim()}；凭据只会发给可信名单内的地址`)
  }
  return cleaned
}

// 解析有效 registry：配置 > npm_config_registry > 项目 .npmrc > 用户主目录 .npmrc > 默认
export function resolveRegistry(): RegistryInfo {
  const configured = getConfigSection("updateCheck")?.registry
  if (typeof configured === "string") {
    const cleaned = acceptRegistry(configured, "updateCheck.registry")
    if (cleaned) return { value: normalizeRegistry(cleaned), source: "config" }
  }
  const envRegistry = acceptRegistry(process.env.npm_config_registry, "npm_config_registry")
  if (envRegistry) return { value: normalizeRegistry(envRegistry), source: "npm_config_registry" }
  const project = acceptRegistry(readNpmrcRegistry(join(process.cwd(), ".npmrc")), "项目 .npmrc 的 registry")
  if (project) return { value: normalizeRegistry(project), source: "npmrc-project" }
  const home = acceptRegistry(readNpmrcRegistry(join(getHomeDir(), ".npmrc")), "用户主目录 .npmrc 的 registry")
  if (home) return { value: normalizeRegistry(home), source: "npmrc-home" }
  return { value: "https://registry.npmjs.org/", source: "default" }
}

// 构造 registry 的 latest 查询地址：支持带路径前缀的私有 registry
export function buildRegistryUrl(registry: string): string {
  return new URL("@fxri%2Ftoolkit/latest", normalizeRegistry(registry)).toString()
}

// 解析认证 token：仅当 registry 命中可信名单才附带——NPM_TOKEN 优先，其次用户主目录 .npmrc 中同 host 的 _authToken
// 未命中默认不发凭据，用户把地址加入 updateCheck.trustedRegistries 即可放行；项目 .npmrc 的令牌不参与
function resolveAuthToken(info: RegistryInfo): string | undefined {
  const trusted = readTrustedRegistries() ?? DEFAULT_TRUSTED_REGISTRIES
  if (!trusted.some((entry) => matchesTrusted(info.value, entry))) return undefined
  if (process.env.NPM_TOKEN) return process.env.NPM_TOKEN
  try {
    return readNpmrcToken(join(getHomeDir(), ".npmrc"), new URL(info.value).host)
  } catch {
    return undefined
  }
}

// 读取缓存中的最新版本：零网络，含过期但成功的历史值
export function readCachedLatest(): string | null {
  if (isDisabled()) return null
  const latest = readCache()?.latest
  return latest ? latest : null
}

// 内置技能提示频率展示：默认 / 显式 inherit 时返回 inherit，便于 status 如实展示
export function resolveBuiltinNotifyLabel(): string {
  const section = getConfigSection("updateCheck")
  const channels = isRecord(section?.channels) ? section.channels : {}
  const entry = isRecord(channels.builtinSkills) ? channels.builtinSkills : undefined
  if (entry?.notify === undefined || entry.notify === "inherit") return "inherit"
  return resolveNotify("builtin")
}

// 提示频率来源：供 versionStatus 区分「来源覆盖 / 通道 / 全局默认」
export function resolveNotifySource(channel: UpdateChannel, source?: string): "source" | "channel" | "global" {
  const section = getConfigSection("updateCheck")
  const channels = isRecord(section?.channels) ? section.channels : {}
  if (channel === "external" && source) {
    const sources = isRecord(section?.sources) ? section.sources : {}
    const sourceEntry = isRecord(sources[source]) ? sources[source] : undefined
    if (sourceEntry?.notify !== undefined) return "source"
  }
  const key = channel === "cli" ? "cli" : channel === "builtin" ? "builtinSkills" : "externalSkills"
  const channelEntry = isRecord(channels[key]) ? channels[key] : undefined
  return channelEntry?.notify !== undefined && channelEntry.notify !== "inherit" ? "channel" : "global"
}

// 提示闸门：关闭、真实 CI、npm script、通道频率未到、内置技能 inherit 且 CLI 已落后，任一命中即不提示
export function shouldShowUpdateHint(channel: UpdateChannel, currentVersion: string, source?: string, cliVersion = currentVersion): boolean {
  if (isDisabled()) return false
  if (isCiEnv()) return false
  if (process.env.npm_lifecycle_event) return false
  const latest = readCachedLatest()
  if (!latest) return false
  if (channel === "builtin" && builtinInherit() && versionGt(latest, cliVersion)) return false
  const frequency = resolveNotify(channel, source)
  if (frequency === "off") return false
  if (frequency === "always") return true
  const key = channel === "external" && source ? `source:${source}` : channel
  const last = readCache()?.notifiedAt[key] ?? 0
  return Date.now() - last >= (frequency === "daily" ? DAY : WEEK)
}

// 记录本次展示时间：always 不写盘，daily / weekly 才需要节流
export function markNotified(channel: UpdateChannel, source?: string): void {
  const frequency = resolveNotify(channel, source)
  if (frequency === "always" || frequency === "off") return
  const cache = readCache()
  if (!cache) return
  cache.notifiedAt[channel === "external" && source ? `source:${source}` : channel] = Date.now()
  writeCache(cache)
}

// 诊断开关是否开启：与关闭开关同口径解析真值
export function isDebugUpdateCheck(): boolean {
  const value = process.env[ENV_DEBUG_UPDATE_CHECK]
  if (value === undefined || value === "") return false
  return !["0", "false", "off", "no"].includes(value.trim().toLowerCase())
}

// 提示条目在缓存里的键：通道 + 来源 + 技能名
function alertKey(alert: Pick<SkillAlert, "channel" | "source" | "name">): string {
  return `${alert.channel}:${alert.source ?? ""}:${alert.name}`
}

// 已尝试修复记录：CLI 版本变化后旧记录整体失效，避免压制新版本提示
function readDismissed(cliVersion: string): Record<string, string> {
  const cache = readCache()
  if (!cache?.dismissed) return {}
  if (cache.dismissedCliVersion && cache.dismissedCliVersion !== cliVersion) return {}
  return cache.dismissed
}

// 记录「用户已尝试修复到的最新版本」：来源版本变化后自动恢复提示
export function dismissSkillAlerts(alerts: SkillAlert[], cliVersion: string): number {
  if (alerts.length === 0) return 0
  const cache = readCache() ?? { latest: "", notifiedAt: {} }
  const dismissed = { ...(cache.dismissed ?? {}) }
  for (const alert of alerts) dismissed[alertKey(alert)] = alert.latest
  writeCache({ ...cache, dismissed, dismissedCliVersion: cliVersion })
  return alerts.length
}

// 提示时间可见化：checkedAt 为最近一次成功检查；nextHintAt 为 0 表示随时，null 表示已关闭
export function readHintTiming(): { checkedAt: number | null; nextHintAt: number | null } {
  const cache = readCache()
  const checkedAt = cache?.lastCheckedAt ?? null
  const frequency = resolveNotify("cli")
  if (frequency === "off") return { checkedAt, nextHintAt: null }
  if (frequency === "always") return { checkedAt, nextHintAt: 0 }
  const last = cache?.notifiedAt.cli ?? 0
  return { checkedAt, nextHintAt: last ? last + (frequency === "daily" ? DAY : WEEK) : 0 }
}

// 统一提示文案：一句话，不输出 JSON
export function formatUpdateHint(latest: string, current: string): string {
  // v1 用户升到 2.x 属破坏性升级：先引导读升级页，不直接给出安装命令
  const currentMajor = Number(current.split(".")[0])
  const latestMajor = Number(latest.split(".")[0])
  if (currentMajor === 1 && latestMajor >= 2) {
    return line.hint(
      `提示：toolkit ${latest} 含破坏性变更（当前 ${current}），升级后运行 toolkit upgrade 完成工程迁移；先读随包 CHANGELOG.md 的 2.0 段或 toolkit --help，在线升级页为可选补充。`,
    )
  }
  return line.hint(`提示：toolkit ${latest} 可用（当前 ${current}），运行 pnpm add -g @fxri/toolkit 升级后请开新会话。`)
}

// 后台 worker 启动参数：显式切到临时目录，避免继承项目工作目录造成占用
export function updateCheckWorkerSpawnOptions(): {
  cwd: string
  detached: true
  stdio: "ignore"
  windowsHide: true
} {
  return { cwd: tmpdir(), detached: true, stdio: "ignore", windowsHide: true }
}

// 派生后台 worker：detached + stdio ignore + unref，父进程照常退出、子进程独立完成刷新
function spawnUpdateCheckWorker(): void {
  const entry = process.argv[1]
  if (!entry) return
  try {
    const child = spawn(process.execPath, [entry, UPDATE_CHECK_WORKER_ARG], updateCheckWorkerSpawnOptions())
    child.unref()
  } catch {
    // 派生失败忽略：升级检查不阻塞主流程
  }
}

// 缓存不新鲜时派生后台刷新；父进程不联网
function refreshCacheIfNeeded(): void {
  if (isDisabled()) return
  if (needsRefresh(readCache())) spawnUpdateCheckWorker()
}

// 后台 worker：联网拉取最新版本并写缓存；失败保留上次成功版本，只更新失败时间
export async function runUpdateCheckWorker(): Promise<void> {
  const cached = readCache()
  const registry = resolveRegistry()
  const fetched = await fetchLatestVersion(buildRegistryUrl(registry.value), resolveAuthToken(registry)).catch(() => null)
  writeCache({
    latest: fetched ?? cached?.latest ?? "",
    lastCheckedAt: fetched ? Date.now() : cached?.lastCheckedAt,
    lastFailedAt: fetched ? cached?.lastFailedAt : Date.now(),
    notifiedAt: cached?.notifiedAt ?? {},
    dismissed: cached?.dismissed ?? {},
    dismissedCliVersion: cached?.dismissedCliVersion,
  })
}

// 判断当前命令是否跳过文本提示：帮助 / 裸命令 / skills status / changelog 透传 / JSON 输出
function shouldSkipHint(argv: string[]): boolean {
  if (argv.length === 0) return true
  if (argv.includes("-h") || argv.includes("--help")) return true
  if (argv[0] === "help") return true
  if (argv[0] === "skill" && argv[1] === "status") return true
  if (argv[0] === "task" && argv[1] === "export") return true
  // 文档站命令的输出会被门禁直接消费，不追加升级提示
  if (argv[0] === "docs") return true
  // 发版域：只有会改文件的三个自处理子命令提示；其余子命令与 changeset 透传不提示
  if (argv[0] === "release" && !["bump", "changelog", "mirror"].includes(argv[1] ?? "")) return true
  return hasJsonFormat(argv)
}

// 是否显式要求 JSON 输出：`--format json` 或 `--format=json`
function hasJsonFormat(argv: string[]): boolean {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--format=json") return true
    if (argv[i] === "--format" && argv[i + 1] === "json") return true
  }
  return false
}

// 技能更新提示：由 CLI 侧从状态文件算出，交给统一提示器合并成一行
export interface SkillAlert {
  channel: "builtin" | "external"
  source?: string
  name: string
  current: string
  latest: string
}

// 合并 CLI 与技能提示：固定一句话，来源超过 3 个折叠
function formatCombinedHint(current: string, cliLatest: string | null, alerts: SkillAlert[]): string {
  const facts: string[] = []
  if (cliLatest) facts.push(`toolkit ${cliLatest} 可用（当前 ${current}）`)
  if (alerts.length > 0) {
    const names = alerts.slice(0, 3).map((alert) => `${alert.name} ${alert.current ? `${alert.current} → ` : ""}${alert.latest}`)
    facts.push(`技能 ${names.join("、")}${alerts.length > 3 ? ` 等 ${alerts.length} 个技能` : ""} 可更新`)
  }
  const actions: string[] = []
  if (cliLatest) actions.push("运行 pnpm add -g @fxri/toolkit 升级后请开新会话")
  if (alerts.length > 0) actions.push("运行 toolkit skill install 更新后请开新会话")
  return line.hint(`提示：${facts.join("；")}，${actions.join("；")}。`)
}

// 诊断输出：打印本轮判定依据，只在开关开启时走 stderr，不改变提示结果
function debugHint(currentVersion: string, latest: string | null, alerts: SkillAlert[], dismissed: Record<string, string>): void {
  const cache = readCache()
  const checked = cache?.lastCheckedAt ? new Date(cache.lastCheckedAt).toLocaleString() : "尚未检查"
  console.error(
    `[update-check] CLI 当前 ${currentVersion}，缓存最新 ${latest ?? "无"}，上次检查 ${checked}，频率 ${resolveNotify("cli")}（来源：${resolveNotifySource("cli")}）`,
  )
  if (latest !== null) {
    console.error(`[update-check] CLI 判定：${versionGt(latest, currentVersion) && shouldShowUpdateHint("cli", currentVersion) ? "将提示" : "不提示（未落后或闸门跳过）"}`)
  }
  for (const alert of alerts) {
    const key = alertKey(alert)
    const reason =
      dismissed[key] === alert.latest
        ? "跳过：已尝试修复过同一版本"
        : shouldShowUpdateHint(alert.channel, alert.current, alert.source, currentVersion)
          ? "将提示"
          : "跳过：频率未到 / 环境闸门 / 内置技能继承"
    console.error(
      `[update-check] 技能 ${alert.name}（${alert.channel}${alert.source ? ` / ${alert.source}` : ""}）：已装 ${alert.current || "未知"}，最新 ${alert.latest} → ${reason}`,
    )
  }
}

// 命令收口提示：只在成功时输出；帮助 / 裸命令 / JSON / 透传跳过；TTY 走 stderr，非 TTY 走 stdout
// skillAlerts 可传提供者：不可提示的命令不求值，避免每条命令都去读技能文件
export function emitVersionHint(
  currentVersion: string,
  options: { argv: string[]; exitCode: number; skillAlerts?: SkillAlert[] | (() => SkillAlert[]) },
): void {
  refreshCacheIfNeeded()
  const latest = readCachedLatest()
  const resolveAlerts = (): SkillAlert[] => (typeof options.skillAlerts === "function" ? options.skillAlerts() : options.skillAlerts ?? [])
  const debug = isDebugUpdateCheck()
  // 可提示性判定前置：不输出提示的命令不必取证，调试开关下才求值用于诊断
  if (options.exitCode !== 0 || shouldSkipHint(options.argv)) {
    if (debug) debugHint(currentVersion, latest, resolveAlerts(), readDismissed(currentVersion))
    return
  }
  const allAlerts = resolveAlerts()
  const dismissed = readDismissed(currentVersion)
  const alerts = allAlerts.filter(
    (alert) => dismissed[alertKey(alert)] !== alert.latest && shouldShowUpdateHint(alert.channel, alert.current, alert.source, currentVersion),
  )
  if (debug) debugHint(currentVersion, latest, allAlerts, dismissed)
  const cliOutdated = latest !== null && versionGt(latest, currentVersion) && shouldShowUpdateHint("cli", currentVersion)
  if (!cliOutdated && alerts.length === 0) return
  const line = formatCombinedHint(currentVersion, cliOutdated ? latest : null, alerts)
  const stderrOnly = options.argv.includes("--version") || options.argv.includes("-v") || options.argv.includes("--check")
  if (stderrOnly || process.stdout.isTTY) console.error(line)
  else console.log(line)
  if (cliOutdated) markNotified("cli")
  for (const alert of alerts) markNotified(alert.channel, alert.source)
}

// 兼容旧入口：父进程同步读缓存并在 stderr 提示 CLI 更新，同时刷新缓存
export function startUpdateCheck(currentVersion: string): void {
  refreshCacheIfNeeded()
  const latest = readCachedLatest()
  if (latest && versionGt(latest, currentVersion) && shouldShowUpdateHint("cli", currentVersion)) {
    console.error(formatUpdateHint(latest, currentVersion))
    markNotified("cli")
  }
}
