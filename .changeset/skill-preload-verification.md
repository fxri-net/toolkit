---
"@fxri/toolkit": patch
---

- 修改：`fxri-plan-task` 增加技能前置与发版时序纪律，校验阶段要求同类失败一次修完并核对已推送运行
- 修改：`fxri-plan-review` 复核清单新增回归可失败性检查
- 修改：`fxri-plan-recap` 收尾链路补验证闭环与 `release bump` 时序
- 修改：`fxri-base-safety` 路径类回归用例必须能在本地制造失败
