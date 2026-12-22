// 文档站导航校验：数据契约优先，每条规则至少一正一反
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { checkDocsNav, CONFIG_FILES, isDirectoryLinkWithoutSlash } from "../../docs/nav"
import { formatSiteNavText } from "../../docs/nav-format"
import { tempDir } from "../helpers"

// 临时文档目录：每个用例独立，避免互相污染
let dir: string

beforeEach(() => {
  dir = tempDir("fxts-tk-docs-nav-")
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

// 合法最小站点：顶栏两项、侧栏一组、404 带 search: false
const MINIMAL = {
  nav: [
    { text: "快速开始", link: "/start" },
    {
      text: "帮助",
      items: [
        { text: "常见问题", link: "/faq" },
        { text: "更新日志", link: "/changelog" },
      ],
    },
  ],
  sidebar: [{ text: "开始", items: [{ text: "首页", link: "/" }] }],
}

// 超过 12000 字符的页面内容：行数很少但字符数超限，验证只按字符判定
function longPage(): string {
  return `${Array.from({ length: 121 }, (_, index) => `${index} ${"字".repeat(100)}`).join("\n")}\n`
}

// 按导航数据补齐目标页：新链接规则要求站内链接都有对应页面
function ensurePages(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) ensurePages(item)
    return
  }
  if (typeof node !== "object" || node === null) return
  const record = node as Record<string, unknown>
  if (typeof record.link === "string") {
    const target = record.link.split("#")[0] as string
    if (target && !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith("//")) {
      const rel = target.startsWith("/") ? target.slice(1) : target
      const file = rel.endsWith("/") || rel === "" ? join(rel, "index.md") : `${rel}.md`
      const full = join(dir, file)
      mkdirSync(dirname(full), { recursive: true })
      if (!existsSync(full)) writeFileSync(full, "# 页面\n")
    }
  }
  for (const value of Object.values(record)) ensurePages(value)
}

// 写入站点数据、404 页与引用数据的站点配置
function writeSite(nav: unknown, notFound = "---\nsearch: false\n---\n\n# 页面未找到\n", createPages = true): void {
  writeFileSync(join(dir, "site-nav.json"), formatSiteNavText(nav))
  writeFileSync(join(dir, "404.md"), notFound)
  mkdirSync(join(dir, ".vitepress"), { recursive: true })
  writeFileSync(
    join(dir, ".vitepress", "config.mts"),
    "import siteNav from '../../site-nav.json'\nexport default { themeConfig: { nav: siteNav.nav, sidebar: siteNav.sidebar } }\n",
  )
  if (createPages) ensurePages(nav)
}

// 取问题 id 集合，断言不必依赖文案详略
function ids(): string[] {
  return checkDocsNav(dir).problems.map((problem) => problem.id)
}

