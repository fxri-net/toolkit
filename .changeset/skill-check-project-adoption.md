---
"@fxri/toolkit": patch
---

- 修复：`skill install --check --scope project` 在从未启用项目面技能的仓库误把核心技能报为缺失；无归属账且无项目层选择集时不再计入，显式 `--skills` 仍严格检查
