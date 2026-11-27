---
"@fxri/toolkit": patch
---

- 修复：环境变量 `FX_TOOLKIT_PROJECT` 与 `--project` 同口径校验，路径不存在或非目录时报错退出，不再静默生效
