# AGENTS.md — 本仓库 AI 协作规则

适用于任何 AI 编码工具在本仓库内开发 @fxri/toolkit 本身。本文件随 git 分发，换人、换电脑、换工具均生效。**本规则仅约束本仓库的开发过程，不适用于 toolkit 发布后使用该工具的用户项目；但规则内容与外部用户同源——通用纪律来自随包分发的技能、规则模块与概念目录，本仓直接读仓库内最新源。**

## 能力变更多面真实一致（强制质量门）

任何影响对外行为的变更——新增/修改/删除 CLI 命令、参数、输出与告警口径、skills 与 concepts 内容、文档中对其的结构性描述—— 在任务归档前必须完成多面复核（最少两个面即成立，本仓按下列面清单逐面核对，项目可增删），与 `node dist/cli.js task check` 同为不可绕过的质量门：

1. **能力自身**：代码实际行为、单元测试、CLI help 文案三者一致。
2. **文档**：触达面范围以 `scripts/touch-surface.mjs` 的路径清单为单源。先用 grep 全仓库按关键词取候选页作为线索，但**关键词未命中不等于无触达**——触达与否按语义判断：这次改动影响了什么行为、契约或措辞，而不是哪页出现了某个词。逐面核对是 AI 的必做职责，不得因任何工具输出而免除。
   - 凡触达处措辞必须与实际行为严格一致，包括「不自动修复」「需人工确认」等限制细节；未命中页也须在影响范围写明无触达理由，不得静默跳过。`docs/changelog.md` 为 `pnpm sync:changelog-doc` 的生成物，只核对镜像结果与源一致。
   - ⚠️ **时点约束**：触达面核对在**变更方案确认时**完成、将结论列入任务文件「影响范围」节（每篇标注已同步 / 无触达及理由），不延迟到归档时才复核。
   - 涉及术语或措辞变更时，先 grep 全仓库定位旧措辞触达点再列清单；仓库外平台侧（仓库简介、social preview、npm 页）不在 grep 范围，须另列清单人工同步。
3. **skills**：`skills/` 下 SKILL.md 与 references 同步新能力/新流程；两处版本声明由 `scripts/check-consistency.mjs` 校验，内容变更按「版本口径」递增。全部版本面登记在 `scripts/version-surfaces.mjs`，跳级与同批次重复递增由 `scripts/check-version-deltas.mjs` 阻断。
4. **变更集**：交付用户可感知结果才在 `.changeset/` 建变更集，纯过程性改动（测试、CI、自检、变更集登记）不建。bump 与描述按 `skills/fxri-release-changelog/references/changelog-format.md` 书写（`- 类型：描述`），发布前按同目录 `release-synthesis.md` 综合评估。`task check` 检出裸行与缺前缀，不把缺变更集当错误。
5. **全局规则薄引用**：可变流程细节只进 skills（SKILL.md / references），`docs/rules/ai.md` 的「规则全文」保持薄壳—— 只承载稳定纪律、模块自有细节（无技能承载时）与用户可裁剪偏好（住 `preferences` 模块）；凡复述可变流程细节即视为违背本规则，须收敛回 skill。规则条目须跨项目通用：仅对部分项目成立的步骤用「【可选】」标注适用条件，必然事件（流水线自动执行、工具默认行为）不复述。
   - 个性化偏好不得以「非稳定纪律」为由删除，删除须显式确认；`preferences` 只收真正个性化、可整体删除的偏好，仅当明确覆盖某模块默认值时才成对书写。通用能力与经验默认沉淀到 skills / concepts / templates，本仓只留特有参数与实例 （判定三问见概念「分发优先」，`node dist/cli.js concept show 分发优先`）。
   - 原因：全局规则是用户手动复制的快照，细节复述会让能力升级后用户侧规则失同步；收敛进 skills 后技能随包同源分发，升级只需 `pnpm add -g @fxri/toolkit`（软链自动跟随，副本形式再跑一次 `toolkit skill install`）。
