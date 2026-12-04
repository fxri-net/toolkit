---
"@fxri/toolkit": patch
---

- 新增：运行时产物命名契约与 kind 登记（`src/runtime-artifacts.ts`），实体缓存统一 `<YYYYMMDD>-<12hex>`、过程档案与备份精确到秒，单例与内容键另有固定形态
- 修改：迁移备份改落 `.toolkit/backup/migration/<日期>-<时间>-<哈希>/`，读取与清理兼容旧 `backup/<时间>/`
- 修改：历史整理过程档改落 `.toolkit/backup/history/<日期>-<时间>-<哈希>.md`，`clean history` 兼容旧 `history-redo-*`
- 修改：全量门禁的原因与尝试计数归入 `.toolkit/cache/verify/`，`plan/latest.json`、验收戳与待交付汇报补统一元数据头
- 优化：新增单测扫描禁止绕过模块自拼缓存 / 备份路径，新 kind 必须同步文档清单与测试
- 优化：兼容仅保留已发版布局的只读识别（旧迁移备份目录、旧 `history-redo` 记录），不新增双写或回退路径
