---
"@fxri/toolkit": patch
---

- 修改：`task verify` 的测试映射按主题补显式别名（文本判据模块 → bom-fix、技能目录比对 → skills，收窄后补齐 privacy-paths、scope-edit、scope-resolve、scope-plan、skills 等），改动这些模块时自动带出真实覆盖
- 修改：`task-` 前缀测试候选只在 `src/tasks/` 生效，非任务域同名模块不再吸附任务区用例，也不再静默落入未映射
