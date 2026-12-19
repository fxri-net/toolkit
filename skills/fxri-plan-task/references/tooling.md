# 可选加速（不构成依赖）

> 由 `../SKILL.md` 按需加载。工具可用时用它加速，不可用时按各步手工继续。

⚠️ 探测顺序：`pnpm exec toolkit --help`（项目内安装优先，npm 项目用 `npx toolkit --help`）→ `toolkit --help`（全局安装，官方推荐）；都不可用即未安装，按各步手工继续，**不安装、不阻塞**。命令按前缀执行：

| 命令 | 用途 |
| --- | --- |
| `toolkit task` / `check` / `archive` | 总览、自动校验、自动归档（替代第 1 / 4 / 5 步；`--dry-run` 预演） |
| `toolkit task review --format json` | 只读取证：重复候选 / 校验证据 / 计划一致性 / 触达面命中，替代逐篇打开 active 档；`--keyword` 可重复 |
| `toolkit task normalize` / `charter status` / `charter upgrade` / `charter format` | 归档核验修复、项目公约体检与旧载体迁移、表格与索引单元格归一（幂等，`--dry-run` 预演） |

- 关键路径用严格开关把工具缺失转为失败；非关键路径降级并提示，不静默。
