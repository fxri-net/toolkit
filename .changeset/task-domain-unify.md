---
"@fxri/toolkit": patch
---

- 修改：源码能力域目录与相关标识统一单数（`src/tasks`→`src/task`、`src/skills`→`src/skill`、`src/rules`→`src/rule`、`src/concepts`→`src/concept`、`src/gates`→`src/gate`），同步域前缀路径标识、导出名与 CLI JSON 输出字段 `tasksDir`→`taskDir`
- 修改：全局配置 `usage.skills.*` 更名为 `usage.skill.*`，旧键读取兼容并提示一次，`toolkit upgrade --layers global` 自动重写并清理空旧对象