6. **规则层更新锚点**：`templates/rules/*.md`（模块清单以 `templates/rules/ruleset.json` 为准）、`docs/rules/ai.md`、`docs/rules/commit.md`、`docs/rules/usage.md` 各有一行 `> 规则更新时间 YYYY-MM-DD HH:mm`（24 小时制、本机时区、精确到分、不带秒）。模块文件首行记录该模块内容变更时间；规则页与组合输出的首行取所含模块的**最大值**，模块正文外的页面结构调整不抬锚点。各规则页以 fenced 代码块作可复制块，锚点位于块内首行。
   - 纪律：模块正文变更须以变更时刻更新该模块锚点；未变更的模块不得刷新。同一批改动取同一时间；只随内容变更递增、不随发版例行抬高。原因：用户会把规则复制成个人快照，快照首行与页面 / 组合当前值不一致即说明已失同步，时间戳还能看出落后多久。发布规范正文（如 `SPEC.md`）不设维护锚点：它随包发布，不承载仓库维护流程；派生一致性由测试守护。
7. **概念目录**：`concepts/catalog.json` 只描述可迁移的工程概念，正文不得出现本仓实现标记（由 `src/__tests__/concept.test.ts` 扫描）；本仓命令 / 技能 / 模板 / 检查统一登记在 `concepts/reference.json`，引用必须可解析；无触达时在任务文件「影响范围」节写明理由。排序、豁免与审计以 `scripts/order-policy.mjs` 为单源，新增或改动后跑 `node scripts/check-order.mjs`（确定性面可 `--fix`）。
8. **规范归属**：通用能力只进可加载的分发载体（技能 references、规则模板）；`.tasks/conventions/` 索引行必须保留「何时适用：一句话要求」，不得写成「采用 X」式纯指针；概念目录只作参考，不能作为唯一载体，无载体时先保留本仓条文。纯指针行由 `scripts/check-consistency.mjs` 报 error。

面清单不是固定三面：最少两方（如代码 ↔ 文档）即构成一致性要求；本仓按上述 8 面逐面核对，项目可按自身情况增删面。

### conventions 同步（独立机制，随上述质量门一并执行）

`.tasks/conventions/` 载体的索引表与 AGENTS / rules / skills 条文存在对应关系：修改 AGENTS.md、`docs/rules/` 下的规则页或 skills 条文的变更，须同步检查索引对应行的「当前语义」是否需要更新；语义变更先在 `history.md` 留痕、再更新索引表，随该变更同批落盘。

本仓与外部仓库同口径：规范入口由已安装的 `toolkit-conventions` 技能与项目级入口壳提供，`AGENTS.md` 不复述读取路径与步骤；条文仍以任务区 `conventions/index.md` 及各分册为单一事实源。

## 验收方式

