---
"@fxri/toolkit": patch
---

- 重大：移除 `task init` / `task check` / `task` / `task list` / `task stats` 的 `--workspace`，改为按当前上下文自动判定；迁移方式：原命令直接去掉该参数（工作区根自动批量或聚合，项目内自动单项目）
- 新增：工作区根下 `task` / `task list` / `task stats` 自动逐项目聚合，`task init` / `task check` 自动逐项目执行；`--project` 可收窄到单仓
- 修复：`release`、`privacy scan`、`convention status` 等命令在工作区根按项目上下文选仓，不再按执行目录解析项目与任务区
- 修改：计划表改为每个任务都出表，`task add` 一律要求 `--plan-hash` 登记
- 优化：任务区项目登记改用远端标识或相对路径，自动清理失效条目，登记文件损坏时在 `task check` 给出软告警
- 修复：批量命令与 `--project` 按各仓自己的 `task.dir` 解析任务区，不再沿用执行目录配置
