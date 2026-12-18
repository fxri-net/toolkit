---
"@fxri/toolkit": patch
---

- 修复：rule compose 剪贴板不可用时跳过写入提示仍称已复制
- 修复：Linux 剪贴板复制在无头 / SSH 环境不可用，原生工具按显示环境选择并支持终端 OSC 52 回落
- 修复：Windows 原生剪贴板不可用时回落终端 OSC 52
