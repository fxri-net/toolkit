import { defineConfig } from "vitepress"
import siteNav from "../site-nav.json"
import { fxriMarkdownTables } from "./theme/markdown-tables"
import { DEFAULT_WIDTH, widthInitHeadEntry } from "./theme/width-init"

// 站点身份：替换成自己的名称与简介
const SITE_NAME = "<站点名称>"
const SITE_DESC = "<站点简介>"
// 部署子路径：GitHub Pages 项目站通常为 /<仓库名>/，根域名部署为 /
const base = process.env.VITEPRESS_BASE || "/<仓库名>/"
// 源码仓库地址：社交链接与编辑回链共用
const githubRepo = "https://github.com/<组织>/<仓库>"
// 站点规范地址（sitemap 与 og 标签用）；其他托管平台经环境变量注入
const siteUrl = process.env.SITE_URL || `https://<组织>.github.io${base}`
const repo = process.env.REPO_URL || githubRepo
// 编辑回链：GitLab 多一段 /-/
const editPath = repo.includes("gitlab") ? "/-/edit/main/docs/:path" : "/edit/main/docs/:path"

export default defineConfig({
  lang: "zh-CN",
  title: SITE_NAME,
  titleTemplate: `:title - ${SITE_NAME}`,
  description: SITE_DESC,
  base,
  lastUpdated: true,
  // 表格在构建期完成移动端结构改写，首帧即终态
  markdown: { config: (md) => md.use(fxriMarkdownTables) },
  head: [
    // 宽度偏好在首次绘制前应用；默认值与 themeConfig 共用 width-init 的 DEFAULT_WIDTH
    widthInitHeadEntry(),
    ["link", { rel: "icon", href: `${base}logo.png` }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:site_name", content: SITE_NAME }],
    ["meta", { property: "og:title", content: SITE_NAME }],
    ["meta", { property: "og:description", content: SITE_DESC }],
    // og:image 必须为绝对地址，社交平台据此抓取分享卡片
    ["meta", { property: "og:image", content: `${siteUrl}og-image.png` }],
    ["meta", { property: "og:url", content: siteUrl }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
  ],
  sitemap: {
    hostname: siteUrl,
    // 404 页只服务错误提示，不进站点地图
    transformItems: (items) => items.filter((item) => !/(^|\/)404(\.html)?$/.test(item.url)),
  },
  themeConfig: {
    // 宽度默认值取 width-init 的 DEFAULT_WIDTH，不在站点配置另写字面量
    fxri: { defaultWidth: DEFAULT_WIDTH },
    logo: "/logo.png",
    // 导航与侧栏的唯一真源：docs/site-nav.json（toolkit docs nav check 按同一份数据校验）
    nav: siteNav.nav,
    sidebar: siteNav.sidebar,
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
    editLink: {
      pattern: `${repo}${editPath}`,
      text: "在平台上编辑此页",
    },
    // 页脚与社交链接属站点身份，替换成自己的
    footer: {
      message: "<开源协议>",
      copyright: "Copyright © <年份> <作者>",
    },
    returnToTopLabel: "回到顶部",
    sidebarMenuLabel: "菜单",
    socialLinks: [{ icon: "github", link: githubRepo }],
  },
})
