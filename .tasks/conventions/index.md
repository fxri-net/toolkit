<!-- toolkit-conventions: v3.0 -->
# 项目协作规范索引

> 本文件为规范载体唯一入口与唯一权威：只凭本表判断「本轮任务适用哪些规范」，再按「归属」读对应分册。
> `history.md` / `retired.md` 属归档面，仅审计 / 恢复时读。

## 一、端清单

> 端名与任务 `scope` 取值共用同一套词表；保留字 `index` / `common` 不得作端名。本项目单端（仅 `toolkit`），规范按主题归属 `common` / `docs` / `testing` / `platform` / `hygiene`。

| 端名 | 说明 |
| --- | --- |

## 二、索引

> 读法：第三列写「何时适用 + 一句话要求」，命中即读其归属分册或单一事实源；无命中即止。

| ID | 规则 | 当前语义 | 归属 | 单一事实源 |
| --- | --- | --- | --- | --- |
| C-2 | 能力终点与授权 | 任务收尾与写操作前：归档 + 沉淀为终点，写操作默认拒绝、只认闸门确认，只读按意图、「改成 X」按派生面判定；开工记录逐字记录用户原话 + AI 判定执行 / 讨论 / 无需执行，综合需求讨论框架优先、混合不明确时默认讨论并出拆分确认；任务粒度默认合并、任务为归档单元，变更集可归属多任务；任务流程适用面以 `skills/fxri-plan-task/references/scope.md` 为唯一判定；提交 / 发版 / 推送另起闸门，不可逆动作须指令明确、对象唯一，回显后执行 | common | [ai.md](../../docs/rules/ai.md) 稳定纪律、[preferences.md](../../templates/rules/preferences.md) |
| C-6 | 细节只进 skills | 写全局规则快照时：只做薄引用，可变流程细节只进 skills；`preferences` 只收真正个性化、可整体删除的偏好，仅明确覆盖时才成对，不为每条默认值造第二条 | common | [AGENTS.md](../../AGENTS.md) 质量门 5 |
| C-7 | 触达核对前置 | 改能力或措辞前：先 grep 全仓定位触达点并另列仓库外平台侧（仓库简介 / social preview / npm 页），影响范围逐篇核对；触达面清单以 `scripts/touch-surface.mjs` 为单源 | common | [AGENTS.md](../../AGENTS.md) 质量门 2、`scripts/touch-surface.mjs` |
| C-13 | 验收含类型与静态检查 | 定验收时：类型检查与静态检查属 `pnpm verify` 步骤，不得用 lint / build 替代 | common | [AGENTS.md](../../AGENTS.md) 验收方式 |
| C-14 | 路径书写 | 写仓库引用时：用仓库根相对路径；本机绝对路径仅 active 暂留、归档归一 | common | [AGENTS.md](../../AGENTS.md) 协作流程约束 |
| C-15 | 规则层更新锚点 | 改规则层：同步锚点、同批同时间、发版不抬；发布规范正文不设维护锚点 | common | `templates/rules/*.md`、`docs/rules/*.md`、[AGENTS.md](../../AGENTS.md) 门 6 |
| C-16 | 提交规则单一真源 | 改提交信息规则时：真源为 `templates/rules/commit.md`，两处投影逐字同步 | common | [commit.md](../../templates/rules/commit.md) 及两处投影 |
| C-17 | 测试不复刻实现 | 写派生 / 镜像逻辑测试时：期望直接调用真实实现，不在测试内重写 | common | [AGENTS.md](../../AGENTS.md) 验收方式 |
| C-22 | 门禁单源与时点 | 改验收或发版：任务级只跑改动面（归档前）、各检查项互不短路一次列全；全量只在发版等不可逆流程前跑一次，提交与推送不跑；派生点前置补齐 | common | [AGENTS.md](../../AGENTS.md)、`scripts/verify.mjs`、[task-spec.md](../../skills/fxri-plan-task/references/task-spec.md) §6 |
| C-23 | 测试现场形态 | 写模拟现场的测试时：每种真实现场形态都要有用例，不得只造一种（路径写法含真实路径与链接别名）；实现返回真实形态时期望值同归一 | testing | [testing.md](./testing.md) |
| C-25 | 版本括注 | 写文档时：版本括注只标单一能力点首次引入且紧邻对象，演进史交 CHANGELOG | docs | [docs.md](./docs.md) |
| C-26 | 降级不静默 | 处理用户显式传值时：无法采纳须 stderr 告警并说明回落，否则非 0 退出 | common | [common.md](./common.md) |
| C-28 | 规则落门禁 | 新增可检出要求时：同批补检测入口，且置于不可逆动作之前 | common | [common.md](./common.md) |
| C-29 | 门禁环境无关 | 新增或改门禁步骤时：固定时区等环境变量，合成数据 UTC、真实任务数据东八区 | common | [common.md](./common.md) |
| C-30 | 配置分层 | 读写配置时：三层（全局→项目→本地）分层覆盖，`config status` 只列来源不打印值；可写键与默认值以 `src/config-keys.ts` 为单源 | common | [config.md](../../docs/config.md)、[cli.md](../../docs/cli.md)、`src/config-keys.ts` |
| C-32 | 路径归一适用范围 | 判断磁盘同一性时：取真实形态再比（同一路径两侧都要先取真实形态）；用户规则匹配时：只用字符串归一，不解析符号链接 | platform | [platform.md](./platform.md) |
| C-33 | 类型检查覆盖测试 | 配置类型检查时：测试文件须纳入，走放开排除项的 `tsconfig.typecheck.json` | common | [AGENTS.md](../../AGENTS.md) 验收方式 |
| C-38 | 任务区不写外仓名 | 写任务区文本时：指称外部仓库用通用措辞，不写实名；「只记本仓内容」与「不写他仓名」是两条独立判据，条文同在本条 | hygiene | [hygiene.md](./hygiene.md) |
| C-40 | 文档信息架构 | 写文档页面时：按任务组织、正文字符上限指向 `scripts/check-docs-readability.mjs` 常量、精简不失真、四段模板 | docs | [docs.md](./docs.md) |
| C-41 | AI 优先 | 设计输出与文档时：先保证可解析、可自动化，再兼顾人的可读性；每项能力过「发现 / 解析 / 兜底」三问，各留一条 AI 路径与人工兜底 | common | [common.md](./common.md) |
| C-42 | 多系统与多 Shell | 写命令或平台分支时：平台差异只进适配层，两平台各有单测，文档给多平台写法 | platform | [platform.md](./platform.md) |
| C-43 | 段落级可读性 | 写正文段落时：一段一行、渲染段与逻辑句分号上限指向 `scripts/check-docs-readability.mjs` 常量、中文排版不留多余空格且链接与中英边界留空格、并列 ≥5 改列表 | docs | [docs.md](./docs.md) |
| C-44 | 自检脚本配假现场 | 改 `scripts/check-*.mjs` 时：每个新增或修改的校验都要有假现场用例（合规通过 / 违规报出），容错分支同样要锁 | testing | [testing.md](./testing.md) |
| C-45 | 命名与封装统一 | 写代码或命名时：动词族与谓词形态固定、参数用 options/config、当前源码不用 fx 前缀（新增前缀须先立目录与白名单）、全局命名带 FX_TOOLKIT_ 标识；展示基建须收敛单模块并落门禁；未发布与内部实现整体改名、不留双读双写或双形态，仅已发布外部面只读兼容并写明移除版本；运行时产物命名以 `docs/guide/git.md` 与 `src/runtime-artifacts.ts` 为单源 | common | [common.md](./common.md) |
| C-46 | 运行时版本基线 | 写代码时：以 engines 为唯一基线、只用基线已稳定 API、最低版本须有 CI 回归入口、类型声明与基线一致 | platform | [platform.md](./platform.md) |
| C-47 | 交互与入口统一 | 新增或改命令入口 / 交互时：交互走 `cli-ui` 基座，写操作预览 + 确认 + `--yes`，裸命令按域类型给视图，强制交互用 `--interactive`，入口矩阵以 `docs/cli.md` 为准 | common | [common.md](./common.md)、[cli.md](../../docs/cli.md) |
| C-48 | 单一真源与事实注册表 | 改代码、文档或技能前：同一事实只留一个 owner，按派生 > 指针 > 生成 > 校验选手段，用户可见事实不得只放本仓，新增事实先登记 `F-<n>` | common | [common.md](./common.md) |
| C-49 | 离线自包含 | 写技能或工具提示时：规范正文、候选清单与升级步骤随包分发，技能内远端链接须标可选，跨技能引用带兜底，升级提示给本地入口 | common | [common.md](./common.md)、`scripts/check-consistency.mjs` |
| C-50 | 人读文案与机器键分离 | 写 CLI 人读文案时：文本层只给中文，机器键只进 JSON；交互选项带一行影响面说明（只作展示）；称谓、符号与提示语按 `docs/glossary.md` 术语与 `docs/cli.md` 文案约定 | common | [docs/cli.md](../../docs/cli.md) 文案约定 |
| C-51 | 声明式写入即收敛 | 改配置后需要同步派生物时：写命令内完成预览 → 落配置 → 收敛 → 报告，幂等且失败不静默；低层写入口只提示漂移与收敛命令 | common | [common.md](./common.md) |
| C-52 | 命令域归属 | 加命令时：顶层只做跨域编排，单域初始化与配置动作归该域，编排层调用域内命令而非复制实现 | common | [common.md](./common.md) |
| C-53 | 规则模块独立可读 | 写规则模块时：不得具名引用其它模块，跨模块说明改语义自述，推荐预设须能独立读通 | common | [common.md](./common.md) |
| C-55 | 入口收敛优先 | 新增或改命令入口时：同一能力只留一条入口，裸命令承担默认行为，强制交互用 `--interactive`，旧入口直接移除不留别名，破坏性变更标 `重大：` | common | [common.md](./common.md) |
| C-56 | 测试文件归并 | 写或补测试时：按被测主题归并到既有测试文件、源删测删、每版盘点冗余；存量碎片不强制合并 | testing | [testing.md](./testing.md) |
| C-57 | 测试临时目录前缀与入口 | 建测试临时目录时：只能走 `helpers.tempDir` / `tempPath`，前缀须为 `fxts-tk-`，不得直接引用系统临时目录 | testing | [testing.md](./testing.md) |
| C-58 | 使用者文案口径 | 写使用者页面时：主语是工具、单页只对一个收件人说话、面向调度者以委托语为组织单位、命令只进一次性接入或参考页、日常动作写结果、本仓纪律不写成义务 | docs | [docs.md](./docs.md) |
| C-59 | 规则文本收件人 | 写规则模块或规则页可复制块时：收件人是 AI，凡指向用户的授权、确认与选择一律写「用户」，`你` 只用于给 AI 定角色 | common | [common.md](./common.md) |
| C-60 | 能力变更多面一致 | 能力变更归档前：按面清单逐面核对并标注已同步 / 无触达；最少两方即成立，本仓面含能力自身、文档、skills、concepts、变更集、规则锚点、conventions | common | [AGENTS.md](../../AGENTS.md) 质量门 |
| C-61 | 契约版本格式 | 写契约与结构判别位时：版本统一 `MAJOR.MINOR` 两位并用 `schemaVersion`；载体标记与壳标记同样两段式（如 `v3.0`），历史整数仅 legacy 读取、新增由 `check-version-markers` 机检拦截；各契约独立递增，同批次同影响只升一次且不得跳级；全部版本面登记在 `scripts/version-surfaces.mjs`，由 `check-version-deltas` 逐提交校验；读取兼容旧写法 | common | [common.md](./common.md) |
| C-62 | 单一主入口与批量有界 | 设计命令入口时：同一能力尽量只留一条主入口；批量动作先预览，交互时通常多选且默认不全选，脚本场景再用 `--all --yes`；语义真源见概念 `minimal-entry` | common | [concepts/catalog.json](../../concepts/catalog.json) |
| C-63 | 安装口径全局优先 | 写安装说明时：显眼位置只写 `pnpm add -g`；项目内安装仅特殊环境可选、官方不推荐；版本一致锁全局安装版本并由团队统一升级；技能探测先全局后项目内 | common | [common.md](./common.md) |
| C-64 | 任务边界不绑定仓库 | 判断任务是否成立时：有决策 + 有可核验的交付物改动即可，类型不作限定（仓库文件只是其中一类）；外部交付物记录平台、对象与回滚，发布不走变更集 | common | [common.md](./common.md) |
| C-65 | 概念本体实现中立 | 写概念条目时：正文只用通用词，产品名 / 路径 / 命令 / 自有机制名只进参考实现；新增概念走六项自检，文档不写数量硬编码 | common | [common.md](./common.md) |
| C-68 | 分发依赖边界 | 新增或修改跨仓分发产物时：源码只导入接收方已声明的直接依赖与相对模块，不得依赖其传递依赖，并补导入面守卫 | common | [common.md](./common.md) |
| C-69 | 文档索引分层 | 写高层文档索引时：只收无标识入口页，带标识子页由总页与侧栏承载；行序取侧栏遍历顺序的子序列 | docs | [docs.md](./docs.md) |
| C-70 | 清单排序 | 写清单或新增条目时：参考面按稳定键升序、发现面按任务分组、主题面组序声明、相关度面按声明维度、生成物交生成器；同一对象跨面同序，命令域序取 `DOMAIN_ORDER`，豁免登记台账 | common | 概念「清单排序」（`concepts/catalog.json`）、`scripts/order-policy.mjs`、`scripts/check-order.mjs` |
| C-71 | 分发音源与本仓薄壳 | 退役本仓内部复述时：先判分发物本体 / 分发等价物 / 本仓特有项三问，只允许指针、触发面与差异说明，不以归档面替代索引 | common | [common.md](./common.md) |
| C-72 | 规则通用性与可选标注 | 写全局规则或规则模块时：只写跨项目通用纪律；仅部分项目成立的步骤（发布、CI、变更集、特定工具）用「【可选】」标注适用条件；必然事件（流水线自动执行、工具默认行为）不复述 | common | [AGENTS.md](../../AGENTS.md) 质量门 5、[docs/rules/ai.md](../../docs/rules/ai.md)「怎么改这份规则」 |
| C-73 | 分发技能实现中立 | 写随包分发的技能时：正文与 references 只写角色、判据与占位符；本仓开发命令、产物入口、脚本与源码路径不得出现；生成物由脚本维护并豁免正文检查 | common | `src/skills/lint.ts`（机检）、[SKILL.md](../../skills/fxri-writing-skill/SKILL.md)「实现中立」 |
| C-74 | 命令归属 | 新增概念配套能力时：一级命令只留工具主业务，概念配套工具统一进 `toolkit concept run <id> <action>`；只读动作直接执行，写动作默认预览并需 `--write` | common | [AGENTS.md](../../AGENTS.md) 协作流程约束 |
| C-75 | 本仓技能使用 | 维护本仓技能安装或执行命令时：以 `skills/` 为唯一真源，技能安装统一走全局 `skill install`，不维护项目面技能副本与薄壳；`toolkit-conventions` 规范入口壳由 `task init` 生成在项目级技能目录，属规范触发面、不属技能壳；本仓内技能正文里的 `toolkit` 命令一律以 `node dist/cli.js` 执行，其它业务仓库按全局 `toolkit` 使用 | common | [AGENTS.md](../../AGENTS.md) 本仓库能力自举 |
| C-76 | 任务状态分类单源与穷尽 | 改任务状态或分类时：全部维度只在 `src/tasks/types.ts` 的 `STATUS_TRAITS` 单源声明并派生具名集合，新增状态不补分类编译失败；业务模块禁内联状态分类，穷尽 / 互斥 / 禁内联由机检守护 | common | `src/tasks/types.ts`、`src/__tests__/status-classification.test.ts` |
| C-77 | 只读与副作用隔离 | 设计命令或启动期副作用时：只读 / 诊断命令不得触发写盘副作用（含技能链接自愈）；副作用能力只挂显式白名单，白名单默认空、新增命令默认不触发，登记项须可解析 | common | [common.md](./common.md) |
| C-79 | 需求项粒度与纵向切片 | 拆任务或出计划表时：任务按可独立交付的需求项切，一条消息可含多个需求项并各建任务；一个需求项不得按代码 / 文档 / 测试 / 规范 / 变更集拆成多条；多需求项计划须写 `> 需求项：`，与需求 ID 一致 | common | [task-spec.md](../../skills/fxri-plan-task/references/task-spec.md)、[plan-table.md](../../skills/fxri-plan-task/references/plan-table.md) |

## 三、用法说明

- **载体形态**：以溯源索引式为主，个别无外部来源的条文落分册（见「单一事实源」列）。
- **本项目**：单端 `toolkit`；条文按主题分册承载（见索引归属列），`common` 只放跨面原则。
- **读写与维护**：读取与写入判定见 `skills/fxri-plan-task/references/conventions-spec.md`；退休条目看 `retired.md`，常规不读。
- **技能已承载的条目不入索引**：规则全文已在随包 `skills/` 内的，直接按对应 SKILL.md 执行。


