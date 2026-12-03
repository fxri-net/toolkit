---
"@fxri/toolkit": patch
---

- 修改：`release audit`、变更集概览与 `task check` 拒绝 `consolidated-*` 聚合文件，命中即报错并要求恢复原文件
- 修改：变更集润色必须在各自文件内完成，保留文件身份与任务 / 对象关联，禁止把多个变更集合并成聚合文件
