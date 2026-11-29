// 文档站统一主题：模板随包分发，--check 校验公共规则未漂移，--write 刷新模板并保留各站品牌段
import { copyFileSync, existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { skillsPackageDir } from "../skills"

// 模板版本：公共规则变更时递增（视觉调整升次版本，标记格式或品牌段语义变更升主版本）
export const THEME_VERSION = "2.6"

const HEADER = `/* fxri-docs-theme: ${THEME_VERSION} */`
// 站点可能定制的入口文件：覆盖前先备份，避免 docs theme write 静默丢改动
const ROOT_FILES = ["index.ts", "Layout.vue"] as const
// 框架组件与构建期辅助：随模板原样覆盖，站点差异只写在品牌段
const COMPONENT_FILES = [
  "components/WidthToggle.vue",
  "components/HeroAside.vue",
  "components/ResponsiveTables.vue",
  // 表格构建期增强与宽度首帧初始化：均被配置或组件直接引用
  "markdown-tables.ts",
  "width-init.ts",
] as const
// 任一合法版本标记都可解析（兼容早期的整数式 v1）：升级时据此保留品牌段，再由 --check 判定版本是否落后
const HEADER_PATTERN = /^\/\* fxri-docs-theme: (?:v\d+|\d+\.\d+) \*\/$/
const BRAND_START = "/* fxri-docs-theme:brand-start */"
const BRAND_END = "/* fxri-docs-theme:brand-end */"

// 1.x 品牌令牌 → 2.0 的 --fx-* 命名：--write 保留品牌段时一并迁移，避免升级后站点配色静默失效
const LEGACY_BRAND_TOKENS: Record<string, string> = {
  "--site-accent": "--fx-accent",
  "--site-glow": "--fx-accent-soft",
  "--site-shadow": "--fx-shadow",
  "--site-hero-angle": "--fx-hero-angle",
}

// 只匹配声明名（后接冒号），避免误伤注释或取值里的同名字符串
function tokenPattern(token: string): RegExp {
  return new RegExp(`${token.replace(/[-]/g, "\\-")}(?=\\s*:)`, "g")
}

// 品牌段旧令牌改名：按映射逐个替换声明名，取值原样保留
function migrateBrandTokens(brand: string): string {
  let migrated = brand
  for (const [legacy, current] of Object.entries(LEGACY_BRAND_TOKENS)) {
    migrated = migrated.replace(tokenPattern(legacy), current)
  }
  return migrated
}

// 校验结果：problems 逐条说明缺什么、差在哪一行
export interface ThemeCheckResult {
  ok: boolean
  problems: string[]
}

// 写入结果：kept 为保留了既有品牌段的文件，backups 为覆盖前备份的站点文件，便于调用方如实报告
export interface ThemeWriteResult {
  written: string[]
  kept: string[]
  backups: string[]
}

// 站点配置候选：VitePress 支持的常见配置文件（按优先级查找）
const SITE_CONFIG_FILES = ["config.ts", "config.mts", "config.js", "config.mjs"] as const

// 接线检查结果：未找到站点配置时 checked=false，problems 只作提示、不参与主题一致性判定
export interface ThemeWiringResult {
  checked: boolean
  problems: string[]
}

// 检查站点配置接线：表格插件与宽度初始化脚本缺失时给出可复制片段，避免只刷主题文件不接线
export function checkDocsWiring(docsDir: string): ThemeWiringResult {
  const configFile = SITE_CONFIG_FILES.map((name) => join(docsDir, ".vitepress", name)).find((file) => existsSync(file))
  if (!configFile) return { checked: false, problems: [] }
  const source = normalize(readTextFile(configFile))
  const problems: string[] = []
  if (!/md\.use\(\s*fxriMarkdownTables\s*\)/.test(source)) {
    problems.push(
      `站点配置未注册表格插件，移动端表格仍会出现一次切换（${configFile}）：\n` +
        `    import { fxriMarkdownTables } from "./theme/markdown-tables"\n` +
        `    markdown: { config: (md) => md.use(fxriMarkdownTables) }`,
    )
  }
  if (!/widthInit(?:Script|HeadEntry)\s*\(/.test(source)) {
    problems.push(
      `站点配置 head 未接入宽度初始化脚本，窄屏默认或本地偏好会出现首屏切换（${configFile}）：\n` +
        `    import { widthInitHeadEntry } from "./theme/width-init"\n` +
        `    head: [widthInitHeadEntry()]`,
    )
  }
  return { checked: true, problems }
}

// 覆盖前备份站点文件：同秒多次写入时追加序号，避免备份互相覆盖
function backupFile(filePath: string): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, "0")
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  let file = `${filePath}.toolkit-backup-${stamp}`
  let seq = 1
  while (existsSync(file)) file = `${filePath}.toolkit-backup-${stamp}-${seq++}`
  copyFileSync(filePath, file)
  return file
}

// 换行归一：Windows 检出（core.autocrlf）为 CRLF，逐字比对前须统一
function normalize(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
}

// 模板目录：默认取包内 templates/docs-theme，测试可注入
export function defaultThemeTemplateDir(): string {
  return join(skillsPackageDir(), "templates", "docs-theme")
}

