---
"@fxri/toolkit": patch
---

- 新增：`task export` 路径可选，省略或 `-` 输出到标准输出，`--format` 可覆盖扩展名
- 新增：`task import` 支持 `-` 从标准输入读取与 `--on-conflict rename/skip`，同名任务文件可按策略跳过
- 新增：`task export` / `task import` 在交互终端无参调用时进入向导，导入在写盘前确认（`--yes` 跳过）
- 新增：`usage data export` 支持位置参数与 `--format`、无参向导；`usage data import` 支持位置参数、`-` 标准输入与 `--format`（`--type` / `--file` 保留为旧写法）
