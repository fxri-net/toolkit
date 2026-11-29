---
"@fxri/toolkit": patch
---

- 修改：`usage data import` 按扩展名推断 json / jsonl，标准输入必须显式 `--format`，不再默认 jsonl
- 修改：JSON 导入剥离 BOM，文件与标准输入同口径
