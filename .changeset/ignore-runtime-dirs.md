---
"@fxri/toolkit": patch
---

- 修改：`toolkit task init` 的忽略片段补 `.toolkit/trash/`、`.toolkit/backup/`、`.toolkit/skills.lock` 与 `.toolkit/*.bak`，回收站、迁移备份、技能操作锁与状态旧副本不再以未跟踪文件出现在仓库里
- 修改：Git 纳管范围与常见问题同步说明——`.toolkit/state.json` 仍必须入库，只忽略 `.toolkit/` 下的运行时产物
- 修改：`toolkit task check` 新增运行时产物忽略体检——回收站、迁移备份、技能操作锁与状态旧副本已出现却未被忽略时告警并提示重跑 `toolkit task init`，已入库的提示 `git rm --cached`
