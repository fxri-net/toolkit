---
"@fxri/toolkit": patch
---

- 修改：`fxri-plan-task` 技能同步项目根口径——`task.dir` 相对基准改记为项目根（git 工作树 / 项目标志目录），子目录执行与仓库根一致
- 修改：`task check` 的「疑似分裂的项目产物 / 嵌套仓库」归入只报告清单，明确处置是合并旧落点或加 `--project`，没有单命令修复
- 优化：`fxri-plan-task` 版本 1.13.25 → 1.13.26，同步技能表与 CLI 快照
