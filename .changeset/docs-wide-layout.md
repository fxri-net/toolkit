---
"@fxri/toolkit": patch
---

- 修改：文档站首页、文档页与顶栏共用同一框架宽度，正文不再单独设上限
- 新增：顶栏宽窄开关切换整站「宽屏 / 标准」两种框架宽度，标准模式整体收窄到 1280 并记忆偏好
- 新增：主题模板增加 `Layout.vue` 与 `components/WidthToggle.vue`，`docs theme check/write` 覆盖五个文件
- 新增：整站默认宽度可配（`themeConfig.fxri.defaultWidth`，缺省宽屏，用户本地选择优先）
- 新增：首页右侧可选流程卡（frontmatter `heroAside`，未配置保持单栏）与 `components/HeroAside.vue`
- 文档：补整站宽窄模型、开关位置与形态、版本判定与下游升级说明
- 新增：概念「文档质量门」补整站宽窄切换变体
