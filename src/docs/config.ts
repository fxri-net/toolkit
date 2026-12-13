// 文档站校验配置：docs 段取自三层 .toolkitrc（全局 / 项目 / 本地），不配置即规范默认值
// 默认值即规范主张，站点配置属显式偏离；命令输出会列出被覆盖的规则，避免让人误以为规范变了
import { isAbsolute, join, resolve } from "node:path"
import { getConfigSection, isPlainObject, loadToolkitConfig } from "../config"
import { resolveProject } from "../scope/project-root"
import { hasProjectPrettierConfig } from "./nav-format"
import type { ProblemLevel } from "./types"

// 规则取值：off 关闭，error / warn 覆盖默认级别
export type RuleSetting = ProblemLevel | "off"

// 导航排版：compact 强制紧凑（叶子对象一行），project 跟随项目自有格式化配置
export type SiteNavItemFormat = "compact" | "project"

// sitemap 缺失时的处置：默认报错，站点有意禁用 sitemap 时可降为告警或跳过
export type SitemapPolicy = "error" | "warn" | "off"

// 语言包期望：中文口径只适用于 root，其他语言包各自声明首末项与帮助项，未声明则跳过语言相关规则
export interface DocsLocaleExpect {
  firstItem?: string
  lastItem?: string
  helpChildren?: string[]
}

// 导航默认口径：与规范条款一一对应
export interface DocsNavConfig {
  maxItems: number
  // 分组名长度上限，按显示单位计（CJK 按字、空格分词语言按词）
  maxGroupUnits: number
  firstItem: string
  lastItem: string
  helpChildren: string[]
  // 排版口径：未显式配置时探测项目 Prettier 配置
  itemFormat: SiteNavItemFormat
  locales: Record<string, DocsLocaleExpect>
}

// 单页体量口径：与导航无关，供 docs check / titles check 共用
export interface DocsPagesConfig {
  maxChars: number
  exclude: string[]
}

// 产物校验默认口径：outDir 相对文档目录
export interface DocsDistConfig {
  outDir: string
  sitemap: SitemapPolicy
  searchProvider: "local" | "none"
}

// 标题与索引校验默认口径：默认只扫文档目录，额外文件与豁免为空
export interface DocsTitlesConfig {
  extraFiles: string[]
  exclude: string[]
}

// 整体配置：dir 为文档目录（相对项目根），rules 按规则 id 覆盖严重度，各命令共用
export interface DocsCheckConfig {
  dir: string
  pages: DocsPagesConfig
  nav: DocsNavConfig
  dist: DocsDistConfig
  titles: DocsTitlesConfig
  rules: Record<string, RuleSetting>
}

// 文档目录默认值：相对项目根
export const DEFAULT_DOCS_DIR = "docs"

// 单页体量默认值：现有 6 站的零配置行为
export const DEFAULT_DOCS_PAGES: Readonly<DocsPagesConfig> = {
  maxChars: 12000,
  // 条目按文件名或相对文档目录的路径前缀匹配；changelog/ 覆盖按主版本分页的归档目录
  exclude: ["changelog.md", "changelog/"],
}

// 导航默认口径：现有 6 站的零配置行为
export const DEFAULT_DOCS_NAV: Readonly<DocsNavConfig> = {
  maxItems: 5,
  maxGroupUnits: 4,
  firstItem: "快速开始",
  lastItem: "帮助",
  helpChildren: ["常见问题", "更新日志"],
  itemFormat: "compact",
  locales: {},
}

export const DEFAULT_DOCS_DIST: Readonly<DocsDistConfig> = {
  outDir: ".vitepress/dist",
  sitemap: "error",
  searchProvider: "local",
}

export const DEFAULT_DOCS_TITLES: Readonly<DocsTitlesConfig> = {
  extraFiles: [],
  exclude: [],
}

// 判是否普通对象：配置段与字段对象都按此口径
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// 取字符串：类型不符或空串按未写处理
function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value : fallback
}

// 取正整数：非正整数按未写处理
function positiveInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback
}

// 取非空字符串数组：任一项非字符串即整项回落，避免半截配置生效
function textList(value: unknown, fallback: readonly string[]): string[] {
  if (!Array.isArray(value) || value.length === 0) return [...fallback]
  if (!value.every((item) => typeof item === "string" && item.trim() !== "")) return [...fallback]
  return value as string[]
}

