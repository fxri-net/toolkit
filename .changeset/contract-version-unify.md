---
"@fxri/toolkit": patch
---

- 修改：规则清单、规则组合缓存、接入勾选记忆与文档站本地记忆统一使用 `schemaVersion: "1.0"`，读取兼容旧 `schema` 并自动回写
- 修复：JSON 信封文档把 `schemaVersion` 误写为数字 `1`，与实现的两位字符串不一致
- 文档：conventions C-61 补齐条文并明确结构判别位同样使用 `schemaVersion`
