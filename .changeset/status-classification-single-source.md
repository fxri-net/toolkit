---
"@fxri/toolkit": patch
---

- 修改：任务「在途 / 拥有未提交改动」口径纳入已完成未提交，`task check` / `task commit` / `task verify` 不再把这类任务占用的文件误判给搁置任务
- 优化：任务状态分类收敛到 `src/tasks/types.ts` 单源并派生具名集合，新增状态不补分类即编译失败
- 优化：补穷尽 / 互斥与禁止内联状态分类的机检
