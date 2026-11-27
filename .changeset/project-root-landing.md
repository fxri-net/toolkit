---
"@fxri/toolkit": patch
---

- 修改：`task init`、任务区默认目录与运行时产物体检改以项目根为基准，monorepo 子目录执行不再把产物与忽略行拆到两处
- 修改：`task.dir` 相对路径基准由 `process.cwd()` 改为项目根；入口壳与规范载体扫描根统一走项目根解析