- 全量门禁跑 `pnpm verify --full`——**单一步骤清单真源**，步骤定义在 `scripts/verify.mjs`，本地与四处 CI 调用同一份 （GitHub `check` / `windows` / `macos`、GitLab `test`）；**禁止在本文件或 CI 配置里另写步骤枚举**。裁剪参数、流水线判别与适用范围以 `scripts/verify.mjs` 为准（流水线判别只认 `FX_TOOLKIT_PIPELINE`）。
- **全量门禁只在发版等不可逆流程前跑一次**；任务循环只跑 `task verify`，提交与推送不跑全量（CI 自动承担），归档前只做秒级自检。有未提交改动时 `pnpm verify` / `--full` 会被拒绝（仅阻塞 / 搁置 / 待办任务档除外）；发版准备加 `--allow-full --full-intent 全量 --full-reason-kind 发布前 --full-reason "<原因>"`；任务级缺口加 `--full-reason-task <键>`。原因与修复任务写入 `.toolkit/cache/verify/full-run-reason.md`。
- **提交归档一致性在提交时校验**：`task commit` 检查本次提交含业务面文件时必须有归档变更，不扫历史；业务面提交必须走 `task commit`，确需手工提交时提交信息写 `Task: <任务键>`，否则 CI 按推送范围兜底识别。任务流程适用面以 `skills/fxri-plan-task/references/scope.md` 为唯一判定。任务级验收与全量口径都内置了「一次列全、不短路」，失败时按输出清单一次改完再重跑。
- 任一步失败即不得交付；`pnpm lint` 是 eslint 不做类型检查、`pnpm build` 亦不拦截类型错误，单跑二者不能替代本门禁；类型检查须覆盖测试文件，配置见 `tsconfig.typecheck.json`。
- **验证凭证按内容复用**：`scripts/verify.mjs` 按面（code / docs / skills / templates / deps / release）写内容指纹凭证，同内容再次运行复用、不因 HEAD 变化重跑；版本号与更新日志属惰性面；`--fresh` 强制重跑，`--status` 只读查看。
- **门禁登记边界**：`scripts/verify.mjs` 的步骤与凭证自动共享；新增步骤须同步 `src/gates/registry.ts` 的来源字段与 `scripts/verify-receipt.mjs` 的 `STEP_FACES`，一致性测试会拦截漏登记；CI artifact、技能与文档的门禁描述仍需手工同步。
- **任务级验收**：任务提交前跑 `node dist/cli.js task verify <键>`；检查项与失败处置以该命令输出和 `skills/fxri-plan-task/` 为准；归档前只跑 `pnpm check:derived` 与 `node dist/cli.js task check`（均秒级、非门禁）。
- **整体重命名不留兼容层**：未发布与内部实现一次改完，不留双读双写、回退分支或相对 / 绝对双形态；仅已发布外部面保留只读兼容并写明移除条件。细则见 `.tasks/conventions/` C-45。
- **门禁默认阻断，授权偏离只提醒**：任务档写 `> 门禁豁免：<id>（用户原句「…」）`（`task add/update --waive/--waive-proof`）后，该可豁免项在 `task verify` / `task check` / `task commit` 只提醒并留痕；`task commit` 写入 `Gate-Waiver` 尾注，流水线按提交范围放行。类型 / 单测 / 覆盖率 / 隐私 / 破坏性删除等硬门不可豁免；检查项清单以 `src/gates/registry.ts` 为单一真源。
- **格式化不扩大 diff**：数据文件保持既有紧凑格式（短数组与纯标量对象写一行）；格式化只改必要处，不整文件重排。
- **派生点在动手阶段补齐**：生成物（规则页、升级对照、候选目录、环境变量、退出码）、版本表、快照、导航与索引、变更集一次改完，不靠门禁逐轮报错；本地 `pnpm verify` 会先跑「派生同步（自动修复）」，`--full` 与流水线只读、不写盘。
- **版本增量**：`scripts/check-version-deltas.mjs` 已挂 `pnpm verify`；两段式兼容标记与包版本按发布基线（最近可达稳定标签，无标签回退上游 merge-base）校验净增量，三段式内容 / 规则版本逐提交校验单步递增，批次内连跳用历史整理收敛；版本面判定不读 HEAD 或 `VERIFY_DIFF_BASE`，`--base` / `--range` 仅用于历史整理审计。只报不改。
- **检查一次列全、修复一次改完**：同一轮检查须把所有问题一并列出（检查命令不得只报首个问题），修复时全量检索同类点一次改完再重跑，不逐条试错；预检类命令（如 `task commit`）把可并行判定的问题聚合后一次抛出。
- **验收与提交须串联失败即止**：`node dist/cli.js task verify` 与 `node dist/cli.js task commit` 之间用 `&&` 串联或分步执行，禁止用 `;`；步骤失败命中环境抖动特征（文件占用 / 权限 / 超时）时自动重试一次并打印提示，重试仍失败才判未过。
- **覆盖率门禁按职责分层**：阈值、分层清单与本地口径以 `scripts/check-coverage.mjs` 为唯一真源；通过时给一行结论，失败才展开未覆盖明细。
- **本地多版本矩阵**：入口 `node scripts/smoke-versions.mjs`（等价 `pnpm smoke:versions`），默认 `light` 只跑当前运行版本 + `engines` 下限（下限未装只跑当前并提示）；`--mode full`（等价 `pnpm smoke:versions:full`）跑 18、19、21–26 全部已装版本，适合发版前与 CI；`--list` 只列将跑版本与未装提示。两种模式都只读已装版本、未装只提示、绝不下载，14/16 不测。
- `node dist/cli.js task check` 的 error 与 warn 均应为 0（除非任务规格另有豁免）——已在 `pnpm verify` 内执行。
- grep 确认文档与 skills 措辞落地；改动面仅触及 `.tasks/` 与 `.changeset/` 时门禁跳过单测并注明原因，文档 / 技能 / 模板改动不适用该裁剪——测试会读这些文件；验证频次遵循 `templates/rules/core.md` 的「验证有上限」。
- 测试不得复刻被测实现的逻辑：派生、镜像类逻辑的测试期望须直接调用真实实现，不在测试内重写同一份转换逻辑。

复核发现遗漏必须当场回补，不允许「下次再说」。

## 协作流程约束

