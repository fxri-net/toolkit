---
"@fxri/toolkit": patch
---

- 优化：`task verify` 文本模式实时输出步骤进度与子命令日志到 stderr，长步骤静默时输出心跳提示；`--format json` 保持 stdout 只输出 JSON
