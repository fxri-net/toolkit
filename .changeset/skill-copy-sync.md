---
"@fxri/toolkit": patch
---

- 修复：计划表结构校验只约束执行态（进行中 / 阻塞）任务，搁置 / 待办任务不再因旧计划缓存被 `task check` 误报
- 修改：`task update --status 进行中` 仍在开工时校验七列结构、整表预建档与最新哈希
- 优化：`skill lint` 增加 description 长度 ≤400 与「唯一不覆盖」段检查
- 文档：`task check` 的计划表检查、`--plan-only` 与聚合变更集拒绝写入配置页
