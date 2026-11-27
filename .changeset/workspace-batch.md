---
"@fxri/toolkit": patch
---

- 新增：`task init --workspace` 与 `task check --workspace` 递归发现起点下方全部独立项目逐个执行并汇总，单个失败不中断
- 修改：`--workspace` 与 `--project` 互斥；找不到可处理项目时按非法用法报错退出
