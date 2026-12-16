---
"@fxri/toolkit": patch
---

- 修复：`task commit` 的 `-m` 可重复传入，首条作标题、其余按顺序以空行拼接为正文；重复传参不再静默丢弃标题
