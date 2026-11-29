---
"@fxri/toolkit": patch
---

- 修改：`task export --format` 与扩展名不一致时告警并写明实际格式
- 修改：`xlsx` 仅在标准输出为终端时拒绝，重定向到文件允许
- 修改：`usage data export/import` 的 `--format`/`--type`、位置参数/`--out`/`--file` 冲突时告警并写明生效项
- 修改：任务与使用数据的导入向导在 `--dry-run` 下使用「预演导入」确认文案
