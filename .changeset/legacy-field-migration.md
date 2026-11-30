---
"@fxri/toolkit": patch
---

- 新增：`task normalize --fix` 顺带迁移任务档旧字段名，`> 授权：` 改为 `> 需求来源：`、`> 执行授权：` 改为 `> 开工凭据：`；检查模式只报可修，输出附迁移行数与文件数
- 新增：`toolkit upgrade` 增项目层自动项 `project:task-field-legacy`，同口径迁移 `active` 与 `archive`；用户主目录执行时随项目层一并跳过
- 优化：迁移先探测后改写，未命中的文件不解析不写盘，重复执行零改动，并保留原行尾形态