- 方案先行、默认拒绝与授权闸门：口径以 `skills/fxri-plan-task/` 为准（入口 `SKILL.md`，判据 `references/gate-auth.md`）。写操作前先回读 gate-auth；方案评价、落档、复核、追加需求与重复规划指令都不构成开工授权，判不准就重出闸门。
- **授权闸门结构化**：新增任何授权闸门先复用 gate-auth 的闭集字段 / 专用开关 / 上下文模式；自由文本只作审计，禁止另起关键词白名单授予或拒绝授权。
- 建档评估与任务全流程走本仓 CLI 的 task 域：先 `node dist/cli.js task init` 建任务区，再建档、执行、归档、沉淀。 active 任务档默认不入库（不 `git add`、不加入 `.gitignore`）；归档后只提交 archive 与代码；用户明确要求提交 active 时才用 `FX_TOOLKIT_ALLOW_ACTIVE_TASKS=1` 放行暂存检查。
- **命令归属**：一级命令只留工具主业务；概念配套工具统一进 `node dist/cli.js concept run <id> <action>`，不按概念新增一级命令；只读动作直接执行，写动作默认预览并需 `--write`。
- **破坏性文件操作先限定范围**：递归删除 / 清理 / 迁移只允许作用于仓库、临时目录、`.toolkit/backup` 与已登记技能目录；执行前列出目标并确认，优先用本仓 CLI（`node dist/cli.js`），不用原生 `Remove-Item -Recurse` / `rm -rf`；代码侧的递归删除统一走 `src/safe-remove.ts`，由 `scripts/check-destructive-fs.mjs` 门禁兜底。披露口径、执行边界与误删恢复见 `skills/fxri-base-safety/`。
- 任务收尾流程（verify、归档、沉淀、commit 的顺序与校验口径）以 `skills/fxri-plan-task/` 的 §6 为准；本仓只要求：提交前必须通过 `node dist/cli.js task verify`，归档后用 `node dist/cli.js task commit`。
- **计划便笺**：计划便笺是本地缓存（`.toolkit/cache/plan/<日期>-<哈希>.note`），计划是临时协调物；任务档与归档才是持久产物。
- 任务时间字段按**四级时间源**取证，口径以 `skills/fxri-plan-task/references/task-spec.md` 为准。
- **路径书写**：仓库内引用一律用仓库根相对路径（含行号时形如 `src/cli.ts L103`），不写指向本机的绝对 `file:///` 链接； active 可暂留需绝对路径索引的本机资源，归档时按 task-spec 归一为 `<本机>/…` 或 `~/…` 占位。
- 提交信息遵循 `.trae/rules/git-commit-message.md`；类型字典与变更集条目前缀见 `skills/fxri-release-changelog/references/changelog-format.md`。
- 文本编码与字节形态遵循 `skills/fxri-base-encoding/`；注释规范与验证频次遵循 `templates/rules/core.md`。
- **降级不静默**与**多系统基线**属本仓规范：细则见 `.tasks/conventions/` 的 C-26 / C-42；工程概念见 `fail-loud` / `cross-platform`（`node dist/cli.js concept show` 可读采纳步骤）。
- **CI 与发版联动的通用口径**统一引用概念包 `ci-baseline`（质量门禁 / 多系统基线 / 多版本运行时测试 / 降级不静默 / 发版链路）；本仓只补特有 job、阈值与路径，不另写一份通用说明。

## 发版链路

流程细节（净变更合并、bump、历史块归一、镜像、提交、打标签、发布、推送）以 `skills/fxri-release-changelog/` 为准。本仓特有约束：

- 发布前先跑 `node scripts/release-preflight.mjs`：五面凭证覆盖当前内容则跳过全量，缺口才补跑。编排由用户选定——先推送后发版要求 GitHub 与 GitLab 双平台 CI 均绿；先发版后推送以本地凭证为准，推送后的 CI 结果不等待。
- CI 凭证：流水线把 receipts 与平台结论上传 artifact，本地下载到 `.toolkit/cache/verify/ci/` 后用 `node scripts/ci-status.mjs` 判定；GitHub 与 GitLab 缺一不通过。

- 步骤 2 的候选审计用 `node dist/cli.js release audit` 与 `node dist/cli.js release synthesize --draft`，发布前由 AI 按综合规范评估（用户确认），均只提示、不自动改写，不挂进 `pnpm verify`；格式化后用 `node dist/cli.js release check` 校验版本块体量，失败须回综合步骤。
- 版本、CHANGELOG 与 `docs/changelog.md` 镜像同批提交；发版提交独立于任务收尾提交。
- ⚠️ `package.json` 的 `release` script 仅含 `build && publish`，禁止直接跑 `pnpm release` 发版。
- ⚠️ 门禁 `pnpm verify --full` 必须挡在 publish 之前（publish 不可逆，push 失败可重推）。
- 发布与推送等不可逆动作，只有当用户指令明确，并且要发布的版本、目标远端都唯一确定时才可以执行。已授权时直接执行，回显随本轮结果在末尾展示；未授权时回显后结束本轮等待确认。目标远端或对象不唯一时先出确认卡，推送前列出目标远端清单并逐一推送。

