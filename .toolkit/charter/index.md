<!-- toolkit-charter: v1.0 -->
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
| C-2 | 能力终点与授权 | 授权与任务收尾：写操作默认拒绝、只认闸门确认，不可逆动作须指令明确且对象唯一；细则见技能 fxri-plan-task | common | [fxri-plan-task](../../skills/fxri-plan-task/SKILL.md)、[ai.md](../../docs/rules/ai.md) |
| C-6 | 细节只进 skills | 写全局规则快照时：只做薄引用，可变流程细节只进 skills；`preferences` 只收真正个性化、可整体删除的偏好，仅明确覆盖时才成对，不为每条默认值造第二条 | common | [AGENTS.md](../../AGENTS.md) 质量门 5 |
| C-7 | 触达核对前置 | 改能力或措辞前：先 grep 全仓定位触达点并另列仓库外平台侧（仓库简介 / social preview / npm 页），影响范围逐篇核对；触达面清单以 `scripts/touch-surface.mjs` 为单源 | common | [AGENTS.md](../../AGENTS.md) 质量门 2、`scripts/touch-surface.mjs` |
| C-13 | 验收含类型与静态检查 | 定验收时：类型检查与静态检查属 `pnpm verify` 步骤，不得用 lint / build 替代 | common | [AGENTS.md](../../AGENTS.md) 验收方式 |
| C-14 | 路径书写 | 写仓库引用时：用仓库根相对路径；本机绝对路径仅 active 暂留、归档归一 | common | [AGENTS.md](../../AGENTS.md) 协作流程约束 |
| C-15 | 规则层更新锚点 | 改规则层：同步锚点、同批同时间、发版不抬；发布规范正文不设维护锚点 | common | `templates/rules/*.md`、`docs/rules/*.md`、[AGENTS.md](../../AGENTS.md) 门 6 |
| C-16 | 提交规则单一真源 | 改提交信息规则时：真源为 `templates/rules/commit.md`，两处投影逐字同步 | common | [commit.md](../../templates/rules/commit.md) 及两处投影 |
| C-17 | 测试不复刻实现 | 写派生 / 镜像逻辑测试时：期望直接调用真实实现，不在测试内重写 | common | [AGENTS.md](../../AGENTS.md) 验收方式 |
| C-22 | 门禁单源与时点 | 改验收或发版：任务级只跑改动面、检查一次列全、失败只复测失败项，全量只在不可逆流程前跑一次；细则见技能 fxri-plan-task | common | [task-spec.md](../../skills/fxri-plan-task/references/task-spec.md)、`scripts/verify.mjs` |
| C-23 | 测试现场形态 | 写模拟现场的测试时：每种真实现场形态都要有用例，不得只造一种（路径写法含真实路径与链接别名）；实现返回真实形态时期望值同归一 | testing | [testing.md](./testing.md) |
| C-25 | 版本括注 | 写文档时：本仓采用「版本括注只标单一能力点首次引入且紧邻对象」，项目自有习惯优先；细则见技能 fxri-writing-docs | docs | [docs.md](./docs.md)、[fxri-writing-docs](../../skills/fxri-writing-docs/SKILL.md) |
| C-26 | 降级不静默 | 处理用户显式传值时：无法采纳须 stderr 告警并说明回落，否则非 0 退出 | common | [common.md](./common.md) |
| C-28 | 规则落门禁 | 新增可检出要求时：同批补检测入口，且置于不可逆动作之前 | common | [common.md](./common.md) |
| C-29 | 门禁环境无关 | 新增或改门禁步骤时：固定时区等环境变量，合成数据 UTC、真实任务数据东八区 | common | [common.md](./common.md) |
| C-30 | 配置分层 | 读写配置时：三层（全局→项目→本地）深合并（对象递归、数组与标量整体替换、`null` 与未写等价），`config status` 只列来源不打印值；可写键与默认值以 `src/config-keys.ts` 为单源 | common | [config.md](../../docs/config.md)、[cli.md](../../docs/cli.md)、`src/config-keys.ts` |
| C-32 | 路径归一适用范围 | 判断磁盘同一性时：取真实形态再比（同一路径两侧都要先取真实形态）；用户规则匹配时：只用字符串归一，不解析符号链接 | platform | [platform.md](./platform.md) |
| C-33 | 类型检查覆盖测试 | 配置类型检查时：测试文件须纳入，走放开排除项的 `tsconfig.typecheck.json` | common | [AGENTS.md](../../AGENTS.md) 验收方式 |
| C-38 | 任务区不写外仓名 | 写任务区文本时：指称外部仓库用通用措辞，不写实名；「只记本仓内容」与「不写他仓名」是两条独立判据，条文同在本条 | hygiene | [hygiene.md](./hygiene.md) |
| C-40 | 文档信息架构 | 写文档页面时：按读者任务组织、单页体量有上限、四段模板；细则见技能 fxri-writing-docs | docs | [fxri-writing-docs](../../skills/fxri-writing-docs/SKILL.md)、[docs.md](./docs.md) |
| C-41 | AI 优先 | 设计输出与文档时：先保证可解析、可自动化，再兼顾人的可读性；每项能力过「发现 / 解析 / 兜底」三问，各留一条 AI 路径与人工兜底 | common | [common.md](./common.md) |
| C-42 | 多系统与多 Shell | 写命令或平台分支时：平台差异只进适配层，两平台各有单测，文档给多平台写法 | platform | [platform.md](./platform.md) |
| C-43 | 段落级可读性 | 写正文段落时：一段一行、渲染段与逻辑句分号上限指向 `scripts/check-docs-readability.mjs` 常量、中文排版不留多余空格且链接与中英边界留空格、并列 ≥5 改列表 | docs | [docs.md](./docs.md) |
| C-44 | 自检脚本配假现场 | 改 `scripts/check-*.mjs` 时：每个新增或修改的校验都要有假现场用例（合规通过 / 违规报出），容错分支同样要锁 | testing | [testing.md](./testing.md) |
| C-45 | 命名与封装统一 | 写代码或命名时：能力模块单数、层 / 集合与语义复数，JSON 数组复数非数组对象单数；内部改名不留旧名，用户配置改名须兼容迁移并告警、写明移除版本且不无限期保留；细则见 common.md | common | [common.md](./common.md) |
| C-46 | 运行时版本基线 | 写代码时：以 engines 为唯一基线、只用基线已稳定 API、最低版本须有 CI 回归入口、类型声明与基线一致 | platform | [platform.md](./platform.md) |
| C-47 | 交互与入口统一 | 新增或改命令入口 / 交互时：交互走 `cli-ui` 基座，写操作预览 + 确认 + `--yes`，裸命令按域类型给视图，强制交互用 `--interactive`，入口矩阵以 `docs/cli.md` 为准 | common | [common.md](./common.md)、[cli.md](../../docs/cli.md) |
| C-48 | 单一真源与事实注册表 | 改代码、文档或技能前：同一事实只留一个 owner，按派生 > 指针 > 生成 > 校验选手段，用户可见事实不得只放本仓，新增事实先登记 `F-<n>`；发版入口与派生同步以项目声明为单源 | common | [common.md](./common.md) |
| C-49 | 离线自包含 | 写随包分发的技能或工具提示时：正文与升级步骤随包分发，远端链接只作可选补充；细则见技能 fxri-writing-skill | common | [fxri-writing-skill](../../skills/fxri-writing-skill/SKILL.md)、`scripts/check-consistency.mjs` |
| C-50 | 人读文案与机器键分离 | 写 CLI 人读文案时：文本层只给中文，机器键只进 JSON；交互选项带一行影响面说明（只作展示）；称谓、符号与提示语按 `docs/glossary.md` 术语与 `docs/cli.md` 文案约定 | common | [docs/cli.md](../../docs/cli.md) 文案约定 |
| C-51 | 声明式写入即收敛 | 改配置后需要同步派生物时：写命令内完成预览 → 落配置 → 收敛 → 报告，幂等且失败不静默；低层写入口只提示漂移与收敛命令 | common | [common.md](./common.md) |
| C-52 | 命令域归属 | 加命令时：顶层只做跨域编排，单域初始化与配置动作归该域，编排层调用域内命令而非复制实现 | common | [common.md](./common.md) |
| C-53 | 规则模块独立可读 | 写规则模块时：不得具名引用其它模块，跨模块说明改语义自述，推荐预设须能独立读通 | common | [common.md](./common.md) |
| C-55 | 入口收敛优先 | 新增或改命令入口时：同一能力只留一条入口，裸命令承担默认行为，强制交互用 `--interactive`，旧入口直接移除不留别名，破坏性变更标 `重大：` | common | [common.md](./common.md) |
| C-56 | 测试文件归并 | 写或补测试时：按被测主题归并到既有测试文件、源删测删、每版盘点冗余；存量碎片不强制合并 | testing | [testing.md](./testing.md) |
| C-57 | 测试临时目录前缀与入口 | 建测试临时目录时：只能走 `helpers.tempDir` / `tempPath`，前缀须为 `fxts-tk-`，不得直接引用系统临时目录 | testing | [testing.md](./testing.md) |
| C-58 | 使用者文案口径 | 写使用者页面时：主语是工具、单页单一收件人、以委托语组织；细则见技能 fxri-writing-docs | docs | [fxri-writing-docs](../../skills/fxri-writing-docs/SKILL.md)、[docs.md](./docs.md) |
| C-59 | 规则文本收件人 | 写规则模块或规则页可复制块时：收件人是 AI，凡指向用户的授权、确认与选择一律写「用户」，`你` 只用于给 AI 定角色 | common | [common.md](./common.md) |
| C-60 | 能力变更多面一致 | 能力变更归档前：按面清单逐面核对并标注已同步 / 无触达；最少两方即成立，本仓面含能力自身、文档、skills、concepts、变更集、规则锚点、conventions | common | [AGENTS.md](../../AGENTS.md) 质量门 |
| C-61 | 契约版本格式 | 写契约与结构判别位时：版本统一 MAJOR.MINOR 两位、用 schemaVersion、不跳级；三段式逐次递增，两段式按批次净增（见 C-82）；细则见 common.md | common | [common.md](./common.md) |
| C-62 | 单一主入口与批量有界 | 设计命令入口时：同一能力尽量只留一条主入口；批量动作先预览，交互时通常多选且默认不全选，脚本场景再用 `--all --yes`；语义真源见概念 `minimal-entry` | common | [concepts/catalog.json](../../concepts/catalog.json) |
| C-63 | 安装口径全局优先 | 写安装说明时：显眼位置只写 `pnpm add -g`；项目内安装受支持、官方推荐全局；版本一致锁全局安装版本并由团队统一升级；两者并存时项目内优先，技能探测先项目内后全局 | common | [common.md](./common.md) |
| C-64 | 任务边界不绑定仓库 | 判断任务是否成立时：有决策 + 有可核验的交付物改动即可，类型不作限定（仓库文件只是其中一类）；外部交付物记录平台、对象与回滚，发布不走变更集 | common | [common.md](./common.md) |
| C-65 | 概念本体实现中立 | 写概念条目时：正文只用通用词，产品名 / 路径 / 命令 / 自有机制名只进参考实现；新增概念走六项自检，文档不写数量硬编码 | common | [common.md](./common.md) |
| C-68 | 分发依赖边界 | 新增或修改跨仓分发产物时：源码只导入接收方已声明的直接依赖与相对模块，不得依赖其传递依赖，并补导入面守卫 | common | [common.md](./common.md) |
| C-69 | 文档索引分层 | 写高层文档索引时：只收无标识入口页，行序取侧栏顺序；细则见技能 fxri-writing-docs | docs | [fxri-writing-docs](../../skills/fxri-writing-docs/SKILL.md)、[docs.md](./docs.md) |
| C-70 | 清单排序 | 写清单或新增条目时：参考面按稳定键升序、发现面按任务分组、主题面组序声明、相关度面按声明维度、生成物交生成器；同一对象跨面同序，命令域序取 `DOMAIN_ORDER`，豁免登记台账 | common | 概念「清单排序」（`concepts/catalog.json`）、`scripts/order-policy.mjs`、`scripts/check-order.mjs` |
| C-71 | 分发音源与本仓薄壳 | 退役本仓内部复述时：先判三问，替代物须可被任务触发加载，概念不算载体，索引保留路由句 | common | [common.md](./common.md) |
| C-72 | 规则通用性与可选标注 | 写全局规则或规则模块时：只写跨项目通用纪律；仅部分项目成立的步骤（发布、CI、变更集、特定工具）用「【可选】」标注适用条件；必然事件（流水线自动执行、工具默认行为）不复述 | common | [AGENTS.md](../../AGENTS.md) 质量门 5、[docs/rules/ai.md](../../docs/rules/ai.md)「怎么改这份规则」 |
| C-73 | 分发技能实现中立 | 写随包技能时：入口与 references 只写角色、判据与占位符，不写本仓源码标识与参数开关；细则见技能 fxri-writing-skill | common | [fxri-writing-skill](../../skills/fxri-writing-skill/SKILL.md)、`src/skill/lint.ts` |
| C-74 | 命令归属 | 新增概念配套能力时：一级命令只留工具主业务，概念配套工具统一进 `toolkit concept run <id> <action>`；只读动作直接执行，写动作默认预览并需 `--write` | common | [AGENTS.md](../../AGENTS.md) 协作流程约束 |
| C-75 | 本仓技能使用 | 维护本仓技能安装或执行命令时：以 skills/ 为唯一真源，全局安装，本仓内用 node dist/cli.js 执行；细则见 AGENTS.md | common | [AGENTS.md](../../AGENTS.md) 本仓库能力自举 |
| C-76 | 任务状态分类单源与穷尽 | 改任务状态或分类时：全部维度只在 `src/task/types.ts` 的 `STATUS_TRAITS` 单源声明并派生具名集合，新增状态不补分类编译失败；业务模块禁内联状态分类，穷尽 / 互斥 / 禁内联由机检守护 | common | `src/task/types.ts`、`src/__tests__/integration/status-classification.test.ts` |
| C-77 | 只读与副作用隔离 | 设计命令或启动期副作用时：只读 / 诊断命令不得触发写盘副作用（含技能链接自愈）；副作用能力只挂显式白名单，白名单默认空、新增命令默认不触发，登记项须可解析 | common | [common.md](./common.md) |
| C-79 | 需求项粒度与纵向切片 | 拆任务或出计划表时：任务按可独立交付的需求项切，一条消息可含多个需求项并各建任务；一个需求项不得按代码 / 文档 / 测试 / 规范 / 变更集拆成多条；多需求项计划须写 `> 需求项：`，与需求 ID 一致 | common | [task-spec.md](../../skills/fxri-plan-task/references/task-spec.md)、[plan-table.md](../../skills/fxri-plan-task/references/plan-table.md) |
| C-80 | 工具产物前缀与命名分层 | 新增工具产物时：可见文件 / 标记用 `toolkit-`，隐藏状态 / 锁用 `.toolkit-`，`.toolkit/` 内不重复；技能保持 `fxri-`，Agent 固定入口豁免 | hygiene | [hygiene.md](./hygiene.md) |
| C-81 | 对外文档可执行性 | 写用户页面时：命令与路径须读者能执行，本仓构建 / 验收 / 脚本 / 源码只进维护者文档，命中即由仓库自检报错 | docs | [docs.md](./docs.md) |
| C-82 | 兼容标记按发布批次净增 | 递增版本时：两段式兼容标记与包版本按发布基线净增一次，基线不可用须显式告警；三段式内容 / 规则版本逐次递增，见 C-61 | common | [common.md](./common.md)、`scripts/version-baseline.mjs` |
| C-83 | 维护者发布前核对 | 发布本包前：核对技能元数据、描述口径、版本与用途表、载体联动与门禁；细则见 hygiene 分册 | hygiene | [hygiene.md](./hygiene.md) |
| C-84 | 全量门禁放行口径 | 历史整理等不可逆流程需全量回归时：用项目既有全量门禁，不借发布前放行参数；本仓原因分类只接受发布前 / 任务级缺口 | common | [common.md](./common.md)、`scripts/verify.mjs` |
| C-86 | 技能版本变更的触达面 | 改技能内容或 bump 版本后：`skills/README.md` 与 `docs/guide/skills.md` 两张技能表记入文档触达，否则派生自检报未登记 | hygiene | [hygiene.md](./hygiene.md) |
| C-87 | 交付资产命名与体量治理 | 处理任务文件名或技能入口时：任务名按码点截断 24 字符并告警，技能入口超 8000 字符须整节下沉 references 不压缩词句并递增版本 | hygiene | [hygiene.md](./hygiene.md) |
| C-88 | 长耗时子进程输出流式化 | 启动长耗时子进程时：默认实时转发、边转发边捕获；长任务默认不设绝对超时，超时仅用于网络 / 后台可选请求或显式 opt-in，不得静默当作无数据；CLI 进度走 stderr、JSON 纯净，并行不交织，长任务静默给心跳 | common | [common.md](./common.md)、`scripts/child-process.mjs`、`src/child-process.ts` |
| C-89 | 子进程管道不继承 | 调用可能 fork 后台进程的命令时：子进程不得继承 stdout / stderr 管道，同步等待只等直接子进程退出 | common | [common.md](./common.md) |
| C-90 | 发布面边界 | 写变更集与发布说明时：按读者分区，亮点保留具体能力、对象、机制与可验证对比，本仓变化保留技术细节与带口径数据，只限制内部编号、脚本步骤堆砌与调试输出；变更说明门按发布基线判定并豁免惰性面；细则见概念「发布面边界」 | common | [concepts/catalog.json](../../concepts/catalog.json)、`scripts/release-surface.mjs` |
| C-91 | 发版证明与 CI | 发版前预检时：先推送后发版以同一提交全部 CI 平台 success 为全量门禁证明，先发版后推送才按本地凭证；细则见概念「发版链路」 | common | [common.md](./common.md)、`scripts/release-preflight.mjs` |
| C-92 | 测试超时与耗时预算边界 | 写测试或调超时时：超时只作单个测试 / 钩子失败兜底，不负责性能预算也不强杀同步代码或外部子进程；慢测试由分层耗时预算门禁约束，子进程中断走显式超时 / AbortSignal 并遵守 C-88 | testing | [testing.md](./testing.md) |
| C-93 | 门禁自覆盖与判定单源 | 改门禁或映射判定时：跳过与触达条件只写一处，步骤自身的实现 / 测试 / 配置须命中本步触达面，同一判定同源产出范围与未覆盖结论；覆盖断言须能因真实缺口失败，归档结论失效同批更正 | common | [common.md](./common.md) |

## 三、用法说明

- **载体形态**：以溯源索引式为主，个别无外部来源的条文落分册（见「单一事实源」列）。
- **本项目**：单端 `toolkit`；条文按主题分册承载（见索引归属列），`common` 只放跨面原则。
- **读写与维护**：读取与写入判定见 `skills/fxri-plan-task/references/charter-spec.md`；退休条目看 `retired.md`，常规不读。
- **技能已承载的条目不入索引**：规则全文已在随包 `skills/` 内的，直接按对应 SKILL.md 执行。
