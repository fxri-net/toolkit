// 文档站统一主题：校验 / 写入的行为边界与品牌段保护
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { checkDocsTheme, checkDocsWiring, writeDocsTheme, THEME_VERSION } from "../../docs/theme"
import { DEFAULT_WIDTH, widthInitHeadEntry, widthInitScript } from "../../../templates/docs-theme/width-init"
import { tempDir } from "../helpers"

// 临时主题目录：每个用例独立，避免互相污染
let dir: string

beforeEach(() => {
  dir = tempDir("fxts-tk-docs-theme-")
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

// 收集分发模板中的源码文件：守卫只约束随包下发的 .vue / .ts
function templateSources(sourceDir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    const full = join(sourceDir, entry.name)
    if (entry.isDirectory()) files.push(...templateSources(full))
    else if (entry.name.endsWith(".vue") || entry.name.endsWith(".ts")) files.push(full)
  }
  return files
}

// 扫描直接导入 vue 的语句，返回「文件:行号」便于定位
function findVueImports(files: string[]): string[] {
  const hits: string[] = []
  for (const file of files) {
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .forEach((line, index) => {
        if (/from\s+["']vue["']/.test(line)) hits.push(`${file}:${index + 1}`)
      })
  }
  return hits
}

describe("writeDocsTheme / checkDocsTheme", () => {
  it("空目录写入后校验通过，生成入口、切换组件与样式", () => {
    const result = writeDocsTheme(dir)
    expect(result.written).toHaveLength(9)
    expect(checkDocsTheme(dir)).toEqual({ ok: true, problems: [] })
  })

  it("覆盖自定义 index.ts 前先备份，原内容可读回", () => {
    writeDocsTheme(dir)
    const indexPath = join(dir, "index.ts")
    const template = readFileSync(indexPath, "utf8")
    const custom = `${template}\n// custom\n`
    writeFileSync(indexPath, custom)

    const result = writeDocsTheme(dir)
    expect(result.backups).toHaveLength(1)
    expect(readFileSync(result.backups[0]!, "utf8")).toBe(custom)
    expect(readFileSync(indexPath, "utf8")).toBe(template)
  })

  it("index.ts 与模板一致时不产生备份", () => {
    writeDocsTheme(dir)
    expect(writeDocsTheme(dir).backups).toEqual([])
  })

  it("自定义 Layout.vue 覆盖前备份，组件漂移可被校验发现", () => {
    writeDocsTheme(dir)
    const layoutPath = join(dir, "Layout.vue")
    writeFileSync(layoutPath, `${readFileSync(layoutPath, "utf8")}\n<!-- custom -->\n`)
    const togglePath = join(dir, "components", "WidthToggle.vue")
    writeFileSync(togglePath, `${readFileSync(togglePath, "utf8")}\n<!-- custom -->\n`)

    const drifted = checkDocsTheme(dir)
    expect(drifted.ok).toBe(false)
    expect(drifted.problems.join("\n")).toContain("components/WidthToggle.vue 与模板不一致")

    const result = writeDocsTheme(dir)
    expect(result.backups).toHaveLength(1)
    expect(result.backups[0]).toContain("Layout.vue.toolkit-backup-")
    expect(checkDocsTheme(dir).ok).toBe(true)
  })

  it("品牌段改动不影响校验，公共段改动会被行号定位", () => {
    writeDocsTheme(dir)
    const cssPath = join(dir, "custom.css")
    const original = readFileSync(cssPath, "utf8")

    // 品牌段：允许各站自留
    writeFileSync(cssPath, original.replace("--fx-accent: #4f5bd5;", "--fx-accent: #409eff;"))
    expect(checkDocsTheme(dir).ok).toBe(true)

    // 公共段：改动即漂移，须报出首个差异行
    writeFileSync(
      cssPath,
      original.replace(
        ".VPHero .name,\n.VPHero .text {\n  max-width: none;",
        ".VPHero .name,\n.VPHero .text {\n  max-width: 100%;",
      ),
    )
    const changed = checkDocsTheme(dir)
    expect(changed.ok).toBe(false)
    expect(changed.problems[0]).toContain("公共规则与模板不一致（第")
  })

  it("公共段 hero 标题与副标题默认整宽，不再保留固定宽度上限", () => {
    writeDocsTheme(dir)
    const css = readFileSync(join(dir, "custom.css"), "utf8")
    expect(css).toContain(".VPHero .name,\n.VPHero .text {\n  max-width: none;")
    expect(css).not.toContain("max-width: 720px;")
  })

  it("首页 hero 双栏由统一容器命中站点卡片，公共外壳与宽度令牌统一", () => {
    writeDocsTheme(dir)
    const layout = readFileSync(join(dir, "Layout.vue"), "utf8")
    expect(layout).toContain('<div class="fx-hero-card-slot">')
    expect(layout).toContain("frontmatter.heroCard?.component")
    expect(layout).not.toContain("HeroAside")
    const css = readFileSync(join(dir, "custom.css"), "utf8")
    expect(css).toContain(":has(.fx-hero-card-slot)")
    expect(css).toContain("minmax(320px, var(--fx-hero-card-width, 34%))")
    expect(css).not.toContain(":has(.fx-hero-aside")
    expect(css).toContain(".fx-hero-card {\n  width: 100%;\n  padding: 16px;")
    expect(css).toContain("border-radius: 16px;")
    expect(existsSync(join(dir, "components", "HeroAside.vue"))).toBe(false)
  })

  it("主题版本 2.10 已同步模板首行，品牌段可声明右侧宽度令牌", () => {
    writeDocsTheme(dir)
    expect(THEME_VERSION).toBe("2.10")
    const cssPath = join(dir, "custom.css")
    const css = readFileSync(cssPath, "utf8")
    expect(css.split("\n")[0]).toBe("/* fxri-docs-theme: 2.10 */")
    writeFileSync(cssPath, css.replace("--fx-hero-angle: 180deg;", "--fx-hero-angle: 180deg;\n  --fx-hero-card-width: 40%;"))
    expect(checkDocsTheme(dir).ok).toBe(true)
  })

  it("主题入口自动加载站点 site-theme 扩展，Layout 只渲染 heroCard.component 无默认卡回落", () => {
    writeDocsTheme(dir)
    const entry = readFileSync(join(dir, "index.ts"), "utf8")
    expect(entry).toContain('import.meta.glob("../site-theme/*.ts", { eager: true })')
    expect(entry).toContain("enhanceApp")
    const layout = readFileSync(join(dir, "Layout.vue"), "utf8")
    expect(layout).toContain("frontmatter.heroCard?.component")
    expect(layout).not.toContain("HeroAside")
    expect(layout).not.toContain("v-else")
  })

  it("品牌段出现选择器或普通属性时报错，令牌声明仍放行", () => {
    writeDocsTheme(dir)
    const cssPath = join(dir, "custom.css")
    const original = readFileSync(cssPath, "utf8")
    writeFileSync(
      cssPath,
      original.replace(
        "}\n/* fxri-docs-theme:brand-end */",
        "}\n.fx-diagram .fx-frame {\n  margin: 0;\n}\n/* fxri-docs-theme:brand-end */",
      ),
    )
    const result = checkDocsTheme(dir)
    expect(result.ok).toBe(false)
    expect(result.problems.join("\n")).toContain("品牌段只允许")
  })

  it("站点主题多出模板未分发的文件时报漂移", () => {
    writeDocsTheme(dir)
    mkdirSync(join(dir, "components", "site"), { recursive: true })
    writeFileSync(join(dir, "components", "site", "Only.vue"), "<template><div /></template>\n")
    const result = checkDocsTheme(dir)
    expect(result.ok).toBe(false)
    expect(result.problems.join("\n")).toContain("components/site/Only.vue")
  })

  it("缺少文件或缺少标记行时给出可执行的修复提示", () => {
    const empty = checkDocsTheme(dir)
    expect(empty.ok).toBe(false)
    expect(empty.problems.join("\n")).toContain("toolkit docs theme write")
    expect(empty.problems.join("\n")).toContain("Layout.vue")

    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "index.ts"), "")
    writeFileSync(join(dir, "custom.css"), ":root { --vp-c-brand-1: #000; }\n")
    const noMarker = checkDocsTheme(dir)
    expect(noMarker.ok).toBe(false)
    expect(noMarker.problems.join("\n")).toContain("缺少主题标记行")
  })

  it("刷新时保留既有品牌段，只替换公共段", () => {
    writeDocsTheme(dir)
    const cssPath = join(dir, "custom.css")
    writeFileSync(cssPath, readFileSync(cssPath, "utf8").replace("--fx-accent: #4f5bd5;", "--fx-accent: #409eff;"))
    writeFileSync(
      cssPath,
      readFileSync(cssPath, "utf8").replace(
        ".VPHero .name,\n.VPHero .text {\n  max-width: none;",
        ".VPHero .name,\n.VPHero .text {\n  max-width: 100%;",
      ),
    )

    const result = writeDocsTheme(dir)
    expect(result.kept).toContain(cssPath)
    const refreshed = readFileSync(cssPath, "utf8")
    expect(refreshed).toContain("--fx-accent: #409eff;")
    expect(refreshed).toContain(".VPHero .name,\n.VPHero .text {\n  max-width: none;")
    expect(checkDocsTheme(dir).ok).toBe(true)
  })

  it("版本标记落后时校验失败，--write 升级后保留品牌段", () => {
    writeDocsTheme(dir)
    const cssPath = join(dir, "custom.css")
    const legacy = readFileSync(cssPath, "utf8")
      .replace(`/* fxri-docs-theme: ${THEME_VERSION} */`, "/* fxri-docs-theme: 1.0 */")
      .replace("--fx-accent: #4f5bd5;", "--fx-accent: #409eff;")
    writeFileSync(cssPath, legacy)

    const before = checkDocsTheme(dir)
    expect(before.ok).toBe(false)
    expect(before.problems.join("\n")).toContain("版本标记落后")

    writeDocsTheme(dir)
    expect(readFileSync(cssPath, "utf8")).toContain("--fx-accent: #409eff;")
    expect(checkDocsTheme(dir).ok).toBe(true)
  })

  it("1.x 品牌令牌在 --check 报废弃，--write 改名并保留取值", () => {
    writeDocsTheme(dir)
    const cssPath = join(dir, "custom.css")
    const legacy = readFileSync(cssPath, "utf8")
      .replace("--fx-accent: #4f5bd5;", "--site-accent: #409eff;")
      .replace("--fx-accent-strong: #8a92ea;", "--site-glow: rgba(64, 158, 255, 0.18);")
      .replace("--fx-shadow: rgba(29, 33, 41, 0.08);", "--site-shadow: rgba(26, 111, 196, 0.16);")
      .replace("--fx-hero-angle: 180deg;", "--site-hero-angle: 120deg;")
    writeFileSync(cssPath, legacy)

    const before = checkDocsTheme(dir)
    expect(before.ok).toBe(false)
    expect(before.problems.join("\n")).toContain("1.x 令牌")

    writeDocsTheme(dir)
    const migrated = readFileSync(cssPath, "utf8")
    expect(migrated).toContain("--fx-accent: #409eff;")
    expect(migrated).toContain("--fx-accent-soft: rgba(64, 158, 255, 0.18);")
    expect(migrated).toContain("--fx-shadow: rgba(26, 111, 196, 0.16);")
    expect(migrated).toContain("--fx-hero-angle: 120deg;")
    expect(migrated).not.toContain("--site-")
    expect(checkDocsTheme(dir).ok).toBe(true)
  })

  it("无品牌标记的既有文件须显式 --force 才覆盖", () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "custom.css"), "/* 手写样式 */\n")
    expect(() => writeDocsTheme(dir)).toThrow("--force")
    expect(() => writeDocsTheme(dir, { force: true })).not.toThrow()
    expect(checkDocsTheme(dir).ok).toBe(true)
  })

  it("模板首行版本与 THEME_VERSION 不一致时校验失败", () => {
    const templateDir = tempDir("fxts-tk-docs-theme-tpl-")
    const realTemplate = join(process.cwd(), "templates", "docs-theme")
    mkdirSync(join(templateDir, "components"), { recursive: true })
    for (const file of [
      "index.ts",
      "Layout.vue",
      "components/WidthToggle.vue",
      "components/ResponsiveTables.vue",
      "markdown-tables.ts",
      "width-init.ts",
    ]) {
      writeFileSync(join(templateDir, file), readFileSync(join(realTemplate, file), "utf8"))
    }
    const staleCss = readFileSync(join(realTemplate, "custom.css"), "utf8").replace(
      `/* fxri-docs-theme: ${THEME_VERSION} */`,
      "/* fxri-docs-theme: 1.0 */",
    )
    writeFileSync(join(templateDir, "custom.css"), staleCss)

    writeDocsTheme(dir, { templateDir })
    const result = checkDocsTheme(dir, templateDir)
    expect(result.ok).toBe(false)
    expect(result.problems.join("\n")).toContain("模板版本标记与 THEME_VERSION 不一致")
    rmSync(templateDir, { recursive: true, force: true })
  })
})

