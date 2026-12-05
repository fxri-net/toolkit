---
"@fxri/toolkit": patch
---

- 新增：`schemas/agents.json` 作为 agent 技能目录注册表，已知 agent 的落点从代码常量改为随包数据文件
- 新增：运行时发现本机未收录的技能目录，`skill status` 单列「自动发现」与「已检测到但未纳入」并给出纳入命令
- 修改：全局面分发目标由三层扩为四层，发现的目录默认不写入，需 `--agent` / `--all-agents` 显式纳入
- 修改：读主目标的 agent 写入时归一到 `canonical`，同一目录不再按别名重复登记
- 新增：`toolkit release synthesize --draft` 按对象聚类待发布变更集，输出主题草案、噪声候选与超限提示，只读不改写；`toolkit release check` 检查最新版本块亮点数、过程动词、破坏性迁移与行数上限，失败设非零退出码
- 新增：发布前综合规范 `references/release-synthesis.md` 作为综合层唯一事实源，定义三层模型、唯一综合判据、版本块模板与发布步骤；`changelog-format.md` §3 与 `changeset-curation.md` 收敛为指针
- 修改：发版流程改为按最终产物综合评估后再写版本块，`release bump` 从发布说明取内容，格式化后用 `release check` 验收；亮点 3–7 条、过程性内容不进主日志、破坏性必附迁移路径
- 修改：变更集登记口径收敛为「交付用户可感知结果才建」，纯过程性改动不建；`task check` 不把缺变更集当错误
- 修复：`release check` 的「升级必读」条目不再计入亮点上限与过程动词检查，破坏性识别同时认「升级必读」分组
