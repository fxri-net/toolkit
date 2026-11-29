---
"@fxri/toolkit": patch
---

- 优化：文档站主题分发不再直接依赖 `vue`，下游无需声明 `vue` / `vue-tsc`
- 优化：新增模板守卫测试，分发源码出现 `vue` 导入时门禁失败
