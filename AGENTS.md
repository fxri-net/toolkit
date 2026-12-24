# AGENTS.md — 本仓库 AI 协作规则

适用于任何 AI 编码工具在本仓库内开发 @fxri/toolkit 本身。本文件随 git 分发，换人、换电脑、换工具均生效。**本规则仅约束本仓库的开发过程，不适用于 toolkit 发布后使用该工具的用户项目；但规则内容与外部用户同源——通用纪律来自随包分发的技能、规则模块与概念目录，本仓直接读仓库内最新源。**

新增或修改规则条文前过 C-72 四问（机制是否已强制、是否实现细节、是否已有单一真源、是否一次性补丁）；机制已强制的只留指针。

## 能力变更多面真实一致（强制质量门）

任何影响对外行为的变更——新增 / 修改 / 删除 CLI 命令、参数、输出与告警口径、skills 与 concepts 内容、文档中对其的结构性描述——在任务归档前必须完成多面复核（最少两个面即成立），与 `node dist/cli.js task check` 同为不可绕过的质量门。面清单按本仓现状列为 8 面，项目可增删；每面的操作细节在其真源，本文件只留判据与指针：

1. **能力自身**：代码实际行为、单元测试、CLI help 文案三者一致。
2. **文档**：触达面以 `scripts/touch-surface.mjs` 为单源；关键词未命中不等于无触达，按语义逐面判断并在影响范围写明无触达理由，核对在方案确认时完成。仓库外平台侧（仓库简介、social preview、npm 页）另列清单人工同步。
3. **skills**：`skills/` 下的 SKILL.md 与 references 同步新能力；版本口径与登记面见 `scripts/version-surfaces.mjs`、`scripts/check-version-deltas.mjs`。
4. **变更集**：用户可感知的交付才建变更集，纯过程性改动不建；写法见 `skills/fxri-release-changelog/references/changelog-format.md`。
5. **全局规则薄引用**：可变流程细节只进 skills，`docs/rules/ai.md` 保持薄壳（C-6）。
6. **规则层更新锚点**：规则模块、规则页与组合输出的首行锚点只随内容变更递增，同批同时间，发版不抬；模块清单以 `templates/rules/ruleset.json` 为准（C-15）。
7. **概念目录**：`concepts/catalog.json` 只描述可迁移概念，本仓登记在 `concepts/reference.json`；排序与审计以 `scripts/order-policy.mjs` 为单源（C-65 / C-70）。
8. **规范归属**：通用能力只进可加载的分发载体；项目公约索引行必须写「何时适用：一句话要求」，不得写成「采用 X」式纯指针；概念目录只作参考，不能作为唯一载体（C-71）。

项目公约同步：修改 AGENTS、`docs/rules/` 或 skills 条文时，同步检查 `.toolkit/charter/index.md` 索引行与 `.toolkit/charter/history.md` 留痕；读取与写入细则见 `skills/fxri-plan-task/references/charter-maintenance.md`，本文件不复述读取路径。

## 验收方式

- 全量门禁的真正源是 `scripts/verify.mjs`，本地调用为 `pnpm verify --full`，放行参数与缺口说明见脚本帮助；步骤定义、裁剪参数与流水线判别以本脚本为准。
- 全量门禁只在发版等不可逆流程前跑一次；任务循环只跑 `task verify`，归档前只做秒级自检（`pnpm check:derived` 与 `node dist/cli.js task check`）。
- 业务面提交必须走 `node dist/cli.js task commit`；任务流程适用面以 `skills/fxri-plan-task/references/scope.md` 为唯一判定。
- 门禁默认阻断；豁免须在任务档写入用户原句与授权；类型 / 单测 / 覆盖率 / 隐私 / 破坏性删除等硬门不可豁免。
- 检查项以 `src/gate/registry.ts` 为单一真源。
- 类型检查与静态检查属门禁步骤，不得用 lint / build 替代（C-13）。
- 派生点在动手阶段一次补齐（C-61 / C-82）。
- 检查一次列全、修复一次改完；验收与提交用 `&&` 串联失败即止，只报首个问题或逐条试错视为流程缺陷。
- 环境抖动重试一次再判。
- 门禁步骤的跳过与触达条件单源等要求见 C-93。
- 长耗时子进程输出与超时边界遵循 C-88。
- 覆盖率阈值、多版本矩阵入口与验证凭证分别以 `scripts/check-coverage.mjs`、`node scripts/smoke-versions.mjs`、`scripts/verify.mjs --status` 为准。
- 测试分层、unit 层导入限制与耗时预算以 Vitest 配置、`eslint.config.mjs` 与 `scripts/check-test-budget.mjs` 为准。

