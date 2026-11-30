# AGENTS.md — 本仓库 AI 协作规则

适用于任何 AI 编码工具在本仓库内开发 @fxri/toolkit 本身。本文件随 git 分发，换人、换电脑、换工具均生效。
**本规则仅约束本仓库的开发过程，不适用于 toolkit 发布后使用该工具的用户项目；**
**但规则内容与外部用户同源——通用纪律来自随包分发的技能、规则模块与概念目录，本仓直接读仓库内最新源。**

## 能力变更多面真实一致（强制质量门）

任何影响对外行为的变更——新增/修改/删除 CLI 命令、参数、输出与告警口径、skills 与 concepts 内容、文档中对其的结构性描述——
在任务归档前必须完成多面复核（最少两个面即成立，本仓按下列面清单逐面核对，项目可增删），与 `toolkit task check` 同为不可绕过的质量门：

1. **能力自身**：代码实际行为、单元测试、CLI help 文案三者一致。
2. **文档**：`docs/` 下全部 `.md` 与根 `README.md` 逐篇过触达面（不在此枚举，避免新增页面后清单漂移；
   `docs/changelog.md` 为 `pnpm sync:changelog-doc` 的生成物，只核对镜像结果与源一致）。
   凡触达处措辞必须与实际行为严格一致，包括「不自动修复」「需人工确认」等限制细节；确认无触达的内容须在对话中明确说明，不得静默跳过。
   ⚠️ **时点约束**：触达面核对在**变更方案确认时**即按此清单逐篇走查、将结论列入任务文件「影响范围」节（每篇标注 已同步 / 无触达及理由），
   不延迟到归档时才复核。涉及术语或措辞变更时，先 grep 全仓库定位旧措辞触达点再列清单；
   仓库外平台侧（仓库简介、social preview、npm 页）不在 grep 范围，须另列清单人工同步。
3. **skills**：`skills/` 下 SKILL.md 与 references 同步新能力/新流程；每个 SKILL.md 的版本写两处且须一致——
   frontmatter `metadata.version`（机器读取位，`toolkit skill status` / `skill install` 打印的真源版本）与
   正文首部 `> 本技能版本 x.y.z（随 @fxri/toolkit 同批分发）`（进上下文的自证位）；内容变更时同步递增，
   递增口径见 `skills/fxri-release-changelog/references/changelog-format.md` 的「版本口径」。
4. **变更集**：凡影响对外行为的变更，任务归档前必须在 `.changeset/` 建变更集（标注 patch/minor/major 并写用户可感知的变更描述，
   条目须**逐条以 `- 类型：描述` 书写**——`- ` 列表标记让每条独立成项、`类型：` 前缀作归类信号，
   前缀表见 `skills/fxri-release-changelog/references/changelog-format.md`）；归档时出现「无变更集」提示即视为本质量门未过。
5. **全局规则薄引用**：可变流程细节只进 skills（SKILL.md / references），`docs/rules/ai.md` 的「规则全文」保持薄壳——
   只承载稳定纪律、模块自有细节（无技能承载时）与用户可裁剪偏好（住 `preferences` 模块，显示名「可裁剪偏好」），不复述可变流程细节；
   凡在规则全文复述了可变流程细节的改动即视为违背本规则，须收敛回 skill；个性化偏好不得以「非稳定纪律」为由删除，删除须显式确认。
   `preferences` 只收真正个性化、可整体删除的偏好，不承载通用纪律、能力说明与真源指向；
   仅当明确覆盖某模块默认值时才成对书写——偏好模块写取值、被覆写模块写默认值，不为每条默认值强行造第二条。
   原因：全局规则是用户手动复制的快照，细节复述会让能力升级后用户侧规则失同步；
   收敛进 skills 后技能随包同源分发（与 CLI 同一发布批次），升级只需 `pnpm add -g @fxri/toolkit`（软链自动跟随，副本形式再跑一次 `toolkit skill install`）。
   通用能力与经验默认沉淀到 skills / concepts / templates，本仓只留特有参数与实例；判定三问见概念「分发优先」（`toolkit concept show 分发优先`）。
