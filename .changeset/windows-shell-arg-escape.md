---
"@fxri/toolkit": patch
---

- 修复：Windows 下验收命令的 shell 参数统一转义，阻止含元字符的参数被 cmd.exe 二次解析
