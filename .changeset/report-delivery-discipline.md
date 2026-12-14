---
"@fxri/toolkit": patch
---

- 修改：`fxri-plan-task` 明确 `--pasted` 只校验正文逐字一致，是完整性门禁，不证明正文已贴入回复或用户已读
- 修改：简报须在 `task commit` 同一条回复先贴出正文，再运行 `task report <键> --shown --pasted "<正文>"`；不得用 shell 传参替代贴出
- 修改：结束汇报贴完即本轮最后一次工具调用；任务文档同步交付口径与中间简报确认后的续跑边界