describe("checkDocsNav", () => {
  it("合法数据通过，返回顶栏与侧栏计数", () => {
    writeSite(MINIMAL)
    const result = checkDocsNav(dir)
    expect(result.ok).toBe(true)
    expect(result.problems).toEqual([])
    expect(result.navCount).toBe(2)
    expect(result.sidebarCount).toBe(1)
  })

  it("多行叶子对象报 nav/item-format 告警，紧凑与 CRLF 换行不报", () => {
    writeSite(MINIMAL)
    writeFileSync(join(dir, "site-nav.json"), `${JSON.stringify(MINIMAL, null, 2)}\n`)
    const problem = checkDocsNav(dir).problems.find((item) => item.id === "nav/item-format")
    expect(problem?.level).toBe("warn")
    expect(problem?.message).toContain("toolkit docs nav format")

    writeFileSync(join(dir, "site-nav.json"), formatSiteNavText(MINIMAL).replace(/\n/g, "\r\n"))
    expect(ids()).not.toContain("nav/item-format")
  })

  it("itemFormat 为 project 或规则关闭时跳过排版规则", () => {
    writeSite(MINIMAL)
    writeFileSync(join(dir, "site-nav.json"), `${JSON.stringify(MINIMAL, null, 2)}\n`)
    expect(checkDocsNav(dir, { config: { itemFormat: "project" } }).problems.map((problem) => problem.id)).not.toContain("nav/item-format")
    expect(checkDocsNav(dir, { rules: { "nav/item-format": "off" } }).problems.map((problem) => problem.id)).not.toContain("nav/item-format")
  })

  it("缺少 site-nav.json 时提示迁移，不静默回退源码解析", () => {
    expect(checkDocsNav(dir).ok).toBe(false)
    expect(checkDocsNav(dir).problems[0]?.id).toBe("nav/file-missing")
    expect(checkDocsNav(dir).problems[0]?.message).toContain("site-nav.json")
  })

  it("站点配置缺失时报配置未接线并给出 import 片段", () => {
    writeFileSync(join(dir, "site-nav.json"), JSON.stringify(MINIMAL))
    writeFileSync(join(dir, "404.md"), "---\nsearch: false\n---\n\n# 页面未找到\n")
    const problem = checkDocsNav(dir).problems.find((item) => item.id === "nav/config-not-wired")
    expect(problem?.message).toContain("import nav from '../site-nav.json'")
  })

  it("顶栏超过 5 项时报错", () => {
    writeSite({
      ...MINIMAL,
      nav: [
        { text: "快速开始", link: "/start" },
        { text: "指南", link: "/guide" },
        { text: "参考", link: "/api" },
        { text: "原理", link: "/design" },
        { text: "升级", link: "/upgrade" },
        { text: "帮助", items: [{ text: "常见问题", link: "/faq" }] },
      ],
    })
    expect(ids()).toContain("nav/max-items")
    expect(checkDocsNav(dir).problems.find((p) => p.id === "nav/max-items")?.message).toContain("toolkit config set docs.nav.maxItems")
  })

  it("首项与末项不是快速开始 / 帮助时报错", () => {
    writeSite({
      ...MINIMAL,
      nav: [
        { text: "概览", link: "/" },
        { text: "关于", link: "/about" },
      ],
    })
    expect(ids()).toContain("nav/first-item")
    expect(ids()).toContain("nav/last-item")
  })

  it("帮助下拉缺少必备项时报错，帮助为直链时同样报错", () => {
    writeSite({
      ...MINIMAL,
      nav: [{ text: "快速开始", link: "/start" }, { text: "帮助", items: [{ text: "更新日志", link: "/changelog" }] }],
    })
    expect(ids()).toContain("nav/help-children")

    writeSite({ ...MINIMAL, nav: [{ text: "快速开始", link: "/start" }, { text: "帮助", link: "/faq" }] })
    expect(ids()).toContain("nav/help-children")
  })

  // 显示单位：CJK 按字、空格分词语言按词，混合名两者相加；阈值 4 个单位
  it("分组名按显示单位计：中文、英文与混合名各自判定边界", () => {
    writeSite({ ...MINIMAL, sidebar: [{ text: "快速开始指南", items: [{ text: "首页", link: "/" }] }] })
    expect(ids()).toContain("nav/group-name-length")

    writeSite({ ...MINIMAL, sidebar: [{ text: "开始指南", items: [{ text: "首页", link: "/" }] }] })
    expect(ids()).not.toContain("nav/group-name-length")

    writeSite({ ...MINIMAL, sidebar: [{ text: "Getting Started", items: [{ text: "Home", link: "/" }] }] })
    expect(ids()).not.toContain("nav/group-name-length")

    writeSite({ ...MINIMAL, sidebar: [{ text: "Getting Started Guide And More", items: [{ text: "Home", link: "/" }] }] })
    expect(ids()).toContain("nav/group-name-length")

    writeSite({ ...MINIMAL, sidebar: [{ text: "CLI 与 API", items: [{ text: "首页", link: "/" }] }] })
    expect(ids()).not.toContain("nav/group-name-length")

    writeSite({ ...MINIMAL, sidebar: [{ text: "API 参考与内核", items: [{ text: "首页", link: "/" }] }] })
    expect(ids()).toContain("nav/group-name-length")
  })

  it("结构不符 schema 时报出字段路径，并跳过后续规则", () => {
    writeSite({ nav: "字符串", sidebar: [] })
    const result = checkDocsNav(dir)
    expect(result.ok).toBe(false)
    expect(result.problems.every((problem) => problem.id === "nav/schema-invalid")).toBe(true)
    expect(result.problems.map((problem) => problem.message).join("\n")).toContain("site-nav.nav")

    // 键名拼错要当场拒绝，否则该条目会静默失效
    writeSite({ ...MINIMAL, nav: [{ text: "快速开始", linkk: "/start" }] })
    expect(checkDocsNav(dir).problems.map((problem) => problem.message).join("\n")).toContain("未知字段 linkk")
  })

  it("404 页缺失或缺 search: false 时报错", () => {
    writeSite(MINIMAL)
    rmSync(join(dir, "404.md"))
    expect(ids()).toContain("nav/not-found-page")

    writeSite(MINIMAL, "---\ntitle: 页面未找到\n---\n\n# 页面未找到\n")
    expect(ids()).toContain("nav/not-found-page")
  })

  it("顶栏下拉支持二级分组，分组名同样受字数限制", () => {
    writeSite({
      ...MINIMAL,
      nav: [
        { text: "快速开始", link: "/start" },
        {
          text: "参考",
          items: [
            { text: "内核", items: [{ text: "装配", link: "/kernel" }] },
            { text: "数据", items: [{ text: "参数", link: "/param" }] },
          ],
        },
        { text: "帮助", items: [{ text: "常见问题", link: "/faq" }, { text: "更新日志", link: "/changelog" }] },
      ],
    })
    expect(checkDocsNav(dir).ok).toBe(true)

    writeSite({
      ...MINIMAL,
      nav: [
        { text: "快速开始", link: "/start" },
        { text: "参考", items: [{ text: "内核与装配", items: [{ text: "装配", link: "/kernel" }] }] },
        { text: "帮助", items: [{ text: "常见问题", link: "/faq" }, { text: "更新日志", link: "/changelog" }] },
      ],
    })
    expect(ids()).toContain("nav/group-name-length")
  })

  it("允许 VitePress 官方导航字段，不再判为未知字段", () => {
    writeSite({
      ...MINIMAL,
      nav: [
        { text: "快速开始", link: "/start", activeMatch: "/start", target: "_self", rel: "noopener", noIcon: true },
        { text: "帮助", items: [{ text: "常见问题", link: "/faq", target: "_blank" }, { text: "更新日志", link: "/changelog" }] },
      ],
      sidebar: [{ text: "开始", items: [{ text: "首页", link: "/", base: "/", docFooterText: "开始页", rel: "prev" }] }],
    })
    expect(checkDocsNav(dir).problems).toEqual([])
  })

  it("schema 使用未支持的关键字时报错，不静默忽略", () => {
    writeSite(MINIMAL)
    const schemaFile = join(dir, "schema.json")
    writeFileSync(
      schemaFile,
      JSON.stringify({
        type: "object",
        properties: { nav: { type: "array", items: { type: "object", pattern: "^x" } } },
      }),
    )
    const result = checkDocsNav(dir, { schemaFile })
    expect(result.ok).toBe(false)
    expect(result.problems.map((problem) => problem.message).join("\n")).toContain("未支持的关键字 pattern")
  })

  it("侧栏支持对象形态，各路径分组都参与命名校验", () => {
    writeSite({
      ...MINIMAL,
      sidebar: { "/": [{ text: "开始", items: [{ text: "首页", link: "/" }] }], "/guide/": [{ text: "指南", items: [{ text: "手册", link: "/guide/x" }] }] },
    })
    expect(checkDocsNav(dir).ok).toBe(true)

    writeSite({
      ...MINIMAL,
      sidebar: { "/": [{ text: "快速开始指南", items: [{ text: "首页", link: "/" }] }] },
    })
    expect(ids()).toContain("nav/group-name-length")
  })

  it("locales 形态：未声明的语言包只给 warn，不套中文口径", () => {
    const multi = {
      locales: {
        root: MINIMAL,
        en: {
          nav: [
            { text: "Getting Started", link: "/en/start" },
            { text: "Help", items: [{ text: "FAQ", link: "/en/faq" }, { text: "Changelog", link: "/en/changelog" }] },
          ],
          sidebar: [{ text: "Start", items: [{ text: "Home", link: "/en/" }] }],
        },
      },
    }
    writeSite(multi)
    const fallback = checkDocsNav(dir)
    expect(fallback.ok).toBe(true)
    expect(fallback.problems.map((problem) => problem.id)).toContain("nav/locale-unconfigured")
    expect(fallback.problems.map((problem) => problem.id)).not.toContain("nav/first-item")

    const configured = checkDocsNav(dir, {
      config: { locales: { en: { firstItem: "Getting Started", lastItem: "Help", helpChildren: ["FAQ", "Changelog"] } } },
    })
    expect(configured.ok).toBe(true)
    expect(configured.localeCount).toBe(2)
    expect(configured.problems.map((problem) => problem.id)).not.toContain("nav/locale-unconfigured")
  })

  it("站点配置未引用 site-nav.json 时报错，引用后通过", () => {
    writeSite(MINIMAL)
    writeFileSync(join(dir, ".vitepress", "config.mts"), "import { defineConfig } from 'vitepress'\nexport default defineConfig({})\n")
    expect(ids()).toContain("nav/config-not-wired")
    expect(checkDocsNav(dir, { rules: { "nav/config-not-wired": "off" } }).ok).toBe(true)

    writeFileSync(join(dir, ".vitepress", "config.mts"), "import siteNav from '../../site-nav.json'\nexport default { themeConfig: siteNav }\n")
    expect(ids()).not.toContain("nav/config-not-wired")
  })

  it("侧栏分组允许 collapsed，与 VitePress 官方字段一致", () => {
    writeSite({
      ...MINIMAL,
      sidebar: [{ text: "开始", collapsed: false, items: [{ text: "首页", link: "/" }] }],
    })
    expect(checkDocsNav(dir).problems).toEqual([])
  })

  it("单页正文超过 12000 字符只告警，不影响通过", () => {
    writeSite(MINIMAL)
    writeFileSync(join(dir, "long.md"), longPage())
    const result = checkDocsNav(dir)
    expect(result.ok).toBe(true)
    expect(result.problems.map((problem) => problem.id)).toContain("nav/page-size")
    expect(result.problems.every((problem) => problem.level === "warn")).toBe(true)
    expect(result.problems.find((problem) => problem.id === "nav/page-size")?.message).toContain("字符")
  })

  // 更新日志按主版本分页后归档到 changelog/ 目录：默认豁免须覆盖整目录，避免每个版本页各报一次
  it("页面体量豁免默认覆盖 changelog/ 归档目录", () => {
    writeSite(MINIMAL)
    mkdirSync(join(dir, "changelog"), { recursive: true })
    writeFileSync(join(dir, "changelog", "1.x.md"), longPage())
    expect(ids()).not.toContain("nav/page-size")
  })

  it("页面体量豁免支持相对路径前缀，自定义目录整目录跳过", () => {
    writeSite(MINIMAL)
    mkdirSync(join(dir, "archive"), { recursive: true })
    writeFileSync(join(dir, "archive", "v1.md"), longPage())
    writeFileSync(join(dir, "guide.md"), longPage())
    expect(ids()).toContain("nav/page-size")

    const result = checkDocsNav(dir, { pages: { exclude: ["changelog.md", "archive/"] } })
    const flagged = result.problems.filter((problem) => problem.id === "nav/page-size").map((problem) => problem.file)
    expect(flagged.some((file) => file.includes("archive/"))).toBe(false)
    expect(flagged.some((file) => file.endsWith("guide.md"))).toBe(true)
  })

  // 依赖目录下的 md 不是站点页面：即便超长也不该计入体量告警（vendor 常被提交进版本库的 PHP 项目同样适用）
  it("依赖与产物目录下的 md 不计入页面体量", () => {
    writeSite(MINIMAL)
    const long = `${Array.from({ length: 301 }, (_, index) => `第 ${index} 行`).join("\n")}\n`
    for (const sub of ["vendor/acme/pkg", "node_modules/lib", "dist"]) {
      mkdirSync(join(dir, sub), { recursive: true })
      writeFileSync(join(dir, sub, "CHANGELOG.md"), long)
    }
    expect(ids()).not.toContain("nav/page-size")
  })

  // 候选清单按优先级取首个命中，重复项会让「优先级」失去意义
  it("站点配置候选文件名清单无重复项", () => {
    expect(new Set(CONFIG_FILES).size).toBe(CONFIG_FILES.length)
    expect(CONFIG_FILES[0]).toBe("config.mts")
  })
})

