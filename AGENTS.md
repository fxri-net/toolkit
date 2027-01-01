# AGENTS.md — 本仓库 AI 协作规则

适用于任何 AI 编码工具在本仓库内开发 @fxri/toolkit 本身。本文件随 git 分发，换人、换电脑、换工具均生效。**本规则仅约束本仓库的开发过程，不适用于 toolkit 发布后使用该工具的用户项目；但规则内容与外部用户同源——通用纪律来自随包分发的技能、规则模块与概念目录，本仓直接读仓库内最新源。**

## 能力变更多面真实一致（强制质量门）

任何影响对外行为的变更——新增 / 修改 / 删除 CLI 命令、参数、输出与告警口径、skills 与 concepts 内容、文档中对其的结构性描述——在任务归档前必须完成多面复核（最少两个面即成立），与 `node dist/cli.js task check` 同为不可绕过的质量门。面清单与逐面的操作细节见项目公约 C-60（`.toolkit/charter/common.md`），本文件只留要求与指针。

项目公约同步：修改 AGENTS、`docs/rules/` 或 skills 条文时，同步检查 `.toolkit/charter/index.md` 索引行与 `.toolkit/charter/history.md` 留痕；读取与写入细则见 `skills/fxri-plan-task/references/charter-maintenance.md`，本文件不复述读取路径。

## 验收方式

- 全量门禁的真正源是 `scripts/verify.mjs`，本地调用为 `pnpm verify --full`，放行参数与缺口说明见脚本帮助；步骤定义、裁剪参数与流水线判别以本脚本为准。
- 全量门禁只在发版等不可逆流程前跑一次；任务循环只跑 `task verify`，归档前只做秒级自检（`pnpm check:derived` 与 `node dist/cli.js task check`）。
- 业务面提交必须走 `node dist/cli.js task commit`；任务流程适用面以 `skills/fxri-plan-task/references/scope.md` 为唯一判定。
- 门禁默认阻断；豁免须在任务档写入用户原句与授权；类型 / 单测 / 覆盖率 / 隐私 / 破坏性删除等硬门不可豁免。
- 检查项以 `src/gate/registry.ts` 为单一真源。
- 检查一次列全、修复一次改完；验收与提交用 `&&` 串联失败即止，只报首个问题或逐条试错视为流程缺陷。
- 环境抖动重试一次再判。
- 覆盖率阈值、多版本矩阵入口与验证凭证分别以 `scripts/check-coverage.mjs`、`node scripts/smoke-versions.mjs`、`scripts/verify.mjs --status` 为准。
- 依赖审计不按改动面裁剪：每次 `pnpm verify` 与发版预检都现场执行 `pnpm audit --prod`；网络不可达按环境失败重试一次，仍失败或存在漏洞即阻断。
- 测试分层、unit 层导入限制与耗时预算以 Vitest 配置、`eslint.config.mjs` 与 `scripts/check-test-budget.mjs` 为准。

## 协作流程约束

- 方案先行、默认拒绝与授权闸门：口径以 `skills/fxri-plan-task/` 为准，写操作前先回读 `references/gate-auth.md`。
- 授权闸门只用结构化信号判定，见 `skills/fxri-plan-task/references/gate-auth.md`。
- **破坏性文件操作先限定范围**：递归删除 / 清理 / 迁移只作用于仓库、临时目录、`.toolkit/backup` 与已登记技能目录；执行前列目标并确认，优先用本仓 CLI，不用原生 `Remove-Item -Recurse` / `rm -rf`；代码侧统一走 `src/safe-remove.ts`。披露与恢复见 `skills/fxri-base-safety/`。
- 任务收尾顺序与校验以 `skills/fxri-plan-task/` §6 为准。
- 任务时间字段按四级时间源取证，口径见 `skills/fxri-plan-task/references/task-spec.md`。
- 提交信息遵循 `.trae/rules/git-commit-message.md`（由规则同步生成，勿手改）；文本编码与字节形态遵循 `skills/fxri-base-encoding/`。
- CI 与发版联动引用概念包 `ci-baseline`，本仓只补特有 job、阈值与路径。

## 发版链路

流程细节以 `skills/fxri-release-changelog/` 为准。本仓特有约束：

- 版本、CHANGELOG 与 `docs/changelog.md` 镜像同批提交；发版提交独立于任务收尾提交。
- 发布前须通过全量门禁与发版预检；直接运行 `release` 脚本不替代门禁。
- 发布与推送等不可逆动作，只有当用户指令明确，并且要发布的版本、目标远端都唯一确定时才可以执行；回显与执行顺序见 `skills/fxri-plan-task/references/gate-auth.md`。目标远端或对象不唯一时先出确认卡，推送前列出目标远端清单并逐一推送。

## 本仓库能力自举

技能以仓库 `skills/` 为唯一真源；本仓开发时统一装到全局技能目录，不维护项目面副本。项目公约数据在 `.toolkit/charter/`，由全局技能 `fxri-base-charter` 按目标路径祖先链路由读取，不由 `task init` 自动创建。

- 会话开始或使用技能前跑 `node dist/cli.js skill status --session`；会话已加载版本低于仓库版本时重读 `skills/<name>/SKILL.md`。
- 技能内容或元数据变更后，用 `pnpm dev skill install` 同步到全局技能目录，并用 `node dist/cli.js skill status --session` 核对（用户明确要求不装全局或环境不可写时除外，在回报中说明）。
- 规则：`.trae/rules/git-commit-message.md` 由规则同步生成，勿手改；`.trae/rules/agents.md` 是指向本文件的薄壳。
- CLI：技能正文与全局规则里的 `toolkit <子命令>` 在本仓一律替换为 `node dist/cli.js <子命令>`；改 `src/` 后先 `pnpm build`。

## 维护者发布前核对

发布 `@fxri/toolkit` 前的核对清单在项目公约 `.toolkit/charter/hygiene.md`，本文件不复述；最少跑 `node dist/cli.js skill lint`、`node dist/cli.js release audit` 与全量门禁。
