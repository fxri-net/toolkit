---
"@fxri/toolkit": patch
---

- 修复：Windows 下 `task verify` 映射测试优先直接以 Node 启动本地 `vitest.mjs`，避免改动文件较多时参数超过 cmd.exe 长度限制