6. **规则层更新锚点**：`SPEC.md`、`templates/rules/*.md`（模块清单以 `templates/rules/ruleset.json` 为准）、
   `docs/rules/ai.md`、`docs/rules/commit.md`、`docs/rules/usage.md` 各有一行更新锚点；
   `SPEC.md` 为 `> 规范更新时间 YYYY-MM-DD HH:mm`，模块文件与各规则页为 `> 规则更新时间 YYYY-MM-DD HH:mm`（24 小时制、本机时区、精确到分、不带秒）。
   模块文件首行记录该模块内容变更时间；规则页与组合输出的首行取所含模块的**最大值**，模块正文外的页面结构调整不抬锚点。
   各规则页以 fenced 代码块作可复制块，锚点位于块内首行；`SPEC.md` 无 fenced 包裹、整篇文件即快照，其锚点位于文件正文首行即合规。
   纪律：模块正文变更须以变更时刻更新该模块锚点；未变更的模块不得刷新。
   同一批改动取同一时间；只随内容变更递增、不随发版例行抬高。
   原因：用户会把规则复制成个人快照，快照首行与页面 / 组合当前值不一致即说明已失同步，时间戳还能看出落后多久。
7. **概念目录**：`concepts/catalog.json` 只描述可迁移的工程概念，`summary` / `variants` / `adoption` 与 `adoptionLevel`
   须与概念实际一致，正文不得出现本仓实现标记（由 `src/__tests__/concept.test.ts` 扫描）；
   本仓命令 / 技能 / 模板 / 检查统一登记在 `concepts/reference.json`，引用必须可解析（同一测试校验）；
   无触达时在任务文件「影响范围」节写明理由；条目按「分类序 + 名称升序」排列，清单排序口径见概念「按面定序」与 C-70；
   豁免面（包元数据、技能族、规则模块、导航、词汇表等）在 `scripts/order-policy.mjs` 登记维度与依据，`check-order --list` 可审计；
   确定性面可用 `check-order --fix` 自动重排，命令注册表、命令总览、能力矩阵与概念页按提示插入。

面清单不是固定三面：最少两方（如代码 ↔ 文档）即构成一致性要求；本仓按上述 7 面逐面核对，项目可按自身情况增删面。

### conventions 同步（独立机制，随上述质量门一并执行）

`.tasks/conventions/` 载体的索引表与 AGENTS / rules / skills 条文存在对应关系：修改 AGENTS.md、`docs/rules/` 下的规则页或 skills 条文的变更，
须同步检查索引对应行的「当前语义」是否需要更新；语义变更先在 `history.md` 留痕、再更新索引表内当前语义，随该变更同批落盘。

**动手前先读 `.tasks/conventions/index.md`**：本包源仓库不生成入口壳，AGENTS.md 即其规范触发面——先看端清单与索引了解本项目已确立哪些规范，条文以各文件的单一事实源为准。

## 验收方式

- 跑 `pnpm verify`——**单一步骤清单真源**，步骤定义在 `scripts/verify.mjs`，
  本地与四处 CI（GitHub `check` / `windows` / `macos`、GitLab `test`）调用同一份；
  **禁止在本文件或 CI 配置里另写步骤枚举**，那是清单漂移的根因。跨平台裁剪用 `pnpm verify --tests-only`（windows、macos job 即此路径：
  只跑安装与单测，静态检查、构建、文档与 CLI 收尾在 ubuntu 全量执行），其余裁剪仍可用 `--skip-coverage` / `--skip-docs`；
  本地迭代用 `--local`（恢复改动面裁剪与缓存，并默认跳过覆盖率；仍可用 `--skip-coverage` 显式指定），
  需强制全量时用 `--full`（与 `--local` 同时出现时以 `--full` 为准，覆盖率照跑）；
  流水线判别只认 `FX_TOOLKIT_PIPELINE`，通用 `CI` 变量不参与。
  任一步失败即不得交付，注意 `pnpm lint` 是 eslint 不做类型检查、`pnpm build` 亦不拦截类型错误，单跑二者不能替代本门禁；
  且类型检查须覆盖测试文件——基础 `tsconfig.json` 的 `exclude` 排除 `**/__tests__` 等测试路径，
  类型检查单独走放开该排除项的 `tsconfig.typecheck.json`，不得让测试文件落在盲区；