describe("分发主题的依赖边界", () => {
  it("模板源码不直接导入 vue，下游无需声明该依赖", () => {
    const sourceDir = join(process.cwd(), "templates", "docs-theme")
    const hits = findVueImports(templateSources(sourceDir))
    expect(hits, `以下分发文件直接导入了 vue：${hits.join("、")}`).toEqual([])
  })

  it("守卫能识别注入的 vue 导入", () => {
    const fixture = tempDir("fxts-tk-docs-theme-vue-")
    try {
      writeFileSync(join(fixture, "Bad.vue"), "<script setup lang=\"ts\">\nimport { ref } from 'vue'\n</script>\n")
      expect(findVueImports(templateSources(fixture))).toHaveLength(1)
    } finally {
      rmSync(fixture, { recursive: true, force: true })
    }
  })
})

describe("默认宽度单源与站点接线", () => {
  it("默认宽度只由 DEFAULT_WIDTH 决定，head 条目复用同一默认值", () => {
    expect(DEFAULT_WIDTH).toBe("wide")
    expect(widthInitScript()).toBe(widthInitScript(DEFAULT_WIDTH))
    expect(widthInitHeadEntry()).toEqual(["script", {}, widthInitScript()])
  })

  it("站点配置注册表格插件与宽度脚本时无接线告警", () => {
    mkdirSync(join(dir, ".vitepress"), { recursive: true })
    writeFileSync(
      join(dir, ".vitepress", "config.mts"),
      [
        'import { fxriMarkdownTables } from "./theme/markdown-tables"',
        'import { DEFAULT_WIDTH, widthInitHeadEntry } from "./theme/width-init"',
        "export default {",
        "  markdown: { config: (md) => md.use(fxriMarkdownTables) },",
        "  head: [widthInitHeadEntry()],",
        "  themeConfig: { fxri: { defaultWidth: DEFAULT_WIDTH } },",
        "}",
      ].join("\n"),
    )
    expect(checkDocsWiring(dir)).toEqual({ checked: true, problems: [] })
  })

  it("缺少注册时给出可复制片段", () => {
    mkdirSync(join(dir, ".vitepress"), { recursive: true })
    writeFileSync(join(dir, ".vitepress", "config.mts"), "export default {}\n")
    const result = checkDocsWiring(dir)
    expect(result.checked).toBe(true)
    expect(result.problems).toHaveLength(3)
    expect(result.problems.join("\n")).toContain('import { fxriMarkdownTables } from "./theme/markdown-tables"')
    expect(result.problems.join("\n")).toContain('import { widthInitHeadEntry } from "./theme/width-init"')
    expect(result.problems.join("\n")).toContain("defaultWidth: DEFAULT_WIDTH")
  })

  it("缺少 themeConfig.fxri.defaultWidth 时单独告警", () => {
    mkdirSync(join(dir, ".vitepress"), { recursive: true })
    writeFileSync(
      join(dir, ".vitepress", "config.mts"),
      [
        'import { fxriMarkdownTables } from "./theme/markdown-tables"',
        'import { widthInitHeadEntry } from "./theme/width-init"',
        "export default {",
        "  markdown: { config: (md) => md.use(fxriMarkdownTables) },",
        "  head: [widthInitHeadEntry()],",
        "}",
      ].join("\n"),
    )
    const result = checkDocsWiring(dir)
    expect(result.checked).toBe(true)
    expect(result.problems).toHaveLength(1)
    expect(result.problems[0]).toContain("themeConfig.fxri.defaultWidth")
  })

  it("未找到站点配置时跳过接线检查", () => {
    expect(checkDocsWiring(dir)).toEqual({ checked: false, problems: [] })
  })
})
