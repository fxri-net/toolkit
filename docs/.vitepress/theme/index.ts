/// <reference types="vitepress/client" />
// 由 toolkit 分发的统一文档站主题入口：扩展默认主题并挂载宽窄切换
// 站点自定义主题扩展放 docs/.vitepress/site-theme/*.ts，默认导出 (app) => void，构建期自动加载
import DefaultTheme from "vitepress/theme"
import Layout from "./Layout.vue"
import "./custom.css"

type SiteThemeModule = { default?: (app: unknown) => void }

const siteThemeModules = import.meta.glob("../site-theme/*.ts", { eager: true }) as Record<string, SiteThemeModule>

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }: { app: unknown }) {
    for (const mod of Object.values(siteThemeModules)) mod.default?.(app)
  },
}