## 协作流程约束

- 方案先行、默认拒绝与授权闸门：口径以 `skills/fxri-plan-task/` 为准，写操作前先回读 `references/gate-auth.md`。
- **授权闸门结构化**：新增闸门先复用 gate-auth 的闭集字段 / 专用开关 / 上下文模式；自由文本只作审计，禁止另起关键词白名单授予或拒绝授权。
- **命令归属**：遵循 C-74。
- **破坏性文件操作先限定范围**：递归删除 / 清理 / 迁移只作用于仓库、临时目录、`.toolkit/backup` 与已登记技能目录；执行前列目标并确认，优先用本仓 CLI，不用原生 `Remove-Item -Recurse` / `rm -rf`；代码侧统一走 `src/safe-remove.ts`。披露与恢复见 `skills/fxri-base-safety/`。
- 任务收尾顺序与校验以 `skills/fxri-plan-task/` §6 为准。
- 任务时间字段按四级时间源取证，口径见 `skills/fxri-plan-task/references/task-spec.md`。
- **路径书写**：遵循 C-14。
- 提交信息遵循 `.trae/rules/git-commit-message.md`（由规则同步生成，勿手改）；文本编码与字节形态遵循 `skills/fxri-base-encoding/`。
- **降级不静默**与**多系统基线**细则见项目公约 C-26 / C-42；CI 与发版联动引用概念包 `ci-baseline`，本仓只补特有 job、阈值与路径。

## 发版链路

流程细节以 `skills/fxri-release-changelog/` 为准。本仓特有约束：

- 发版预检与 CI 凭证按项目公约 C-91 与技能 `fxri-release-changelog` 执行。
- 版本、CHANGELOG 与 `docs/changelog.md` 镜像同批提交；发版提交独立于任务收尾提交。
- 发布前须通过全量门禁与发版预检（C-91）；直接运行 `release` 脚本不替代门禁。
- 发布与推送等不可逆动作，只有当用户指令明确，并且要发布的版本、目标远端都唯一确定时才可以执行；回显与执行顺序见 `skills/fxri-plan-task/references/gate-auth.md`。目标远端或对象不唯一时先出确认卡，推送前列出目标远端清单并逐一推送。

## 本仓库能力自举

技能以仓库 `skills/` 为唯一真源；本仓开发时统一装到全局技能目录，不维护项目面副本。项目公约数据在 `.toolkit/charter/`，由全局技能 `fxri-base-charter` 按目标路径祖先链路由读取，不由 `task init` 自动创建。

- 会话开始或使用技能前跑 `node dist/cli.js skill status --session`；会话已加载版本低于仓库版本时重读 `skills/<name>/SKILL.md`。
- 技能新增、删除、改名或 description 变更后，用 `pnpm dev skill install` 安装到全局技能目录。
- 规则：`.trae/rules/git-commit-message.md` 由规则同步生成，勿手改；`.trae/rules/agents.md` 是指向本文件的薄壳。
- CLI：技能正文与全局规则里的 `toolkit <子命令>` 在本仓一律替换为 `node dist/cli.js <子命令>`；改 `src/` 后先 `pnpm build`。

## 维护者发布前核对

发布 `@fxri/toolkit` 前的核对清单在项目公约 `.toolkit/charter/hygiene.md`（C-83），本文件不复述；最少跑 `node dist/cli.js skill lint`、`node dist/cli.js release audit` 与全量门禁。
