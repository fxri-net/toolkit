---
"@fxri/toolkit": patch
---

- 新增：`task update --exec-auth` 写入或替换执行授权；已完成任务缺有效标记时拒绝转态
- 修改：`task check` 与 `task archive` 改为正向标记校验，缺失、待补、代码块示例一律拦截
- 修改：`task import` 对已完成但缺执行授权的记录给出汇总告警
