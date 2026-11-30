---
"@fxri/toolkit": minor
---

- 新增：`toolkit task archive merge` 渲染合并记录（`## 过程摘要`，次数与编号自动重排、重复执行幂等），`--drop-absorbed` 同时删除被吸收块
- 新增：`toolkit task archive materialize` 按块物化归档——按完成时间截止或点名块集合输出，块序与格式由渲染器决定
- 新增：`toolkit task archive check` 校验归档落位——新增块连续置顶、块完成时间不晚于提交时间、既有块只允许追加合并记录
- 优化：归档整理流程补进方案任务技能，明确归档块只由工具渲染、不手改文本
