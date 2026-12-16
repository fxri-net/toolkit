---
"@fxri/toolkit": patch
---

- 修改：任务区默认目录由 `.tasks/` 改为 `.toolkit/task/`；`task.dir` 仍可配置自定义或外置路径
- 新增：未配置 `task.dir` 时旧 `.tasks/` 只读兼容参与读取合并（新目录优先），写入只落 `.toolkit/task/`；写旧目录任务时提示先运行 `toolkit upgrade`
- 新增：`toolkit upgrade` 新增 `project:task-dir-legacy`，合并旧任务区 active / archive（同名或同键冲突转人工），改写 `.prettierignore` 旧排除行与显式 `task.dir: .tasks`
- 修改：任务列表与归档块在时间并列时按稳定键定序，迁移合并产物与直接在 `.toolkit/task/` 新建一致
- 修改：项目公约旧载体（旧任务区 `conventions/`、`conventions.md` 及新默认任务区下的旧载体）只读兼容对齐任务区默认迁移；`.toolkit/charter/` 始终优先，新旧并存时旧载体不混入同层生效链
- 修改：`charter upgrade` 在任务区默认切换后仍能无参定位旧载体并迁移；目标已存在时继续拒绝自动合并转人工
- 修改：旧目录与旧公约载体只读兼容在 2.1 移除（2.0.x 保留并在告警、文档中写明）
