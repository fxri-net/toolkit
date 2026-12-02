---
"@fxri/toolkit": patch
---

- 修改：规范面标注「载体已同步」时，影响范围须登记 `.tasks/conventions/`，缺失时 `task check` / `task commit` 报错
- 修改：`task verify` / `task commit` 对计划展示漏出只提示，不阻断收尾
- 修改：`task verify` 取消提前返回，覆盖全部检查项一次列全（含仓库静态自检 preflight）
- 新增：技能内容改动但版本未递增时，规范一致性检查报错
- 修改：计划引用统一为 `YYYYMMDD-<hash>` 标识
- 修改：`task normalize --fix` 归一元数据引用块时覆盖标题后的引用组，并把裸计划标识按块标题日期补全
- 新增：任务档可登记 `> 门禁豁免：<检查项>（用户原句「…」）`，经用户授权的策略门检查降为提醒
- 新增：`task add` / `task update` 支持 `--waive` 与 `--waive-proof` 成对登记豁免
- 修改：`task commit` 写入 `Gate-Waiver` 提交尾注，流水线按提交范围只提醒
- 修改：门禁检查项统一登记在 `src/gates/registry.ts`，硬门始终阻断
- 修复：载体登记校验按任务区 `conventions/` 路径段匹配，不再写死 `.tasks`，自定义 `task.dir` 不再误判
- 优化：旧单文件载体迁移提示改用实际任务目录
- 修改：`task update` 转进行中须带 `--plan-hash`，与任务档 `> 计划` 一致且缓存未过期
- 新增：`task plan --show <hash>` 重印计划表并续租，覆盖中断后继续执行的恢复场景
- 优化：`task add` / `task update` / `verify` / `commit` 共用一份计划门禁，避免重复校验
- 修改：`task plan` 的计划缓存保留有效期，`task add` 校验哈希对应真实计划，伪造或过期即拒绝
