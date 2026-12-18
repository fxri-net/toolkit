---
"@fxri/toolkit": patch
---

- 优化：concept show 输出前置条件、变体摘要与配套工具动作，高风险概念提示执行前必须加载技能
- 优化：history-compaction 概念步骤补齐项目公约、归档候选预检、逐提交解析校验命令、执行期记录路径与归档合并工具
- 新增：history-compaction preflight 只读预检，分类 active 任务档与其他未提交改动并给出定向 stash / 还原命令
- 优化：全量门禁被 active 任务档阻断时提示先归档/提交或定向 stash
- 修复：未登记业务改动与开工状态检测改用 git status --porcelain -z 解析，中文路径不再被八进制转义误判
- 修复：history-compaction preflight 的 taskDir 改为相对路径，避免 JSON 输出暴露本机绝对路径
- 文档：fxri-base-adoption 历史整理参考补 active 任务档排除步骤、按 fxri-base-charter 路由加载项目公约与类似 git 操作说明