## 本仓库能力自举

技能以仓库 `skills/` 为唯一真源；本仓开发时统一把技能装到全局技能目录，不维护项目面技能副本与薄壳（规范入口壳 `toolkit-conventions` 除外，由 `task init` 生成）。

全局安装默认软链，仓库 `skills/` 改动即反映到磁盘；会话开始或使用技能前跑 `node dist/cli.js skill status --session`，会话已加载版本低于仓库版本时重新读取 `skills/<name>/SKILL.md`，不依赖手动开新会话。

- 技能：新增、删除、改名或 description 变更后，用 `pnpm dev skill install`（等价 `node dist/cli.js skill install`）按缺省作用域安装到全局技能目录；本仓不维护项目面技能副本与薄壳，`.agents/skills/` 只放 `task init` 生成的 `toolkit-conventions` 规范入口壳。
- 规则：`.trae/rules/git-commit-message.md` 由 `node dist/cli.js rule sync` 生成（含 `generated_by` / `generated_sha256`，勿手改）；`.trae/rules/agents.md` 是只指向仓库根 `AGENTS.md` 的薄壳。手改或未同步由 `src/__tests__/rules-sync.test.ts` 拦截。
- CLI：技能正文与全局规则里的 `toolkit <子命令>` 在本仓一律替换为 `node dist/cli.js <子命令>`（对外分发的规则与技能文本仍保留 `toolkit` 写法）；改 `src/` 后先 `pnpm build`，保证验证的是最新代码。
- 触发结构与漏触发反查：`node scripts/eval-triggers.mjs` 校验语料每条原话至少命中一个触发词并输出覆盖率；`node scripts/audit-skills.mjs` 复用技能校验输出结构缺口，会话正文可读时反查漏触发候选。两者只读、不挂门禁。
- 全局安装只服务其他项目；`scripts/check-skill-live.mjs` 只作可选环境体检，不进门禁。

## 维护者发布前核对

> 本节仅本包维护者发布 `@fxri/toolkit` 时适用；使用技能的项目无需执行。内容不随包分发。

- [ ] name：`fxri-<族>-<主题>`、与目录名一致、≤64 字符，族已在 `skills/namespaces.json` 登记
- [ ] metadata.type / metadata.scope / metadata.triggers 已声明（type ∈ profile / practice / template；triggers 为 6–10 个短触发词，新技能建议先从用户说法里取）
- [ ] description：三段式（能力一句 / `用于：` 4–6 条用户说法 / `不用于：` 相邻域一行），120–400 字，第三人称，不写「意图 / 范围 / 产物」分段与跨技能共用元指令，排除项 ≤1，不列正文条款清单
- [ ] metadata.version：内容变更即递增，且与正文首部版本声明一致
- [ ] 主干 SKILL.md 控制在篇幅告警线内（默认档见 `node dist/cli.js skill lint --help`），细节下沉 `references/`，可复制资产放 `assets/`
- [ ] 引用的 references / assets 相对路径有效
- [ ] 技能用途描述已同步 `docs/guide/skills.md` 技能表与 `skills/README.md`「技能列表」表（含版本标注）
- [ ] 涉规范载体（convention）的改动：`fxri-plan-recap/SKILL.md` 的 R3 压缩要点已与 `fxri-plan-task/references/conventions-spec.md` 同步
- [ ] 涉规范载体（convention）的改动：`src/tasks/init.ts` 的 `index.md` / `history.md` 骨架模板与入口壳版本分流、`src/tasks/validate.ts` 的形态告警口径、`src/conventions/` 的形态识别与升级链路、`src/conventions/entry.ts` 的入口壳生成与版本告警已同步
- [ ] 发布前跑 `node dist/cli.js release audit`，有同对象净变更候选先由 AI 合并（用户确认）；该检查只提示，不挂进 `pnpm verify`
- [ ] 变更已跑 `pnpm verify` 全绿（单一步骤清单真源，步骤见 `scripts/verify.mjs`）；能力 / 文档 / 技能 / 概念等多面一致已按 `AGENTS.md` 逐面复核