// 解析语言包期望：只收显式写出且类型合法的字段，未写字段保持 undefined 供调用方判定
function resolveLocales(value: unknown): Record<string, DocsLocaleExpect> {
  if (!isObject(value)) return {}
  const out: Record<string, DocsLocaleExpect> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (!isObject(entry)) continue
    const expect: DocsLocaleExpect = {}
    if (typeof entry.firstItem === "string" && entry.firstItem.trim() !== "") expect.firstItem = entry.firstItem
    if (typeof entry.lastItem === "string" && entry.lastItem.trim() !== "") expect.lastItem = entry.lastItem
    if (Array.isArray(entry.helpChildren) && entry.helpChildren.length > 0 && entry.helpChildren.every((item) => typeof item === "string")) {
      expect.helpChildren = entry.helpChildren as string[]
    }
    if (Object.keys(expect).length > 0) out[key] = expect
  }
  return out
}

// 分组名上限：新键 maxGroupUnits 优先；旧键 maxGroupHan 保留读取，两者等价于显示单位数
function resolveGroupUnits(section: Record<string, unknown>): number {
  const legacy = positiveInt(section.maxGroupHan, DEFAULT_DOCS_NAV.maxGroupUnits)
  return positiveInt(section.maxGroupUnits, legacy)
}

// 非法取值告警去重：同一进程内同一取值只提示一次，避免每次取配置都刷屏
const warnedItemFormats = new Set<string>()

// 排版口径解析：显式值优先；未配置时探测项目 Prettier；非法值告警后按 compact 回落
function resolveItemFormat(value: unknown): SiteNavItemFormat {
  if (value === "compact" || value === "project") return value
  if (value !== undefined) {
    const shown = typeof value === "string" ? value : JSON.stringify(value)
    if (!warnedItemFormats.has(shown)) {
      warnedItemFormats.add(shown)
      console.warn(
        `⚠️ 忽略 docs.nav.itemFormat「${shown}」：取值须为 紧凑（compact）/ 跟随项目（project），已按紧凑（compact）处理；可用 toolkit config set docs.nav.itemFormat <compact|project> 修正`,
      )
    }
    return "compact"
  }
  return hasProjectPrettierConfig(process.cwd()) ? "project" : "compact"
}

// 旧键报错：改名前的键不做静默兼容，直接指向新键与修复方式
function legacyKeyError(oldKey: string, newKey: string): Error {
  return new Error(`配置键 ${oldKey} 已更名为 ${newKey}：运行 toolkit upgrade 自动改写，或手工改键名`)
}

// 解析导航配置：逐字段取配置值，缺省落默认；旧行数键与错层键直接报迁移错误，不静默忽略
function resolveNav(section: Record<string, unknown>): DocsNavConfig {
  if (section.maxPageLines !== undefined) {
    throw new Error("docs.nav.maxPageLines 已移除，改用 docs.pages.maxChars（建议 12000）")
  }
  if (section.dir !== undefined) throw legacyKeyError("docs.nav.dir", "docs.dir")
  if (section.maxPageChars !== undefined) throw legacyKeyError("docs.nav.maxPageChars", "docs.pages.maxChars")
  if (section.pageSizeExclude !== undefined) throw legacyKeyError("docs.nav.pageSizeExclude", "docs.pages.exclude")
  return {
    maxItems: positiveInt(section.maxItems, DEFAULT_DOCS_NAV.maxItems),
    maxGroupUnits: resolveGroupUnits(section),
    firstItem: text(section.firstItem, DEFAULT_DOCS_NAV.firstItem),
    lastItem: text(section.lastItem, DEFAULT_DOCS_NAV.lastItem),
    helpChildren: textList(section.helpChildren, DEFAULT_DOCS_NAV.helpChildren),
    itemFormat: resolveItemFormat(section.itemFormat),
    locales: resolveLocales(section.locales),
  }
}

// 解析单页体量配置：字符上限与豁免清单
function resolvePages(section: Record<string, unknown>): DocsPagesConfig {
  return {
    maxChars: positiveInt(section.maxChars, DEFAULT_DOCS_PAGES.maxChars),
    exclude: textList(section.exclude, DEFAULT_DOCS_PAGES.exclude),
  }
}

// 解析产物配置：枚举取值非法即回落默认；旧 dir 键直接报迁移错误
function resolveDist(section: Record<string, unknown>): DocsDistConfig {
  if (section.dir !== undefined) throw legacyKeyError("docs.dist.dir", "docs.dist.outDir")
  const sitemap = section.sitemap
  const provider = section.searchProvider
  return {
    outDir: text(section.outDir, DEFAULT_DOCS_DIST.outDir),
    sitemap: sitemap === "warn" || sitemap === "off" ? sitemap : DEFAULT_DOCS_DIST.sitemap,
    searchProvider: provider === "none" ? "none" : DEFAULT_DOCS_DIST.searchProvider,
  }
}