- **每任务只跑一次全量门禁**：`pnpm verify` 的位置固定在归档之后——归档会改写 `.tasks/`，早跑覆盖不到终态；
  通过后不再重复，失败则修复后重跑全量。归档前只跑 `pnpm check:derived` 与 `toolkit task check`（均秒级、非门禁）：
  前者按改动面列出未同步的派生产物，生成物可直接补齐；后者校验任务档；
- **派生点在动手阶段补齐**：生成物（规则页、升级对照、候选目录、环境变量、退出码）、版本表、快照、导航与索引、变更集
  一次改完，不靠门禁逐轮报错；本地 `pnpm verify` 会先跑「派生同步（自动修复）」，`--full` 与流水线只读、不写盘；
- `pnpm verify --preflight` 降为排障用可选项（只跑静态与仓库自检），不再是收尾流程的一环；
- **验收与提交须串联失败即止**：`pnpm verify` 与 `git commit` 之间用 `&&` 串联或分步执行，禁止用 `;` 串联——门禁失败后仍提交会让问题越过质量门，修复须另起提交并留痕；
  步骤失败命中环境抖动特征（文件占用 / 权限 / 超时）时自动重试一次并打印提示，重试仍失败才判未过；
- **覆盖率门禁按职责分层**（阈值与分层清单唯一真源在 `scripts/check-coverage.mjs` 的 `ADAPTER_PREFIXES`）：核心域改动的 `src/` 行需 ≥80% 覆盖，
  改动语句少于 5 条时放行。编排层是命令注册、输出文案与交互向导，正确性由 CLI 契约测试守，不参与改动行判定。
  全局下限 statements 78 / branches 65 / functions 82 / lines 81。
  本地只对改动文件采集覆盖率并跳过全局下限（局部数据算不出），全局下限由流水线与 `--full` 承担。
  覆盖率输出通过时给一行结论（含判定范围与数字），失败才展开未覆盖明细；GitHub job summary 同样通过写一行、失败写明细。
  本次无 `src` 改动时本地不采集覆盖率，步骤标题注明「不含覆盖率」。
- `toolkit task check` 的 error 与 warn 均应为 0（除非任务规格另有豁免）——已在 `pnpm verify` 内执行，此处强调阈值；
- grep 确认文档与 skills 措辞落地；
- 改动面仅触及 `.tasks/` 与 `.changeset/` 时门禁跳过单测并注明原因（真实任务区自检 `warn-threshold` 仍单独执行），
  文档 / 技能 / 模板改动不适用该裁剪——测试会读这些文件；验证频次遵循 `templates/rules/core.md` 的「验证有上限」；
- 测试不得复刻被测实现的逻辑：派生、镜像类逻辑的测试期望须直接调用真实实现，不得在测试内重写同一份转换逻辑——同错复刻会让实现缺陷照样漏过。

复核发现遗漏必须当场回补，不允许「下次再说」。

## 协作流程约束

- 方案先行、默认拒绝与授权闸门：口径以 `skills/fxri-plan-task/` 为准（入口 `SKILL.md`，判据 `references/gate-auth.md`）。
  写操作前先回读 gate-auth；方案评价、落档、复核、追加需求与重复规划指令都不构成开工授权，判不准就重出闸门。
- 建档评估与任务全流程走 toolkit task：先 `toolkit task init` 建任务区，再建档、执行、归档、沉淀。
  active 任务档默认不入库：建档后不 `git add .tasks/active`，也不加入 `.gitignore`；归档后只提交 archive 与代码；
  用户明确要求提交 active 时才用 `FX_TOOLKIT_ALLOW_ACTIVE_TASKS=1` 放行暂存检查。
- **破坏性文件操作先限定范围**：递归删除 / 清理 / 迁移只允许作用于仓库、临时目录、`.toolkit/backup` 与已登记技能目录；
  执行前列出目标并确认，优先用 `toolkit` 命令，不用原生 `Remove-Item -Recurse` / `rm -rf`；
  代码侧的递归删除统一走 `src/safe-remove.ts`，由 `scripts/check-destructive-fs.mjs` 门禁兜底；
  披露口径、执行边界与误删恢复见 `skills/fxri-base-safety/`。
- 任务收尾按「改完文件 → 归档 → `pnpm verify` → 提交」执行，**验收须晚于归档**：
  归档会改写 `.tasks/`（写归档文件、删 active 源文件、清理空月份目录）而自身不做阻断式校验，早于归档跑验收就覆盖不到终态。