// 站内链接：存在性与目录页尾斜杠；外链与锚点不参与
describe("docs nav：站内链接", () => {
  it("缺页报 nav/link-missing", () => {
    writeSite(
      {
        nav: [{ text: "快速开始", link: "/start" }, { text: "帮助", items: [{ text: "常见问题", link: "/missing" }] }],
        sidebar: [{ text: "开始", items: [{ text: "首页", link: "/" }] }],
      },
      undefined,
      false,
    )
    writeFileSync(join(dir, "start.md"), "# 快速开始\n")
    writeFileSync(join(dir, "index.md"), "# 首页\n")
    expect(ids()).toContain("nav/link-missing")
  })

  it("目录页缺尾斜杠报 nav/link-slash", () => {
    writeSite(
      {
        nav: [{ text: "快速开始", link: "/start" }, { text: "帮助", items: [{ text: "常见问题", link: "/guide" }] }],
        sidebar: [{ text: "开始", items: [{ text: "首页", link: "/" }] }],
      },
      undefined,
      false,
    )
    writeFileSync(join(dir, "start.md"), "# 快速开始\n")
    writeFileSync(join(dir, "index.md"), "# 首页\n")
    mkdirSync(join(dir, "guide"), { recursive: true })
    writeFileSync(join(dir, "guide", "index.md"), "# 指南\n")
    expect(ids()).toContain("nav/link-slash")
  })

  it("目录页带尾斜杠、外链与纯锚点放行", () => {
    writeSite(
      {
        nav: [{ text: "快速开始", link: "/start" }, { text: "帮助", link: "/guide/" }],
        sidebar: [{ text: "开始", items: [{ text: "外部", link: "https://example.com" }, { text: "锚点", link: "#local" }] }],
      },
      undefined,
      false,
    )
    writeFileSync(join(dir, "start.md"), "# 快速开始\n")
    mkdirSync(join(dir, "guide"), { recursive: true })
    writeFileSync(join(dir, "guide", "index.md"), "# 指南\n")
    expect(ids().filter((id) => id.startsWith("nav/link-"))).toEqual([])
  })
})

// 目录页链接尾斜杠：VitePress 对非斜杠链接补 .html，目录页产物会不可达
describe("docs nav：目录页链接形态", () => {
  it("目录页缺尾斜杠判为不合规，带斜杠与具体页面放行", () => {
    expect(isDirectoryLinkWithoutSlash("/guide", "docs/guide/index.md")).toBe(true)
    expect(isDirectoryLinkWithoutSlash("/guide/", "docs/guide/index.md")).toBe(false)
    expect(isDirectoryLinkWithoutSlash("/guide/tasks", "docs/guide/tasks.md")).toBe(false)
    expect(isDirectoryLinkWithoutSlash("/guide/#小节", "docs/guide/index.md")).toBe(false)
  })
})
