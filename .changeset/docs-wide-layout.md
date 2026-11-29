---
"@fxri/toolkit": patch
---

- 修改：文档站首页、文档页与顶栏共用同一框架宽度，正文不再单独设上限
- 新增：顶栏宽窄开关切换整站「宽屏 / 窄屏」两种框架宽度，窄屏模式整体收窄到 1280 并记忆偏好
- 新增：主题模板增加 `Layout.vue` 与 `components/WidthToggle.vue`，`docs theme check/write` 覆盖五个文件
- 新增：整站默认宽度可配（`themeConfig.fxri.defaultWidth`，缺省宽屏，用户本地选择优先）
- 新增：首页右侧可选流程卡（frontmatter `heroAside`，未配置保持单栏）与 `components/HeroAside.vue`
- 新增：首页双栏左侧自适应、右侧按 34% 比例分配，标题不再因固定文案列换行；< 960px 隐藏右侧卡片
- 修改：未发布批次内把 `themeConfig.fxri.defaultWidth` 的取值 `standard` 改为 `narrow`，与开关文案「宽屏 / 窄屏」一致
- 新增：文档站响应式规则（流式字号、卡片 1 / 2 / 4 列、代码块移动端字号）与首页 hero 移动端单列
- 新增：表格双形态组件，窄屏按列数卡片化或横向滚动并吸附首列，保留表格语义
- 文档：补整站宽窄模型、开关位置与形态、版本判定与下游升级说明
- 新增：概念「文档质量门」补整站宽窄切换变体