- 任务时间字段按**四级时间源**取证，口径以 `skills/fxri-plan-task/references/task-spec.md` 为准。
- **路径书写**：仓库内引用一律用仓库根相对路径（含行号时形如 `src/cli.ts L103`），不写指向本机的绝对 `file:///` 链接；
  active 可暂留需绝对路径索引的本机资源，归档时按 task-spec 归一为 `<本机>/…` 或 `~/…` 占位。
- 提交信息遵循 `.trae/rules/git-commit-message.md`；类型字典与变更集条目前缀见 `skills/fxri-release-changelog/references/changelog-format.md`。
- 文本编码与字节形态遵循 `skills/fxri-base-encoding/`；注释规范与验证频次遵循 `templates/rules/core.md`。
- **降级不静默**与**多系统基线**属本仓规范：细则见 `.tasks/conventions/` 的 C-26 / C-42；
  工程概念见 `fail-loud` / `cross-platform`（`toolkit concept show` 可读采纳步骤）。
- **CI 与发版联动的通用口径**统一引用概念包 `ci-baseline`（质量门禁 / 多系统基线 / 多版本环境测试 / 降级不静默 / 发版链路）；
  本仓只补特有 job、阈值与路径，不另写一份通用说明。

## 发版链路

发版按以下顺序分步执行，每步产物检查无误后再进行下一步：

1. **消费变更集**：先跑 `node dist/cli.js release audit` 列出同对象净变更候选，有候选按净变更规则人工合并（只提示、不自动改写，不挂进 `pnpm verify`）；
   再执行 `node dist/cli.js release bump`——按 bump 类型合并 `.changeset/` 全部变更集，
   生成 CHANGELOG 新版本块（中文分组标题 + 发布日期）并升级 package.json 版本号；
   bump 会先归一历史块再同步镜像（changesets 写入会把多行条目重排成松散列表，不归一会把中间态写进归档页）。
   生成后人工检查润色条目；润色改动了条目间距时，再跑一次 `node dist/cli.js release changelog --history` 与 `pnpm sync:changelog-doc` 补正，
   把新版本块镜像进 docs/changelog.md 更新日志页，与版本/CHANGELOG 改动同批提交；
2. **门禁校验**：`pnpm verify`——含构建（版本号从 package.json 读取进产物）等全部步骤；**任一步失败即中止发版**，不得进入提交、打标签、发布。
   ⚠️ 门禁必须挡在 publish 之前——publish 不可逆（包发出即被使用者安装），而 push 失败重推即可，故关卡设在 publish 前而非推送前；
3. **提交**：版本与 CHANGELOG 改动单独提交——发版提交是链路内置动作，独立于任务收尾提交（即使启用了 `preferences` 模块的收尾自动提交，发版提交仍按本链路单独执行，不与普通任务收尾混批）；
4. **打标签**：提交落盘后立即打 `vX.Y.Z` 标签并用 `git tag` 核对存在；发现历史版本漏打时，在对应发版提交上补打轻量标签；
5. **发布**：`pnpm publish`——publish 前须用户明确授权；计划表列出发版、上一任务发过版都不构成本次授权。
   **当前指令已含发版 / 推送授权时直接执行**，不必重复询问；
6. **推送**：`git remote` 遍历当前**全部已配置远端**逐一推送（配几个推几个，数量不固定）——推送前先向用户列出将推送的远端清单，经确认后执行。
   用户显式指定单端（如「先推 github」）时按其字面只推该端，不套用全量；当前指令已含推送授权时直接按上述规则执行。

⚠️ package.json 的 `release` script 仅含 `build && publish`，不含 version 步骤——禁止直接跑 `pnpm release` 发版。

## 本仓库能力自举

本仓库即 @fxri/toolkit 源仓库，开发时直接使用仓库内最新能力，不依赖全局或项目内安装的（可能过期的）副本：

- skills：需要查阅/遵循技能指引时，直接读仓库内 `skills/` 下的 SKILL.md 与 references（源文件即最新版）；全局安装的 skills 仅在发版后同步，仓库内与全局不一致时以仓库内为准；
- CLI：执行 `toolkit` 命令时使用 `node dist/cli.js` 直调本仓库产物；修改 `src/` 后先 `pnpm build` 再执行，保证验证的是最新代码。
