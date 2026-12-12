---
"@fxri/toolkit": patch
---

- 新增：`skill lint` 检查任务区路径写法，技能正文出现 `.tasks` 字面且未声明默认值时按错误处理
- 修改：`fxri-plan-task`、`fxri-plan-review`、`fxri-release-changelog`、`fxri-base-adoption`、`fxri-base-safety` 的任务区路径改为 `<任务区>/…`，默认值只在定义处声明一次
- 文档：`skill lint` 命令页补「任务区路径」检查项