// 解析规则覆盖表：只接受 error / warn / off，其余取值忽略
function resolveRules(value: unknown): Record<string, RuleSetting> {
  if (!isObject(value)) return {}
  const rules: Record<string, RuleSetting> = {}
  for (const [id, setting] of Object.entries(value)) {
    if (setting === "error" || setting === "warn" || setting === "off") rules[id] = setting
  }
  return rules
}

// 解析标题校验配置：空数组合法，非字符串数组整项回落默认
function resolveTitles(section: Record<string, unknown>): DocsTitlesConfig {
  const list = (value: unknown, fallback: readonly string[]): string[] => {
    if (value === undefined) return [...fallback]
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item.trim() !== "")) return [...fallback]
    return value as string[]
  }
  return {
    extraFiles: list(section.extraFiles, DEFAULT_DOCS_TITLES.extraFiles),
    exclude: list(section.exclude, DEFAULT_DOCS_TITLES.exclude),
  }
}

// 读取生效配置：未配置 docs 段时全部落默认值；显式传段供指定起点的路径解析复用同一套回落口径
export function resolveDocsCheckConfig(docs: Record<string, unknown> | undefined = getConfigSection("docs")): DocsCheckConfig {
  const nav = isObject(docs?.nav) ? docs.nav : {}
  const pages = isObject(docs?.pages) ? docs.pages : {}
  const dist = isObject(docs?.dist) ? docs.dist : {}
  const titles = isObject(docs?.titles) ? docs.titles : {}
  return {
    dir: text(docs?.dir, DEFAULT_DOCS_DIR),
    pages: resolvePages(pages),
    nav: resolveNav(nav),
    dist: resolveDist(dist),
    titles: resolveTitles(titles),
    rules: resolveRules(docs?.rules),
  }
}

// 文档目录路径错误：由命令行入口统一收口为中文提示与非 0 退出，不向用户抛堆栈
export class DocsDirError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "DocsDirError"
  }
}

// 取指定起点的 docs 段：起点即当前工作目录时走进程缓存，其余现算，避免读到陈旧结果
function docsSectionAt(configStart: string): Record<string, unknown> | undefined {
  if (configStart === resolve(process.cwd())) return getConfigSection("docs")
  const docs = loadToolkitConfig(configStart)?.docs
  return isPlainObject(docs) ? docs : undefined
}

// 波浪号不展开：`~` 在路径里不是绝对路径，静默拼到项目根下会让文档站落到 `<项目根>/~`，因此直接拒绝并给替代写法
function assertNoTilde(dir: string, label: string): void {
  if (dir.startsWith("~")) {
    throw new DocsDirError(`${label}不支持 ~ 展开：${dir}（请改用项目根相对路径或绝对路径）`)
  }
}

// 文档目录绝对路径：与 resolveTasksPath 同口径——CLI --dir > 配置 docs.dir > 默认 docs；
// 相对路径以项目根为基准（子目录执行不再把文档站落到子目录下），绝对路径原样使用
export function resolveDocsPath(cliValue?: string, cwd = process.cwd()): string {
  const start = resolve(cwd)
  const project = resolveProject(start)
  const configStart = project.source === "override" ? project.root : start
  const dir = cliValue ?? resolveDocsCheckConfig(docsSectionAt(configStart)).dir
  assertNoTilde(dir, "文档目录")
  return isAbsolute(dir) ? dir : join(project.root, dir)
}

// 主题目录绝对路径：默认取 <文档目录>/.vitepress/theme（随 docs.dir 生效），--dir 显式传参按项目根解析
export function resolveDocsThemePath(cliValue?: string, cwd = process.cwd()): string {
  if (cliValue === undefined) return join(resolveDocsPath(undefined, cwd), ".vitepress", "theme")
  assertNoTilde(cliValue, "主题目录")
  if (isAbsolute(cliValue)) return cliValue
  return join(resolveProject(resolve(cwd)).root, cliValue)
}

// 规则生效级别：off 返回 null 表示不产出问题；未覆盖时用调用方声明的默认级别
export function effectiveLevel(rules: Record<string, RuleSetting>, id: string, fallback: ProblemLevel): ProblemLevel | null {
  const setting = rules[id]
  if (setting === "off") return null
  return setting === "error" || setting === "warn" ? setting : fallback
}

// 被覆盖的规则清单：供人类输出提示「哪些规则偏离默认」
export function overriddenRules(rules: Record<string, RuleSetting>): string[] {
  return Object.keys(rules).sort()
}
