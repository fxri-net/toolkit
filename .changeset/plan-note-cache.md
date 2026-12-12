---
"@fxri/toolkit": patch
---

- 新增：`task plan` 输出 `notePath`，计划便笺落 `.toolkit/cache/plan/<日期>-<哈希>.note`，可写目标、决策、待答与风险
- 修改：`clean` 回收计划便笺；技能解除「计划表是唯一可见内容」的限制
- 文档：`task` 命令页与任务指南补充 `notePath` 与便笺生命周期，AGENTS 写明计划不入库
- 修复：计划结束清理与租约清扫补齐计划便笺，避免 `.note` 残留；模板指针与清理文档同步
- 优化：便笺租约跟随计划表重印续租；`task plan` 帮助补 `notePath`，kind 清单移除未登记的 `plan-latest`
