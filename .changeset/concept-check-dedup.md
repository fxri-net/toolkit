---
"@fxri/toolkit": patch
---

- 修改：`history-compaction check` 的 `files` / `checked` / `skipped` 改为按去重文件计数（同一路径跨提交只计一次）；旧值为逐提交整树出现次数，读取旧数值的脚本会变小
- 优化：首个提交后只读取各提交变更文件，解析按文件内容去重；`.mjs` 语法检查改用项目内 TypeScript，缺失时回退 Node 检查
