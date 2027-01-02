---
"@fxri/toolkit": patch
---

- 修改：`history-compaction files` 的 `files` 改为范围内去重后的变更文件数（旧值为各提交变更文件数累加）
- 优化：登记核对改为一次 `git log` 批量取各提交正文与改动文件，替代逐提交多次 `git show`
