---
"@fxri/toolkit": patch
---

- 修复：归档块标题后缺空行的渲染问题，`task normalize` 可检出并修复
- 新增：`toolkit concept route` 按用户原话路由概念，补全路由语料与全概念覆盖门禁
- 修改：`fxri-base-adoption` 第一步改为先路由再浏览，未匹配才回落 `concept list`
- 修改：`fxri-base-adoption` 评估阶段须先取概念步骤，修正 `history-compaction` 的参考实现映射
- 新增：文档可读性检查增加标题前后空行校验，覆盖 README、AGENTS、SPEC、docs 与 skills
