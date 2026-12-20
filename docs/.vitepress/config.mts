import { defineConfig, type DefaultTheme } from "vitepress"
import type { Plugin } from "vite"
import { DESCRIPTION } from "../../src/about"
import siteNav from "../site-nav.json"
import { fxriMarkdownTables } from "./theme/markdown-tables"
import { DEFAULT_WIDTH, widthInitHeadEntry } from "./theme/width-init"

// 站点基础路径：默认按 GitHub Pages 子路径 /toolkit/，其他部署场景经 VITEPRESS_BASE 环境变量覆盖
const base = process.env.VITEPRESS_BASE || "/toolkit/"

// GitHub 主仓库：社交链接与默认回链共用（对外主品牌渠道，不随部署平台变）
const githubRepo = "https://github.com/fxri-net/toolkit"

// 站点规范地址（sitemap hostname 与 og:image 用）与编辑回链仓库：默认 GitHub Pages / GitHub 主站，
// 其他部署场景经 SITE_URL / REPO_URL 环境变量注入（值由对应 CI/CD 变量提供，只出现在该站构建产物，
// 不进仓库源码）
const siteUrl = process.env.SITE_URL || "https://fxri-net.github.io" + base
const repo = process.env.REPO_URL || githubRepo

// 构建体积预算：常规 chunk 超过 500KB 仍告警；本地搜索索引单块按 1000KB 预算单独放行。
// 变更日志主页与历史归档页已在生成器里排除搜索索引，预算为概念页与文档增长留出余量。
const CHUNK_WARN_LIMIT = 500 * 1024
const SEARCH_INDEX_BUDGET = 1000 * 1024

// 体积守卫：搜索索引由 VitePress 生成为单个懒加载块，无法按业务代码拆分；
// 其他 chunk 仍按 500KB 告警，搜索索引超过预算直接失败，避免全局阈值掩盖回归。
function chunkBudgetPlugin(): Plugin {
  let isSsr = false
  return {
    name: "fxri-chunk-budget",
    apply: "build",
    configResolved(config) {
      isSsr = Boolean(config.build.ssr)
    },
    generateBundle(_options, bundle) {
      if (isSsr) return
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== "chunk") continue
        const size = Buffer.byteLength(output.code, "utf8")
        if (fileName.includes("localSearchIndex")) {
          if (size > SEARCH_INDEX_BUDGET) {
            this.error(`本地搜索索引 ${fileName} 超过 ${SEARCH_INDEX_BUDGET / 1024}KB 预算：请排除超长页面或调整预算`)
          }
          continue
        }
        if (size > CHUNK_WARN_LIMIT) {
          this.warn(`chunk ${fileName} 超过 ${CHUNK_WARN_LIMIT / 1024}KB（${Math.round(size / 1024)}KB）`)
        }
      }
    },
  }
}

export default defineConfig({
  lang: "zh-CN",
  // title 同时控制浏览器标签页与导航栏品牌名（logo 旁显示）
  title: "方弦工具集",
  // 内页标签统一为「当前页 - 方弦工具集」
  titleTemplate: ":title - 方弦工具集",
  description: DESCRIPTION,
  base,
  // 顶级开关：按 git 提交时间生成「最后更新于」（themeConfig.lastUpdated 仅控制文案）
  lastUpdated: true,
  // 表格在构建期完成移动端结构改写，首帧即终态；运行时组件只兜底动态插入的表格
  markdown: {
    config: (md) => md.use(fxriMarkdownTables),
  },
  head: [
    // 宽度偏好在首次绘制前应用；默认值与 themeConfig 共用 width-init 的 DEFAULT_WIDTH
    widthInitHeadEntry(),
    ["link", { rel: "icon", href: `${base}logo.png` }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:site_name", content: "方弦工具集" }],
    ["meta", { property: "og:title", content: "方弦工具集" }],
    ["meta", { property: "og:description", content: DESCRIPTION }],
    // og:image 必须为绝对地址，社交平台据此抓取分享卡片
    ["meta", { property: "og:image", content: `${siteUrl}og-image.png` }],
    ["meta", { property: "og:url", content: siteUrl }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ],
  // 生成 sitemap.xml；hostname 带 base 子路径，保证各页 URL 拼接正确；404 页只服务错误提示，不进站点地图
  sitemap: {
    hostname: siteUrl,
    // 兼容 cleanUrls 与默认 .html 两种产物写法；url 可能是绝对地址、带前导斜杠或裸路径
    transformItems: (items) => items.filter((item) => !/(^|\/)404(\.html)?$/.test(item.url)),
  },
  // 本地搜索索引按预算单独放行；其他 chunk 由 chunkBudgetPlugin 按 500KB 告警
  vite: {
    plugins: [chunkBudgetPlugin()],
    build: {
      chunkSizeWarningLimit: SEARCH_INDEX_BUDGET / 1024,
    },
  },
  themeConfig: {
    // 整站宽度默认值：取 width-init 的 DEFAULT_WIDTH（默认 wide），用户本地选择优先
    fxri: { defaultWidth: DEFAULT_WIDTH },
    // 导航栏 logo（字符串路径由 VitePress 自动拼接 base 前缀）
    logo: "/logo.png",
    // 导航与侧栏的唯一真源：docs/site-nav.json（toolkit docs nav check 按同一份数据校验）
    nav: siteNav.nav,
    sidebar: siteNav.sidebar,
    // 本地搜索 + 中文界面文案
    search: {
      provider: "local",
      options: {
        translations: {
          button: { buttonText: "搜索文档", buttonAriaLabel: "搜索文档" },
          modal: {
            noResultsText: "未找到相关结果",
            resetButtonTitle: "清除查询条件",
            footer: { selectText: "选择", navigateText: "切换", closeText: "关闭" },
          },
        },
      },
    },
    outline: { level: [2, 3], label: "本页目录" },
    docFooter: { prev: "上一篇", next: "下一篇" },
    lastUpdated: { text: "最后更新于" },
    // 页脚「在 GitHub 上编辑此页」跳转目标
    editLink: {
      pattern: `${repo}/edit/main/docs/:path`,
      text: "在 GitHub 上编辑此页",
    },
    // 全站页脚
    footer: {
      message: "MIT 开源协议",
      copyright: "Copyright © 2026 方弦工具集",
    },
    returnToTopLabel: "回到顶部",
    sidebarMenuLabel: "菜单",
    socialLinks: [{ icon: "github", link: githubRepo }],
  } as DefaultTheme.Config & { fxri?: { defaultWidth?: "wide" | "narrow" } },
})
