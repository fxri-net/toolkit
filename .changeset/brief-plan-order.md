---
"@fxri/toolkit": patch
---

- 修改：进度简报改为计划顺序口径——进度 = 本行在计划中的顺序 / 计划行数，当前为本行与真实状态，下一步为计划里的下一行；不再统计收口率、不带任务行括号细分
- 修改：简报改由 `task archive` 成功时生成并打印，移除「提交」字段；`task commit` 只输出提交摘要，`TaskCommitResult` 的 `report` / `reportText`、待交付记录与 `task report --format json` 的 `commit` 字段一并移除
- 修改：`ArchiveResult` 增加 `archivedTasks`（本次真正写盘的任务键与归档块），批量归档按计划顺序升序逐条输出简报
- 修改：归档真实执行时逐条列出本次写入的任务键，与 `--dry-run` 的预演信息对齐
- 修改：迁移——按 `x/y` 当完成数使用的脚本需改；从 `task commit` 输出抓简报的调用方改读归档输出；待交付记录不再含 `commit`
