---
"@fxri/toolkit": patch
---

- 修改：规则清单、规则组合缓存与接入记忆统一 `schemaVersion: "1.0"`，兼容旧 `schema` 并自动回写
- 修复：JSON 信封文档把 `schemaVersion` 误写为数字 `1`
- 修改：`toolkit task init` 默认不再改写 AGENTS 指针块，`--agents-pointer` 显式开启
- 修改：`task init` 忽略片段补 `.toolkit/trash/`、`.toolkit/backup/`、`.toolkit/skills.lock` 与 `.toolkit/*.bak`；`task check` 体检运行时产物是否被忽略
- 修改：`docs nav check` 校验站内链接存在性与目录页尾斜杠，外部站点同样受门禁保护
