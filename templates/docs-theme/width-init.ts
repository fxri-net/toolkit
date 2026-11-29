// 整站宽度偏好的首帧初始化：head 内联脚本在首次绘制前应用 html 类
// 避免「先按宽屏渲染、挂载后再收窄」的一次性跳变；存储键与 WidthToggle 共用

// 偏好存储键：与开关组件同一份，改名会同时影响读写两端
export const WIDTH_STORAGE_KEY = "fxri-site-width"

// 站点默认宽度：与 themeConfig.fxri.defaultWidth 取值一致
export type SiteWidth = "wide" | "narrow"

// 默认宽度唯一真源：站点配置的 themeConfig.fxri.defaultWidth 与 head 脚本都引用它
export const DEFAULT_WIDTH: SiteWidth = "wide"

// 生成可放进 head 的内联脚本：有本地选择时以本地为准，否则回落到站点默认值
export function widthInitScript(defaultWidth: SiteWidth = DEFAULT_WIDTH): string {
  return [
    "try{",
    `var stored=localStorage.getItem("${WIDTH_STORAGE_KEY}");`,
    `if(stored?stored==="narrow":"${defaultWidth}"==="narrow")document.documentElement.classList.add("fx-narrow");`,
    "}catch(e){}",
  ].join("")
}

// 生成完整的 head 条目：站点配置直接展开，避免手写标签结构与默认值
export function widthInitHeadEntry(defaultWidth: SiteWidth = DEFAULT_WIDTH): ["script", Record<string, never>, string] {
  return ["script", {}, widthInitScript(defaultWidth)]
}
