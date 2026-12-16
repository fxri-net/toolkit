---
"@fxri/toolkit": patch
---

- 新增：项目公约全局路由技能 `fxri-base-charter`（core 层级），按目标路径祖先链读取 `.toolkit/charter/`，支持分层叠加、最内层优先与只读不自动初始化
- 重大：旧公约命令域 `convention` 与 `conventions` 别名移除，改由 `toolkit charter` 提供 `context` / `init` / `format` / `status` / `upgrade`；旧命令命中给出迁移提示并退出 1，已有旧公约运行 `toolkit charter upgrade` 迁移到 `.toolkit/charter/`
- 新增：项目公约按目标路径祖先链读取生效链、显式目录初始化、形态归一校验、体检与旧载体迁移并清理旧入口壳；`format` 在表格紧凑归一之外恢复索引表可确定单元格归一
- 重大：`toolkit task init` 不再自动创建 `.toolkit/charter/` 与旧规范入口壳，也不写入 AGENTS.md 指针块；项目公约仅由显式 `toolkit charter init --dir <目录>` 创建
- 清理：移除旧规范入口壳生成、版本标记与告警链路及旧命令实现，本仓库自身公约数据迁至 `.toolkit/charter/` 并保留条目、历史与退休记录；公约解析、形态与完整性模块由 `src/conventions/` 归并到 `src/charter/`
- 优化：补全验证测试映射，6 个已有测试覆盖的源码模块改动时会自动带出对应测试，任务验收不再提示未映射
- 文档：项目公约技能参考文件统一更名为 `charter-*`，同步技能正文、规则与公约索引中的引用链接
