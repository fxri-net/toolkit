---
"@fxri/toolkit": patch
---

- 新增：`task init --workspace` 与 `task check --workspace` 在多仓工作区逐个子仓库执行并汇总，单个失败不中断
- 修改：`--workspace` 与 `--project` 互斥，非工作区现场按非法用法报错退出
