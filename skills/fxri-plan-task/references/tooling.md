# 可选加速（不构成依赖）

> 由 `../SKILL.md` 按需加载。

> 核心流程不依赖工具：可用时加速，不可用时按各步手工继续，不安装、不阻塞。

⚠️ 工具入口：先看项目根（或工作区根）是否存在 `node_modules/.bin/toolkit`（Windows 含 `.cmd` / `.ps1`）：
- 存在 → 按项目包管理器用项目内入口：pnpm 用 `pnpm exec toolkit <命令>`，npm 用 `npx toolkit <命令>`，Yarn 用 `yarn toolkit <命令>`（项目内版本优先）
- 不存在 → 直接用 `toolkit <命令>`（全局安装，官方推荐）；可先 `toolkit --help` 确认工具存在
- 两者都不可用即未安装：按各步手工继续，**不安装、不阻塞**

下列命令中的 `toolkit` 按选定的前缀执行：
- `toolkit task` / `toolkit task check` / `toolkit task archive`：总览、自动校验、自动归档（替代第 1 / 4 / 5 步；`--dry-run` 预演）
- `toolkit task review --format json`：只读取证：重复候选 / 校验证据 / 计划一致性 / 触达面命中，替代逐篇打开 active 档；`--keyword` 可重复
- `toolkit task normalize` / `toolkit charter status` / `toolkit charter upgrade` / `toolkit charter format`：归档核验修复、项目公约体检与旧载体迁移、表格与索引单元格归一（幂等，`--dry-run` 预演）
- 关键路径用严格开关把工具缺失转为失败；非关键路径降级并提示，不静默。
