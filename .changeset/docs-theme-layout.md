---
"@fxri/toolkit": patch
---

- 修改：首页、文档页与顶栏共用同一框架宽度，正文不再单独设上限
- 新增：顶栏宽窄开关切换整站「宽屏 / 窄屏」，窄屏收窄到 1280 并记忆偏好；< 1024px 隐藏
- 新增：默认宽度可配（`themeConfig.fxri.defaultWidth`）；首页右侧可选 `heroAside`；双栏左自适应右 34%，< 960px 单列且展示不隐藏
- 新增：文档站响应式规则（流式字号、卡片 1 / 2 / 4 列、移动端代码字号）
- 新增：表格最终形态——桌面数据表外壳，移动 2 列定义行 / 3–6 列记录卡，> 6 列横滑兜底；修复多段内联代码被拆碎
- 新增：全站间距刻度与「文字流 / 背景表面」两轨规则，移动端表面内缩；折叠块 summary 最小高 44px
- 修复：768px 顶栏「更多」菜单的 6px 横向溢出
- 新增：主题模板 `Layout.vue`、`WidthToggle.vue`、`HeroAside.vue`、`ResponsiveTables.vue`，`docs theme check/write` 覆盖六个文件
