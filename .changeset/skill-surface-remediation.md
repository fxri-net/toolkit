---
"@fxri/toolkit": patch
---

- 修改：`fxri-plan-task` 版本行与其余技能统一；`fxri-base-adoption`、`fxri-plan-review` 补分诊表；`fxri-base-encoding`、`fxri-plan-recap`、`fxri-plan-review`、`fxri-plan-task`、`fxri-release-changelog` 补显式退出条件
- 修改：`fxri-base-safety`、`fxri-writing-skill`、`fxri-plan-task`、`fxri-base-adoption` 补触发词覆盖；`fxri-base-adoption`、`fxri-test-tty` 边界用词统一「不适用于」；`fxri-plan-review`、`fxri-plan-recap` 补跨技能降级句
- 修复：退出句统一放在分诊表之后，`fxri-base-safety` 补退出句，`fxri-writing-docs` 措辞统一为「不必读完」
- 文档：`skill lint` 帮助补「任务区路径」检查项；任务区配置页与 README 能力矩阵改用「任务区（默认 `.tasks/`）」表述
