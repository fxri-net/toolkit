---
"@fxri/toolkit": patch
---

- 新增：新增 `toolkit workspace init`，生成/刷新工作区根路由壳，并按当前 agent 只生成对应薄指针
- 修改：`workspace` 域改为默认只读、`init` 为唯一写入口；容器根允许零规范路由壳