// 拆解 custom.css：页头、品牌段、公共段；标记缺失或格式不合法返回 null
function splitTheme(css: string): { header: string; brand: string; common: string } | null {
  const lines = normalize(css).split("\n")
  if (!HEADER_PATTERN.test(lines[0] ?? "")) return null
  const start = lines.indexOf(BRAND_START)
  const end = lines.indexOf(BRAND_END)
  if (start === -1 || end === -1 || end < start) return null
  return {
    header: lines[0] as string,
    brand: lines.slice(start + 1, end).join("\n").trim(),
    common: lines
      .slice(end + 1)
      .join("\n")
      .replace(/^\n+/, "")
      .trimEnd(),
  }
}

// 定位两段文本的首个差异行号（从 1 开始），便于直接把修复位置指给使用者
function firstDiffLine(expected: string, actual: string): number {
  const left = expected.split("\n")
  const right = actual.split("\n")
  let line = 0
  while (line < Math.max(left.length, right.length) && left[line] === right[line]) line += 1
  return line + 1
}

// 校验主题目录：入口与组件全文一致，custom.css 页头与公共段一致；品牌段自由
export function checkDocsTheme(themeDir: string, templateDir = defaultThemeTemplateDir()): ThemeCheckResult {
  const problems: string[] = []
  const templateCss = splitTheme(readTextFile(join(templateDir, "custom.css")))
  if (!templateCss) throw new Error(`主题模板缺少标记行：${join(templateDir, "custom.css")}`)
  // 模板首行必须与 THEME_VERSION 同步：write 把模板首行原样写给站点，只改常量时版本实际没变、也无处暴露
  if (templateCss.header !== HEADER) {
    problems.push(`模板版本标记与 THEME_VERSION 不一致（模板 ${templateCss.header}，期望 ${HEADER}）；同步模板首行`)
  }

  // 入口与组件逐字比对：站点定制应写进品牌段，其余按模板刷新
  for (const file of [...ROOT_FILES, ...COMPONENT_FILES]) {
    const target = join(themeDir, file)
    if (!existsSync(target)) {
      problems.push(`缺少 ${file}（执行 toolkit docs theme write 生成）：${target}`)
      continue
    }
    if (normalize(readTextFile(target)) !== normalize(readTextFile(join(templateDir, file)))) {
      problems.push(`${file} 与模板不一致（执行 toolkit docs theme write 刷新）`)
    }
  }

  const cssPath = join(themeDir, "custom.css")
  if (!existsSync(cssPath)) problems.push(`缺少 custom.css（执行 toolkit docs theme write 生成）：${cssPath}`)
  if (existsSync(cssPath)) {
    const site = splitTheme(readTextFile(cssPath))
    if (!site) {
      problems.push(`custom.css 缺少主题标记行（期望首行 ${HEADER}，并保留 brand-start / brand-end）`)
    } else if (site.header !== templateCss.header) {
      problems.push(`custom.css 版本标记落后（期望 ${HEADER}，实际 ${site.header}）；执行 toolkit docs theme write 刷新公共段`)
    } else if (site.common !== templateCss.common) {
      const line = firstDiffLine(templateCss.common, site.common)
      problems.push(`custom.css 公共规则与模板不一致（第 ${line} 行）；本站差异请写在 brand-start 与 brand-end 之间`)
    }
    if (site) {
      const legacy = Object.keys(LEGACY_BRAND_TOKENS).filter((token) => tokenPattern(token).test(site.brand))
      if (legacy.length > 0) {
        const replacements = legacy.map((token) => `${token} → ${LEGACY_BRAND_TOKENS[token]}`).join("、")
        problems.push(`custom.css 品牌段仍使用 1.x 令牌（${replacements}）；执行 toolkit docs theme write 迁移`)
      }
    }
  }
  return { ok: problems.length === 0, problems }
}

// 写入主题：已存在且含品牌段时保留品牌内容，只刷新页头与公共段
export function writeDocsTheme(
  themeDir: string,
  options: { force?: boolean; templateDir?: string } = {},
): ThemeWriteResult {
  const templateDir = options.templateDir ?? defaultThemeTemplateDir()
  const templateCss = readTextFile(join(templateDir, "custom.css"))
  const parsed = splitTheme(templateCss)
  if (!parsed) throw new Error(`主题模板缺少标记行：${join(templateDir, "custom.css")}`)

  const written: string[] = []
  const kept: string[] = []
  const backups: string[] = []
  mkdirSync(themeDir, { recursive: true })

  for (const file of [...ROOT_FILES, ...COMPONENT_FILES]) {
    const target = join(themeDir, file)
    const content = readTextFile(join(templateDir, file))
    // 入口文件可能被站点定制：内容与模板不同时先备份；组件属框架文件，按模板原样覆盖
    const customizable = (ROOT_FILES as readonly string[]).includes(file)
    if (customizable && existsSync(target) && normalize(readTextFile(target)) !== normalize(content)) {
      backups.push(backupFile(target))
    }
    mkdirSync(dirname(target), { recursive: true })
    writeFileAtomic(target, content)
    written.push(target)
  }

  const cssPath = join(themeDir, "custom.css")
  let brand = parsed.brand
  if (existsSync(cssPath)) {
    const existing = splitTheme(readTextFile(cssPath))
    if (existing) {
      brand = migrateBrandTokens(existing.brand)
      kept.push(cssPath)
    } else if (!options.force) {
      throw new Error(`custom.css 缺少主题标记行，无法保留品牌段；确认覆盖请加 --force：${cssPath}`)
    }
  }
  writeFileAtomic(cssPath, `${parsed.header}\n${BRAND_START}\n${brand}\n${BRAND_END}\n${parsed.common}\n`)
  written.push(cssPath)
  return { written, kept, backups }
}
