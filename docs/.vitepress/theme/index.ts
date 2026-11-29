// 由 toolkit 分发的统一文档站主题入口：扩展默认主题并挂载宽窄切换
import DefaultTheme from "vitepress/theme"
import Layout from "./Layout.vue"
import "./custom.css"

export default {
  extends: DefaultTheme,
  Layout,
}
