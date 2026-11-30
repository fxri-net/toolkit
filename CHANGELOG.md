# 方弦工具集

## 2.0.16

> 2026-11-30 发布

### ✨ 新增功能

- 概念目录新增「收件人优先」，给出文档收件人口径与四步采纳路径
- 文档写作规范增加「收件人与委托语」一节，覆盖单页单一收件人、委托语组织单位与主路径兜底分层
- 概念「准入优先」与技能编写规范「判据怎么写」，随包分发
- 仓库自检新增派生点检查（`pnpm check:derived`），按改动面列出未同步的生成物与人工确认项，`--fix` 直接补齐生成物
- 概念「自举」与「分发优先」，前者约定源仓库验证用最新能力，后者给出「通用即上移」的三问与落点选择
- `task normalize --fix` 顺带迁移任务档旧字段名，`> 授权：` 改为 `> 需求来源：`、`> 执行授权：` 改为 `> 开工凭据：`；检查模式只报可修，输出附迁移行数与文件数
- `toolkit upgrade` 增项目层自动项 `project:task-field-legacy`，同口径迁移 `active` 与 `archive`；用户主目录执行时随项目层一并跳过
- `check-order --fix` 自动修正确定性顺序（参考实现、环境变量、配置键、技能表、概念目录、载体索引），重复执行幂等
- 概念「按面定序」，给出参考序 / 发现序 / 主题序 / 相关度与格式约定 / 生成序五类维度与判定树
- 排序台账 `scripts/order-policy.mjs`，豁免面登记维度与依据，`check-order --list` 可审计
- 仓库自检 `check-order`，台账驱动校验自动项，并覆盖参考实现、配置键与环境变量
- 一致性检查拦截 `SKILL.md` 内的本仓规范编号与脚本路径
- `toolkit task archive merge` 渲染合并记录（`## 过程摘要`，次数与编号自动重排、重复执行幂等），`--drop-absorbed` 同时删除被吸收块
- `toolkit task archive materialize` 按块物化归档——按完成时间截止或点名块集合输出，块序与格式由渲染器决定
- `toolkit task archive check` 校验归档落位——新增块连续置顶、块完成时间不晚于提交时间、既有块只允许追加合并记录
- 概念「派生点同步」，含生成优先、清单前置与门禁兜底三种变体，并入交付门禁概念包

### 🔧 功能调整

- 全量门禁每任务只跑一次，位置固定在归档之后；归档前改用秒级派生自检与任务档体检，`--preflight` 降为排障可选
- `quality-gate` 增「测试纳入类型检查」变体，`privacy-redaction` 增「相对引用」变体
- 产物校验并入 `docs check`，`docs dist check` 不再可用；规则未变，仍是 sitemap 与搜索索引不含 404 页
- `docs check` 保持全量（主题 + 导航 + 产物 + 标题与索引），产物缺失时按原样跳过该一项
- 命令注册表、命令总览、能力矩阵与概念页保持「检测 + 按提示插入」，不做自动改写
- `--help` 顶层按固定域序、域内按名称升序排列，命令与参数不变
- 概念目录与概念页、技能表、参考实现、配置键与环境变量按稳定键重排；`keywords` 与技能族按相关度保留原序
- 文档写作规范把「协作、分发、治理各留入口」改为「按能力域布点」，去掉本仓特有的族名，随包分发的技能不再假设站点有这些能力域
- 高层文档索引与规则版本表的举例改为「站点首页与索引页」「文档站的规则版本表页」，不再引用本仓具体页面路径
- 任务档字段改名——`> 授权：` 改为 `> 需求来源：`，`> 执行授权：` 改为 `> 开工凭据：`，两者语义分开：前者只作回顾依据，后者是归档前机检的准入证据
- `task update --exec-auth` 改名为 `--start-proof`，旧参数不再接受；已完成任务缺有效开工凭据仍然拒绝归档
- 全局规则「验证有上限」改为每任务一次全量门禁、位置固定在归档之后；归档前只做秒级派生自检与任务档体检，派生点在前置阶段一次补齐
- 任务与复核技能同步验证时序，复核清单增加「派生点是否同步」一项

### ⚡ 优化改进

- 文档叙事机检增加入口页委托路径校验，防止首页与操作手册丢失「对 AI 说什么」
- 授权判定改为准入式，须出示对象、方案与回应当前闸门的原话，不再靠排除清单
- 闸门补判定自检——问句与征询理解句出不了第三项，写开工凭据行时须能指明回应的是哪张闸门
- 全局规则工作流模块与 AI 规则页同步准入表述，锚点更新到本次时刻
- 本地 `pnpm verify` 先跑派生同步（自动修复）；生成器清单收敛为单一数据源，`--full` 与流水线只读不写盘
- 整理历史口径补已发布标签硬边界、归档块落位与顺序、时间同源、往返按终态、块只由工具渲染、终态树比对与变更集随业务撤回
- 迁移先探测后改写，未命中的文件不解析不写盘，重复执行零改动，并保留原行尾形态
- 文档写作规范补卡片口径——文案用动作短语、单页推荐不超过 16 张（推荐上限，非目标数量、非硬限制）
- 环境变量清单与项目面候选目录改为单列列表，去掉重复表头
- 文档写作规范把委托语与能力总览改为分工表述，不再以主打功能收缩其余能力
- 卡片布点改为按能力族取舍，版位上限只作克制、不作剔除整族的依据
- 归档整理流程补进方案任务技能，明确归档块只由工具渲染、不手改文本
- 术语表与词汇表登记「需求来源」「开工凭据」，并说明开工凭据是证据、不是凭证或密钥
- `pnpm verify` 对文件占用、权限与超时类环境抖动自动重试一次并打印提示，重试仍失败才判未过；断言与类型错误不重试

### 🐛 问题修复

- 技能入口不再引用本仓规范编号与仓库脚本路径，相关表述改为通用口径

### 📝 文档更新

- 概念页补两条并登记「分发优先」的参考实现；AGENTS 质量门 5 写明通用能力默认沉淀到分发面
- 校正文档站基路径与 Gitee 镜像表述
- 首页新增「按委托语找入口」表，可按「对 AI 说什么」检索能力
- 快速开始首屏改为三句委托语，安装命令下沉到首次安装小节，并注明最短路径与完整说法的分工
- 操作手册与完整攻略改为「说什么 → 会发生什么」，规则正文改指单一事实源
- README 人机分工句补齐主语，人工命令降为兜底通道
- 快速开始三句话之后补一行能力族导航，指向技能分发、全局规则、发版与配置
- 首页委托语表补「把这套技能装到本机」「组合一份全局规则给我」两条非任务链路
- 首页卡片维持现有 16 张不动，按推荐上限口径不做张数增减
- `docs/cli/docs-check.md`、`docs/cli.md`、`docs/cli/status.md`、`docs/config.md` 与词汇表同步去掉 `docs dist check`
- CLI 参数与机器键的术语表由 `docs/cli.md` 迁入 `docs/glossary.md`，术语只保留一个真源
- `docs/cli.md` 原位置改为指向词汇表，顺带解除该页 12000 字符贴顶
- 载体 C-47 / C-50 与索引行的「术语表单一事实源」改指 `docs/glossary.md`
- 校正首页隐私脱敏与多人协作卡片的链接落点
- 修正首页卡片叙事口径，去掉卡片内的命令与用户操作步骤
- 修正 README 在 GitHub / GitLab 的锚点跳转

## 2.0.15

> 2026-11-30 发布

### ✨ 新增功能

- `task update --exec-auth` 写入或替换执行授权；已完成任务缺有效标记时拒绝转态
- `workspace init --adopt` 创建 `.toolkit-workspace.json`，带 `.git` 的根目录可按容器发现下级项目
- 新增 `toolkit workspace init`，生成/刷新工作区根路由壳，并按当前 agent 只生成对应薄指针
- `toolkit docs nav format` 规范化 `site-nav.json` 排版，叶子对象一行、分组与数组多行，支持 `--dry-run` 与 `--yes`
- `toolkit docs nav init` 默认输出紧凑排版，`docs nav check` 增加 `nav/item-format` 告警
- `docs.nav.itemFormat` 配置键，未显式配置时检测到 Prettier 配置即跟随项目风格
- 新增 `toolkit workspace` 只读命令，查看项目根、工作区清单与项目上下文（任务区、规范载体入口、规则与项目面技能）
- `workspace.agent` 配置与 `workspace init` 自动记住 agent；`task init --workspace` 生成根路由壳
- `toolkit workspace init --check` 只读检测根路由壳漂移，内容变化退出 1
- 概念目录补「结构性隔离」与「显式容器声明」变体

### 🔧 功能调整

- `task check` 与 `task archive` 改为正向标记校验，缺失、待补、代码块示例一律拦截
- `task import` 对已完成但缺执行授权的记录给出汇总告警
- 错误提示与 import 告警改用可执行实例，任务规范同步
- 容器标记优先于 git 工作树，根自身 `.git` 不计为项目
- `workspace` 域改为默认只读、`init` 为唯一写入口；容器根允许零规范路由壳
- 工作区发现遇到不可读目录时列出并告警，不再静默跳过
- `toolkit scope guard` 支持 `--at <目录>`，在容器会话中按指定项目判定技能是否生效
- 可裁剪偏好的破坏性操作条改为「可恢复优先，不可恢复部分须事前披露并确认」，与安全删除概念口径一致
- 容器会话技能自动检测并在缺失/过期时重跑根路由壳
- `toolkit status` 在容器现场显示根路由壳状态，JSON 增加 `workspaceShell`
- 概念清单补「结构性隔离」入口与参考实现登记
- 首页卡片去除「沉淀自动完成」「并行写入不会互相覆盖」等失真表述，工作区卡片补根路由壳
- 多目录判定表补容器标记优先级，任务与状态文档同步根壳联动与不可读目录字段

### ⚡ 优化改进

- `fxri-base-adoption` 整理历史评估增加三问判据与执行前确认单，禁止跨任务、非相邻提交合并
- 整理历史概念扩展为四档力度（轻量配对 / 相邻簇 / 跨组功能块 / 跨任务主题块），归档呈现合并为一个变体
- 明确归档合并的落点与空文件处理，校验时树哈希比对排除归档目录
- 未推送本地范围写为硬约束并在摘要中改为「仅处理」，恢复其可见性
- `safe-delete` 与 `plan-first-authorization` 概念补齐不可恢复边界与不可逆动作逐次授权
- `quality-gate`、`single-source` 等概念去掉弱化措辞，补齐阻断档、恢复验证与归档不可变约束
- 综合指令默认先只读会诊并出综合方案，保留逐 R 授权与微操作例外
- `workspace` / `workspace init` / `status` / `task --workspace` 输出同步 `skipped` 诊断
- 明确隔离单位是会话根——容器会话按只读汇总使用，规范与写入按项目会话生效
- 文档站主题分发不再直接依赖 `vue`，下游无需声明 `vue` / `vue-tsc`
- 新增模板守卫测试，分发源码出现 `vue` 导入时门禁失败

### 🐛 问题修复

- 执行授权拒绝空内层与 `…` 占位，避免复制提示即造出假有效标记
- `skill status --scope project` 在未启用项目面的仓库不再把默认核心技能报为缺失与待收敛，与 `install --check` 的未启用口径一致
- `config set` / `skill install` 等配置写入不再生成同级 `.bak`，`toolkit upgrade` 不再反复出现 `backup:global`

### 📝 文档更新

- 校正首页「多目录与工作区」卡片口径，改为按唯一信号自动选仓，并明确容器会话只读汇总、规范与写入按项目会话生效
- 校正首页任务流程卡与五张特性卡片口径
- 统一润色首页卡片、README 与文档站文案，去掉修饰词堆叠与压缩表达
- 校正首页「全目录总览」「隐私脱敏」「配置体检」三张卡片口径，改为与命令实际行为一致
- 补充文档文案可读性与首页 frontmatter 写法规范

## 2.0.14

> 2026-11-30 发布

### ✨ 新增功能

- `toolkit capability` 能力复读命令，分组列出规则模块、技能、概念与命令组，支持 `--brief` 与 `--format json`
- `fxri-plan-task` 增加指令分解与授权台账参考，综合指令拆 `R1…Rn` 并逐条记录授权类型
- `fxri-writing-skill` 明确技能可独立安装，跨技能引用必须带「技能源」兜底，不写无兜底的越界路径
- `fxri-writing-skill` 明确通用技能规范实现中立，不写具体产品名 / 命令 / 包内路径
- `task check` 对已写「影响范围」但缺「规范面」结论的 active 任务给出软告警，作为被动兜底
- `task export` 路径可选，省略或 `-` 输出到标准输出，`--format` 可覆盖扩展名
- `task import` 支持 `-` 从标准输入读取与 `--on-conflict rename/skip`，同名任务文件可按策略跳过
- `task export` / `task import` 在交互终端无参调用时进入向导，导入在写盘前确认（`--yes` 跳过）
- `usage data export` 支持位置参数与 `--format`、无参向导；`usage data import` 支持位置参数、`-` 标准输入与 `--format`（`--type` / `--file` 保留为旧写法）
- 文档站主题 2.5，表格列数判定、外壳与字段标签在构建期完成，宽度偏好用 head 内联脚本在首帧前应用，消除刷新时的一次性样式跳变
- 主题新增 `markdown-tables.ts` 与 `width-init.ts`（随 `docs theme write` 写入），并提供 `fxriMarkdownTables` 与 `widthInitScript` 配置助手
- 概念目录加入「首帧稳定」，覆盖构建期定终态、首帧前初始化与占位不跳动
- 发版前 CI 预检提醒（有 CI 与发布渠道且存在未推送提交时）
- CI 基线概念包，补跨平台路径同一性与计数器断言变体
- `width-init.ts` 导出 `DEFAULT_WIDTH` 与 `widthInitHeadEntry`，站点配置的默认宽度与 head 条目共用同一来源

### 🔧 功能调整

- 未排期任务归档后「计划位置」统一写「已归档」，保留前置 / 后继；已排期保持原值
- `fxri-plan-recap` 恢复流程先跑 `toolkit capability --brief` 复读能力，覆盖新会话、上下文压缩后与长任务开工前
- 任务档模板与 `task add` 生成的档增加「授权」行，计划表固定列改为需求 ID / 原始指令 / 任务 / 授权类型 / 状态
- `fxri-plan-review` 复核清单增加多需求拆分与授权复用检查
- `fxri-base-safety` 要求不可逆动作前引用授权原句、对象与范围，无引用视为未授权
- `task export --format` 与扩展名不一致时告警并写明实际格式
- `xlsx` 仅在标准输出为终端时拒绝，重定向到文件允许
- `usage data export/import` 的 `--format`/`--type`、位置参数/`--out`/`--file` 冲突时告警并写明生效项
- 任务与使用数据的导入向导在 `--dry-run` 下使用「预演导入」确认文案
- C-49 检查覆盖裸 `fxri-*/references/` 引用；补齐 plan-task / plan-review / base-safety / release-changelog 的降级说明
- `docs/guide/skills.md` 修正 `core` 必装表述，补跨技能引用降级说明
- `fxri-base-adoption` 标明概念目录依赖 `@fxri/toolkit` 包，单技能安装时需先安装工具
- `fxri-plan-review` 补 `fxri-plan-task` 文件级降级说明
- `skills/README.md` 与 `docs/guide/skills.md` 提示包级资源依赖与单技能安装边界
- `fxri-plan-task` 增加技能前置与发版时序纪律，校验阶段要求同类失败一次修完并核对已推送运行
- `fxri-plan-review` 复核清单新增回归可失败性检查
- `fxri-plan-recap` 收尾链路补验证闭环与 `release bump` 时序
- `fxri-base-safety` 路径类回归用例必须能在本地制造失败
- 跨技能引用与包级资源依赖改为通用形态，只保留角色化降级路径
- `docs theme check` 检查站点配置是否注册 `fxriMarkdownTables` 与宽度初始化脚本，缺失只告警并给可复制片段
- `docs theme write` 结束时打印接线提醒，缺注册项时直接给出片段
- `usage data import` 按扩展名推断 json / jsonl，标准输入必须显式 `--format`，不再默认 jsonl
- JSON 导入剥离 BOM，文件与标准输入同口径

### ⚡ 优化改进

- 跨平台路径同一性补链接别名回归用例，本地即可复现短名 / 软链等价目录的归一问题，避免只在特定 runner 暴露
- 测试期望路径同步归一，补短名 / 软链等价路径回归用例
- `skill-distribution` 增加 `independent-install` 变体；C-66 / C-67 按技能已承载退休入载体归档
- `check-consistency` 增加通用技能规范中立性检查
- 首页特性卡链接间距与表格 / 小标题刻度统一

### 🐛 问题修复

- 路径比较统一取磁盘真实形态，避免 Windows 短名 / macOS 软链导致 active 暂存漏检、分裂产物误告警与旧落点误报

### 📝 文档更新

- 归档说明补充计划位置归一规则
- 规范对照新增 `- 规范面：…` 一行写法，逐项标注 已同步 / 无触达（理由），主动填写为硬要求

## 2.0.13

> 2026-11-29 发布

### ✨ 新增功能

- 概念契约 1.2 增加 `triggers` 与归一化 `--match`；`concept list` 人读改为「名称（id）」，`show` 支持名称 / 别名
- 概念采纳支持陌生做法与不确定请求的被动触发，规则层补「能力借鉴 / 选型」钩子
- 概念体量上限（摘要 ≤160、变体 ≤6、步骤 ≤8）与新增概念六项自检
- 文档站可浏览概念清单页；首页去掉概念数量硬编码并由自检拦截
- 首页特性卡片必须带链接与文案，目标页存在；全部卡片补跳转
- 顶栏宽窄开关切换整站「宽屏 / 窄屏」，窄屏收窄到 1280 并记忆偏好；< 1024px 隐藏
- 默认宽度可配（`themeConfig.fxri.defaultWidth`）；首页右侧可选 `heroAside`；双栏左自适应右 34%，< 960px 单列且展示不隐藏
- 文档站响应式规则（流式字号、卡片 1 / 2 / 4 列、移动端代码字号）
- 表格最终形态——桌面数据表外壳，移动 2 列定义行 / 3–6 列记录卡，> 6 列横滑兜底；修复多段内联代码被拆碎
- 全站间距刻度与「文字流 / 背景表面」两轨规则，移动端表面内缩；折叠块 summary 最小高 44px
- 5–6 列宽表在桌面壳内横滑（最小宽 760px），7 列以上走横滑兜底，保持列宽可读，不固定首列
- 主题模板 `Layout.vue`、`WidthToggle.vue`、`HeroAside.vue`、`ResponsiveTables.vue`，`docs theme check/write` 覆盖六个文件
- 项目根解析收敛为唯一实现，git 工作树根由 `git rev-parse` 判定，`status` 输出 `project.root / source / gitRoot`
- 多仓工作区按唯一信号自动选仓；`--project` 与 `FX_TOOLKIT_PROJECT` 显式指定项目根并优先于推断；项目层配置与 `trash` 先选仓，不再落到容器根
- `--workspace` 在起点下方递归发现项目并批量执行，单项目失败不中断；与 `--project` 互斥
- 递归发现把 `.git` 与项目标志目录视为叶子，跳过隐藏目录、`node_modules` 与目录符号链接，限深 6 层、上限 200
- 概念「降级不静默」（`fail-loud`），显式输入无法采纳时的告警与退出做法可检索

### 🔧 功能调整

- 概念目录精简为 30 条，回收站并入安全删除、规则模块并入规范载体
- 概念本体清除实现词汇，本仓实现只进参考实现；概念测试增加机制词扫描
- 多版本测试与多方一致的默认作用对象收敛为当前分支未推送批次，补空批次与全仓搜索边界
- 质量门禁、构建触发面、覆盖率分层与测试分层统一改动面口径；发版链路明确发布批次不等于未推送提交
- 规则清单、规则组合缓存与接入记忆统一 `schemaVersion: "1.0"`，兼容旧 `schema` 并自动回写
- `toolkit task init` 默认不再改写 AGENTS 指针块，`--agents-pointer` 显式开启
- `task init` 忽略片段补 `.toolkit/trash/`、`.toolkit/backup/`、`.toolkit/skills.lock` 与 `.toolkit/*.bak`；`task check` 体检运行时产物是否被忽略
- `docs nav check` 校验站内链接存在性与目录页尾斜杠，外部站点同样受门禁保护
- `skill bump --sync-tables` 缺省同步的技能表随内容迁至 `docs/guide/skills.md`
- CLI 帮助中的完整攻略地址补尾斜杠，与站点规范地址一致
- 文档校验识别目录页链接尾斜杠，并新增首页 hero 按钮链接校验；站内链接不得使用页面 H1 自锚点
- README 的攻略与问答入口改为指向 index 文章页，FAQ 外链补尾斜杠
- 首页、文档页与顶栏共用同一框架宽度，正文不再单独设上限
- 提交历史压缩默认只整理未推送的本地历史，按相邻需求簇合并；已推送内容须用户点名
- 历史整理加内容不变式，最终树默认不变，版本产物重判为唯一例外
- 轻量配对为默认；合并记录按次累积；整理前后校验树哈希与版本差异白名单
- 归档记录随压缩合并为终态，重复归档只留最终一份；`task normalize` 检出重复任务块与格式非规范
- 归档呈现先由用户选择，未选择才默认摘要化；过程摘要统一完整标题与编号
- 任务区、`task.dir`、入口壳与规范载体统一以项目根为基准，子目录执行与仓库根一致
- `task check` 与 `upgrade` 增加项目产物与旧落点体检——分裂任务区、未声明子模块的嵌套仓库、调用目录与项目根不一致时的遗留产物，均只报不改并给出人工合并项
- 发版链路补发布不可逆边界，发布、标签与推送逐次授权
- 多版本测试改为常驻 CI 保最低版与 LTS，本地按批次覆盖全部大版本
- 技能描述改为域准入四段式，准入放宽、进入后按分诊取用
- 全局规则增加技能前置钩子，覆盖建档、收尾、复核、文档站、变更集与破坏性动作；未装技能时降级为手工路径
- 技能入口行数只计有内容的行，空行不再计入预算
- AI 优先补设计三问（发现 / 解析 / 兜底），方案规范对照须写明 AI 路径与人工兜底
- 方案流程补被质疑项复检，避免重建方案时静默恢复旧决策
- 交付物判据改为性质定义；平台配置、低代码、数据与设计稿都计入；外部交付物补概念与触发词
- 授权模型改为默认拒绝 + 闸门确认，重复规划指令不累积授权，不可逆动作另起闸门；选项按语义判定
- 历史整理禁止独立归档提交；规则 / 主题 / 契约版本纳入默认 patch 口径与登记校验
- 历史整理补无痕口径、执行期临时档、开始前不可逆提醒与结束后清理询问

### ⚡ 优化改进

- 多方一致补「全链路改名」「变更即传播」；概念目录补历史整理、实用性优先、多版本环境测试与迭代治理概念包
- 首页卡片统一内距与行结构，摘要收敛为两行
- 宽表仅在桌面且实际溢出时可聚焦，移动端记录卡与无溢出的宽屏不再声明可横向滚动
- 新增宽表可聚焦条件的组件回归测试，覆盖桌面 / 移动 / 无溢出三态
- 两段式主题与契约版本在同一批次内同影响只升一次
- `AGENTS.md` 改为薄壳，通用协作规则引用随包技能、规则模块与概念目录；C-26 细节迁入 `common.md`
- 技能内工具探测改为「先全局、后项目内」；误删恢复优先重装全局 CLI

### 🐛 问题修复

- JSON 信封文档把 `schemaVersion` 误写为数字 `1`
- 文档站导航与首页的「完整攻略」「常见问题」链接补齐目录尾斜杠，避免渲染为不存在的 `.html`
- 清理指向页面一级标题的冗余锚点，统一改为页面链接
- 拆页后的问答指代改为跨页链接，入口页文案改为「这几页 / 本组页面」
- 768px 顶栏「更多」菜单的 6px 横向溢出
- 项目面技能 install/status/uninstall 先选仓；`skill install --check --scope project` 在从未启用项目面技能的仓库不再误报核心技能缺失
- 更新 `fxri-plan-task` 冲突检查示例中的旧文档路径为 `docs/guide/tasks.md`
- 历史整理在「先评估、后批准执行」路径上未加载整理口径；adoption 补评估类触发与执行前检查，safety 指向同一口径
- 后台版本检查进程改用临时目录启动，不再占用当前项目目录

### 📝 文档更新

- 安装口径统一为全局优先（`pnpm add -g`），团队锁定全局版本；补无 git / 无包管理器边界
- 术语表迁入新页并扩为 CLI 与跨面两段；正文统一「多方一致」；触发词数量口径改为建议值
- 完整攻略与常见问题按章节拆分为 `guide/` 与 `faq/` 子页，旧入口由目录 index 承载，导航、索引与站内锚点同步
- `.toolkit/backup/` 用途补历史整理过程档，明确其同样不入库，并加仓库根忽略回归断言
- 采纳技能补整理范围、起点、备份清理与校验命令
- 新增「多目录与工作区」页，适用场景、操作手册、FAQ、首页卡片与一图看懂同步
- 文档写作补反向箭头口径
- 采纳技能补多版本测试与多方一致的默认作用对象口径，新增两份参考并在工作流统一默认范围
- 采纳技能新增改动面口径参考，供质量门禁、构建触发、覆盖率与测试分层共用

### 🧹 清理移除

- 移除被选仓逻辑取代的 `assertWritableProject`

## 2.0.12

> 2026-11-27 发布

### ✨ 新增功能

- `pnpm verify` 增加 CLI 文案检查，中文提示里的裸枚举原值会直接失败
- README 能力矩阵覆盖全部命令域的机检，防止能力清单再次漂移

### 🔧 功能调整

- CLI 中文提示统一改用中文显示名——层名（全局层 / 项目层 / 本地层）、安装面与档位不再裸用英文取值，报错按「中文（原值）」列出可选值
- 「家目录」统一改为「用户主目录」，术语表补「用户主目录」与「档位」两行
- `fxri-base-safety`、`fxri-test-tty` 同步术语
- 概念目录只保留可迁移的工程概念，本仓命令 / 技能 / 模板迁入 `concepts/reference.json`，`toolkit concept show` 末尾单列「本仓参考实现（可选）」
- `toolkit concept list` 的 `--maturity` 改为 `--adoption`（`generic` / `tooling`），JSON 的 `data.maturity` 改为 `data.adoption`
- `fxri-base-adoption` 按「概念本体 + 可选参考实现」两层取用，不再写死概念条数
- 概念目录与参考实现契约升到 1.1
- 30 秒上手的完整步骤统一到「快速开始」，README 保留两行可复制安装块，首页保留各包管理器命令分组
- 首次使用路径统一为「装 CLI → `toolkit setup` → 进项目说需求」，操作手册由四步改为三步
- 任务区初始化统一为「技能自动初始化，手工兜底 `toolkit task init`」，修正相反表述
- 使用统计写清「配置缺省 hook / 向导默认 rule」两类默认；移除 1.x 版次门槛与过时提示
- 文档站「一图看懂」页路由由 `/concepts` 改为 `/overview`，与概念目录（`/cli/concept`）的标识区分开；站内导航与索引已全部指向新地址，旧地址不再提供内容
- README 能力矩阵补齐到全部 15 个命令域，并注明「人机协作是主线卖点，其余能力可单独使用」
- 文档站首页补 4 张能力卡（一眼自查、概念目录、升级迁移、配置体检）；一图看懂的五件套表补「所属层」列
- Agent 接入页路由由 `/usage/agents` 改为 `/usage/agent-integration`，避免与 `AGENTS.md` 同名被 AI 当作目录规则加载
- 顶栏「参考」补使用统计与升级两个入口，与侧栏可见范围对齐
- 操作手册保留授权判据、触发示例与反问确认，完整细节链回完整攻略
- `fxri-plan-task` 补口语化反例——夸方案「挺好 / 不错」后说「先落档 / 记一下 / 登记」仍只做任务档维护，不构成开工授权
- `toolkit upgrade` 的通用提示由「v1 资产 / v1 残留」改为「旧资产 / 旧形态」，与「旧工程 + 本机契约数据」的实际范围一致
- 快速开始、30 秒上手、常见问题、操作手册、完整攻略、适用场景与能力矩阵补上裸 `toolkit upgrade` 升级入口，首次接触面不再附 `--dry-run` / `--check`

## 2.0.11

> 2026-11-27 发布

### 🚨 重大变更

- 对外 JSON 与数据文件的 `schemaVersion` / `formatVersion` 由整数改为 `MAJOR.MINOR` 两位字符串（如 `1.0`）；读取端兼容历史整数，写出端统一两位
- 非交互执行 `toolkit upgrade` 现须 `--all --yes`，只给 `--yes` 会报错；原 `upgrade --yes` 脚本需补 `--all`
- `toolkit status` 的区块机器 id 由 `migrate` 改为 `upgrade`，按 id 过滤 JSON 的脚本需同步
- `toolkit usage data purge` 在非交互环境执行任意实际清理（`--all` / `--older-than` / 默认保留期）须加 `--yes`，否则报错退出 2

### ✨ 新增功能

- `toolkit upgrade` 检测并重写本机契约数据的 `schemaVersion`（技能状态、使用事件与索引、上报队列、上传账本、回收站清单），写前进入备份会话，可 `--restore` 回滚
- `toolkit upgrade --skip-events` 跳过事件文件重写；`--all` 显式全选
- 概念 `minimal-entry`（极简入口），规范索引新增 C-62 指针
- `fxri-plan-task` 与 `fxri-plan-recap` 接入任务告警的轻量处置：`task check` / `status` 报 Tier 1 告警时，按修复命令逐条征得用户确认后执行
- `fxri-plan-task/references/warning-actions.md` 作为 Tier 1 / Tier 2 / 只报告的统一映射

### 🔧 功能调整

- 概念目录的入口相关措辞改为相对表述，并在概念命令页说明「概念是可选采纳、不是硬性规则；安全 / 合规 / 授权硬约束仍按护栏执行」
- `toolkit upgrade` 裸命令在 TTY 下改为交互多选且默认不全选；非 TTY 全量执行须 `--all --yes`；`--all` 与 `--only/--skip` 互斥
- `toolkit status` 的迁移区块改名为「升级」，分布统计纳入本机数据
- `toolkit upgrade --prune-backups` 清理含数据迁移的备份时额外提示，数据回滚点随之消失
- 本机数据迁移遇到无法解析或版本缺失的文件时整项判人工，不部分重写

### ⚡ 优化改进

- 各契约独立声明版本常量、独立递增，不再共享同一个版本号
- `pnpm verify` 的单测步骤前后按前缀与年龄门槛清扫过期临时目录，并检查本次新增残留
- 运行时临时目录统一为 `fxts-tk-` 前缀，便于统一识别与回收

### 🐛 问题修复

- 测试临时目录增加清理兜底，漏删或进程中断不再在系统临时目录累积残留

### 📝 文档更新

- 事件 schema 更名为 `skill-usage-event.schema.json`（版本只写在文件内），相关 JSON 示例与状态文件说明同步两位口径
- 概念目录改为「多方一致」口径，最少两方即成立，并把 support 引用纳入测试校验
- 补充临时目录的清理要求（C-57 由前缀统一扩为前缀 + 清理兜底）
- 补充大量事件数据下 `upgrade` 检测与备份成本提示
- `toolkit upgrade` 相关文档的「一键」改为「统一入口」，避免与批量全做混淆

## 2.0.10

> 2026-11-27 发布

### 🚨 重大变更

- 技能族由 code 收敛为 base，fxri-code-encoding 改名为 fxri-base-encoding（旧名可迁移）
- fxri-code-safety 改名为 fxri-base-safety（旧名可迁移）

### ✨ 新增功能

- `toolkit task check --staged` 校验暂存区，`<任务区>/active/` 任务档默认不入库，命中即失败（`pnpm verify` 已接入），可用 `FX_TOOLKIT_ALLOW_ACTIVE_TASKS=1` 放行；流水线环境跳过，不启动 git
- `toolkit upgrade --prune-backups [--keep <n>]` 清理迁移备份目录与本包已知 `.bak`，支持 `--dry-run` 预览与 `--layers` 限定范围；缺省只清当前项目（`~` 下只清全局面）
- `fxri-base-safety` core 技能（破坏性操作的方案阶段披露、执行前检查与误删恢复），随默认安装
- 门禁对照 `docs/cli.md` 命令总览与命令注册表，已移除命令的残留引用会被拦截
- 新增概念目录与 `toolkit concept` 查询命令
- 新增 `fxri-base-adoption` 技能，提供概念目录与能力采纳引导
- `convention status` 校验索引「单一事实源」相对链接的目标是否存在，断链按 warn 提示
- `docs titles check` 校验页面 title/H1 与目录表链接文案，并纳入 `toolkit docs` 全量校验
- `toolkit convention status` 与 `toolkit task check` 增加「标记一致但正文与模板不一致」软告警，与版本不一致告警分开报告
- `pnpm bump:entry-version` 脚本——壳模板变更时自动抬次版本并刷新模板快照，避免版本与正文脱节
- `skill bump --sync-tables` 在递增后同步技能表版本列，缺省同步 `skills/README.md` 与 `docs/guide.md`
- `toolkit trash list|restore|prune|stats`，支持来源命令 / 时间过滤、恢复到指定目录、按 `--keep` / `--older-than` / `--all` 清理与占用统计
- `toolkit upgrade --prune-legacy` 删除已被新段覆盖或写错层的旧段，支持 `--dry-run` / `--diff` 预览

### 🔧 功能调整

- 任务收尾提交只带归档与代码，`.tasks/active/` 默认不入库（不写 `.gitignore`，用户明确要求才例外）
- `toolkit setup` 的技能安装说明改为按所处目录自动判定全局或项目面
- `--help` 与 `toolkit help` 不再加载配置，避免帮助输出前的旧段告警与无谓写盘
- `fxri-plan-task` / `fxri-plan-review` 的方案与复核清单加入不可逆影响披露要求
- 全局规则「工作流」「可裁剪偏好」补破坏性操作的披露、预览与可恢复优先纪律
- 方案态不确定项统一以「项 | 推荐 | 理由」的决策点表呈现，推荐不构成执行授权
- 命令总览补齐 `rule sync` 与 `skill reconcile` / `list`
- `fxri-writing-docs` 的标题与索引一致性校验改由该命令守护
- `toolkit task init` 的技能入口壳改为「标记版本 + 正文比对」双判据，标记一致但正文与模板不同同样就地重写，修复壳文案已漂移却因版本未变而静默跳过的问题
- 入口壳标记改为两段式 `v2.1`（正文变更抬次版本、结构或协议变更抬主版本），旧 `v2` 标记按 `v2.0` 解析
- `fxri-plan-task` 开工判定由「必须命中开工词闭集」改为授权判据（执行指向明确 + 范围唯一 + 方案已定稿），处理 / 搞定 / 修掉 / 直接改 / 授权 等表述同样可开工，不再连续拒绝
- 补「三类不构成授权」硬阻断（同句只读诉求、方案未定稿、范围不唯一）与「反问只问一次、重复同一短语视为确认」，并支持「列计划表并开工」这类双段表达
- 补「陈述必要性不是开工」（得修 / 需要改 / 主要是要 只转定稿）与「实施范围不超上一轮说明」（扩面先回方案态列增量范围）
- 补「只读诉求优先」——同句只读与执行并存时先交付只读产物；纯展示型计划表输出即本轮终点，不视为开工
- `fxri-plan-task` 补「词表是示例」，暂停 / 取消 / 撤销 / 委托等族的同义说法按语义归族、判不准时一句话确认，不再静默按默认继续
- 只读与执行混合的指令（检查并修掉、列清单并开工）明确为先交付只读产物、再执行执行段；修正上一版指向已改名条目的断链引用
- `fxri-plan-task` / `fxri-plan-review` 收紧微操作边界，需同步生成物、测试或文档的改动不再视为对象级微操作
- 全局规则「工作流」与仓库协作规则同步该边界，多文件同步先回方案态
- `task init` 遇到用户以 `!` 显式取消忽略的目标时不再补写该行，片段内残留的对应行也会在重跑时移除，避免留下无效规则
- `task init` 判忽略项是否已覆盖改按 gitignore 语义（通配 / 目录规则 / 否定 / `**`），非 git 目录不再只认全名，已有 `*.lock`、`*.local.json`、`.toolkitrc.*.bak` 时不再追加冗余行
- 两份配置备份合并写入为一条 `.toolkitrc.*.bak`，命中集合仅限配置备份，不含 `.toolkitrc.json` 等团队配置本体
- 存量项目重跑 `task init` 时，片段里分开的两行 `.bak` 会收敛为一条 `.toolkitrc.*.bak`，覆盖范围不变
- 极简预设（`minimal`）纳入「可裁剪偏好」（`preferences`），与工作流一起下发
- 输出要求新增播报口径——每个任务开头一句目标与范围、结尾一句结论，长任务中间只报关键节点
- 项目根判定改为 git 根 / 项目配置 / 项目产物，`.tasks` 与 `package.json` 不再参与；任务区外置不再影响项目根
- `skill mount` 扫描不再把 `.tasks`-only 目录当作项目；非 git Node 项目仍按 `package.json + lock` 发现
- 项目层更新提示写入不再要求 git 根，按项目配置定位
- `--clean-backups` / `--drop-legacy` 改名为 `--prune-backups` / `--prune-legacy`，与既有 `--prune` 动词族一致
- 版本口径默认 patch，minor / major 须举证既有用法失效，并补功能补全与设计缺陷修补的反例
- 技能内容版本同步改为默认 patch，仅既有用法失效才升 minor
- 提交标题措辞合并为「以中文为主，专有名词可保留英文」，删除重复的专有名词例外条目
- 全局规则明确微操作不受方案先行与开工词约束，消除与授权判据的字面矛盾
- 输出要求按任务类型分层——执行类任务开头目标与结尾结论、只读请求只给结论、长任务中间只报关键节点
- 可裁剪偏好只声明「提交自动执行」为对授权默认的覆写，其余条目定位为额外收紧，不再整体优先
- 全局规则模块 `practices` 更名为 `preferences`（显示名「可裁剪偏好」），正文标题同步统一，旧缓存与 `--module practices` 自动迁移
- 只读请求含执行段时，执行段仍需按授权判据处理，不再暗示同句即可直接执行
- 全局规则补齐会话级授权、跨会话「继续」与破坏性操作四项披露，与技能口径对齐
- 技能使用上报明确当轮合并、漏报收尾补一次的兜底口径，与会话收尾技能对齐
- 技能作用域判定改为「CLI 包根是否位于 cwd 的祖先目录」，不再依赖 `package.json`，非 Node 项目同样适用
- 无 `node_modules`（如 Yarn PnP）时作用域改按 CLI 包根是否位于项目根内判定，全局缓存型安装仍需显式 `--scope project`
- `fxri-writing-docs` 的落地步骤恢复「按仓库发版链路发布」，执行方式以仓库约定为准，变更集写法与 bump 判定仍指向 `fxri-release-changelog`
- `fxri-release-changelog` 的归档检查改为「发版前须已归档」，归档方式按仓库既有约定，`toolkit task archive` 降为无专用流程时的默认手段
- `fxri-plan-review` 恢复用户明确接受后可直接落档（实施方案、拆分、验收与计划表均可修正），边界为不改用户已确认的目标与范围，写入方式按仓库既有流程
- `fxri-plan-review` 的 references 同步落档口径，去掉「不写任务文件 / 交给落档流程」的绝对禁令
- 明确任务档提交边界，未开工任务档不随交付任务混批
- 恢复逐项继续，单项失败记入 `failed` 并保留条目（`status` 标记 `partial`），`trash list` 同步展示状态
- `skill uninstall`、`skill install` 替换 / 改名清理的旧产物与 `--prune` 清理项、`upgrade --prune-backups`、`upgrade --restore` 的用户可见删除默认进入项目内回收站，`--no-trash` 才永久删除
- 全局层旧段告警与技能配置误放告警给出可执行的 upgrade 命令
- 补全 `fxri-writing-skill` 的触发口径，明确修改技能正文（含单条规则）同样适用

### ⚡ 优化改进

- `docs theme write` 覆盖自定义 `index.ts` 前先备份为 `index.ts.toolkit-backup-<时间戳>`，避免静默丢失改动
- 抬高 `tmp` / `brace-expansion` / `uuid` 传递依赖版本，生产依赖无已知漏洞
- `fxri-plan-task` 入口的工具加速清单下沉到 references，并补足决策表等细节，入口回到告警线以内
- 全局面 `skill status` 对自定义技能目标附回收风险提示，仅提示、不改变卸载与回收行为
- 任务扫描跳过 symlink / junction 月份目录并软告警，避免归档与归一化读写任务区外文件
- docs nav / dist / titles 告警补齐修复动作（site-nav 字段与 import 片段、404 排除方式、目录表目标行）
- 配置回落类告警统一给出 `toolkit config set` / `unset` 命令、键名与应改的配置文件
- 技能与状态类告警补齐可执行消除命令（旧名 uninstall、版本 bump、activation 最短删除）
- 任务校验与规范载体告警补齐消除动作（owner / 改名目标 / 搁置与阻塞节模板 / 依赖删除项 / 索引列改法）
- `task normalize` 逐条标注 `--fix` 可修或需手改，月份错位与完成时间漂移改记为可修复

### 🐛 问题修复

- 文档删除已移除的 scope 子命令残留，并修正 docs 域 `--format` 的调用写法
- 项目态技能目标位于软链路径（如 macOS `/tmp` → `/private/tmp`）下被误判越界而整条丢弃，版本检测与状态读取不再漏计
- 开工判定补「未反问时重复不算确认」——没有反问为前提时，同一规划指令（落档 / 定稿 / 列计划表 / 复核任务）重复几轮都停在定稿态，须等开工词或显式授权语，避免把重复指令或自述「可以开工」当成授权
- `task init` 补写缺失忽略行时把片段内旧行留在片段外，改为整段随片段重建，片段保持单块且二次重跑字节不变
- `task init` 重建忽略片段时把片段移到文件末尾，导致片段之后的 `!` 否定规则被翻到前面而失效；改为按原位置重建
- 全局 `.bak` 单独收编到全局备份根，不再进入当前项目备份目录
- 技能状态账里越界的目标目录或含路径分隔符的条目名会被忽略并告警，不再参与删除，避免被篡改的状态把删除带到仓库或家目录之外
- `upgrade --restore` 只恢复 / 删除项目根或家目录内的清单路径，越界路径跳过并告警
- 批量挂载「未发现仓库」提示不再列出已不参与判定的 `.tasks`
- 配置改写后作用域判定可能复用旧快照（缓存指纹改用配置内容，不再依赖文件时间戳）
- 任务检查的已归档去向提示在归档文件改写后可能沿用旧标题
- 家目录不再被判定为项目根，`~` 下项目面安装、项目面卸载与项目层 / 本地层配置写入会报错并提示改用全局面
- `toolkit upgrade` 在 `~` 下只迁移全局层，版本门禁仅在本计划含项目层项时生效
- `skill status` / `skill reconcile` 在 `~` 下不再读取或收敛 home 下的项目产物，`--scope all` 降级为全局面并告警
- 任务导入限制文件 20 MB 与数据 2 万行，超限直接拒绝不进解析
- 拒绝含路径分隔符的技能名，避免外部来源把产物装到目标目录之外
- 校验远程来源的 git ref，拒绝以 `-` 开头或含 `..` 的取值并加 `--` 分隔，避免选项注入
- 任务负责人名必须是单段名字，`task add --owner` 与导入不再能写出任务目录
- 升级检查的 registry 凭据只发给可信名单（默认仅官方 npm 源，可在全局层追加内网 / 本地地址）
- 升级查询不跟随重定向，避免带凭据的请求被引到其他主机
- 会话收尾技能不再无条件要求提交前确认，改为按用户规则判断，支持自动提交约定
- 修复技能改名后重新安装残留旧名产物
- `fxri-release-changelog` 只列三种类型前缀，改为指向 `references/changelog-format.md` 的完整前缀表，并在 `AGENTS.md` 同步前缀表真源位置
- `fxri-plan-recap` 引用兄弟技能 `task-spec.md` 缺 `../` 前缀，与同文件其它引用口径不一致
- `fxri-plan-task` 读取地图漏 `conflict-check.md`、可跳过列计数失真；补「四级时间源取证」的口径指针
- 任务校验跳过模板注释里的「## 搁置」占位，新建任务档不再误报残留
- `toolkit trash restore` 遇到悬空链接按跳过回报，不再重建悬空链接
- 新旧段内容不同与误放层段在检测阶段判人工项，`--check` 不再永远返回残留；提示包含文件路径、两段内容与可执行命令
- 升级无实际改动时不再产生空备份目录；`backup:legacy` 的层归属按文件实际所在层标注
- 从项目子目录执行 `upgrade` 后，`--restore` 与 `.bak` 收编的允许根补入项目根，祖先目录的配置仍可恢复

### 📝 文档更新

- 技能命名规则补充 base 族准入与新族最少技能数
- 修正变更集版本口径，明确 patch 可挂重大
- 规范载体索引 C-2 / C-6 改为路由写法，修正单一事实源断链
- 明确高层文档索引只收无标识入口页，并补索引层级机检
- 统一能力矩阵与站内引用的页面显示名，CLI 分页链接改为直达对应页面
- 规划与复核技能补充规范对照前置与留痕要求
- 校准仓库扫描口径，单层扫描按 `.git` / 项目标志 / `package.json` 识别，递归深扫才要求同目录锁文件
- 补充 `upgrade` 缺省迁移三层（含全局面）与只迁当前项目的用法，并说明 `--prune-backups` 缺省范围相反
- 补充第三方署名声明与来源注释

## 2.0.9

> 2026-11-25 发布

### ✨ 新增功能

- `toolkit setup` 记住上次确认的勾选，再次执行时作为初始勾选；`--dry-run`、ESC 取消与 `--yes` 既不写入也不读取

### 🔧 功能调整

- `rule compose` 带 `--out` / `--copy` 时也记住本次组合（产物成功后写入），需要一次性不记忆时加 `--no-cache`
- `toolkit setup` 的规则步骤与 `rule compose` 共用组合记忆，确认的组合成为下次默认；`--yes` 仍不读写
- `toolkit setup` 默认勾选「安装 AI 技能」，不再默认勾选「设置生效范围」

### ⚡ 优化改进

- `rule compose` 交互记住上次选中的预设，下次默认高亮该预设
- `rule list` 的「当前缓存」标注上次预设 / 自定义，JSON 新增 `selectionPreset` 字段

### 🐛 问题修复

- `task add` 交互的影响范围默认值改为项目内最近任务（含归档），读不到时回落 `cli`，不再固定 `cli`

### 📝 文档更新

- 一次性取规则片段的示例与文档站生成的命令统一补 `--no-cache`，避免顺带改写默认组合
- 升级页的规则快照命令补 `--no-cache`，避免一次性生成快照改写默认组合

## 2.0.8

> 2026-11-25 发布

### 🔧 功能调整

- `fxri-release-changelog` 版本口径补显式例子——给既有技能新增规则 / 章节（只增不改）记 patch，改动既有判定口径或用法才评估 minor

## 2.0.7

> 2026-11-25 发布

### 🔧 功能调整

- `release bump` 在同步镜像前自动归一历史块——changesets 写入会重排多行条目，原先会把中间态写进归档页、下次归一又整体回退；`--history` 保留为兼容参数
- `fxri-release-changelog` 技能修正空行成因说明，并注明 bump 已默认归一、手工 `changeset version` 后需自行补跑
- 全局规则的「不自行安装」拆为「不自行安装」与「安装需求进方案」两条——验证所需的安装与临时环境须在方案里一次列清并确认，不留到交付后再补申请
- 全局规则把授权主体写实为「用户」——安装授权与提交确认不再使用指代含混的「你」

### ⚡ 优化改进

- `rule compose` 自定义模块、`scope` 扫描结果、`usage setup init` 的 Agent 多选统一走同一提示口径，ESC 均按正常导航以 `0` 结束

### 🐛 问题修复

- 多选列表不再把「退出 / ← 返回」放进选项，改由提示文案标注「ESC 取消」或「ESC 返回上一步」，避免按 `a` 全选时把出口一并勾上

## 2.0.6

> 2026-11-24 发布

### 🔧 功能调整

- `toolkit setup` 勾选「安装 AI 技能」「配置全局规则」后进入各自的交互选择，上次结果只作默认勾选、须确认才执行；`--yes` 仍按默认值直接执行

### ⚡ 优化改进

- 交互基座统一多选操作提示与取消文案，确认问句按动作区分（卸载 / 移除不再问「继续写入」）
- 子流程菜单项统一「…」后缀，子流程结束行为写进交互约定（菜单驱动回主菜单、单用途命令直接结束）

### 🐛 问题修复

- `toolkit scope` 首步选配置层补「退出」项，不再只能靠 Ctrl+C 退出
- `toolkit rule compose` / `rule sync`、`toolkit upgrade`、`toolkit usage setup init`、`toolkit task add` 的首步与原生提示补齐「退出」与 ESC 取消；ESC 一律按 `0` 结束，`130` 只保留给 Ctrl+C
- `skill install` 目标选择改为末位「← 返回」，安装 / 卸载 / 批量递增的取消一律按 `0` 结束，不再混用 `130`
- `usage setup init` 的选择步骤补「← 返回」，`usage setup uninstall` 两问可退回上一问，`usage config upload setup` 三步可退回上一步
- `scope` 管理条目 / 技能矩阵与 `usage` Hook 多选补「← 返回」，批量挂载补「退出」；输入与确认步骤统一标注「ESC 返回上一步」或「ESC 取消」

## 2.0.5

> 2026-11-24 发布

### 🚨 重大变更

- 移除 `scope wizard` / `usage setup wizard` / `skill plan` 三个入口，不保留别名；替代写法分别为裸 `toolkit scope`、裸 `toolkit usage setup`、`toolkit skill install --dry-run`
- v1 顶层 `init` 只保留任务区初始化并迁为 `toolkit task init`，`--dir` / `--no-hooks` 随能力迁入 task 域；本机接入向导另用 `toolkit setup`
- `toolkit setup` 为本机接入向导（安装 AI 技能、配置全局规则、设置生效范围）；任务区初始化由 `toolkit task init` 负责
- `rule list --format json` 的 `presets` 由模块 id 数组改为含 `label` / `summary` / `modules` 的对象
- 全局规则模块由 7 个合并为 6 个，`personal` 与 `env` 合并为「推荐做法」（`practices`）
- 预设重排为极简（仅工作流）/ 推荐 / 全量，删除 `complete`（自用全篇）
- 移除 `scope policy` / `scope skills` / `scope list` 三组子命令；名单与策略统一由 `scope allow` / `deny` 写入，覆盖由 `scope remove` / `default` / `reset` 承担，档案由 `scope profile` 管理

### ✨ 新增功能

- 发版技能补「重大」判定条件——须同时满足「对象上一版已存在」与「按原用法继续会失败或结果不同」，并明确只增不改不构成重大
- `toolkit task init`、`toolkit privacy scan --fix`、`toolkit usage setup init` 补齐 `--dry-run`，输出与真实执行同构的动作清单且不写盘
- 补「内部推广」页，提供一句话介绍、讲稿、试点方案与决策者问答
- 补「一图看懂」页，用可点击的结构图与能力全景说明组成与关系
- 补「适用场景」页，按个人 / 团队 / 组织 / 沉淀者 / 维护者 / 存量迁移给出起步路径
- 接入向导四项勾选，已就绪项默认不勾、可手动重跑，有交互的步骤勾选后必进交互并可「退出」返回
- `toolkit rule sync` 把提交信息规则同步到项目内 `.trae/rules/git-commit-message.md`，支持 `--dry-run` 看差异、`--yes` 直接写入
- 同步文件首部记录生成版本与正文摘要，无差异零改动；被手改或无生成标记时默认停在「查看」，不默认覆盖

### 🔧 功能调整

- `commit` 规则模块补一行边界说明——「重大」只用于变更集条目，提交标题仍按七类
- 明确该前缀只标注破坏性、不决定 bump；提交信息类型字典不含「重大」
- `skill install`、`task init` 报告统一为三段式——动作前标明作用层（全局层 / 项目层 / 本机层 / 只读），逐项动作行，动作后汇总完成 / 跳过 / 失败并给出重试命令
- `skill install --dry-run` 的分发计划标明全局层 / 项目层；`usage setup init --dry-run` 复用 Hook 安装预演
- 裸 `toolkit scope` / `toolkit usage setup` 直接进交互；非 TTY 需要强制交互时统一用 `--interactive`（无终端按无交互退出码结束）
- `command-registry` 同步入口登记与 v1 `usage wizard` 的迁移目标；`src/exit-codes.ts` 场景口径改指 `--interactive`
- init 实现迁入 `src/tasks/init.ts`，文档站链接常量上移到 `src/links.ts`，不留转发壳
- 源码内提示文案、文档与技能引用统一为 `toolkit task init`，技能 `fxri-plan-task` 升版
- `--yes` 与「设置生效范围」「开启使用统计」互斥，零交互模式不写任何范围决定
- 规则预设的显示名、模块清单与适用面统一由 `templates/rules/ruleset.json` 派生，`rule compose` 交互选项与文档站组合器各附一行说明
- `toolkit setup` 四项勾选补「做什么 + 写到哪里」说明；`usage setup` 的预设、通道、技能范围与轮转选项，以及 `upgrade` 的迁移项补影响面说明
- `toolkit status` 对项目内提交规则漂移只提示「跑 toolkit rule sync 更新」，不改文件
- `workflow` 的提交纪律改为「提交是否执行由规则约定，未约定时需你确认」，与推荐做法不再冲突
- `scope allow` / `deny` 按条件选项自动分流——无条件选项写目录名单，出现 `--skill` / `--profile` / `--paths` 等任一条件时写策略
- `scope status` 新增 `--lists` 与 `--policies` 视图；`scope reset` 默认清名单、策略与档案并一次预览确认
- v1 顶层 `scope add` / `exclude` 的迁移目标改为 `allow` / `deny`；消息、帮助与文档中的旧命令口径同步

### ⚡ 优化改进

- 历史更新日志页不进站内搜索索引，避免索引分块超限
- 首页删除与卡片重复的痛点表，改为按场景进入并增加「一张图看懂」入口
- 首页特性卡片图标与标题同行，说明文字跨满两列（主题模板同步升 2.2）
- 按实用性重排文档站导航与索引顺序，修正参考组、CLI 参考与四处索引的错位
- 统一页尾体例，补齐缺失的相关页面并合并技能分发的碎节
- 三张图示改为序号徽标 + 等宽卡片网格，层说明与序号左缘对齐，窄屏两列铺满、五件套固定四列不再折行
- 快速开始按「最短路径优先」重排并压缩导语
- 文档站写作规范补页面标题边界——无命令名 / 配置键的页面只写显示名，索引与 H1 保持一致
- 补显示名取词判据——导读型用行动词、检索型用名词，同一对象在 H1 / 顶栏 / 侧栏同名
- 全局规则模块改为语义自述，消除跨模块悬空指代
- `workflow` 模块把「个人偏好可覆写」改为「除非规则另有约定」，按 `recommended` 预设复制时不再指向未包含的 `personal` 模块
- `usage` 与 `personal` 模块去掉对其它模块条目的具名引用，单独复制即可读通

### 📝 文档更新

- `docs/rules/commit.md` 与 `.trae/rules/git-commit-message.md` 同步投影
- 「一图看懂」页的层级说明改为顺读「接入 → 能力 → 产出」，与图中流向一致
- `docs/cli/skill.md`、`task.md`、`privacy.md`、`init.md`、`usage.md` 同步输出节奏与 `--dry-run` 说明
- 入口矩阵、作用域 / 使用情况 / 技能分发 / 初始化页与退出码场景同步
- 接入向导页落点为 `docs/cli/setup.md`，项目初始化说明并入 `docs/cli/task.md`
- 快速开始、30 秒上手、README 与首页统一以 `toolkit setup` 为官方接入入口
- `docs/cli/rule.md`、`docs/cli/setup.md`、`docs/rules/index.md` 同步预设适用面与四项说明
- `rule compose` 组合结果与文档站规则页同步更新锚点
- `docs/cli/rule.md`、`docs/cli/status.md`、`docs/cli/setup.md`、`docs/rules/commit.md` 同步显式同步口径
- 规则页、导航、规则组合器与上手文档同步

### 🧹 清理移除

- `workflow` 模块移除「技能上报」转发条，上报要求由 `usage` 模块独立承载

## 2.0.4

> 2026-11-23 发布

### ✨ 新增功能

- `skill uninstall` 交互多选按面分组并展示技能简介（真源描述优先，缺省用状态登记摘要），答案行显示「面｜名称」

### 🔧 功能调整

- `upgrade` 迁移多选改走统一交互基座，答案行只显示迁移项 id，ESC 按取消退出码（130）结束
- `skill list` 文本行不再展示目标目录数，统一为「名称 · 简介 · 版本 · 形态」；目录数仍保留在 JSON 的 `targets` 字段

### ⚡ 优化改进

- 目标选择、作用域向导的技能 / 项目列表与 `upgrade` 迁移项统一单行展示，长路径按中段省略，辅助说明暗色；向导项目答案行只显示「项目名 · 相对路径」
- 交互列表的技能简介改为单行、暗色，按终端列数并扣除勾选符与禁用原因宽度截断；提交后的答案行只保留选项名
- 多选答案超过 6 项折叠为「前 5 个 等 N 项」，作为交互基座统一行为

### 📝 文档更新

- 目标选择交互口径校正为「禁用行整体置灰、路径类名称中段省略」
- 修正 `skill uninstall` 交互分组口径为「多组时插入分隔行」，与实际行为一致

## 2.0.3

> 2026-11-23 发布

### ✨ 新增功能

- 作用域策略支持 `delivery`（`full` / `gated` / `off`），同一条规则同时给出生效结论与内容形态，可表达「同一技能在 A 目录入口壳、在 B 目录全文」
- `scope policy add --delivery`；`scope policy list` 与 `scope status --skills` 显示形态；`deny` 与 `full` 互斥，加载告警并丢弃
- `privacy.localPaths`（`off` / `warn` / `error`，默认 `off`）与写盘归一：开启后 `task add` / `update` / `import` / `archive` 把本机绝对路径归一为 `<本机>/…/末段`、`~/…/末段`；业务仓库不配置即保持 `off`，归档可继续保留本地路径
- `toolkit privacy scan [--fix]` 按档位扫描本机绝对路径，任务归档 / 规范载体 / 变更集阻断，文档与技能只提示；`--fix` 只归一任务区与规范载体，`off` 档位整次跳过
- 作用域写命令（`scope list *` / `policy *` / `skills *` 与向导）写入后按矩阵自动收敛技能产物，写前预览形态变更、写后逐技能报告
- `toolkit skill reconcile`，手工改配置或队友 pull 后一键对齐已装产物形态（不改选择集、不新增技能）
- `toolkit skill list` 查看已装技能的名称、简介、版本、形态与目标数；`--all` 含未安装（形态位显示「未安装」）、`--format json` 机器可读
- 技能状态条目增加 `summary`，来源不可解析时列表用登记的简介与版本兜底，旧账缺字段照常读取
- `skill status --matrix [--at <目录>]` 逐技能列出产物形态、当前目录形态与命中规则依据，支持 `--format json`
- 技能选择列表与 `skill list` 在名称后展示简介（`description` 首句，按终端显示宽度截断，中文按 2 列），选择 / 卸载 / 列表共用同一行格式与截断口径；JSON 契约不变

### 🔧 功能调整

- 项目面薄壳术语与规则帮助文案统一
- 作用域薄纪律改为 status 按需、同会话复用
- 作用域文本输出改用中文术语，内部规则 id 不再出现在人读输出
- 向导添加目录时询问生效范围；白名单裸路径在 status / list 给出提示
- 技能统计的人读输出改用中文 + 原值括注，不再直接打印枚举

### ⚡ 优化改进

- 状态符号统一为 ✔ / ✖ / ⚠️ / ·，状态与任务校验改「错误 / 警告」
- 帮助长描述收敛为一句
- `--no-redact` 只关密钥脱敏，路径归一由档位独立控制
- `task check` 复用同一扫描，`pnpm verify` 新增隐私步骤（`off` 时零噪音）
- 分发形态按「任一目录入口壳或不安装 → 全局入口壳」汇总，全全文技能不产生 guard 调用
- 作用域扫描菜单文案改为「按当前范围继续 / 扫描隐藏目录 / 展开仓库内部」
- 作用域向导提示改为可判断的人话（层、来源、名单外处理、技能规则）
- `--no-link` 只写配置并在 stderr 提示；`--dry-run` 预演包含技能形态变更；收敛失败退出码非 0
- `toolkit status` 检测到旧 `activation` / `skillDelivery.rules` 时给一次迁移提示（只提示，不自动改写）

### 🐛 问题修复

- 帮助与文档残留的旧术语 / 符号不一致
- 作用域判定与分发形态改为同一套解析器，消除「策略允许、形态却是入口壳」的分歧
- 规则层缺少作用域查询纪律，补一行薄引用
- 策略声明该目录不安装（`delivery: off`）时 guard 仍输出正文，现按未激活结束（stdout 为空、退出码 3）
- `scope list` 把含通配符的名单条目误报为「路径不存在」
- 扫描范围菜单在只剪枝嵌套仓库时不出现，且无法同时开启隐藏目录与嵌套仓库
- 白名单条目默认不覆盖子目录，新增 `--tree` 显式覆盖
- 作用域向导头部提示改用当前命令写法 `toolkit skill install`
- 名单配置的兜底拒绝被误判为无条件不安装，改为按目录限制推导入口壳
- 多个技能来源共用同一目标目录时，`skill status` 按后登记来源覆盖记录，把内置源已装技能误报为「同名冲突」

### 📝 文档更新

- 补充 docs/cli.md 的术语表与文案约定
- 统一 error 级在文档中的解释

## 2.0.2

> 2026-11-23 发布

### ⚡ 优化改进

- 统一交互措辞——Hook 状态行的「本机未检测到安装」改为「本机未检测到该 agent」，卸载多选提示改用「空格切换」
- 作用域向导的层选择在项目层 / 本地层不可用时只显示层名，不再展示实际不会写入的配置路径
- 技能多选中 core 条目去掉「（core）」后缀，禁用提示统一为「必装，不可取消」，与分组标题口径一致
- 安装目标选择列表去掉与禁用原因重复的括号后缀（未检测到 / 不存在 / 一次性 `--dir` / 共读），仅展示变化
- 安装目标选择列表改用分组标题（主目标 / agent / 自定义（一次性））并去掉「类型｜」前缀，与技能列表同一套分组语法

## 2.0.1

> 2026-11-23 发布

### 🔧 功能调整

- `task update` 从「搁置」转出时自动删除 `## 搁置` 节（转「已放弃」保留作终结理由），`task archive` 对已完成任务残留该节输出软告警（受 `--no-warn` 控制，不阻断）

### ⚡ 优化改进

- npm 搜索关键词补充 AI 协作与工具链相关词（`ai-agents`、`agent-skills`、`prompt-engineering`、`workflow-automation` 等）
- `skill install` 技能多选按来源分组并插入分隔标题（`包内 · 必装` / `包内 · 可选` / 外部来源名），组内按技能名升序，选择语义不变

## 2.0.0

> 2026-11-23 发布
>
> 本次为 major：升级步骤与命令 / 配置段 / 技能旧名对照见 `docs/upgrade-v2.md`；旧命令与旧技能名在 2.1.0 前保留别名并提示弃用。

### 🚨 重大变更

- 顶层命令统一为单数：`tasks → task`、`skills → skill`、`rules → rule`、`conventions → convention`；旧名保留别名并提示弃用，旧命令不再注册独立命令
- 发版域 `changelog` 改名为 `release`，子命令为 `status` / `bump` / `changelog` / `mirror` / `publish` / `audit` / `changeset`
- 技能名收敛为 `fxri-<族>-<主题>`：`plan-to-task → plan-task`、`session-recap → plan-recap`、`skill-authoring → writing-skill`、`docs-writing → writing-docs`、`text-encoding → code-encoding`；旧名写入 `metadata.previousNames`，已保存选择集与安装迁移自动跟随
- `usage` 收为 `show` / `data` / `config` / `setup` 四组，`record` / `log` 等上报入口保留在顶层；移除 `usage rule`，改用 `rule compose --module usage`（输出逐字一致）
- `scope` 的目录名单增删改收进 `scope list` 组，`scope list` 裸命令仍为查看
- `skills sources` 更名为 `skill source`；`install --from` 收敛为 `install --source <name|path>`，可直接传已登记来源名
- 包根输出下沉为 `skill status --path`，内容闸门开关下沉为 `config get|set skillDelivery.default`（on → gated、off → full）
- 配置段名统一为单数（`skillsInstall → skillInstall`、`skillsDelivery → skillDelivery`、`projectSkills → projectSkill`、`tasks → task`），旧段名读时兼容并提示，`init` 就地重写项目层 / 本地层配置文件
- 报告类 `--format json` 统一为八键信封 `{ schemaVersion, command, code, message, data, extend, debug, issues }`：`command` 为命令路径，`code` 为整数业务结论（成功 `200` / 报告含 error `422`），退出码移入 `extend.exitCode`，check 问题同时映射到顶层 `issues`；`usage data export`、`task export <path>` 与 `release changeset` 透传保持原格式；`config` 的 JSON 一并接入

### ✨ 新增功能

- `skills/namespaces.json` 族表与命名门禁：`skill lint` 校验族归属、主题与 `metadata.type/scope/triggers`
- `task add` / `task update`：按模板建档与改字段，非交互写入须 `--yes`；TTY 下答完提示即执行
- `rule check` 校验规则模块与规则页的更新锚点是否同源
- 根级 `--cwd <path>`：所有命令共用同一工作目录入口，非法路径按 1 退出
- `toolkit upgrade` 一键迁移 v1 工程（三层配置段名与旧闸门键、`package.json` 旧钩子与旧命令名、技能旧名、规范载体与历史 `.bak`），支持 `--check` / `--dry-run` / `--diff`（行级差异，JSON 给 `data.diffs[]`）/ `--format json` / `--restore` 备份恢复
- `toolkit status` 只读聚合：一条命令汇总任务区 / 技能现场 / 配置层 / 文档站 / 版本与弃用项，支持 `--check`（error 级问题退出 1）与 `--format json`；检测到 v1 旧形态时追加「迁移」区块（只查项目层与本地层，不进 `issues`）
- `toolkit config list / get / set / unset` 作为配置唯一写入口：键清单（类型 / 默认层 / 可写层 / 敏感标记）由 `src/config-keys.ts` 单源维护，非法键给最接近的候选；支持 `--cwd` 与 `list --layer`，未写键显示默认值，`--reveal` 控制敏感值原文；`docs.nav.helpChildren` / `docs.nav.pageSizeExclude` 可逗号分隔写入
- `release mirror` 按主版本分页（`docs/changelog.md` 只保留最新主版本，旧主版本归档到 `<major>.x.md`），支持 `--dry-run` 与 `--check`（逐页比对并汇总缺页 / 多页 / 内容差异）
- `docs/upgrade-v2.md` 升级说明与命令对照表：覆盖三步升级、命令 / 技能 / 配置段对照、JSON 信封与锚点变化；对照表由命令注册表生成，`pnpm verify` 校验生成段未漂移
- `fxri-plan-task` 冲突体检：≥2 个任务进入执行态时、建档之前检查文件争用 / 顺序 / 契约 / 文档 / 变更集 / 跨仓 / 授权与共享现场；阻断项停在体检阶段并附处理方案，调序经「继续」恢复、改范围须重新开工
- `fxri-plan-review` 增加冲突复核轴：只查最近一轮执行态是否体检、阻断是否经授权，讨论期改表不算问题
- 文档与技能产物改为生成块（项目面技能候选目录表、环境变量清单、升级对照表），`--check` 接入 `pnpm verify`
- 技能与工具离线自包含：候选目录表增包内生成副本，技能内远端文档链接改为本地指针
- 透传 changesets 的子命令原样返回子进程退出码，被信号终止时按 128 + 信号编号（如 SIGTERM → 143）
- `fxri-writing-docs` 增补代码块内联注释对齐口径：按显示宽度、分组取相对最长基准（≤5 行取最长，≥6 行取中位数 + 10 以内的最长），目录树整块一列到底；技能版本升至 0.2.1
- 可选技能 `fxri-test-tty`：沉淀 node-pty / ConPTY 交互测试驱动与断言清单，退出码以被测 CLI 文档为唯一真源

### 🔧 功能调整

- `docs` 裸命令改为默认全量校验（theme / nav / dist），并新增等价的 `docs check`
- v1→v2 升级提示改为先执行 `toolkit upgrade`；升级说明页与 CLI 参考新增「升级迁移」入口，帮助下拉移除该入口、侧栏新增「升级」分组
- 升级、init 与帮助尾部先给本地文件或本地命令，在线页面标为可选补充
- `skill plan`、`skill mount`、`usage log` 等低频命令在 help 中隐藏

### ⚡ 优化改进

- 旧顶层名在参数解析前重写到新命令并提示弃用，别名保留至 2.1.0，命中记录由 `toolkit status` 汇总；运行期生成的命令文案（`init` prepare 钩子、各域提示、门禁脚本）同步新名，help 只呈现新命令
- v1 更新检查识别 2.x 时先引导阅读升级页，不直接给出安装命令
- 配置默认值、技能枚举、状态文案、环境变量名与阈值常量收敛到单一真源，`config list` 与 help 自动跟随；退出码数值收敛到 `src/exit-codes.ts`，`src` 下不再允许 2 / 3 / 130 字面量
- `config list` 一次加载三层配置，不再逐键重复读盘；`unset` 提示删除后的生效值与来源层
- `init` 忽略片段补 `.toolkitrc.json.bak` / `.toolkitrc.local.json.bak`，避免重写配置时备份文件被误提交
- `fxri-writing-docs` 放宽导航锚点规则——允许导航指向稳定小节的页内锚点（须对应当前标题、同组显示名唯一、只作补充入口），死锚点与整页碎片化仍禁止
- 技能入口瘦身：`fxri-plan-task` / `fxri-plan-recap` 压到 150 行告警线内（同主题判别表与四级时间源表下沉 references），`fxri-plan-task` / `fxri-release-changelog` 的重复条文收敛到 references，判定口径与流程不变
- 技能安装交互多选按 core 组在前、optional 组在后展示，组内保持名称升序
- 品牌与描述统一：根描述改为「把对话里的方案与交付，沉淀为仓库内可校验、可分发、可迁移的工程资产」，同步 CLI 描述、包描述、README 与首页；README 写三层能力表述与命令域清单，能力矩阵按协作 / 分发 / 治理重排；社交分享图按原图参数复刻、副标题同步
- 文档触达面、命令域与文档索引集合加机检，语言列表收敛到单一出处；文档一致性测试补 `docs/site-nav.json` 锚点校验
- 新增 C-49 离线自包含规范，`check-consistency` 拦截技能内未标可选的远端链接、越界相对链接与无兜底的跨技能引用

### 🐛 问题修复

- 非 TTY 写确认退出码统一：`config set` / `config unset` 缺 `--yes` 时由 1 改为 2；TTY 下 `task add` / `task update` 答完提示即执行，不再多余要求 `--yes`
- 配置 JSON 非法时 `init` 报「解析失败，未改写」，不再误报「已是当前写法」；数值键拒绝十六进制与科学计数法；全局层 `~/.toolkitrc.json` 的旧段名提示改为手动改名指引
- 交互输入被关闭（非 TTY / EOF）时按无交互退出码结束，不再误报为用户按 Ctrl+C 取消；`skill install` / `skill uninstall` / `skill bump --all` 交互中按 Ctrl+C 按取消处理（130、不写文件）
- 缺必填参数或必填选项时的解析错误改为中文提示，与退出码文档承诺一致
- 标准输出管道被下游提前关闭（`toolkit --help | head -1`）时静默以 0 退出，不再打印 EPIPE 堆栈
- `skill source remove <未登记> --dry-run` 与实跑一致，退出 1 并提示未找到来源
- 技能自查清单的 `--from` 说明补齐 `skill bump` 命令前缀，避免按字面执行失败
- 归档完成时间识别支持单数字分钟，`2026-1-2 3:4` 归一为 `2026-01-02 03:04`
- Windows 上 Node 23 清理悬空技能链接时 `rmSync` 不生效，改为对悬空链接走 `unlink`
- 技能使用事件 schema 的 agent 枚举补齐 `dsh`

### 📝 文档更新

- 补充 `release changeset add` 非 TTY 不创建变更集、裸 `docs` 未检测到目录时跳过并退 0 的口径；退出码页补「外部终止与断管」契约
- 统一文档与示例代码块内联注释的对齐位置（按显示宽度计算，短命令对齐到组内相对最长命令后 2 空格，超长命令只留 1 空格）
- `fxri-plan-task` 的候选目录表改为指向配置参考；开工词闭集、技能体量阈值、脱敏规则清单与规则模块数改为指向单一真源
- 修正首页旧命令名、`skill` 裸命令表的 `mount` 交互口径与 `--no-hooks` / `uninstall --skills` 简写
- 补全文档站校验页的导航规则版本表

## 1.17.8

> 2026-11-21 发布

### ✨ 新增功能

- `skillsDelivery` 配置段（`default` + `rules`）与 `toolkit skills plan`，技能分发形态改为单一真源推导——全文 / 入口壳 / 不安装三态，支持 `off` 不安装与残留清理
- `SKILL.md` 支持 `metadata.delivery`（`full` / `gated`）作为技能包默认形态，用户规则仍可覆盖
- 作用域策略直接推导分发形态——带条件限制 → 入口壳，无条件拒绝 → 不安装，不再依赖手动开启内容闸门
- `skills status --explain <技能>` 逐级解释推导过程与被压规则，文本与 JSON 同源，外部来源技能同样参与
- 项目面按 `skillsDelivery` 落入口壳，真源落 `<仓库根>/.agents/skills/`，`off` 不落产物并由 `--prune` 清理残留
- `install --check` 只报告待收敛项并以退出码 1 结束；`status` 输出待收敛计数与 `pending` 数组，两者口径一致

### 🔧 功能调整

- `skills gate on|off` 改为只写 `skillsDelivery.default`，不再覆盖已配规则；`--gate` / `--embed` 同样改写新段，项目面实际生效
- `metadata.gate: false` 提到最高优先级，命令行 `--gate` 不再覆盖技能的单点退出

### ⚡ 优化改进

- `fxri-plan-to-task` 入口由 171 行 / 7937 字符收敛到 149 行 / 约 6800 字符，失败模式表下沉 `references/task-spec.md` §8，闸门与流程语义不变
- 项目面 `status` 识别入口壳形态与漂移，`scope guard` 优先读取仓库内真源副本
- `prepare` 钩子改为 `--refresh`，只刷新已存在产物、不新增技能，非 TTY / CI 只打印漂移
- `skillsInstall.gate` 与 `metadata.gate` 作为旧键读时兼容并提示迁移，2.0.0 起移除

### 🐛 问题修复

- 项目面分发计划把真源目录判成仓库根，安装完成后误报全部技能待收敛
- 分发计划把未选择的已登记技能误报为「来源不可解析」
- Node API 未导出文档承诺的 `resolveTasksDir` 与 `configStatus`
- `toolkit help --help` 把 `--help` 当作命令名并以非 0 退出；根域与 `scope policy`、`scope skills` 同步修正
- 判定为入口壳但来源不可解析的技能报错中止，不静默降级全文
- `--check` / `--refresh` 在终端不再进入选择与确认交互；`--refresh` 忽略写选项时向 stderr 告警
- `--gate` 首次开启提示以 `skillsDelivery.default` 为基线，重复执行不再误报
- `depends_on` 的 YAML 块状数组写法被静默解析为空，现支持块状数组并与内联数组结果一致

### 📝 文档更新

- 明确多语言 CHANGELOG 镜像在 `--lang` 非默认语言时追加语言后缀
- CLI help 与 README / FAQ / 快速开始对齐分发形态新模型
- 任务文件规范补明 `depends_on` 的两种合法写法

### 🧹 清理移除

- 移除 `skills gate` 的无效 `--all` 占位（与 `gate on` 完全等价）

## 1.17.7

> 2026-11-21 发布

### ✨ 新增功能

- 内置 `fxri-docs-writing` 技能，覆盖文档站分类骨架、页面标题「显示名（标识）」、索引与行内引用口径、导航短别名与 404 兜底

### 🔧 功能调整

- `docs nav check` 的分组名长度改按显示单位计（CJK 按字、空格分词语言按词），配置键新增 `maxGroupUnits` 并兼容 `maxGroupHan`

### ⚡ 优化改进

- 技能条文去掉「中文 / 汉字」硬编码，长度约束改按显示单位表述，与文档写作技能同口径

### 🐛 问题修复

- `skills bump` 在技能根为链接别名（符号链接 / junction / 临时目录短名）时误报两处版本不一致，导致无法写回

### 📝 文档更新

- 作用域配置页标题与入口改为 activation / policies 双口径，旧锚点保留
- 项目级激活模板补「策略 / 技能矩阵」路径，并指向作用域配置页
- CLI 总表补全 scope 子命令，避免误读为仅四个命令
- 首页作用域条目补充策略规则与技能矩阵，与 README / FAQ 口径对齐
- CLI 与配置参考页标题统一为「显示名（标识）」，索引改用完整标题、行内引用改用显示名
- `toolkit scope --help` 的向导描述与 scope 命令页摘要补「技能矩阵」

## 1.17.6

> 2026-11-21 发布

### ✨ 新增功能

- `toolkit scope policy` 命令面，统一新增 / 列出 / 移除 / 清除路径、标记、远端与技能维度策略
- 策略支持 `--id` 跨层唯一标识（拒绝空白 / 控制字符与 `legacy:` 前缀）与 `--at` 判定起点，帮助写明层优先级与覆盖语义
- `toolkit scope skills` 快捷视图与 `toolkit scope status --skills`（覆盖已安装外部技能），按技能维度查看允许 / 拒绝结论
- `scope list` 展示策略摘要，`scope status` 区分策略来源与旧字段模式
- 技能矩阵能力整体对外可用，`scope policy` / `scope skills` 与向导可按技能维度限制正文下发
- `scope status` / `scope skills list` / `skills status`（项目面）提示矩阵与内容闸门联动、策略失效与已安装但未允许的技能；
  `skills status --format json` 增 `linkage` 字段
- `toolkit scope` 向导增加技能矩阵页，可按当前项目 / 手动项目与子路径 / 扫描项目选择范围
- 矩阵支持「只允许列出的技能」与「全部允许但排除」两种模式，可勾选档案与单个技能
- `fxri-skill-authoring` 技能，统一技能编写骨架、references 拆分与安全边界
- `references/checklist.md` 逐项自查清单，机械规则指向 `skills lint` 与 `skills bump`
- `skills bump` 支持 `--dir` 多根目录，外部工具仓可直接复用版本递增
- `skills lint` 校验技能命名、frontmatter、版本双写、篇幅、references 与敏感信息，支持 `--base` 版本递增比对、
  多根目录、`--strict` 与 JSON 输出（退出码 0 / 1 / 2 区分无问题、校验失败与用法错误）
- 本仓 `verify` 增加 `skills lint` 步骤（默认档 + `--base` 最近标签），技能内容变更未递增即失败

### 🔧 功能调整

- `skills bump` 两处版本不一致时默认报错，可用 `--from frontmatter|body` 显式选择源头

### ⚡ 优化改进

- 策略 / 档案写命令预览展示完整规则与档案名单，未提供的名单被清空时给出告警
- 移除档案时提示仍被哪些策略引用，以及更高层是否仍有同名档案
- 矩阵复用策略校验与写盘，空现场提示先安装技能或创建档案，不写空规则
- `skills bump` 写回前按待写内容运行一次 `skills lint`，校验未通过时不写任何文件

### 🐛 问题修复

- `scope policy add --effect deny` 拒绝写入会被内核忽略的技能名单，指引改用 `scope skills deny`
- 策略只能引用其所在层及更低层定义的档案，避免全局策略引用项目档案后在其它项目失效
- `scope skills profile` 省略档案名时按 `--layer` 过滤列表，不再静默忽略显式层
- 档案名单按包内技能清单校验精确技能名，allowlist 引用空 allow 档案与 deny-only 档案展开时给出定向提示
- `scope policy reset --paths` 支持用具体路径匹配策略中的 glob 条件

### 📝 文档更新

- 入门与 FAQ 的作用域说明补充策略规则（条件 + 技能维度）与技能矩阵入口
- 修正安装面说明迁至配置参考后仍指向旧锚点的三处引用
- 入门页判定顺序标注为旧字段口径，并补策略规则的完整优先级
- skills 命令页的安装面与项目面归属账迁至配置参考的「作用域与安装面」，命令页只留指引
- README 作用域条目同步策略 / 技能矩阵，移除已迁出的批量挂载描述
- 作用域页补策略规则、档案、优先级与合并、子目录、软限制边界五节与示例
- scope / skills / CLI 总览同步 `scope policy`、`scope skills`、`status --skills` 与「策略 / 档案」术语
- 技能章节指向 `fxri-skill-authoring`，说明规范真源在 toolkit、产品仓只调用 lint / bump
- 技能表与文档索引同步新增技能

## 1.17.5

> 2026-11-21 发布

### ✨ 新增功能

- 新增统一交互基座（菜单 / 返回 / 确认 / 结果块），`rules compose` 接入 ESC 返回与 `--dry-run`
- 新增 `scope exclude` / `scope default` / `scope reset` 与 `scope remove --from/--to`，补齐黑名单与默认值的非交互入口
- 新增 `scope wizard` 状态优先菜单，白名单 / 黑名单 / 条目互转 / 默认值与高级规则一步可达
- 新增 `skills gate [on|off]` 查看 / 切换内容闸门，`skills mount [dir]` 承接批量挂载
- 新增 `usage wizard` 交互菜单，状态、统计、开关、Hook、上传与导出清理直接复用对应子命令实现

### 🔧 功能调整

- `rules` / `scope` 的 `--format` 非法值改为报错退出 1，不再回落文本
- `scope add/exclude/remove` 需显式目录，写前统一预览并输出结果块；相对路径按目标层项目根解析
- `mode: denylist` 兼容读为 `all`，`status` / `list` 明确标注并在写入时归一
- 裸 `scope` 非 TTY 改为输出状态摘要并退出 0；内容闸门与批量挂载从菜单移除，改用 `skills install --gate` 与 `skills mount`
- `skills install` 三步交互支持 ESC 逐级返回，取消与确认统一走交互基座，互斥校验收敛为冲突表
- `skills install --all` 与 `skills bump --all`（含 patch / --set）非交互须显式 `--yes`，`--dry-run` 只预览
- `skills sources notify` 接受 `--layer` 作为配置层别名，与 `--scope` 冲突时报错
- `scope mount` 已移除，批量挂载统一由 `skills mount` 承接
- 裸 `usage` 非 TTY 改为输出 info 摘要与子命令提示并退出 0，不再以退出码 2 结束
- `enable` / `disable` / `origins` / `scope` / `capture` / `storage` 支持 `--format json`，`origins` 与 `storage` 文本输出只打印本段
- `hooks install` / `hooks remove` / `uninstall` 写前统一预览确认，非 TTY 须显式 `--yes`

### ⚡ 优化改进

- 各域 `--format` 帮助统一为「json，输出到 stdout」，scope 的 `--yes` 写明跳过写前确认
- 规范一致性检查新增入口矩阵、术语表与退出码断言，`cli-golden` 补裸命令矩阵快照

### 📝 文档更新

- `docs/cli.md` 新增裸命令入口矩阵与术语表，退出码表补齐 `3` 与交互适用面
- `skills` 命令页压缩示例并下沉全局面分发细节至配置参考，scope 页同步挂载迁移措辞

## 1.17.4

> 2026-11-21 发布

### ✨ 新增功能

- 新增全局 `--no-color` 开关，并支持按 `NO_COLOR` / `FORCE_COLOR` 控制终端颜色输出

### ⚡ 优化改进

- 终端提示按语义着色，成功、告警、失败与操作指引使用不同颜色，`✔` / `⚠️` / `✖` 符号在关闭颜色后仍保留

## 1.17.3

> 2026-11-21 发布

### 🐛 问题修复

- `toolkit rules compose` 复制的内容在中文 Windows 上粘贴后乱码——文本改为经 UTF-8 临时文件交给 PowerShell 读取，并移除走 ANSI 通道的 `clip` 兜底

## 1.17.2

> 2026-11-21 发布

### 🔧 功能调整

- 作用域路径匹配改为字符串口径（不解析符号链接），glob 与 `re:` 同一口径、同一份配置在各系统结论一致；`re:` 规则不再因 macOS 符号链接前缀失配，Windows 上以 `/` 开头的规则不写盘符也能命中
- 技能名与 `gitRemotes` 匹配统一不区分大小写，不再按平台分支
- `toolkit scope` 的扫描写入与状态展示都保持用户看到的路径形态（原始大小写，不改写为真实路径）

### ⚡ 优化改进

- 作用域扫描列表与净变更候选的排序改用显式 locale，同一份数据在各系统顺序一致

### 🐛 问题修复

- `~` 折叠按大小写口径比较前缀，路径写法与 home 大小写不一致时不再漏折叠

## 1.17.1

> 2026-11-21 发布

### ✨ 新增功能

- `toolkit scope` 交互页提供「← 返回」项与 ESC 返回（回到上层菜单），不再只能用 Ctrl+C 退层

### 🔧 功能调整

- 环境变量统一为 `FX_TOOLKIT_` 前缀（`FX_TOOLKIT_REDACT` / `FX_TOOLKIT_CHECK_WARN` / `FX_TOOLKIT_NO_UPDATE_CHECK` / `FX_TOOLKIT_DEBUG_UPDATE_CHECK` / `FX_TOOLKIT_USAGE_DIR` / `FX_TOOLKIT_USAGE_AGENT` / `FX_TOOLKIT_USAGE_NO_WORKER` / `FX_TOOLKIT_USAGE_SESSION`），避免同组多产品变量撞名
- 旧名 `FX_*` 与 `TOOLKIT_USAGE_*` 不再读取；升级后请改用新名（本项目未保留兼容层）
- 命中旧名时在 stderr 提示一次改用新名，取值仍按新名或默认值处理，不复活兼容读取
- 需要交互但当前环境不支持时统一输出 `⚠️` 提示并以退出码 `2` 结束（`toolkit scope` 此前打印帮助并返回 0）

### ⚡ 优化改进

- 交互能力统一到 `src/prompts.ts` 一层——TTY 判定、非交互退出码、列表分页、「返回 / 退出」词汇与取消收口共用同一份实现
- `skills` 技能多选分页由 12 行对齐到统一的 15 行；`rules compose` 由 10 行对齐为 15 行

### 🐛 问题修复

- `toolkit scope` 等交互在中途按 Ctrl+C 后卡住、需要多次按键才能退出；取消统一以退出码 130 结束，不再在残留的 readline 状态上重开提示
- 交互取消的退出码口径不一致（0 / 1 / 130 并存），`usage` / `rules` / `skills` / `scope` 统一为 130
- `toolkit skills bump` 批量递增确认取消时退出码为 0，改为 130
- 取消判定的正则兜底过宽，普通错误信息含 cancel 时曾被误判为用户取消
- 移除 `fxri-plan-to-task` / `fxri-plan-review` / `fxri-session-recap` 正文中的入口壳指示，闸门形态只由安装产物承载
- 作用域文档中「本页命令只读」「只写全局」「仅交互写入」「包内正文」等过期表述

## 1.17.0

> 2026-11-21 发布

### ✨ 新增功能

- `toolkit rules compose` 无参且处于 TTY 时交互式选择预设或自定义模块，组合后尝试复制到剪贴板
- `toolkit scope` 设置生效范围支持规则归属（全局 / 当前项目 / 当前项目本机）与父目录递归扫描多选
- 扫描支持多父目录、关键字过滤，0 结果时可就地开启下探 / 隐藏目录 / 嵌套仓库
- `scope add --layer global|project|local`，非交互可写项目层 / 本机层（缺省全局）
- `scope remove` 支持按配置层管理名单，交互列出白 / 黑条目及路径失效、被同层规则覆盖状态
- 移除时可一步完成白名单转黑名单 / 黑名单转白名单；非交互支持多个目录与 `--layer`
- `scope list` 输出条目存在性，文本列出「条目异常」，JSON 增加 `items` 字段
- `toolkit scope status` / `toolkit scope list`，按项目 / 目录解析 `activation` 配置并给出判定与来源
- `activation` 配置段（模式、白/黑名单、marker、git 远端），默认 `all` 保持全域生效
- `activation.skills` 技能级作用域，按技能名（glob / `re:`）覆盖 `mode` / `include` / `exclude`，未命中回落目录级
- `scope status --skill <name>` 按技能级规则判定，`matchedRule` 以 `skill:<键>:` 前缀标明来源；`scope list` 同步输出技能级规则
- `toolkit scope` 无参交互菜单，可查看状态、设置生效范围、管理目录与批量挂载
- `scope mount <父目录>` 批量项目面安装，扫描一层、多选仓库、显式确认，支持 `--dry-run`
- `toolkit skills install --gate` 开启内容闸门，按 `skillsInstall.gate` 规则（默认全量，可用 `{ include, exclude }` 裁剪）把技能改写为入口壳，正文由 `toolkit scope guard <技能名>` 按作用域下发；技能可用 `metadata.gate: false` 退出
- `toolkit scope guard <技能名>` 激活时输出正文、参考目录走 stderr；未激活退出码 `3` 且 stdout 为空；技能名非法或不存在退出码 `1`；支持按状态文件登记的外部来源解析
- `toolkit skills install --embed` 回退全文；`skills status` 显示闸门开关、接管规则与入口壳形态；开关写入 `skillsInstall.gate`，首次开启提示接管数量
- 快速开始补「配置全局规则」小节与规则落地入口，FAQ / 操作手册 / 指南同步口径

### 🔧 功能调整

- 运行时下限下调至 Node 18.17.0，全部命令（含交互式选择与 `changelog` 透传子命令）在该版本可用
- `engines.node` 由 `>=20.19.0` 放宽为 `>=18.17.0`；低于门槛时输出中文提示并以非 0 退出，不再透出英文模块错误
- 选中目录可加入白 / 黑名单或移出，冲突目录就地互转，写入前展示模式与两列表预览
- `scope add` 无参进入交互，支持多个目录；非交互遇黑名单同路径自动互转并告警
- 作用域路径规则支持 `re:` 正则与 `~` / 相对路径解析，此前文档声称支持但实际不生效
- 作用域判定基准由当前目录改为项目根（git 根优先，其次 `.tasks` 根），子目录按项目根匹配
- `scope status` / `scope list` 输出判定基准 `baseDir`，新旧口径结论不同时在 stderr 提示
- README 与文档站首页的「30 秒上手」改为官方推荐路径（全局装 CLI → `toolkit skills install` → `toolkit rules compose`），任务区初始化改由 AI 执行
- 安装方式改为全局默认、项目 devDependency 作为团队方案；快速开始命令统一为 `toolkit`，项目内安装另注 `pnpm exec toolkit`

### ⚡ 优化改进

- 交互组件改为统一惰性加载，失败时给出升级与非交互参数两条出路
- 新增 Node 18 运行下限冒烟作业，防止依赖升级悄悄抬高门槛
- 扫描结果页显示跳过统计，有隐藏目录时可切换包含隐藏目录 / 嵌套仓库后重新扫描
- 判定按真实路径比较，未配置 git / marker 时不启动子进程
- README 与文档首页补充作用域入口（30 秒上手、能力矩阵、首页卡片与痛点表）
- 快速开始新增「只想在部分项目生效」小节，给出 status / add / mount 三条最短命令
- 文档侧栏把「作用域」前移到 CLI 参考靠前位置，指南分组新增「项目级激活」
- `toolkit --help` 页脚增加作用域常用入口提示
- CLI 入口拆分为 guard 快速路径与常规命令分包，guard 启动不再加载完整命令集
- `fxri-plan-review` 增加多轮复核的收敛纪律，禁止需求扩散、凭空新增范围与重复结论

### 🐛 问题修复

- 名单条目存在性与覆盖提示按配置层项目根解析相对路径，不再以当前目录为基准
- 路径正则大小写口径全平台统一不区分（此前正则按平台分支，Windows 与 Linux 结论可能不同）
- 闸门按技能身份判定；`--gate` 下 `--copy` 明确告警；`skills status` 按实际产物显示闸门状态并识别过期入口壳（`gate-drift`）
- `--gate` / `--embed` 开关改为安装成功后落盘，`--dry-run` 与存在失败条目不写，避免开关与实际产物脱节
- `metadata.gate` 非法取值告警一次并按未声明处理，不再静默忽略

## 1.16.21

> 2026-11-20 发布

### ✨ 新增功能

- `tasks normalize` 只读模式报告归档文件的 UTF-8 BOM（`fixable`，可 `--fix` 去除），补齐 active 报、archive 不报的不对称
- `tasks normalize --fix` 剥离 `active/` 与 `archive/` 下任务档的 UTF-8 BOM（只对带 BOM 的文件写回，输出附「去除 BOM N 个文件」）

### 🔧 功能调整

- `tasks check` 的 active BOM 告警补「可用 `toolkit tasks normalize --fix` 修复」指引
- `tasks normalize` 的定位从「归档块归一化」扩为「任务区归一化」，帮助与文档同步

## 1.16.20

> 2026-11-20 发布

### ✨ 新增功能

- `status: 已放弃` 的档须在正文写非空 `> 放弃原因：` 行，`tasks check` 缺行 / 空值 / 非已放弃残留均软告警
- `tasks archive` 对缺放弃原因的已放弃档给一条合并软告警（受 `--no-warn` 控制，不阻断归档）
- `status: 阻塞` 的档须在正文第一个二级标题处写 `## 阻塞` 三行（阻塞原因 / 解除条件 / 阻塞日期），`tasks check` 校验节位置、顺序、全角冒号与日期格式
- 解除后保留该节并追加 `- 解除记录：YYYY-MM-DD …`；解除记录日期晚于阻塞日期却仍标阻塞时软告警（重复阻塞的旧记录不误报）
- `tasks import --target archive` 对已放弃但来源无正文或缺放弃原因的记录给一条合并软告警，不阻断导入
- `tasks check` 校验搁置节形态——节须位于正文第一个二级标题、四行顺序固定、全角冒号、搁置日期为 `YYYY-MM-DD`；非搁置档残留该节提示（转「已放弃」时保留不计）
- `tasks` 总览对搁置行给出「搁置 N 天」，超 90 天标 `⚠️`、超 1 年提示「建议终结」；`--format json` 与导出产物新增 `heldDays` / `heldDaysApprox`（CSV 与待完成 sheet 追加「搁置天数」派生列，导入按未知列忽略）
- 会话恢复输出改为「搁置 N 项，其中 M 项超 90 天」，与 `tasks` 总览同口径

### 🔧 功能调整

- 明确 `completed` 在已放弃档表示放弃（终结）时刻；统一「解除条件 / 重启条件」两个既有术语，不再引入第三种写法
- 升级前先为存量已放弃档补齐放弃原因，否则项目若要求 `tasks check` 的 warn 为 0，升级当刻即被存量告警击穿门禁
- 升级前先按新形态补齐存量阻塞档的 `## 阻塞` 三行（或转出阻塞态），否则项目若要求 `tasks check` 的 warn 为 0，升级当刻即被存量告警击穿门禁
- 搁置档规范补节位置、四行形态、搁置日期口径与离开搁置规则（转待办删节、转阻塞改用阻塞节、转已放弃保留）；明确串行前后继只写正文计划位置行、不写 `depends_on`
- 升级前先按新形态归一存量搁置档，否则项目若要求 `tasks check` 的 warn 为 0，升级当刻即被存量告警击穿门禁

### 🐛 问题修复

- `tasks check` 的变更集正文行检测漏掉单行、无类型前缀的说明段落——改为任意列 0 正文行、阈值 1 行即报，跳过标题 / 引用 / 代码围栏 / HTML 注释

### 📝 文档更新

- `SPEC.md` 新增 §2.4 放弃理由，任务规范通用版、`docs/guide.md` 与 `docs/cli/tasks.md` 同步
- `SPEC.md` 新增 §2.5，任务规范通用版、`docs/guide.md` 与 `docs/cli/tasks.md` 同步；非阻塞档保留该节不校验形态与位置
- `changelog-format.md` 明确变更集正文只允许条目，升级提示写成 `- 修改：…`，并同步检测判据与阈值

## 1.16.19

> 2026-11-20 发布

### ✨ 新增功能

- 新增 `personal` 规则模块与「个人偏好规则」页：承载可裁剪的个人取舍（当前为任务收尾自动提交），`complete` / `full` 预设含该模块，`complete` 标签改为「自用全篇」
- `pnpm verify` 新增规则块读者向措辞扫描：可复制块内出现读者向说明即失败并提示移到页面

### 🔧 功能调整

- 规则快照首行只保留 `> 规则更新时间 YYYY-MM-DD HH:mm`，「快照与当前值不一致即重新复制」的说明移至规则页正文
- 模块准入标准、「暂无对应技能」等解释性说明移至规则页并保持可见，可复制块内只留业务文本
- 工作流补「建议与加固须有触发证据，无证据的前瞻性扩面只作提示」，偏好覆写措辞去掉模块概念
- `personal` 只承载覆写项：check 反馈优先与授权不继承回归 `workflow`，升级提醒由 CLI 提示文案承接

### ⚡ 优化改进

- 规则层收录判据补「用户可裁剪偏好」一类，`personal` 紧跟 `workflow`，模块体量棘轮独立设限；偏好页与说明改为使用者视角，覆写项与被覆写模块默认值成对

## 1.16.18

> 2026-11-19 发布

### 🔧 功能调整

- `fxri-text-encoding` 新增「先分诊」——报错先按性质归类，解析 / 语法类不属于本技能（先按宿主 shell / 语言的语法与版本排查），字符形态异常才进入乱码三问
- 元数据边界改为通道口径——按「版本控制 / 平台元数据」建模，git 的 `-m` / `-F` 只作示例，其他 VCS 与平台元数据命令同样适用
- 附表同步收紧相关口径——默认解码表只作文件读取基线，参数通道能否往返取决于目标程序与 `$OutputEncoding`；「已验证通道」在机器、宿主、CI 变化后即失效

## 1.16.17

> 2026-11-19 发布

### 🔧 功能调整

- `fxri-text-encoding` 补提交信息 / tag 注释的编码通道口径——非 ASCII 元数据优先走 UTF-8 无 BOM 文件（`git commit -F` / `git tag -F`）或 stdin 并回读核对，`-m` 仅用于纯 ASCII 或已验证通道；同时明确「提交信息的内容风格」与「编码通道」的归属边界

## 1.16.16

> 2026-11-19 发布

### ✨ 新增功能

- 开工判定补「反问兜底」——表达明显指向开工但未命中开工词闭集（开整 / 上手 / 走起）时先反问一句，不静默也不自行开工
- 授权词表补「委托与裁量」族（你看着办 / 随你 / 都行），并区分「委托这一步」按对象级执行与「委托整个方案」回方案态确认
- 授权态 U（无授权）/ A（执行中）/ P（暂停）与状态相对词表，「继续」在未开工时是继续评估、在开工被打断后是恢复执行（回显范围 → 复核现场 → 再动手）
- 微操作（明确指向单个文件 / 单条命令）属对象级授权，无需开工词即可执行；指代方案清单的「把这些都改一下」不属此列
- 文档站侧边栏「常见问题」展开为四个分组锚点子项，顶栏保持两项不变
- 任务状态 `搁置`，用于「已建档但本阶段不投入」——不终结、不归档、可唤醒；`toolkit tasks --status 搁置` 可单独盘点
- 快速开始安装节按包管理器列出四行可直接复制的命令，并说明升级用同一条安装命令
- `usage` 模块顶部注明暂无对应技能承载；`workflow` 顶部写入准入标准（脱离技能仍成立才进规则）
- `pnpm verify` 增规则模块体量棘轮，超限直接失败并提示把细节移回技能
- 反问之后再回「嗯 / 行吧 / 随便」视为未授权，回方案态并明确告知「要开始时告诉我」，不重复追问
- FAQ 补「说了开始，AI 却反问或没动」一条，说明开工词口径与含糊回应的处理
- 文档站「快速开始」安装节补「无全局安装的包管理器（yarn 2+ 等）」的后续路径——装为项目 devDependency 后跑 `toolkit skills install --scope project`，技能真源落仓库内并随仓库入库，或用 `yarn dlx` 临时执行

### 🔧 功能调整

- `fxri-plan-to-task` 升至 1.12.1，`docs/handbook.md` 与 `docs/guide.md` 同步反问兜底的行为表述
- 执行授权收紧为「写方向形式判定」——须命中开工词（开始 / 开工 / 动手 / 执行 / 落地 / 按计划做 / 照这个做）且范围明确、方案已定稿才动手；「可以 / 定稿 / 落档 / 继续评估」不再等于开工
- AI 全局规则模块的授权条款换为形式判定，技能 `fxri-plan-to-task` 1.12.0、`fxri-session-recap` 1.7.1、`fxri-plan-review` 1.0.12 同步
- 全局规则是手动复制的快照，升级后需重新复制 `docs/rules/ai.md`，否则本地快照仍是「措辞只是线索」的旧口径
- `fxri-plan-to-task` 升至 1.12.6，规范载体规范把「载体内外二分」改为「可解析即链接 + 例外清单」
- `format` 文档说明文本输出最多列 10 条待处理项、`--format json` 输出全量
- 两个技能的可选加速表把「表格归一」补齐为「表格与索引单元格归一」（`fxri-plan-to-task` 1.12.5、`fxri-session-recap` 1.7.2）
- 文档站常见问题页按「安装与环境 / 技能与规则 / 任务与流程 / 发版与升级」四组重排，原「协作与流程」下的任务归档、规范载体类问题归入任务与流程
- `tasks stats` 的活跃滞留口径排除搁置，输出改为「活跃任务」并在末尾单列「另有搁置 N 个」（`active.count` / `avgStay` / `maxStay` 字段名未变、含义变更，新增 `active.held`）
- 任务总览分组顺序在阻塞与已完成之间插入搁置
- 多人共用同一任务区时需同步升级——旧版 CLI 读到 `status: 搁置` 会报「status 非法值」
- 全局规则的「环境与版本」段补半句多包管理器写法；该模块体量棘轮由 165 调到 220（为容纳四种管理器说明）
- `core` 末条与 `env` 模块改为指针式——`env` 只保留一条安装命令与「AI 不自行全局安装」，升级与分发细节指向文档
- `docs/rules/ai.md` 与使用统计规则页随模块重新生成，规则页开头注明「假定已安装技能，未装时只保留红线判断」
- 升级后请重新复制全局规则快照（`docs/rules/ai.md`），旧快照仍含已下沉的流程细节
- `gate-auth.md` 落点表改为按族名引用（不再用章节序号），避免词表增删后引用静默失准
- `fxri-plan-to-task` 升至 1.12.2
- 文档站点明技能落点与包管理器的「全局」概念无关，换管理器不影响技能位置

### ⚡ 优化改进

- `gate-auth.md` 增「关键词族落点表」与维护纪律，压缩词族时逐族标注落点，落点为空即视为未承载
- CLI 启动不再提前解析 `@changesets/cli` 的 bin 路径，`--help`、`tasks`、`skills` 等命令省去约 90ms 的模块定位开销，透传子命令首次执行时才解析并缓存
- `conventions upgrade` 实跑完成后提示随后执行 `toolkit conventions format` 归一索引表单元格（升级只做结构迁移，不套用单元格形态）
- 全仓安装写法统一为 `add` 动词——`pnpm add -g` / `npm add -g` / `bun add -g` 通用，yarn 1.x 为 `yarn global add`、2+ 改用 `yarn dlx`；README、常见问题、操作手册、快速开始共 5 处 `pnpm i -g` 一并改写
- 全局规则的 `workflow` 模块收敛为红线清单（2637 → 691 字符），任务状态、粒度、建档判据、时间取证等流程细节回归技能，不再双写
- `SKILL.md` 的四级时间源表下沉为一行指针，取证口径只在 `task-spec.md` §2.2 维护，主文件腾出体量余量

### 🐛 问题修复

- `toolkit conventions format` 补齐索引表单元格归一——单一事实源的载体内分册名（裸写或反引号包裹）转相对链接、载体外文件保持行内代码，归属去反引号与链接、规则去首尾引号；目标不在载体内时原样保留并告警，不写死链
- `conventions status` 与 `tasks check` 检出索引表单元格形态偏离（单一事实源裸文件名 / 反引号分册名、归属含包裹、当前语义缺全角冒号）并软告警
- `fxri-plan-to-task` 升至 1.12.3，规范载体规范补回「单元格书写形态」逐列口径（此前只在模板篇承载、正文无定义），并修正与正文矛盾的示例
- `toolkit conventions format` 把「单一事实源」中可解析到具体 `.md` 的路径（含 AGENTS.md、docs/、templates/ 等载体外文件）也转为相对链接，通配与不可解析项保持行内代码
- `conventions status` 与 `tasks check` 检出「归属为单个主题分册但源列指向别的分册」的路由错位

### 🧹 清理移除

- 移除两处面向人的软告警——「规则」列首尾引号（`format` 已自动去引号）与源列链接目标可达性（AI 按路径读取，不受断链影响）
- 移除 `conventions status` 的 `checkCoverage` 覆盖率统计与摘要中的「N 条无检测入口」，该指标不影响任何行为
- 文档站删除 FAQ 拆页软阈值段，页面体量上限统一由阅读性门禁承载

## 1.16.15

> 2026-11-14 发布

### 🐛 问题修复

- 修正快速开始「前三点 / 第四点」断链，FAQ 提交格式与能力范围表述对齐现状

### 📝 文档更新

- 项目定位改为任务管理为主线、规范沉淀与技能分发为配套、CHANGELOG 与文档站靠后，README 与站点首屏同步
- README 能力矩阵、文档索引与 npm 检索词补齐全局规则、文档站工具与使用统计
- 文档站首页特性卡与痛点表补齐规范载体、规则、统计与文档站工程
- 社交分享图副标题改为「任务管理与配套 AI 协作工具」，与站点首屏一致

## 1.16.14

> 2026-11-13 发布

### ✨ 新增功能

- `changelog version` / `format` 支持 `--exclude` / `--include` 覆盖遍历范围
- 提交信息类型字典增加「版本」类型，用于版本号、变更日志与发布准备类提交

### ⚡ 优化改进

- 类型字典补充类型选择说明，界定「修改」「优化」「清理」的边界

### 🐛 问题修复

- `changelog version` / `format` 遍历时改写第三方包日志的问题，改用依赖目录与产物目录语义判据加 gitignore 兜底，判据不依赖 git 跟踪状态
- `docs nav check` 的页面体量告警把依赖与产物目录下的 md 计入，改走共用遍历判据
- `toolkit init` 在任务区、规范载体或技能目录路径被同名文件占用时只抛 ENOENT，改为给出占位路径与处置方式

## 1.16.13

> 2026-11-13 发布

### ⚡ 优化改进

- 导航规则版本升至 `1.4.1`

### 🐛 问题修复

- 侧栏分组允许 `collapsed` 字段，与 VitePress 官方 SidebarItem 一致
- 结构不符时不再输出空的字段选项，改为说明形态不匹配

## 1.16.12

> 2026-11-12 发布

### ✨ 新增功能

- `docs` 配置段，导航阈值、产物目录、sitemap 策略与搜索实现可在 `.toolkitrc` 中覆盖，默认值即规范口径
- `docs.rules` 按规则 id 覆盖严重度或关闭规则，命令输出打印覆盖清单
- `site-nav.json` 支持对象形态侧栏（多路径侧栏）与 `locales` 多语言结构
- `docs.nav.locales` 为各语言包声明首末项与帮助必备项，未声明时只跑语言无关规则并告警
- `docs nav init` 迁移助手，从站点配置抽取 `nav` / `sidebar` 字面量生成 `site-nav.json`
- `nav/config-not-wired` 规则，站点配置未引用 `site-nav.json` 时报错，避免改数据不生效的假绿

### ⚡ 优化改进

- 导航与产物校验的规则版本分别升至 `1.4.0` 与 `1.1.0`，并明确「规则或结构变更须递增」的纪律
- 助手遇到变量引用、函数调用、展开语法等动态写法时直接报错，不落半截文件
- 检测到 `locales` 多语言配置时拒绝自动抽取，避免把单个语言包误当成全站数据

### 🐛 问题修复

- 未校验搜索索引时不再宣称索引通过，输出如实标注
- 多语言站的导航校验输出标明语言包数量，不再把首个语言包当成全站
- `docs nav check` 的结构定义允许顶栏下拉再分一级，避免二级分组导航被误判为结构错误
- 导航结构定义补齐 VitePress 官方的 `activeMatch` / `rel` / `target` / `noIcon` / `base` / `docFooterText`，不再把合法字段判为未知字段
- 检查器遇到未支持的 schema 关键字时直接报错，不再静默忽略

### 📝 文档更新

- 升级提示跳过清单同步为 `docs` 全域，补规则版本对照表与主题不参与规则覆盖的说明

## 1.16.11

> 2026-11-12 发布

### ✨ 新增功能

- `docs nav check` 与 `docs dist check`，文档站导航与产物校验随包分发为单一实现，各站点不再各自维护校验脚本
- 随包分发 `schemas/site-nav.schema.json`，导航数据改为 `docs/site-nav.json` 单一真源，`docs nav check` 先校验结构再判定规则

### ⚡ 优化改进

- CLI 按能力域拆分为 `src/commands/` 九个独立模块（skills / init / tasks / changelog / conventions / config / docs / rules），`cli.ts` 由 2536 行收敛为 116 行的命令装配入口
- `skills` 的源能力与安装流程按职责拆分到独立子模块，原文件保留为统一出口
- `usage` 子命令按组拆分，`commands.ts` 由 995 行收敛为 32 行的域入口；`tasks` 校验按类别拆分，`validate.ts` 保留公开出口与编排
- 命令顺序、help 文案、退出码与输出逐字不变；新增 81 条 CLI 行为基线快照用例持续守护
- `docs nav check` 支持 `--format json`，输出含独立于包版本的 `ruleVersion`
- 删去重复的静态 `sitemap.transformItems` 断言，404 排除由产物断言覆盖

## 1.16.10

> 2026-11-12 发布

### ✨ 新增功能

- `toolkit tasks archive --task <唯一键>` 只归档指定任务，键不存在或未终结时报错退出
- 项目面旧名副本命中曾用名时，`skills status` 标注「已改名为 X，确认后手工删除」（只提示，不自动删除）
- fxri-plan-review 复核增加证据门槛，无触发证据的前瞻性加固只作提示、不升格为任务
- 外部技能来源支持 `previousNames` 曾用名声明（`skills.json` 条目或 `SKILL.md` frontmatter 的 `metadata.previousNames`），安装时按别名迁移选择集与状态并清理旧名产物
- `skills uninstall --skills <旧名>` 支持清理状态里未登记、但形态可确认归属的旧名产物
- `skills status` 单列「来源内未选择」技能与「疑似残留」链接（均只提示、不自动删除）
- `skills status` 的疑似残留提示直接给出含实际名字的可复制清理命令
- `skills uninstall --all` 全量卸载已登记产物与疑似残留，非交互须加 `--yes`
- 复核与代码规范增加「用户最短路径」纪律，默认无参路径须可用、能交互补齐的不要求手填

### 🔧 功能调整

- 对外工作流规则补「修缺陷优先于扩能力」稳定纪律
- `skills install` 的 JSON 报告在各目标下新增 `migrated`（旧名 → 新名），文本模式回显「已改名迁移」
- 曾用名与现用名或其他别名冲突、或声明格式非法时整源报错，不静默剔除
- `skills status` 的旧名残留汇总改为给出含实际名字的可复制卸载命令，不再使用占位符
- `skills uninstall` 裸命令改为交互多选（全局 / 项目 / 疑似残留，默认全不选），非交互直接报错给用法，不再默认全量删除
- 依赖裸命令全量卸载的脚本需改用 `--all --yes`

### ⚡ 优化改进

- 一次归档多个任务时在 stderr 提示建议逐个归档，以匹配逐任务提交（不阻断）
- `skills uninstall --skills <旧名>` 清理后目标目录若已空则一并回收，与常规卸载口径一致
- 项目面 `skills status` 增加「来源内未选择」汇总行，与全局面同口径（零选择时不打印）
- `tasks archive --task` 帮助文案收敛为单任务描述
- 全局规则工作流补一句「批量执行只决定推进顺序与请示频率，提交仍逐任务，不并档」
- `toolkit skills sources` 的技能清单标注「（已失效）」旧名，JSON 输出保持不变
- `fxri-plan-to-task` 补齐任务拆分判据，明确批量执行不改变提交粒度
- 明确变更集数量与任务数量无对应关系，一个变更集不得跨任务
- `fxri-release-changelog` 补充变更集归属单一任务的口径

### 🐛 问题修复

- 曾用名须为单段名字，含路径分隔符或点段的声明整源报错，避免清理时越出目标目录
- `skills install --dry-run` 的改名迁移行补 `[预演]` 前缀，避免把计划误读为已执行
- 改名迁移前确认新名已就绪，新名冲突或写入失败时不再误删旧名产物
- 项目面状态按目录合并多来源登记，避免只看首个来源把其他来源的产物误判为同名冲突
- 旧名副本无法确认归属时按失败条目回报并给出人工清理指引，不再提示无效的 `--force`
- 技能改名后旧名断链不再从状态登记里静默消失，`status` 可报出、`uninstall` 可按名字清理
- 来源整份选择名单失效时按默认口径重算（内置取 `core`、外部取全部）并向 stderr 告警，不再静默漏装新技能
- 本次零装的来源不再把选择集写成空数组，避免一次性的名单失效被固化成永久排除
- 疑似残留检测补全扫描范围，未选中目标目录里的改名残留不再漏检（仍只提示不删除）
- 疑似残留扫描按真实路径合并目录，同一物理目录的 junction 别名不再重复列出残留
- `skills uninstall --skills` 显式名字完全未命中时告警说明未执行删除，不再静默成功

### 📝 文档更新

- 补充 install 报告的 `migrated` 字段与「文本层补充视图不进 JSON」的口径

## 1.16.9

> 2026-11-10 发布

### ⚡ 优化改进

- 技能版本检测改为按需计算——帮助、版本、裸命令、`--format json` 与非 0 退出的命令不再读取技能文件
- 多个目标指向同一真源时，版本文件按真实路径去重只读一次

### 🐛 问题修复

- 软链（link）模式下的技能更新提示不再误报——已装版本改读目标目录 `SKILL.md` 的实际版本，升级全局包后无需等下次 `skills install`；`copy` / `shell` 是独立产物，仍以状态登记为准
- `init` 的已装判定改为检查登记产物是否仍在磁盘，目录被删后不再误判「已安装」而跳过 `skills install` 指引
- 技能更新提示中，链接悬空（目标不存在）不再按状态登记算作已装，交由 `skills status` 报悬空
- 来源真源不可读时，`skills status` 的版本改用登记值兜底并标注「（登记值）」，`--format json` 增 `skillVersionsFromState`

### 📝 文档更新

- 版本比较口径补充「已装版本按落点形态取证」

## 1.16.8

> 2026-11-09 发布

### ⚡ 优化改进

- `tasks archive` 在固化前提示「文件名简述与标题不同源」（归档块标题取自文件名，固化后不再改）
- 任务命名规范改述为「简述由标题派生」，SPEC、技能包与文档站口径同步

### 🐛 问题修复

- 任务文件名新增三段真源校验——简述须源出正文标题（不翻译 / 不音译 / 不缩写，判据不绑定语种）、用户名须与 `owner` 一致，另查跨平台非法字符 / Windows 保留设备名 / 结尾点或空格 / NFC / 长度（均软告警）

## 1.16.7

> 2026-11-08 发布

### ✨ 新增功能

- `toolkit conventions status` 对索引「当前语义」超过 120 字符软告警，提示改写为路由写法（何时适用 + 一句话要求；只提示不阻断）

### 📝 文档更新

- 规范载体读取模型改为索引路由——只读索引、按归属读命中分册，无命中即止，`common.md` 不再恒读
- 分册可同时按端或按主题命名，归属列即路由键
- 文档站页面、根 README、SPEC 与技能正文按段落级可读性判据（单段行宽 ≤120 字符、单句分号 ≤2 个）重排，语义与命令契约不变
- 项目级技能候选目录与 canonical 共读 agent 清单改为表格，不再内联进句子
- fxri-plan-to-task 的规范载体规范拆为结构篇与维护篇，主技能按场景分别加载

## 1.16.6

> 2026-11-08 发布

### ✨ 新增功能

- `conventions check` 作为 `status` 的别名
- `tasks list` 作为任务看板入口（等价于裸 `tasks`）
- `tasks check` 校验 `scope` 取值是否在 conventions 端清单内（`common` 恒合法）

### 🔧 功能调整

- `rules compose` 在 `--out` / `--copy` 时不再改写组合缓存
- `env` 规则模块正文升级为「## 环境与版本」二级标题，单独组合时不再呈现为工作流末尾的加粗条目
- `usage doctor --format json` 的诊断项改为带 `code` / `level` 的结构化条目

### ⚡ 优化改进

- `config status` 的未知配置段提示附带可用段名，段名清单由单测与 docs/config.md 锁定一致
- 规则组合器显示「当前：自定义」状态并提供「全部取消」入口
- `docs:dev` 启动前自动同步规则数据，生成脚本改为临时文件加改名落盘
- `fxri-plan-review` 补充口语触发示例、复核前读全量 active 与「仅作提示」归档出口
- `fxri-plan-to-task` 落档后回答建议类问题改按复核单表口径输出
- `fxri-plan-to-task` 澄清落档与执行授权的边界，补动作型短语、连续讨论与批量执行口径
- 任务粒度上限明确为「单个方案 / 单次建档批次」的量级参考，active 总量不受此限
- 任务看板与 `tasks stats` 的汇总统一为状态 / 负责人 / 范围 / 批次维度，范围空缺归「未标注」，批次解析正文 `> 批次：第 N 批（共 M 批）`
- `tasks stats` 标注统计口径（含归档 / 仅未完成 / 仅已归档）

### 🐛 问题修复

- 文档站规则组合器点预设只补选不取消，选了全量后无法切回小预设；现改为整体覆盖选择与顺序，与 `rules compose --preset` 口径一致
- `config status` 不再把合法的全局 `usage` 配置段误报为未知段
- rule 通道下不再误报 dsh profile 未写入桥接条目
- 任务区词标记扫描只认行首子项形态，跳过标题、代码块与引用块，正常引用不再误报

## 1.16.5

> 2026-11-08 发布

### ✨ 新增功能

- 全局规则拆为 core / output / workflow / env / commit / usage 六个可组合模块，正文随包分发
- 文档站新增「规则组合」页：勾选模块、拖拽排序、实时预览、一键复制，选择记在本机浏览器（本地存储不可用时静默降级）
- `toolkit rules` 提供命令行同能力：`list` / `compose` / `reset`；`--copy` 与 `--out` 互斥，空 `--module` 报错，`--out` 自动创建父目录
- 配置参考增加「缓存目录」页，说明布局、清理方式与不在此目录的状态 / 数据
- `fxri-session-recap` 收尾流程增加技能使用补报，回看本会话 Skill 调用并按次数补报

### 🔧 功能调整

- 规则更新时间锚点改为模块级，页面与组合输出取所含模块的最新时间；措辞由「本页」改为「本规则」，已复制规则的用户需重新复制
- 全局规则索引页改为「规则组合」入口，三篇规则页补模块来源说明；预设「完整」更名「AI 全篇」
- `usage init` 预设文案去掉歧义的「本地 +」表述，明确「数据只留本机，不上传」与「配置上传」
- usage 顶层描述与文档中的「本地统计」统一为「本机统计」，「本地」只保留来源与路径语义
- 技能使用情况规则改为每次调用 Skill 工具后立即上报，只写本机队列、不受只读与授权纪律限制，并要求回复前自检
- AI 全局规则工作流补一行条件提醒，降低 usage 规则排在末尾被忽略的概率

### ⚡ 优化改进

- 用户级缓存统一到 `~/.toolkit/cache`，升级检查缓存与技能远程来源缓存首次访问时自动迁移，迁移失败不留半截路径
- 文档站类型检查纳入 `pnpm verify`：覆盖 `.ts` / `.mts` 与组件 `.vue`，补上 VitePress 只转译不检查的盲区
- 文档站规则数据改由 `templates/rules` 生成并校验未漂移，不再依赖 `?raw` 导入，IDE 与 `vue-tsc` 均可解析

### 🐛 问题修复

- `toolkit usage rule` 在规则模板缺失时输出可读错误并以非 0 退出

## 1.16.4

> 2026-11-07 发布

### 🔧 功能调整

- `usage init` 向导默认启用并覆盖一方与第三方技能，末尾「确认写入配置」默认是，一路回车不再得到空配置
- `usage init --yes` 未给 `--preset` 时报错退出并提示合法取值，不再静默按关闭处理

### 📝 文档更新

- 同步 `usage init` 的默认值与 `--yes` 约束说明

## 1.16.3

> 2026-11-07 发布

### ✨ 新增功能

- `usage hooks install --agent dsh` 支持 DeepSeek Harness——写 `~/.dsh/hooks.json`，并在各 profile 的 `cordis.patch.yml` 维护桥接插件条目，配合 Claude Code 兼容层桥接插件记录技能使用
- `usage hooks status --all` 可列出本机未安装的 Agent，便于清理残留配置
- `usage.channel` 配置与 `usage channel [rule|hook]` 命令——规则上报与 Agent Hook 二选一，非法值报错退出，切换时提示清理另一侧配置
- `usage init --channel`（默认 `rule`）——规则通道只写采集配置、不安装 Hook、不依赖 Agent 检测；`--preset off` 与 `--channel` 同现时 `off` 优先
- `usage record --skill <名称> [--skill ...]` 规则通道批量上报——入队即返回，同一技能调用几次就记几次；只统计 toolkit 管理且命中 `usage` 配置的技能，成功静默、退出码恒 0、失败只走 stderr
- 上报由后台 worker 或下一次 `usage` 命令消费（内部命令 `usage flush`），消费时反查会话记录补齐触发词 / 参数 / 结果 / 耗时（Claude Code 可读；dsh 为 v4 事件流暂未适配；Trae 暂无可读会话），反查失败只丢字段；`usage info` 展示队列积压

### 🔧 功能调整

- `hooks install` 只处理本机已检测到的 Agent，显式指定未安装的 Agent 告警跳过（全部跳过时非 0 退出），不再凭空创建配置；`hooks remove` / `uninstall` 仍可清理已卸载工具的残留
- `fxri-plan-to-task` 增加讨论态 / 方案态 / 执行态三态闸门，需求清单、意见与「继续评估」不构成执行授权，「开始」按批次失效
- `fxri-plan-to-task` 区分「落档」与「继续评估」并给出落档的动作边界；任务档在规划态的修订不进入提交，提交只在归档后一次
- `fxri-plan-review` 落档由 `fxri-plan-to-task` 执行且不提交，闸门判定改指三态
- `fxri-plan-to-task` 把「开始」定义为建档 + 校验 + 开工——先按展示表（或无表时的方案步骤）建完全部任务档、`tasks check` 通过后才改第一处文件，单任务同样适用；「先落档」等讨论态表达不构成执行授权
- 任务档须自包含（背景 / 方案 / 影响范围 / 验证 + 计划位置 / 前置 / 后继），禁止指向对话的指代；模板与自查清单同步，任务增删须回写互链
- `fxri-plan-review` 复核清单补「是否全部任务已建档、每档是否自包含」
- `fxri-release-changelog` 承载唯一的版本口径——bump 按用户影响阶梯判定（整体重做 major、破坏既有用法需改 minor、其余含新增小能力与同能力替代实现 patch），并写明与 SemVer 的显式偏离
- 版本口径补迁移护栏（minor 附迁移映射并标注不兼容、patch 只增不改）与技能内容版本口径（小修 +patch、能力级 +minor，与包版本互不推导）
- 版本口径的归属域即该技能，退出方式为卸载本技能；SKILL.md 新增读取地图指向口径小节
- 退休 conventions `C-31`（版本级别由技能承载），`AGENTS.md` 质量门第 3 条的递增细节改为引用技能
- `fxri-release-changelog` 补「发布触发」与判断法——变更集只登记随发布物交付的可感知变化，纯开发侧脚本 / 文档 / 历史更正不单独发版，口径与语言、包管理器、交付形态无关
- `skills/README.md` 补齐三处缺口——技能触发只靠语义（个人口头禅不进通用触发词、可观测事实优先）、改 `skills/` 须发版才触达用户、发布型包误打包检查只提示不代改
- `skills/README.md` 增加规则归属判据——写进技能前先问该技能的定位是否就是这类规则的归属域
- conventions 载体退休 18 条技能已完整承载的条目，索引只保留规则层与本仓治理类条目，退休语义迁入 `retired.md`
- 技能事件按返回体推断结果——Trae 的 `Skill` 工具返回 `skill_path` / `skill_detail` 判 `success`，显式错误字段仍优先判 `failure`；dsh 桥接为纯文本，保持 `unknown`
- `usage stats --by trigger` 每条增加最近调用时间，便于查看单个技能的调用明细
- `usage info`、`hooks status`、`doctor` 展示采集通道，并在「通道与 Hook 实际状态不一致」时告警；`hooks install` 在规则通道下提示 Hook 不会写入
- `usage rule` 文案改为「每批工具调用结束后合并上报一次」，与 `docs/rules/usage.md` 同源；配置不会统计任何技能时先向 stderr 提示空转
- 技能识别改用「包内清单 + 状态文件登记来源」的托管名单，不再按 `fxri-` 前缀猜测

### ⚡ 优化改进

- `fxri-plan-to-task` 主文件由 178 行 / 7684 字符收敛到 147 行 / 6500 字符以内——落档的动作边界表下沉 `references/task-spec.md`，讨论态意图、失败模式与可选加速合并同类项，闸门语义与能力不变
- `fxri-text-encoding` 常驻 description 由 537 字符压到 300 以内，触发细节留在正文
- `fxri-session-recap` 的归档 / 沉淀顺序条款改为指向 `task-spec.md` §6，不再与 `fxri-plan-to-task` 各写一份

### 🐛 问题修复

- dsh 安装提示改为 CLI 安装，并说明桌面版「添加插件」只接受声明 `dsh.bundle` 的组合包、会拒绝桥接插件
- 官方桥接插件与 dsh 0.2.x 不兼容，默认改用社区实现 `@dsh-cc/hooks-claude-code`；条目按已安装的包名写入（官方版恢复兼容后自动切回）
- `cordis.patch.yml` 非顶层数组时跳过写入并告警，避免写坏用户配置
- 技能远程来源的 git 调用改为参数数组直传，不再经 shell 拼接，Windows 上缓存目录含空格时不再克隆失败
- Hook 命令改为按平台生成——Windows 经 `powershell -NoProfile -Command "& '…'"` 包装，macOS / Linux 用单引号拼接，解决 PowerShell 下「两个引号串并列」被当表达式导致 Hook 全部失败的问题
- 重跑 `usage hooks install` 会把存量旧形态命令替换为新形态；`hooks status` 与 `doctor` 新增「命令形态过期」提示

### 📝 文档更新

- Claude Code 的接入状态由「已验证」改为「已接入，需实测」，与实际验证范围一致
- 补齐各 Agent 的启用、关闭与卸载步骤，新增 DeepSeek Harness 接入说明
- dsh 的 Hook 进程受运行时文件沙箱限制、可能写不了家目录统计库，说明排查症状与改用规则通道的自报方式
- `task-spec.md` 新增「落档的动作边界（规划态）」小节，承接原主文件表格
- 同步 Agent 接入与 usage 命令页的平台说明
- 同步上述用法，并写明 dsh 的 `outcome` 限制
- 补规则 / Hook 两通道对比、DeepSeek Harness 运行沙箱限制、明细字段可得性与补救（`usage log` 补录 / 改用 Hook 通道），同步 CLI、配置与事件 Schema
- 补充 Trae Hook 需在 IDE 内启用的前置条件、运行方式选择与重启生效说明

## 1.16.2

> 2026-11-06 发布

### ✨ 新增功能

- 验收接入文档站产物断言，404 页不得进入站点地图与站内搜索索引
- 文档站 404 兜底页，旧地址不做重定向
- 文档一致性测试增加导航规范断言（项数、首末项、帮助必备项、分组名长度、旧称呼）与页面体量告警
- README 与文档站文档索引补「全局规则索引」入口
- 文档站「全局规则」分类，三份可复制规则集中到 `docs/rules/`（索引页 + AI 全局规则 / 提交信息规则 / 技能使用情况规则）
- `tasks export <path>` 与 `tasks import <file>` 子命令，替代域级 `--export` / `--import`

### 🔧 功能调整

- `changelog` 的 `version` / `format` / `doc` / `audit` 改为真子命令，各自拥有独立帮助与选项
- `changelog --audit-net` 改为 `changelog audit`
- `--check` / `--from` / `--to` / `--title` / `--outline` / `--no-frontmatter` 归 `changelog doc`，`--history` / `--no-sync-doc` 归 `changelog version`
- `changelog --history format` 改为 `changelog format --history`，`changelog --lang en version` 改为 `changelog version --lang en`
- 同步发版技能 `fxri-release-changelog` 至 1.3.2，命令写法与选项位置说明随子命令化更新
- `toolkit skills remove` 更名为 `toolkit skills uninstall`，与 `skills install` 对称
- `toolkit usage status` 更名为 `usage info`，避免与 `usage stats` 一字之差
- `usage skills` 更名为 `usage scope`、`usage sources` 更名为 `usage origins`，避免与顶层 `skills` / `skills sources` 同名不同义
- `usage hooks uninstall` 更名为 `usage hooks remove`，与域级 `usage uninstall` 区分
- `usage ingest` 改为隐藏命令，不再出现在 `usage --help`
- `usage rule print` 简化为 `usage rule`
- `usage origins` / `usage capture` 的布尔开关改为 `--x` / `--no-x` 成对写法，旧的 `on|off` 取值移除
- `usage purge --older-than` 改为接受 `30d` / `24h` / `60m`，裸数字按非法值报错
- `usage uninstall` 新增 `--dry-run` 预演，`--purge-data` 更名为 `--purge`
- `usage export` / `usage import` 的文件格式参数由 `--format` 更名为 `--type`，`--format` 只用于 stdout
- `skills install --yes` 拆分为 `--yes` 与 `--use-saved`，两者语义区分
- 页面标题「新手指南」「FAQ」统一为「快速开始」「常见问题」，CLI help 与文档站链接文案同步
- `usage stats` 合并 `top` / `sessions` / `triggers`，改用 `--by skill|session|trigger` 与 `--limit`
- `usage upload --once` 改为 `usage upload send` 子命令，`--dry-run` / `--limit` 随之归入
- `docs theme --check` / `--write` 改为 `docs theme check` / `docs theme write` 子命令
- `skills sources notify` 的频率取值改为 `--frequency always|daily|weekly|off`
- AI 全局规则页由 `docs/ai-rules.md` 迁至 `docs/rules/ai.md`、提交信息规则页由 `docs/commit-rules.md` 迁至 `docs/rules/commit.md`，旧地址不再提供
- 技能使用情况规则页由裸文案改为与其他规则一致的页头结构，「可选」移出规则全文，规则全文首行补「规则更新时间」锚点
- `toolkit usage rule` 输出同步新锚点与标题（`Skill usage（技能使用情况）`），与文档站复制块逐字一致
- `tasks` 的 `archive` / `check` / `normalize` / `stats` 改为真子命令，各自拥有独立帮助与选项
- 移除域级 `--check` / `--fix` / `--target`，分别下沉到 `tasks normalize` 与 `tasks import`
- `tasks --export <path>` 改为 `tasks export <path>`，`tasks --import <file>` 改为 `tasks import <file>`
- Hook 命令写入前对 Node / CLI 路径做 realpath 归一，避免 fnm / nvm 会话级临时软链失效
- `usage hooks status` 与 `usage doctor` 检测 Hook 命令中的失效路径，并提示重跑 `hooks install`
- `usage hooks status` 对已安装但从未触发的 Hook 输出明确提示
- `usage status` / `usage info` 不再重复输出「上传」行，改为单行含待上传数量
- `usage init` 重复执行时沿用历史选择，已配置时默认「保持当前配置」并只重装 Hook
- `usage init` 的「自定义」预设逐项回填现有配置，推荐 / 第三方 / 高级仍按预设语义取值
- `usage upload setup` 的启用确认默认沿用当前上传开关

### ⚡ 优化改进

- 文档一致性测试补 404 两条断言（`search: false`、`sitemap.transformItems`）
- 404 页加 `search: false`，不进入站内搜索索引
- 文档站顶栏收敛为 5 项、侧栏重排为 6 组，「技能使用情况」分组改名「使用统计」，常见问题与更新日志统一进「帮助」
- 404 页从站点地图过滤，避免被搜索引擎当正常页面收录
- 三篇全局规则页统一页首表述与「相关页面」链接，补齐规则索引、技能使用情况规则与 FAQ 入口

## 1.16.1

> 2026-11-06 发布

### 🔧 功能调整

- `toolkit telemetry` 更名为 `toolkit usage`，中文统一为「技能使用情况」，旧命令不再保留
- 全局配置段 `telemetry` 更名为 `usage`，环境变量 `TOOLKIT_TELEMETRY_DIR` 更名为 `TOOLKIT_USAGE_DIR`，默认数据目录改为 `~/.toolkit/usage`
- 检测到旧配置段、旧环境变量、旧数据目录或旧版 Hook 时输出一次性提示，不读取也不迁移
- 文档站相关页面迁至 `usage`，命令帮助与全局规则文案同步改写；已复制旧版全局规则或安装过旧版 Hook 的需按新命令重做

## 1.16.0

> 2026-11-06 发布

### ✨ 新增功能

- 发版技能支持同版本变更集的净变更合并：只保留用户可见的最终结果，明确判定边界、类型归并与折叠清单留痕
- 技能使用遥测内核与 `toolkit telemetry` 命令域：本地记录、过滤、去重、统计、导出与诊断，默认关闭且数据只存本机；配置只读全局层，项目层与本地层误写只告警
- 遥测初始化向导与 Trae / Claude Code Hook 接入：安装与采集开启分离授权、触发词缓存、`init --yes` 非交互入口、`uninstall` 卸载与状态汇总；`hooks status` 以本地时间显示最近触发，补充 Agent 接入矩阵与可复制全局规则
- Cursor / Codex / Copilot 适配与 transcript / 手工补录：兼容 snake_case 与 camelCase 事件字段，按 sessionId + toolUseId 跨适配器去重
- 可选上传：Webhook / OTLP/HTTP / 本地文件，含 `upload setup --yes`、dry-run 预览与按 eventId 幂等的上传账本；事件 schema 独立发布并补隐私边界文档，未启用路径不发起网络请求
- `toolkit changelog --audit-net`：扫描待发布变更集，列出同对象净变更候选；支持显式标识与自然语言相似片段，只提示不自动改写

## 1.15.6

> 2026-11-05 发布

### 🔧 功能调整

- `fxri-plan-to-task` 主文件收敛为「场景 → 必读 → 可跳过」读取地图，删除同义复述，保留流程步骤、目录创建与 conventions 加速提示；字符数 7,441 → 5,917
- `fxri-release-changelog` 把「记录变更」拆为写法、级别、早期自查三个子项，补明 patch 也可挂「新增：」前缀
- `fxri-plan-review` 合并同义触发句，保留「审查任务拆分」触发示例
- `fxri-session-recap` 收敛为三模式入口并新增读取地图，保留归档五步、端名示例、四级时间源与分类标签分册加载等全部约束；主文件 6,982 → 5,490 字符
- `fxri-text-encoding` 主文件收敛为决策流，触发判据保留「或出现乱码」，基线、写盘与排查细则下沉 references；主文件 7,497 → 3,721 字符
- `scope` 软告警补空格分支——端名与分类标签含空格时提示改用半角加号连接

### ⚡ 优化改进

- 文档站重构：CLI 参考按用户任务拆为总览 + 分页，配置参考拆为总览 + 五个分页，跨页锚点改为指向分页；收敛跨页重复并统一「相关页面」页脚，完整攻略压到 250 行内、技能分发页压到 12k 字符内，命令契约与限制不变

### 🐛 问题修复

- `conventions status --dir` 与 `tasks check --dir` 跨仓体检改为按任务目录所属仓库推导扫描根，无标记时回落 cwd，不再漏报入口壳告警

## 1.15.5

> 2026-11-04 发布

### 🔧 功能调整

- `docs/ai-rules.md` 补「验证有上限」纪律——同一改动提交前跑一次聚合门禁即可，失败才重跑全量，不为自我确认额外加跑

## 1.15.4

> 2026-11-04 发布

### 🔧 功能调整

- `skills/README.md` 发布前核对清单不再手写门禁步骤枚举，改以 `pnpm verify` 为单一真源，并标注该节仅本包维护者适用
- `fxri-plan-to-task` 的表格形态判据去掉本仓源码路径，通用技能不再引用用户侧不存在的文件

## 1.15.3

> 2026-11-04 发布

### 🔧 功能调整

- `fxri-plan-to-task` 与 `task-spec.md` / `conventions-spec.md` 里的本仓路径、本仓历史案例改为通用措辞，通用技能只保留可移植纪律

## 1.15.2

> 2026-11-04 发布

### 🔧 功能调整

- `fxri-release-changelog` 的镜像页页头统一要求已撤回——属项目风格偏好，不构成通用契约；`outline` 与 frontmatter 由项目自行决定

## 1.15.1

> 2026-11-04 发布

### ✨ 新增功能

- 新增 `scripts/check-consistency.mjs` 并挂入 `pnpm verify`，校验技能版本四处一致、技能表用途列片段与任务登记的触达路径
- `toolkit conventions status` 输出 `checkCoverage`（`covered` / `uncovered` / `unknownIds`），一句话结论追加「其中 N 条无检测入口」；检测代码可用 `// C-<n>` 标注对应规范
- 新增 `toolkit skills bump` 递增技能版本，支持 `--all` 批量、`--set` 直接设定、`--dry-run` 与 `--format json`
- 任务正文可用 `- 文档触达：<路径>` 登记触达文件，仓库自检核对路径存在性；`fxri-plan-to-task` references 补触达登记、检测入口标注与「归档前运行改动比对」时点
- `FX_DEBUG_UPDATE_CHECK=1` 输出每轮提示判定依据到 stderr；`skills status` 展示上次检查时间与下次可提示时间，JSON 补 `checkedAt` / `nextHintAt`

### 🔧 功能调整

- `fxri-plan-review` 输出列名改为「后续是否落档」，取值 `直接落档` / `需要确认` / `仅作提示`；会话内评估 / 建议表格必须带该列，未分类默认 `仅作提示`，技能表与 README 同步
- 明确「方案确认 ≠ 执行授权」：只读检查可在规划态执行，写操作须明确授权；不可逆动作默认逐次授权，当前指令已含授权则直接执行
- 发版技能补授权边界与会话级授权有效期，`fxri-session-recap` 同步收尾口径；`SPEC.md`、`docs/ai-rules.md`、`AGENTS.md` 与 conventions C-2 同步授权语义
- 触发与只读判据改为按意图与最终动作判定，短语降为示例并标注非穷举；`fxri-plan-to-task`、`fxri-plan-review`、`fxri-session-recap` 与 `skills/README.md` 自查清单同步，不再并列成词表
- `docs/ai-rules.md` 补「只读型请求默认只读」稳定纪律，规则更新时间锚点同步

### ⚡ 优化改进

- `pnpm verify` 门禁提速——单测与覆盖率合并为一次运行、本地按改动面跳过无关步骤、类型 / 静态 / 规范检查并行，检查项与 CI 口径不变

### 🐛 问题修复

- `config status` 把 `skillsInstall` / `projectSkills` / `changelogDoc` 误报为未知配置段
- 升级提示与版本比较统一：外部来源按技能自身 `metadata.version` 比较，安装报告显示真实版本与「当前 → 目标」，提示显示「当前 → 最新」，版本不可比时区分来源侧 / 已装侧
- 版本比较口径统一——段数不等补零、预发布低于同号正式版、忽略构建元数据、无法解析时不提示；批量抬 minor / major 需交互确认，非交互环境须显式 `--yes`
- `skills sources` 不再列出内置源；`refresh --dry-run` 显示当前版本，无版本时 JSON 返回 `null`，帮助文案同步
- `docs/cli.md` 升级提示渠道与技能 JSON 子命令范围表述过期；`docs/ai-rules.md` 技能分工补上落档后复核
- 只有表态明确指向「接受评估结论并落档」才自动写入，「继续评估 / 可以吧」等不再触发落档
- 执行 `skills install` 后同一版本不再重复提示，来源版本变化或 CLI 升级后自动恢复

## 1.15.0

> 2026-11-04 发布

### ✨ 新增功能

- `fxri-plan-review` 技能（core），复核已落档任务拆分，输出新增疏漏、建议与修订计划表
- 复核结果按 `无需确认` / `需要确认` / `仅作提示` 标记默认处置，支持语义化接受后自动落档，未标记项不写入
- `references/review-checklist.md` 与 `references/trigger-examples.md`，提供清单、反例与触发回归样例
- 技能版本提示支持内置技能与第三方来源分别配置，内置默认 `inherit`，第三方支持 `channels.externalSkills` 与 `sources.<name>` 逐源覆盖
- `skills sources` 展示来源版本与生效提示频率；`skills sources notify <name> <频率>` 支持 `--scope global|project` 与 `--format json`
- `skills sources refresh [name]` 刷新来源缓存与版本，支持 `--dry-run` 与 `--format json`，只更新元数据、不自动安装
- `skills status` 的 `versionStatus` 增加 `channels`、`sources` 与两面 `skillsOutdated`
- 统一版本提示器，命令成功时按 `updateCheck.notify`（默认 `always`）在结尾输出一句话，TTY 走 stderr、非 TTY 走 stdout
- `updateCheck` 支持 `notify` / `channels.cli.notify` / `registry` 配置，registry 按配置 > 环境变量 > 项目 / 家目录 `.npmrc` > 默认解析，支持 `NPM_TOKEN` 与 `_authToken`
- `skills status` 文本与 `--format json` 增加版本检查块 / `versionStatus`，展示 CLI 当前版本、最新版本、registry 来源与提示频率

### 🐛 问题修复

- 升级提示仅在命令成功时输出，帮助、业务失败、解析失败、`skills path`、`skills status`、JSON 与 changelog 透传不再产生额外文本
- 明确任务粒度只约束任务与提交单元，不约束发版范围；一次发版可包含多个任务与多个变更集
- 同步 `SPEC.md`、`task-spec.md`、`docs/ai-rules.md` 与 `fxri-plan-to-task` 四处口径，并新增条款一致性测试

## 1.14.8

> 2026-11-03 发布

### ⚡ 优化改进

- 统一 package.json 元数据（author、repository、homepage、keywords 与字段顺序）

## 1.14.7

> 2026-11-03 发布

### ⚡ 优化改进

- 文档站主题升到 2.1，行内代码与主按钮改用中性/本站强调色，首页氛围按 `--fx-hero-angle` 生效

### 🐛 问题修复

- 暗色主按钮改用近黑文字，避免提亮强调色上的白字对比不足

## 1.14.6

> 2026-11-03 发布

### ⚡ 优化改进

- 文档站主题升到 2.0，改为中性底 + 单站强调色，渐变只保留首页首屏
- 主题令牌统一为 `--fx-*` 前缀，`--write` 自动迁移 1.x 的 `--site-*` 令牌

## 1.14.5

> 2026-11-03 发布

### ⚡ 优化改进

- 文档站主题升到 1.1，渐变改为铺满视口的全页柔光，版本标记改为两段式

## 1.14.4

> 2026-11-03 发布

### 🔧 功能调整

- 推荐技能包页不再固定外部来源的版本与技能名，改为以来源仓清单为准

## 1.14.3

> 2026-11-03 发布

### ✨ 新增功能

- `toolkit docs theme` 命令，统一文档站主题模板并提供 `--check` 漂移校验与 `--write` 刷新

## 1.14.2

> 2026-11-03 发布

### ⚡ 优化改进

- `changelog format` 对无 `###` 分组的版本块按类型前缀生成规范分组并剥离前缀，默认只处理最新一块，`--history` 处理全部版本块
- `--history` 追溯时按前缀纠正已分组块内放错组的条目，历史无分组块一并归一
- 语言未声明 `groups` 时只剥离可识别前缀，不再退化为纯替换

## 1.14.1

> 2026-11-03 发布

### ✨ 新增功能

- `toolkit changelog doc` 将根 CHANGELOG 同步为文档站镜像页，支持 `--check`、路径 / 标题 / outline / frontmatter 配置
- `changelog version` 发版后自动同步镜像页，失败只告警不阻断
- 文档站推荐技能包页面，汇总本仓内置技能源与 playbook 外部来源
- `skills install --mode package` 纯包管理器模式，允许零选择且 core 不再强制
- `--no-skills` 仅本次零装，不改模式与已保存选择
- `skills install --from` 支持 Git 远程地址与 `#ref`，本地与远程共用一套来源解析
- 远程来源浅克隆到用户级缓存，项目面状态只记地址与 ref，不写本机缓存路径

### ⚡ 优化改进

- 镜像逻辑收敛进 CLI，各项目不再维护本地 `sync-changelog-doc.mjs`
- 对外文档大标题去掉英文副标题，规则页与变更集说明改用中文主题
- 状态与安装报告输出当前模式，零选择时 `selection` 为空数组
- 临时 `--from` 来源不写选择集与来源配置

### 🐛 问题修复

- 项目层配置查找止于 home，避免把全局层 `~/.toolkitrc.json` 误当项目层读取

## 1.14.0

> 2026-11-02 发布

### ✨ 新增功能

- `skills install --from <path>` 纳入外部本地技能源（根 SKILL.md / skills/\*/SKILL.md / skills.json 清单三种格式），临时来源只写副本，`--save [name]` 登记为永久来源并默认软链
- `skills sources` 查看来源、`skills sources remove <name> --prune` / `skills remove --source` 按来源注销与清理
- 安装 / 卸载操作锁（pid / host / startedAt，5 分钟过期接管），避免多进程同时改写状态与产物
- 外部来源同名、目录越界与清单 `formatVersion` 非 1 时明确报错，不静默回退
- 技能按 `metadata.tier` 分层（`core` 必装、`optional` 可选），安装时 TTY 方向键多选，支持 `--skills` / `--all` / `--no-optional` / `--yes`，首次只装 core
- 按 `SKILL.md` frontmatter `metadata.requires` 自动补全依赖技能，缺失依赖告警后跳过
- 技能选择后选择目标——全局面按 canonical + 已检测 agent 多选，项目面按候选薄壳目录多选；只用 `--agent` / `--all-agents` 可显式指定，`--no-save-agents` 只影响本次，`--dir` 始终一次性
- 全局层 `skillsInstall` 与项目层 `projectSkills` 安装偏好（技能选择 + 目标选择），误写层告警并忽略；`prepare` 非交互按已保存目录刷新
- `skills install --prune` 清理未选择（技能或目标）且内容与本包真源一致的旧产物；`skills remove --skills` 只清指定技能

### 🔧 功能调整

- 技能状态文件改为 `format` + `schemaVersion` + `sources` 结构，旧结构首次读取时一次性导入并备份 `.bak`
- `skills status` 的 `missing` 只表示已选择但缺失，新增「未选择但已安装」单列（技能与目标两级）且不计入问题
- `skills remove` 按「配置 → 产物 → 状态」顺序清理
- `fxri-text-encoding` 触发判据改为上下文中可观测的写入 / 生成 / 执行通道与症状，显式取消临时、一次性、不入库任务豁免
- 技能描述与规则层同步，写脚本、配置、数据交换文本及跨进程管道前按读取方定字节形态
- 判据改为按读取方默认解码与字节形态推导，不按语言 / 扩展名白名单，补 PHP 与按平台编码编译的源文件
- 补命令行参数、环境变量、API 请求体、模板渲染与远端元数据的跨边界判据，故障判定以与原文比对为准

## 1.13.1

> 2026-11-01 发布

### 🐛 问题修复

- `conventions status` 与 `tasks check` 的稳定 ID 校验收紧为去补零形态，`C-001` 这类补零写法现会告警并提示改写为 `C-1`

## 1.13.0

> 2026-10-24 发布

### ✨ 新增功能

- `fxri-text-encoding` 技能按「乱码三问」定归属（谁的字节 / 还能救吗 / 错在第几跳），附读取方默认解码对照与按 mojibake 特征串选 `iconv` 方向的反向转码命令
- 技能给出 `.ps1` / `.psm1` / `.psd1` / `.bat` / `.sh` / `.xml` / `.properties` / C 系与 Java 源文件及 Excel CSV 的 UTF-8、BOM 与行尾基线
- 技能对照 AI 写入工具与 `powershell.exe` / `pwsh` / .NET / Node / Python / `.editorconfig` / `.gitattributes` 的写盘 BOM 与默认编码行为，含 `-Encoding UTF8` 在两种 shell 下同名不同义、`Export-Csv` 省略 `-Encoding` 写 ASCII、Node 读侧残留 `\uFEFF`
- 技能提供落盘后首三字节自查与 `git ls-files` 全仓巡检，改完即可验
- 技能覆盖运行期管线断点——控制台代码页、`$OutputEncoding` 与 `>` 重定向、`Get-Content` 解码、Python locale、容器 CI `LANG=C`、Java `file.encoding`
- 技能记录 `core.autocrlf` 检出转换与 `eol=lf` 不回溯已提交内容、Windows「Beta: 使用 Unicode UTF-8 提供全球语言支持」造成的同文件异机差异、Excel 另存 CSV 的编码走向、不可见字符、全角标点、`�` 不可逆、二次转码等场景

### 🔧 功能调整

- `docs/ai-rules.md` 代码规范补脚本字节形态铁律（`.ps1` UTF-8 with BOM、`.sh` 无 BOM + LF、`.bat` / `.cmd` 不带 BOM + CRLF），以系统内置的 `powershell.exe` 指代该 shell，指向该技能

## 1.12.6

> 2026-10-19 发布

### ⚡ 优化改进

- `conventions-spec.md` 声明 `.tasks/` 外层骨架以 `task-spec.md` 为真源，避免两份目录树各自演进漂移

### 🐛 问题修复

- `fxri-session-recap` 恢复模式二按相对路径引用 `conventions-migration.md`，补包内真源兜底；载体形态 v1 / v2 判定与 `retired.md` 按需读清单与主文件 R3 及 `docs/guide.md` 口径一致
- `fxri-plan-to-task` 的 v2 → v3 升级步骤直接写出 `retired.md` 固定表头，迁移不再需要反向查 `conventions-spec.md`

## 1.12.5

> 2026-10-19 发布

### ✨ 新增功能

- `skills status` 单列「经 canonical 共读的 agent」，DeepSeek Harness 等共读 agent 不再被误判为不支持（JSON 输出新增 `canonicalReaders` 字段）
- 项目面候选目录增加 eve 的 `agent/skills`，该目录已存在时落入口薄壳
- `skills status` 识别 Codex / Pi 的历史落点残留（`~/.codex/skills`、`~/.pi/agent/skills`），标注为「历史落点」并在报告末尾单列提示清理，JSON 输出新增 `legacyTargets` 字段
- 项目级技能目录候选补充 15 个上游专用配置目录（`.augment/skills`、`.codebuddy/skills`、`.continue/skills`、`.crush/skills`、`.devin/skills`、`.goose/skills`、`.grok/skills`、`.hermes/skills`、`.iflow/skills`、`.junie/skills`、`.kiro/skills`、`.openhands/skills`、`.qwen/skills`、`.roo/skills`、`.windsurf/skills`），已在用的项目级目录都会收到入口壳

### 🐛 问题修复

- Codex 与 Pi 的全局技能目录对齐上游 canonical（`~/.agents/skills`），不再分别写到 `~/.codex/skills`、`~/.pi/agent/skills`，避免与共读面重复分发
- `CODEX_HOME` 改为仅参与安装探测，不再改写 Codex 的写入落点
- 项目级技能目录候选移除 `.cursor/skills`、`.trae-cn/skills`（二者为对应 agent 的全局目录，收录会把入口壳写到错误位置）
- 各 agent 全局技能目录跟随 home 类环境变量（`XDG_CONFIG_HOME`、`CLAUDE_CONFIG_DIR`、`VIBE_HOME`、`HERMES_HOME`、`AUTOHAND_HOME`、`GROK_HOME`），改写基准目录后不再分发到错误位置
- `SARVAM_HOME`、`APPDATA`、`FLATPAK_XDG_CONFIG_HOME` 参与已安装探测，自定义目录的 agent 不再误判为未安装

### 📝 文档更新

- 补充 canonical 共读 agent 清单、DeepSeek Harness 全局 / 项目级技能目录与环境变量覆盖说明
- 同步项目级技能目录与入口壳落点枚举，写明拒绝收录的裸 `skills` 与 `data/skills` 理由
- `skills install --dir` 说明只在当次安装写入，技能增删后需带相同 `--dir` 重跑

## 1.12.4

> 2026-10-19 发布

### ✨ 新增功能

- `docs/ai-rules.md` 补「规划先行」「逐仓逐任务建档」「按序交付、逐任务提交」三条稳定纪律，多任务方案先出纯展示计划表再逐仓逐任务建档

### 🔧 功能调整

- `fxri-plan-to-task` 新增任务分解与展示型计划表步骤，建档改为逐仓逐任务，交付改为按序推进、逐任务提交；任务粒度判据与反例下沉 `task-spec.md`
- `fxri-session-recap` 收尾时按仓逐任务建档，恢复时按任务正文的顺序线索重建执行顺序

### ⚡ 优化改进

- `fxri-plan-to-task` references 改为按场景读取，正文压缩，迁移与文风模板拆为 `conventions-migration.md` / `conventions-templates.md` 按需加载，日常只读主文件
- `fxri-session-recap` 合并重复纪律，模式二 / 三下沉 references，主文件保留概要、关键护栏与读取指针，模式一仍内联
- `fxri-release-changelog` 精简触发词与失败模式说明，`changelog-format.md` 自查说明改为指向检测入口

### 🐛 问题修复

- 修正文档触达面清单的过期枚举，改为遍历 docs 全量页面，避免新增页面漏检
- `fxri-release-changelog` 修正 `changelog-format.md` 文件结构示例仍带类型前缀、与「归类后剥离前缀」规则冲突

### 📝 文档更新

- `SPEC.md`、README、guide/handbook/getting-started 同步开工门槛与逐任务交付口径；移除全局规则页重复的升级说明，明确 SKILL.md 不链接为常驻规则
- 技能版本表与加载口径同步——`description` 常驻匹配、正文触发时加载、`references/` 按需读取，不再声称「零上下文占用」「未声明不会自动介入」
- 发布核对清单与单元测试新增加载体积守卫——主干 `SKILL.md` 不超过 8,000 字符

### 🧹 清理移除

- `AGENTS.md` 发版链路删除与「验收方式」重复的步骤定义指针，`docs/ai-rules.md` 删除与「规划先行」重复的稳定纪律条目

## 1.12.3

> 2026-10-18 发布

### 📝 文档更新

- 明确 T5 规范词适用范围覆盖 history 留痕行

## 1.12.2

> 2026-10-16 发布

### 📝 文档更新

- 修正历史日志块的条目前缀残留与错挂归组——1.9.2 块一处子项剥离遗留的 `修复：` 前缀，1.9.0 块两处独立修复由父项缩进子项拆为顶层条目

## 1.12.1

> 2026-10-16 发布

### ✨ 新增功能

- `toolkit tasks check` 增报变更集「未加 `- ` 列表标记」的裸行（含首个行号与本文件行数），与既有「缺类型前缀」检测并列

### 🐛 问题修复

- 修复变更集裸行写法漏检——以往多条裸行会被 changesets 并入相邻条目作缩进续行、致整段塌成单一条目，只有首行参与归类与前缀剥离

## 1.12.0

> 2026-10-16 发布

### ✨ 新增功能

- 规范载体升 v3——`.tasks/conventions/` 按读面拆「常驻索引 / 按需分册 / 归档」三分区，新增 `retired.md` 退休台账承载作废条目（冻结退休时语义并记录后继与条文去向），条目作废走三层清理（索引行迁出、分册小节物理删除、外部单一事实源同步收敛），从源头抑制常驻读面的规范膨胀
- `toolkit conventions upgrade` 支持 v1 / v2 → v3 链式升级——v2 升级自动删除索引表「状态」「确立来源任务」两列、把作废条目迁入 `retired.md` 并物理删除分册对应小节，`--dry-run` 可预演
- 载体支持分类标签分册（如 `build.md` 等非端分册），归属取已存在的分册名即合法
- `conventions-spec` 新增 §13「载体文风与模板」（T1–T6）——索引头注固定两行、用法说明固定「载体形态 → 本项目约定（可选）→ 读写与维护」三段骨架、「单一事实源」列按载体内 / 外二分写法（载体分册用相对链接、载体外文件用行内代码）、分册条文固定「要求 → 反例 → 理由 → 配套」四子项且不写「确立来源」、规范词按 `须` / `应` / `可` / `不得` 分级、标识符与路径一律行内代码

### 🔧 功能调整

- `toolkit conventions status` 新增校验——退休台账可定位性、退休 ID 与活跃 ID 重叠、common 归属却语义提及端名
- 任务 `scope` 字段校验新增路径分隔符软告警（`/` 与 `\`）
- `toolkit conventions upgrade` 新增 `index.md` 正文 v2 措辞复核——表外自由文本残留「确立来源任务」「状态改为已废弃」等表述时列入 `reviews`（只报不改）
- `toolkit tasks check` 与 `toolkit conventions status` 新增演进记录首列形态校验——v3 载体的 `history.md` 数据行首列须记为行内代码包裹的稳定 ID `C-<n>`，检出规则名等非 ID 首列时软告警（只报不改，历史行只追加故补齐须人工确认）
- 规范载体三表表头统一为稳定 ID `ID`——索引表（`| ID | 规则 | 当前语义 | 归属 | 单一事实源 |`）、`history.md`（`| ID | 修订内容 | 修订来源任务 |`）、`retired.md` 首格同归一；表头与分隔行由列名常量单源派生，杜绝列集合形态漂移
- `toolkit conventions upgrade` 的 v2→v3 升级新增 `history.md` 表头首格归一为稳定 ID `ID`
- `toolkit tasks check` 与 `toolkit conventions status` 新增表形态速检——v3 载体索引表残留 v2 独有列（「状态」「确立来源任务」）或 `history.md` / `retired.md` 表头首格非 `ID` 时软告警（只报不改）
- 表形态校验从「速检」升级为完整比对——v3 索引表列集合须恰为 `ID | 规则 | 当前语义 | 归属 | 单一事实源` 五列（列名与次序逐格一致，多列 / 少列 / 换序均检出）、`history.md` / `retired.md` 表头整行逐格比对、载体各文件（`index.md`、分册、`history.md`、`retired.md`）表头行与紧随分隔行列数须相等（跳过 fenced code block）；检出统一为软告警（只报不改，须人工确认后按规范归一）
- `toolkit tasks check` 与 `toolkit conventions status` 新增分册残留「确立来源」子项检测——v3 载体的分册（`index.md` 除外）内出现行首「确立来源」子项时软告警（跳过 fenced code block、只报不改）
- `conventions-spec` 补齐演进记录措辞规则——§3.2 规定「修订内容」列只记该条自身语义（新立条目直接写其语义、语义变更写「旧语义」→「新语义」），禁自指套话（如「（本次起入表）」「新立条目：」）与重复 `index.md` 索引列的条文去向（如「条文全文落 X」，违反不变量 I4），并确立「措辞归一例外」（属 §9 同类的措辞层归一可原地改写旧行、不入留痕）；§8 补新立条目写法、§12 自查清单同步新增一项
- `toolkit tasks check` 与 `toolkit conventions status` 新增演进记录「修订内容」列禁用语料检测——v3 载体的 `history.md` 该列出现自指套话或重复索引列的条文去向时软告警（报首个命中行与「另有 N 处」、只报不改，改写须人工确认）
- `toolkit init` / `toolkit conventions upgrade` 写入 `history.md` 的元规则引语同步为「修订内容新立条目直接写其语义、语义变更写『旧语义』→『新语义』」，与 `conventions-spec` §3.2 模板同源
- 规范载体文风模板（§13）微调——T6 中英文混排空格由硬性要求放宽为随仓库既有排版习惯；样板与索引内引用的 skill 路径由短名改为完整路径（样板处用 `skills/<技能名>/references/…` 占位）；检测实现注释里的表形态检测代号由 `T1–T5` 收敛为 `S1–S5`，与文风模板编号 `T1–T6` 区分（仅注释，无行为变化）

### ⚡ 优化改进

- 跨平台兼容补强——新增 macOS CI job、统一路径大小写归一口径（覆盖 macOS）、补 `.gitattributes` 统一换行符

### 🐛 问题修复

- `toolkit conventions upgrade` 与 `status` 判定稳定 ID 时容忍行内代码包裹（`` `C-4` `` 不再误判为「首列仍为规则名」「不合稳定 ID 形态」）——对齐规范「引用一律行内代码包裹」的合法写法
- `toolkit conventions status` 的 common 下沉提示改为大小写不敏感、判据收窄为「语义含端限定语（仅 / 只 / 专属 / 适用于）且提及端名」，消除举例式提及的假阳性并补上大写端名的漏报
- `toolkit init` 生成的 `conventions/index.md` 骨架此前残留 v2 列结构，改为按 v3 五列生成

### 📝 文档更新

- `conventions-spec` 补齐形态与迁移措辞——索引表五列固定、`history.md` / `retired.md` 表头固定逐格一致、表列数自洽、入口壳版本沿革（壳标记独立演进、当前 `v2`、从未有过 `v1` 壳）、不得显式书写 `v1` 标记、手工迁 v2 与 `toolkit conventions upgrade` 链式直达 v3 的落点差异

## 1.11.8

> 2026-10-08 发布

### 🔧 功能调整

- `toolkit conventions format` 归一表格时一并把按列宽补长的分隔行横线压为 `---`（保留对齐标记 `:---` / `---:` / `:---:`），`conventions status` 与 `tasks check` 同步检出此类偏离

## 1.11.7

> 2026-10-08 发布

### ✨ 新增功能

- 新增 `toolkit conventions format` 子命令，把格式化器为 GFM 表格填充出的空白层归一为紧凑形态——只动单元格间距与列对齐填充、不改语义，幂等、跳过 fenced code block，支持 `--dry-run` 预演与 `--format json`
- `toolkit init` 检测到宿主疑似使用 prettier 时幂等托管 `.prettierignore`，把任务区整目录排除，从源头避免表格被列对齐填充（本包源仓库、任务区外置或即仓库根、无 prettier 迹象三种情形跳过）
- `toolkit conventions status` 与 `toolkit tasks check` 检出表格列对齐填充并提示上述两种处置（软告警，不阻断）
- 新增「跨仓库改动各自归档」协作纪律——任务档为仓库自述、只记本仓的改动与动机，多仓会话各仓各自建档归档，不在一仓记录里承载另一仓的工作痕迹；`scope` 只标本仓内的端 / 面（落 `SPEC.md` §0 第 5 条、`docs/ai-rules.md` 稳定纪律与 `fxri-plan-to-task` / `fxri-session-recap` 技能）

### ⚡ 优化改进

- 通用示例值去具体化——文档、技能、源码注释与测试中的示例端名统一为仓内端对 `web+server`，不再指涉具体接入方仓库
- 归档口径扩充——事实更正例外并入「口径变更引发的历史事实字段更正」，受影响的 `scope` 等事实字段可更正、唯一键 / 完成时间 / 状态 / 负责人仍冻结

### 📝 文档更新

- 变更集 bump 判定口径改为按改动的能力量级（全新大功能 / 独立新能力 →minor，存量能力上的修补与增量 →patch），与条目前缀解耦（口径真源见 `skills/fxri-release-changelog/references/changelog-format.md`）

## 1.11.6

> 2026-10-02 发布

### ✨ 新增功能

- `toolkit tasks normalize` 支持检出并解决归档文件中的 git 冲突标记——多人同天归档、`pull` 后同一归档文件出现冲突标记时，`--fix` 按并集去重 + 完成时间降序确定性合并（保留冲突两侧任务块、丢弃 diff3 的 `|||||||` base 段与全部标记行），无需人工逐块合并；`toolkit tasks check` 同步以软告警暴露

### 🐛 问题修复

- `toolkit tasks --export` 的 `.xlsx`「已归档」sheet 补齐「创建日期」列（列序：任务名 / 状态 / 负责人 / 范围 / 创建日期 / 完成时间 / 来源文件），使归档行导出 → 导入往返后 `created` 不再回落运行当天、落回正确的月份目录

### 📝 文档更新

- `fxri-plan-to-task` 技能 1.4.5 → 1.5.0：同步归档冲突标记处置口径（失败模式表、手工归档步骤、多写者约定）

## 1.11.5

> 2026-09-30 发布

### 📝 文档更新

- `fxri-release-changelog` 技能补失败模式口径——条目前缀按变更本身性质逐条定、与 bump 级别正交，避免因 bump 判为 patch 即整批按 `修复：` 登记新增能力
- `fxri-release-changelog` references 补「已发布版本块人工更正边界」口径——已发布版本块原则上不追溯改写，确需更正事实性错误时允许人工修改；仓库为真源，已发布的包产物与版本标签为不可变快照、不回补

### 🧹 清理移除

- 移除 CHANGELOG 归类对 `技能：`/`skills：` 两个前缀的识别——该前缀不在类型字典规范内，移除后代码前缀表与技能参考文档的前缀表一致；此类条目不剥离前缀、留原组

## 1.11.4

> 2026-09-30 发布

### ✨ 新增功能

- `toolkit init` 新增发布型包误打包提示——`package.json` 未标 `private` 且无 `files` 白名单时提醒发布面风险，并按现场列出会打进包的技能真源、入口薄壳、归属账与内置任务区，说明 `npm` 无 `.npmignore` 时退回 `.gitignore` 的打包面原理
- `toolkit skills install` / `status` / `remove` 新增 `--scope <project|global|all>` 项目面分发：完整真源落 `<仓库根>/.agents/skills/`，其余候选目录放入口薄壳，归属账落 `.toolkit/state.json`；`init` 幂等写入 `prepare` 钩子自动刷新，`--no-hooks` 可关闭

### 📝 文档更新

- `docs/faq.md` / `docs/guide.md` / `docs/cli.md` 等同步发布型包注意事项、`--scope`、`init --no-hooks` 与项目面分发说明

## 1.11.3

> 2026-09-29 发布

### ⚡ 优化改进

- 本仓库门禁类型检查此前读基础 `tsconfig.json`（其 `exclude` 排除 `**/__tests__` 等测试路径），测试文件长期落在类型检查盲区；现类型检查改走放行该排除项的 `tsconfig.typecheck.json`，并清零由此暴露的存量测试类型错误

### 🐛 问题修复

- `toolkit tasks check` 的本地配置忽略告警在 Windows 8.3 短名环境下丢失——`git rev-parse` 返回长名工作树根（如 `C:\Users\runneradmin\…`）而调用方路径为短名（如 `C:\Users\RUNNER~1\…`），工作树归属比对因路径形态不同失配被误归 `outside-repo`，「未忽略 / 已跟踪」告警静默吞掉；现两侧先取磁盘真实形态再比对
- 本地层配置查找的 home 边界在其形态与目录链不一致时失效（home 为短名或软链形态），存在把 `~/.toolkitrc.local.json` 误当项目本地层命中的风险；现 home 与目录链两侧统一取真实形态比对

## 1.11.2

> 2026-09-29 发布

### ✨ 新增功能

- 新增本地配置层 `.toolkitrc.local.json`，个人偏好不再挤占团队配置；本地文件与项目配置文件各自独立从工作目录向上查找、止于 home 目录（命中路径可位于仓库根之上）。⚠️ 读取该文件需 toolkit ≥ 本版本，旧版本会静默忽略、不报错，团队版本不一时会呈「我本地生效、同事机器不生效」
- 本地层按段内**字段级**覆盖，只覆盖显式写出的子字段、未写的保留团队值；数组字段（如 `redact` 的规则列表）为**整段替换、非追加**，个人补规则会顶掉团队整组规则，脱敏类配置请谨慎。段值为非对象（如 `"redact": "off"`）时告警并按未写处理，字段值写 `null` 与未写等价，本层不支持「删除 / 清空团队键」
- 新增 `toolkit config status` 只读子命令，查看三层配置的命中情况与关键值来源层，支持 `--format json` 供脚本消费、`--cwd <path>` 指定向上查找起点；报告只列层级、命中状态、来源层与键路径，**不打印任何配置值**（文本模式把 home 前缀折叠为 `~/…`，JSON 保留绝对路径），并同步提示「本地配置文件未纳入忽略」

### 🔧 功能调整

- `toolkit init` 追加的忽略片段新增 `.toolkitrc.local.json`；存量项目升级后不会自动获得该忽略行，需**重跑 `toolkit init`** 补写（逐行判幂等，重复执行不冗余），不想改团队 `.gitignore` 者可自行把该行写进 `.git/info/exclude`
- `toolkit tasks check` 对「检测到本地配置文件存在但未被忽略」给出软告警（不阻断；已入库的提示改用 `git rm --cached .toolkitrc.local.json` 清理），非 git 仓库、或文件位于当前仓库工作树之外时忽略判定不适用、不告警
- 本地层字段类型错误的键按未写处理并在 stderr 告警，非法 JSON / 顶层非对象等同样告警后视为未配置（降级不静默）
- 段值非对象（如 `"tasks": "oops"`、`"tasks": null`）的降级校验前移到三层读取路径，全局层 / 项目层与本地层口径统一——此前全局 / 项目层的这类问题只在运行时惰性告警，`toolkit config status` 取不到降级记录，同一现场两种口径
- `tasks.dir` 写空字符串不再静默回落——与类型不符同办，stderr 告警并按未写处理、回落默认 `.tasks`（降级不静默）
- `toolkit config status` 的「来源层」判定改为按分层覆盖语义（本地层段内字段级覆盖、项目层段级整体覆盖全局），修正此前项目层写了某段时该段未写字段被误报为全局层来源的问题
- `toolkit config status --format json` 的层状态字段 `levels[].hit` 改名为 `levels[].present`（`present` 仅表示配置文件存在，解析失败仍为 `true`）——对外契约变更，消费该字段的脚本需同步调整
- `toolkit config status` 文本模式下待处理项文案内嵌的路径一并折叠 home 前缀为 `~/…`（`--format json` 仍输出绝对路径）
- `toolkit config status` 新增两条 info 级提示——检测到 home 目录下的 `.toolkitrc.local.json`（按设计不参与本地层向上查找）时提示改放项目目录、出现未知配置段名（疑似拼写错误）时提示本版本未读取；info 不计入 warnings、不影响 CI
- `toolkit config status` 兜底异常不再置非 0 退出码，与「只读体检、退出码恒 0」的既有契约对齐
- `toolkit init` 写入的 `.gitignore` 片段补一行出口指引注释——告知不想改团队 `.gitignore` 者可将忽略行写进 `.git/info/exclude`；重跑 `init` 时该指引随片段头一并就地校正、不重复追加
- `toolkit init` 判定 `.gitignore` 各行是否已覆盖改用 `git check-ignore` 真实判定（能识破 `*.lock`、`*.local.json` 等用户手写的通配写法，含 `.git/info/exclude` 与上层 `.gitignore` 等全部来源）；非 git 仓库或 git 不可用时退回等价写法白名单，用户手写写法仍原样保留
- `toolkit tasks check` 的本地配置文件忽略告警改为展示相对 cwd 的路径——本地配置命中上层目录时显示 `../.toolkitrc.local.json`，不再只取文件名，与 `toolkit config status` 的绝对路径形成互补

### 📝 文档更新

- `toolkit config status` 补充报告字段说明——`env[]` 命中口径为「已设置且非空，不代表开启」（`FX_REDACT=0` / `FX_CHECK_WARN=0` 会被列出但实际关闭该能力，`FX_NO_UPDATE_CHECK` 设真值反而关闭更新检查）；`items[].scope` 取值枚举为 `配置` / `本地层`；并明确报告仅 `summary` / `items[]` / `warnings` 为稳定契约

## 1.11.1

> 2026-09-27 发布

### 🔧 功能调整

- 三处未来时间告警文案（`tasks check` / `tasks normalize` / `tasks archive`）补明「晚于当前系统时间 14 小时以上」阈值，与跨时区容差口径一致

### 🐛 问题修复

- 未来时间检测改用跨时区容差（UTC+14），UTC 运行环境下不再把本地墙上时间误报为未来时间

### 📝 文档更新

- `SPEC.md` 与技能配套规范 `task-spec.md` 声明主从关系，规范内容以 `SPEC.md` 为单一事实源
- 收敛全局规则页机制细节表述，改由技能包文档承载

## 1.11.0

> 2026-09-27 发布

### ✨ 新增功能

- `toolkit tasks stats` 支持 `--view` / `--status` 过滤（与 `tasks list` 口径一致，`--view` 默认 `all` 含归档），并补齐 `--date` 与 `--since` / `--until` 的互斥校验
- `toolkit tasks check` 补「`updated` 早于 `created`」「归档块完成日期与月份目录不符」与 BOM / 行尾空白 / CRLF-LF 混用等软告警，并增扫 `.changeset` 缺类型前缀条目，把检测前移到归档前
- 新增 `toolkit conventions` 命令域与规范载体 v2：`upgrade` 把 v1 升 v2（稳定 ID `C-<n>`、独立 `history.md`、内部引用改 ID），`status` 只读体检；`upgrade` 幂等、先判后写、异常形态拒绝写盘、支持 `--dry-run`
- `toolkit init` 生成 v2 载体骨架（`index.md` + `history.md`）与项目级技能入口壳，逐项报告动作；未安装全局技能时补 `toolkit skills install` 指引
- `toolkit tasks check` 对载体形态异常与技能入口壳给出软告警（壳标记版本不一致、或被 gitignore 覆盖不会随 git 分发）

### 🔧 功能调整

- `toolkit init` 的规范入口壳落在已存在的项目级技能目录，多 agent 各写一份、互不覆盖；一个候选目录都没有时回落 `.agents/skills`；`AGENTS.md` 指针块改为去路径化措辞

### ⚡ 优化改进

- `toolkit changelog format` 改为只重组识别到的语义分区，未识别分组原样保留；归类前后做条目数自检，减少即告警；`--history format` 恢复幂等
- 升级检查前置到提前返回之前，所有子命令路径一致触发，不再有路径漏检
- 项目无 `AGENTS.md` 时，`init` 的跳过提示说明本项目规范仍可经全局技能 `fxri-plan-to-task` 触达
- 入口壳告警合并并中性化：多落点各只告警一条、内联仓库相对路径与标记版本，单壳 / 多壳统一文案；gitignore 判定改为批量 `git check-ignore --stdin`
- `toolkit skills status` 人读输出折叠：全部正常的目标聚合为一行，仅问题项逐条展开；`--format json` 输出不变

### 🐛 问题修复

- `toolkit tasks export --redact` 改为全部文本列统一脱敏，消除 `任务名` 之外的漏网列
- `toolkit tasks normalize` 对无法识别完成时间的归档不再落「垃圾路径」，改为告警并跳过该项；`check` / `normalize` 分工在 help 中互相指引
- `toolkit skills status` 纳入状态文件登记的目标，软链目标不存在时判为悬空；`install --force` 保留既有落点形态；`remove` 回收残留空目录并提示软链穿透
- `toolkit tasks --import` 生成的归档块不再重复 H1，并保留来源 `updated` 字段（缺省时才用当天）
- `toolkit tasks archive` 同源多落点告警合并为一条；`depends_on` 裸标量按单元素接收、不可解析形态告警
- 未知 `--lang` 值回落默认语言时 stderr 告警，配置项类型不符回落默认值时同样告警（降级不静默）
- `tasks list` / `tasks stats` 全部 `--status` 取值非法时报错退出（退出码 1），不再静默忽略
- `tasks archive` / `check` / `normalize` / `stats` 传入不受支持的 `--export`（前三者再传 `--format`）时 stderr 告警忽略、命令继续
- 修复技能链接误报与误重指：路径不等时比对内容，内容与真源逐字一致时不再报错，`autoLink` 不再把健康链接重指到当前运行源
- `toolkit init` 重复执行按入口壳标记版本分流：标记落后或无标记时就地更新，标记不旧于当前版本保持不变，使「重跑 `init` 补齐」成为可用修复路径
- 修复 `toolkit conventions status` 在源仓库内误提示「未找到入口壳」的问题：源仓库不生成入口壳，现不再给出补生成建议

## 1.10.5

> 2026-09-21 发布

### 🐛 问题修复

- 技能软链锚点在 pnpm 全局布局下解析失效，升级后链接仍会悬空

  - 稳定入口解析原以「`.pnpm` 所在层目录名为 `node_modules`」为判据，该条件只在项目内安装时成立；pnpm 全局安装下 `.pnpm` 与 `node_modules` 并列（同在 `<pnpm 全局>/<global 段>/` 内），判据恒假 → 解析不出候选而静默回落含版本段的包实体路径，1.10.4 声称的悬空修复对全局安装实际未生效
  - 改为按目录名判定并补齐 `node_modules` 层：项目内取 `<项目>/node_modules/@fxri/toolkit`，全局取 `<pnpm 全局>/<global 段>/node_modules/@fxri/toolkit`，两种布局都锚在 pnpm 稳定入口（升级时由 pnpm 重写该入口）
  - 1.10.4 的发布描述与全局安装实际行为不符，建议直接升级至本版，勿停留在 1.10.4

## 1.10.4

> 2026-09-21 发布

### 🐛 问题修复

- 技能软链锚点改用 pnpm 稳定入口，项目内安装升级后链接不再悬空；pnpm 全局布局的稳定入口解析在 1.10.5 修复

## 1.10.3

> 2026-09-21 发布

### 🐛 问题修复

- 收紧 Node 引擎版本门槛至 `>=20.19.0`

  - 此前 `engines.node` 标为 `>=20`，但 `changelog` 透传 changesets 的子命令依赖宿主默认开启 `require(esm)`（Node ≥ 20.19.0、22 线 ≥ 22.12.0），20.0–20.18 实际不可用
  - 依据 14/16/18/20/22/24 六个主版本（含 20.19.0、22.11.0 等边界补丁号）实测结果收敛门槛，并同步 README、docs 站首页 / 指南 / FAQ / CLI 参考的环境要求与例外说明

### 📝 文档更新

- 文档站更新日志页启用右侧「本页目录」——该页为全量历史镜像，此前整页关闭目录；现只列版本号（`outline: [2, 2]`），避免各版本的分组标题一并进目录后随版本持续膨胀

## 1.10.2

> 2026-09-16 发布

### ⚡ 优化改进

- 发版链路在发布动作前补门禁关卡——`fxri-release-changelog` 技能要求发布前跑一次项目验收命令（如 `pnpm verify`），本仓库「发版链路」第 2 步由纯构建升级为该门禁（版本 1.1.1）
  - 关卡设在发布前而非推送前：发布到包仓库 / 制品库不可逆，推送失败重推即可
  - 原第 2 步为纯 `pnpm build`，构建工具不做类型检查，发布前无任何验收关卡
- 任务收尾链路明确「归档与沉淀 → 验收 → 提交」顺序，验收须晚于归档——归档会改写 `.tasks/`（写归档文件、删 active 源文件、清理空月份目录）且自身不做阻断式校验，早于归档跑验收就覆盖不到终态、归档产物等于无人校验；配套约定归档块「完成情况」只记改动事实与所用验证命令，不逐条抄门禁结果（避免先写结论后验证）（`fxri-plan-to-task` 1.3.2、`fxri-session-recap` 1.2.2；`docs/faq.md` 同步该顺序约束的表述）
- 本仓库验收步骤清单单源化——新增 `pnpm verify` 聚合门禁（步骤定义在 `scripts/verify.mjs`），本地与全部 CI 流水线共用同一份清单，消除此前四份手写清单彼此漂移导致的「本地自检通过、CI 才报错」
- `fxri-plan-to-task` 技能补「验收与 CI 同源、不手写清单」纪律（版本 1.3.1）
- 本仓库验收门禁补 `pnpm typecheck`——`pnpm lint`（eslint）与 `pnpm build` 均不做类型检查，此前仅靠 CI 暴露类型错误

### 🐛 问题修复

- 修复 `toolkit changelog` 帮助拦截与解析错误提示两处 TypeScript 类型错误（`noUncheckedIndexedAccess` 下索引与正则捕获组取值未兜底），改用解构判空与空串兜底；运行时行为与输出不变，本仓库 `pnpm typecheck` 恢复通过

## 1.10.1

> 2026-09-16 发布

### 🔧 功能调整

- 建档同主题判别改用客观口径——判据由主观的「有无增量」改为「本次是否产生仓库文件改动」（需写入版本控制的工作区文件增 / 改 / 删计入，纯读取、纯执行、纯汇报不计入），任何项目、任何人或 AI 均可按同一标准得到同一结论
- 收尾动作边界明确——提交、发版、推送、部署等收尾动作本身及其固有产物（版本号、更新日志、标签）不构成任务、不单独建档；这些动作过程中暴露的需改仓库文件才能修复的缺陷按普通任务建档
- 归档块补「事实更正」唯一例外——归档块仍不可追加新的工作内容，但后续核实推翻原块结论时可在正文末尾追加「修订记录」（保留原结论、不动元数据行、附更正时刻与依据）

### 📝 文档更新

- 同步 `SPEC.md`、`docs/guide.md`、`docs/ai-rules.md`、`AGENTS.md` 与 fxri-plan-to-task / fxri-session-recap / fxri-release-changelog 三技能措辞；规则层锚点随内容变更同批更新

## 1.10.0

> 2026-09-16 发布

### ✨ 新增功能

- 规范载体目录化与端分类——`.tasks/conventions.md` 单文件升级为 `.tasks/conventions/` 目录形态（`index.md` 唯一入口 + `common.md` 全端通用条文 + `<端名>.md` 各端专属条文，分册按需创建），端名与任务 `scope` 取值逐字一致、`index.md` 顶部端清单为端的唯一权威，读取分层为「常驻只读 index + 按 scope 命中加载分册与 common」
- 存量迁移支持——旧单文件可整体搬为 `index.md` 后逐条给归属建议、用户确认后拆分册，迁移三段式可中断不丢内容；新旧形态兼容读，两者并存时以目录形态为准
- 内容修订路径——旧条目过时走「演进记录留痕 + index 行更新 + 状态置 `已废弃`」，不删行

### 🔧 功能调整

- `toolkit init` 预生成 `conventions/index.md` 骨架（含端清单模板）；`toolkit tasks check` 在旧单文件残留或 `conventions/` 缺 `index.md` 时给软告警，即迁移入口

### ⚡ 优化改进

- fxri-plan-to-task 升级 1.2.0（写入归属判定 + 存量迁移触发）、fxri-session-recap 升级 1.2.0（R3 落点、读取分层、内容修订与形态迁移分流）、fxri-release-changelog 升级 1.0.12（发版流程补「润色后跑一次 `changelog --history format` 归一历史块」步骤与失败模式，references 补格式化不动点口径）

### 📝 文档更新

- 补迁移教程——guide 新增「存量规范载体迁移」节，handbook 新增「四、规范载体迁移」节，faq 新增迁移问答
- 修正文档承诺未实现——guide 原称 conventions.md「两种形态 skill 均支持」，实际 SPEC.md / task-spec.md / 两个 SKILL.md 均无「形态」概念，已按实际能力改写

## 1.9.5

> 2026-09-16 发布

### 🔧 功能调整

- CLI 解析错误文案改为中文并附帮助指引

  - 未知命令、未知选项、参数个数不符统一输出 `⚠️` 开头的中文提示（如「未知命令「zzzz」。」），并附一行 `运行 toolkit --help 查看可用命令`；相似命令/选项提示（原 `(Did you mean skills?)`）一并转中文，退出码仍为 `1`
  - 修掉 commander 自行写 stderr 导致的英文原文残留，解析错误不再出现英文与中文两行并排
  - `changelog` 透传给 changesets 的英文输出不受影响

### ⚡ 优化改进

- CLI 帮助清单条目与子命令自身 Usage 行对齐

  - 帮助清单条目统一为「命令名 + 该命令自身 Usage 行」，消除同一命令两套渲染规则：无自有选项但有子命令的域（如 `skills`）不再只剩光杆名字，现与 `skills --help` 的 Usage 行同形（`skills [options] [command]`）
  - 帮助选项与隐式帮助子命令的描述由 commander 英文默认值改为中文：`-h, --help` 与 `help [command]` 均为「显示帮助」，与 `-v, --version 显示版本号` 及 `docs/cli.md` 既有表述对齐
- 根描述文案收敛为单一真源

  - 新增 `src/about.ts` 导出 `DESCRIPTION`，CLI 根描述、站点 `description` 与 `og:description` 改为引用该常量，消除同一句话多处手写
  - `toolkit --help` 首行描述补上句末句号，与 `package.json` / 文档既有文案对齐（原缺句号即由此漂移导致）
  - 文档一致性用例新增根描述断言：`package.json`、`README.md` 与 `docs/index.md` 首页 tagline 的共用文案改一处漏改其余即失败

### 🐛 问题修复

- 修复 changelog 与 tasks 两条静默误执行路径

  - `toolkit changelog version --help` / `toolkit changelog format --help`：`--help` 原本被选项透传语义当作操作数丢弃，命令照跑——`version` 会真发版、`format` 会真改写 CHANGELOG；现改为打印 changelog 本域帮助并正常退出。`changelog --help` 与 `changelog add --help` 等不受影响，仍交由 changesets 输出其帮助
  - `toolkit tasks <未知子命令>`：原本静默回落为「任务总览」且 exit 0 无任何提示，现报 `⚠️ 非法子命令「x」，仅支持 archive / check / normalize / stats（留空查看任务总览）` 并 exit 1

## 1.9.4

> 2026-09-15 发布

### ✨ 新增功能

- CHANGELOG 支持追溯改写历史版本块

  - `toolkit changelog version/format` 新增 `--history`：历史版本块内条目按其类型前缀与既有组标题归位、组标题转写为当前语言口径；无法识别的分组连同标题原样保留，不臆造归属（不加该选项时仍不动历史块）
  - 条目类型前缀表补充 `技能：` / `skills：`（归入「优化改进」）与 `依赖：`（归入「依赖变更」），历史组标题（如 `补丁修复`）也能识别归位
  - 修复 Windows 检出（`core.autocrlf`）下 `pnpm sync:changelog-doc` 因 CRLF 误判「未发现版本块」而中止
- CHANGELOG 归类后剥离条目已识别的类型前缀

  - 条目归入语义分组后，已识别的 `类型：` 前缀被剥离（`- 修复：xxx` → `- xxx`），类型由分组标题承接，明细不再与之重复
  - 未识别的前缀（如正文里的 `说明：`）与依赖源条目 `- 更新依赖`（缩进续行承载包版本）原样保留；剥离后文本为空也不改动
  - ⚠️ 按条目类型检索（`grep "^- 修复："`）不再可用：前缀只作归类信号，分组后不再保留
  - `changelog` 域选项透传曾导致 `--history` 写在子命令之后被静默忽略，文档与技能中的 `toolkit changelog format --history` 写法已更正为 `toolkit changelog --history format`

### ⚡ 优化改进

- skills remove 报告目标改用显示名标识

  - 卸载报告的目标行由绝对路径改为 `显示名：路径`，与 `skills install` / `skills status` 同口径；canonical 目录优先判为「canonical（多家 agent 共读）」，内置快照表内的 agent 目录打印其显示名
  - 表外目标（自定义 `--dir`）无显示名可反查，回落为绝对路径；`--format json` 的每个目标新增 `label` 字段（反查不到为 `null`）

### 🐛 问题修复

- 修复文档站内跨页锚点死链并补全守门覆盖

  - 修正 README 与 docs 中 11 处跨页锚点死链（标题改名后未同步，点击不跳转），涉及 `README.md`、`docs/cli.md`、`docs/faq.md`、`docs/getting-started.md`、`docs/guide.md`、`docs/handbook.md`
  - 文档一致性测试的锚点用例此前会跳过全部跨页链接（VitePress 把 `.md` 渲染为 `.html` 后被扩展名判断排除），现归一回 `.md` 并按所在目录相对解析
  - 扫描范围由 `docs/*.md` 扩至仓库根 `*.md` 与 `skills/**/*.md`，跨页锚点写错、标题改名漏同步均会拦下
- 修复 Windows 检出环境下文档一致性测试的换行误判

  - 「更新日志镜像」用例比较前统一把 CRLF 归一为 LF，Windows 检出（`core.autocrlf`）不再把换行差异误报成「漏跑同步脚本或手改镜像页」
  - 内容差异（漏跑 `pnpm sync:changelog-doc` 或手改镜像页）仍照常拦截

## 1.9.3

> 2026-09-14 发布

### ⚡ 优化改进

- 任务区写盘、导入与诊断稳定性改进

  - 写盘更稳：归档前按块标题去重（重跑幂等）；`normalize --fix` 逐文件容错，单个文件异常不再中断整轮
  - 写入锁记 pid 与进程启动时间：接管前校验持有进程是否存活，释放时校验持有者为自身，降低陈旧锁被误接管的风险
  - 导入契约明确并落地：`--target archive` 按块标题去重（同一份文件重复导入幂等），块内状态取自数据（不再强制改写为「已完成」）；契约已写进 `docs/cli.md`
  - frontmatter 未知字段不再被丢弃：解析时原样透传并软告警，导入回写按原顺序重建
  - 归档块判定改以块间 `---` 为唯一权威边界：`## 标题` 与 `> 元数据` 行降为校验项，正文内部的 `## ` 小节不再可能被误切（`SPEC.md` 同步）
  - `tasks check` 与 `tasks normalize --check` 的问题输出带 `file:line`，便于编辑器跳转；库导出 `CheckIssue` 新增可选 `line` 字段
  - 文档补齐：内置脱敏规则清单（`docs/config.md`、`docs/guide.md`）、`--redact` / `--warn` 的域级作用域与 `tasks` 域选项表（`docs/cli.md`）、站点导航与更新日志入口
  - skills 状态检查新增版本双写位比对（frontmatter `metadata.version` 与正文声明值），不一致时软告警
  - 新增机器化质量门测试：脱敏规则清单 ↔ 文档一致、`docs/*.md` 内锚点可解析、`docs/changelog.md` 与 `CHANGELOG.md` 一致、`CheckIssue.line` 行号定位
- 降低任务区随年限增长的全库线性扫描与整文件重写开销

  - `tasks check`：依赖索引改惰性构建（active 无 `depends_on` 时不再扫全量归档），重名检测与依赖命中改 `Set`、命中即早退
  - `tasks --import --target archive`：按目标日期分组写入，同一归档文件只读改写一次（去重、降序、块间 `---` 分隔口径不变）
  - `tasks --view all` 与终端总览：复用同一次查询结果，不再对同一视图重复扫描
  - `tasks normalize`：归档文件只解析一次，消除同一文件双解析
  - 归档读取按时间过滤下推月份目录白名单，跳过范围外年月目录（命中判定不变，条件不可解析时退回全量）
  - 归档锁新增绝对接管上限：持有进程看似存活但锁龄超过上限时强制接管，兜底 pid 复用导致的归档永久静默跳过（正常并发仍跳过并告警）；`SPEC.md` 与 `docs/guide.md` 同步该自愈语义

### 📝 文档更新

- 文档与 API 契约补齐，`tasks stats --format` 与其余命令对齐

  - `docs/api.md`：`parseBool` 认值补 `yes/no`；补列 `CheckIssue` / `IssueLevel` / `NormalizeIssue` / `NormalizeResult` 四个类型导出
  - `docs/guide.md`：frontmatter 字段表补 `scope`；归档规则补「块间 `---` 是任务块唯一权威边界」；技能表补版本列
  - `docs/cli.md`：补 `check` / `normalize` 问题清单的 `文件:行号: 描述` 输出形态
  - `skills/README.md`：技能表补版本列（取自各 SKILL.md 的 frontmatter `metadata.version`）
  - `toolkit tasks stats --format` 补取值校验：非法值告警并置退出码 1，与其余命令同口径
  - `AGENTS.md`：规则层锚点纪律明确 `SPEC.md` 无 fenced 包裹、整篇即快照，锚点位于正文首行即合规
- 规则层锚点由数字版本号改为更新时刻，提交信息规则拆为独立页

  - 锚点由 `> 规范版本 x.y` / `> 规则版本 x.y` 改为 `> 规范更新时间 YYYY-MM-DD HH:mm`（`SPEC.md`）与 `> 规则更新时间 YYYY-MM-DD HH:mm`（`docs/ai-rules.md`、`docs/commit-rules.md`）——两个规则页锚点位于 fenced 可复制块内部首行，`SPEC.md` 无 fenced 包裹、整篇文件即快照，锚点位于正文首行；复制过旧规则的快照首行格式不同即说明需重新复制对应页面
  - 更新纪律写全：任何内容变更（含错别字、标点、链接）以变更时刻更新所属文件锚点，未变更的文件不得刷新，同一批改动取同一时间，只随内容变更递增、不随发版例行抬高
  - 提交信息规则从 AI 全局规则中拆出为独立页 `docs/commit-rules.md`，与 AI 全局规则相互独立、可只取其一（该规则替换既有提交惯例，与 Conventional Commits、commitlint 直接互斥，故单独成页）

## 1.9.2

> 2026-09-14 发布

### ✨ 新增功能

- CHANGELOG 按变更类型语义分组，分组维度与版本号维度解耦

  - 变更集条目以 `类型：` 前缀开头（`新增：`/`修改：`/`修复：`/`优化：`/`清理：`/`文档：`/`重大：`），`toolkit changelog version/format` 据此把条目归入语义分组；`文档：` 条目出现在 patch 版本里即进「📝 文档更新」，不再被版本号绑架
  - 分组标题由 4 组扩为 8 组 + 1 兜底组，空组省略：🚨 重大变更 / ✨ 新增功能 / 🔧 功能调整 / ⚡ 优化改进 / 🐛 问题修复 / 📝 文档更新 / 🧹 清理移除 / 🔗 依赖变更 / 📦 其他变更
  - 无前缀条目按所属源组标题兜底：Major 块 → 重大变更、Minor 块 → 新增功能、Patch 块 → 其他变更；⚠️ patch 无前缀条目的落点由「🐛 补丁修复」改为中性的「📦 其他变更」，不再把非修复改动误标为修复
  - 历史版本块保留当时口径，`changelog format` 不追溯改写；前缀识别与输出语言解耦（全局前缀表全语言共用），变更集条目语言与输出语言不一致时仍正确归组
  - 自定义语言新增可选 `groups`（`[{ slot, title, prefixes? }]`）声明本语言标题与自有前缀；未声明时退化为纯替换，既有配置无需改动
  - ⚠️ 对外契约变化：`--lang en` 的组标题文本变化（如 `### ✨ Minor Changes` → `### ✨ Added`）；`--warn` / `FX_CHECK_WARN` / `check.warnings` 适用范围由任务校验告警扩为「任务校验告警 + 变更集条目缺类型前缀告警」，同一开关一并开关闭；新增公共导出 `SLOT_PREFIXES` / `SemanticSlot`
  - 发布日期行识别由硬编码「发布/released」改为「当前语言 `released` ∪ 全部内置语言 `released`」后缀集合——自定义语言（日文等）按自身 `released` 识别，内置 zh / en 互跑（如中文日志用 `--lang en` 输出）也不再重复追加日期行
- 技能版本可视化，旧会话可自校验技能内容是否过期

  - `toolkit skills status` 常驻打印包内各技能真源版本，`--format json` 新增 `skillVersions` 字段与逐项 `version`，作为磁盘基准值；`toolkit skills install` 报告同样逐项带版本
  - 每个 SKILL.md 正文首部显式声明版本（与 frontmatter `metadata.version` 一致），版本随技能内容进会话上下文；被问版本时报上下文声明值，与 `skills status` 打印的磁盘值对照，不一致即说明会话上下文已过期，开新会话即可
  - 措辞澄清：技能随包同源分发（与 CLI 同一发布批次），技能内容版本独立编号

### 🔧 功能调整

- 任务统计 JSON 输出补齐 schemaVersion 锚点

  - `toolkit tasks stats --format json` 顶层新增 `schemaVersion: 1`，与 `tasks --export`、`skills --format json` 统一口径；既有统计字段保持原位与语义不变，按旧 key 读取的消费方不受影响
  - 序列化收敛为技能域与任务统计域共用的单一出口，schemaVersion 锚点位置不再分散维护

## 1.9.1

> 2026-09-13 发布

### 🐛 问题修复

- CLI 命令输出完成后卡顿约 1 秒才退出：升级检查改为「同步读缓存 + 分离子进程后台刷新」，父进程零网络、立即退出。

  - 消除尾部卡顿：所有命令退出耗时回落到 ~100 ms（此前每条命令固定多等 0.8–1.4 s）
  - 升级检查不再阻塞进程退出：网络查询移入 detached 后台子进程，父进程只读系统临时目录缓存
  - 离线/内网不再每条命令重复联网：查询失败也写入 1 小时负缓存（成功结果仍缓存 24 小时）
  - 升级提示改为「下一次命令从缓存提示」（首次运行仅静默刷新缓存），与 update-notifier 语义一致

## 1.9.0

> 2026-09-12 发布

### ✨ 新增功能

- `toolkit skills` 命令域：技能随包分发、与 CLI 同源同版本，升级只需 `pnpm add -g @fxri/toolkit`，告别「CLI 走 npm、技能走 GitHub」两条供应链的版本漂移

  - `toolkit skills install [--copy] [--dir <path>] [--dry-run] [--force] [--format json]`：取自包内 `skills/` 唯一真源，默认软链（升级自动跟随）；链接创建失败自动降级为副本并打印 ⚠️。目标三层：主目标 `~/.agents/skills/`（多家 agent 共读）→ 内置表内已安装的各 agent 全局技能目录 → `--dir` 兜底表外 agent
  - `toolkit skills status [--format json]`：报告链接与副本现场——软链正常 / 悬空 / 指向别处 / 副本已同步 / 副本已漂移 / 缺失 / 同名冲突
  - `toolkit skills remove [--dry-run] [--format json]`：只清理本包状态文件登记的产物，绝不误删用户自装技能；卸载 CLI 前先跑它可避免留下悬空链接
  - `toolkit skills path [--format json]`：输出包根路径，便于委托上游安装器覆盖表外 agent
  - `--format json` 输出机器可读报告到 stdout，四个子命令统一携带 `schemaVersion: 1` 锚点；`install` / `remove` 另带 `dryRun` 字段区分预演与实跑
  - 新增配置 `skills.autoLink`（默认 `true`）：每次运行 CLI 时自动补链并修复指向错误的链接（CI 环境跳过、失败静默，可用 `.toolkitrc.json` 关闭）
  - 新增配置 `skills.autoLinkReplaceForeign`（默认 `true`）：自愈遇到同名实体目录 / 普通文件时先清理再重建为软链；设为 `false` 则一律不动，交由 `toolkit skills install --force` 显式处置
  - 升级提示与文档口径统一为一条命令：升级后开新会话即可加载最新技能
  - 文档补充「从上游安装器迁移到内置命令」的指引：旧流程在 `~/.agents/skills/` 残留的实体副本会被报为同名冲突，`toolkit skills install --force` 一键接管；并提示不要与上游安装器混用，否则升级时冲突复发

### ⚡ 优化改进

- 技能链接自愈的开销与稳定性，并修正 `toolkit skills status` 的处置指引

  - 自愈改为一次列目录取现场条目类型，不再逐条 `lstatSync`，稳态开销明显下降
  - `toolkit skills status` 末尾汇总按型给出指引：缺失 / 悬空 / 指向错误 / 副本漂移用 `install` 补齐，同名冲突用 `install --force` 覆盖
  - 收窄状态分类口径：同名实体目录只有登记为本包副本时才算「副本已漂移」（裸 `install` 即可刷新），未登记的属用户 / 上游产物，报「同名冲突」并需 `--force` 覆盖

### 🐛 问题修复

- 修复自愈「重建失败」时状态记录被静默写掉的问题：失败条目保留在 `~/.agents/.toolkit-skills.json`，下次运行仍会重试
- 诊断提示污染机器可读输出：链接自愈提示与升级提示改走 stderr，stdout 保持纯 JSON

  - `toolkit tasks --format json` 等机器可读输出不再被追加提示文本，可安全 `JSON.parse` 与管道消费
- `updateCheck` 的缓存文件带 BOM 时不再误判为损坏而重复联网（与配置文件、技能状态文件同口径剥离 BOM）

## 1.8.3

> 2026-09-07 发布

### 🐛 问题修复

- 范围字段多值口径落地——scope 多值以半角加号分隔（如 `web+server`），`--scope` 过滤改按任一段命中，`tasks stats` 按范围拆段统计
- `tasks check` 对范围含顿号/逗号/括号软告警并给修复指引
- `tasks import` 对范围列含顿号/逗号/括号提示按单值写入（不自动转换）
- `tasks normalize` 检出历史归档范围污染，顿号/逗号分隔可 `--fix` 自动归一为半角加号，括号注释仅提示人工确认

## 1.8.2

> 2026-09-06 发布

### 🐛 问题修复

- 「未提交任务文件无法恢复会话」的过度归因：恢复读磁盘 `.tasks/` 文件而非 git，同机同目录下未提交也能恢复；git 提交仅保障跨环境（换机/工作区清理）持久性。fxri-session-recap 失败模式表与 docs/guide 反模式句同步修正并补边界说明。

## 1.8.1

> 2026-09-06 发布

### ⚡ 优化改进

- fxri-plan-to-task 升级 1.1.1——状态机补阻塞解除归属：进入阻塞记录原因，解除阻塞须用户确认并转回进行中

### 📝 文档更新

- guide.md「conventions.md 规范沉淀地」补两种形态说明——条文式（无规则层项目存全文）/ 溯源索引式（有 AGENTS/全局规则项目指向单一事实源），skill 写入读取机制两种形态均支持
- skills/README 发布前核对清单补强——技能用途描述须同步 docs/guide 技能表与「技能列表」表；变更走本仓库质量门（三方一致 + tasks check + pnpm test）

## 1.8.0

> 2026-09-06 发布

### ⚡ 优化改进

- `fxri-plan-to-task`——completed 按四级时间源取证，归档后做任务级规范沉淀；「先查后写」强化为动手前置建档评估，补同主题判别表
- `fxri-session-recap`——会话收尾全量沉淀、四级时间源还原真实完成时间、新会话三层恢复覆盖全部任务、历史任务时间批量修正、规范沉淀进 `.tasks/conventions.md`
- `fxri-release-changelog`——触发词改为语义化意图描述，并补反例排除「提交版本 ≠ 发版」

### 📝 文档更新

- AI 全局规则模板收尾改自动提交——任务收尾的 git 提交自动执行（作者个人收紧，可参考可裁剪），推送与发版仍需用户明确
- 新增独立「操作手册」页（按场景列出该说什么/做什么，覆盖首次使用到发版升级全闭环）；ai-rules.md 全局规则收敛为薄壳——可变细节进 skills，升级 skills 后无需再手动同步规则全文

## 1.7.4

> 2026-09-05 发布

### 📝 文档更新

- 简化文档站部署指引——收敛为 GitHub Pages 单一自动构建方案，移除多平台部署表格与手动部署步骤

## 1.7.3

> 2026-09-05 发布

### 🐛 问题修复

- 清理 CHANGELOG 双前缀伪影——变更集条目以 `- ` 开头时 changesets 会写入 `- - 条目` 首行并缩进续行，`changelog version/format` 现自动还原为顶层条目，无需人工润色

### 📝 文档更新

- 品牌展示位统一中文名——文档站首页 hero 主视觉、README 与 CHANGELOG 的标题从 npm 包名 `@fxri/toolkit` 改为中文品牌「方弦工具集」，与站点标题、导航 logo、页脚一致；安装命令、代码示例等技术指称位置的包名保持不变

## 1.7.2

> 2026-09-05 发布

### 📝 文档更新

- 新增 Gitee 镜像渠道并推荐国内网络优先——README 顶部加 GitHub/Gitee 双入口（issues 反馈同双平台），FAQ 新增「国内网络优先走哪条渠道」（源码克隆、skills 走 Gitee 镜像本地源安装、CLI 走 npm 并给 npmmirror 提速、Gitee Issues 反馈），skills/README、新手指南与完整攻略补对应入口链接
- 文档站「在 GitHub 上编辑此页」与站点规范地址（sitemap/og:image）支持按部署平台注入 `SITE_URL`/`REPO_URL` 环境变量——默认 GitHub，Gitee Pages / 私有 GitLab Pages 构建时各注入自己的仓库与域名（值由平台 CI/CD 变量提供，不进仓库源码）

## 1.7.1

> 2026-09-05 发布

### ✨ 新增功能

- `.toolkitrc.json` 全局配置层：读取 `~/.toolkitrc.json` 存放个人偏好（关升级提示、个人脱敏规则、自定义语言表等），与项目配置按配置段合并——项目出现的段整体覆盖全局同名段，未配的段取全局；覆盖链为 CLI > 环境变量 > 项目 > 全局 > 默认值；全局文件非法或带 BOM 同样忽略不报错

### 📝 文档更新

- 推荐的 AI 全局规则模板升级——代码规范补验证纪律（改动后跑测试/类型检查，失败先修复再交付）；方案落盘并入执行顺序（先项目级 `pnpm exec toolkit` 后全局）与「先查后写」，保留质量门 normalize 指引、「三口径冲突以 check 为准」与不可用双分支处理；配套安装节与规则全文去重，逐段说明补齐对应条目
- 文档站首页改版为 VitePress home 布局——新增 hero 标语与行动按钮、六张 features 能力卡片，正文精简为痛点能力速览并入卡片，保留 30 秒上手与文档索引；快速开始改为 code-group 四包管理器标签（pnpm/npm/yarn/bun）并前移至首节，浏览器标签补首页专属标题，文档索引 API 参考文案修正为「作为库引入 Node 项目」
- FAQ 新增「内网或离线环境怎么装」指引——按网络受限程度分三档给出 CLI 与 skills 的安装路径（GitHub 不可达时改以已装 CLI 包目录为 skills 本地源，实测验证），新手指南安装节末尾补入口链接
- 文档站补齐站点成熟度要素——站点标题与内页标签统一为中文品牌「方弦工具集」，导航栏新增品牌 logo 与 favicon，配置社交分享卡片 og-image（1200×630 品牌图）；开启「最后更新于」（按 git 提交时间）与「在 GitHub 上编辑此页」，新增站点页脚与 sitemap；新增「更新日志」页面镜像根 CHANGELOG.md 全量历史并挂载导航与侧栏入口，提供 `pnpm sync:changelog-doc` 命令随发版自动同步；README 顶部增加品牌 logo；CI 文档站构建改为完整克隆保证 lastUpdated 日期准确

## 1.7.0

> 2026-09-05 发布

### ✨ 新增功能

- `toolkit init` 命令，一键初始化 .tasks 任务区
- `tasks stats` 任务周期统计视图
- 完成时间检测：晚于当前系统时间与恰为零点整（疑似只填日期被补零），check/normalize/archive 三道关口告警
- CLI help 底部新增文档链接，运行时新增版本升级检查提示
- fxri-session-recap 会话归档技能

### ⚡ 优化改进

- 补充多包管理器下 pnpm 置前的探测顺序，收尾边界口径与文档同步

### 🐛 问题修复

- 任务文件解析兼容 UTF-8 BOM（Windows PowerShell 写盘不再误报缺少 frontmatter）
- 修正版权主体与版权符号

### 📝 文档更新

- 新增 VitePress 文档站点与 docs 八篇文档体系，README 重构为入口页，全文档统一 pnpm 命令

### 🔗 依赖变更

- commander 降级至 Node 20 兼容版本

## 1.6.5

> 2026-09-04 发布

### 📝 文档更新

- 同步 skills 与最新工具能力——fxri-release-changelog 的 changelog-format.md 版本块示例与规则补「标题与日期行间保留空行」（对齐 1.6.4 空行修复后的真实输出）；fxri-plan-to-task 的 task-spec.md 自查清单补「active 根目录直放」与「游离于 active/ 之外」两项软告警（对齐 1.5.3/1.6.3 的 check 能力）；两 SKILL.md metadata.version 递增至 1.0.1

## 1.6.4

> 2026-09-04 发布

### 🔧 功能调整

- CLI `--help` 描述文案与 README 首行对齐——由「开发工程化工具集：任务管理 + 多语言 CHANGELOG 发布」改为「专为多人 + AI 跨项目协作打造：任务管理 + 多语言 CHANGELOG」（纯文案，无逻辑变化）

### 🐛 问题修复

- changelog format 补发布日期时把日期行紧贴版本标题（缺空行）——现在版本标题与日期行间始终保留空行，并对历史已存在的缺空行数据自动自愈

## 1.6.3

> 2026-09-04 发布

### ✨ 新增功能

- tasks check 检出游离于 active/ 之外的任务文件并软告警——对带 {YYYYMMDD}- 日期前缀且位于 .tasks 根目录或漏建 active 层的 {YYYYMM}/ 子目录下的 .md 给出提示（此类文件不被 tasks/check/archive 读取），避免建档错位后无任何反馈

## 1.6.2

> 2026-09-04 发布

### 📝 文档更新

- 补充隐私脱敏禁用行为说明——README 自定义规则说明明确被禁用规则不参与匹配、敏感信息原样保留；效果示例增加手机号默认脱敏与禁用保留的对照行，并注明禁用仅影响该类匹配

## 1.6.1

> 2026-09-04 发布

### 🐛 问题修复

- tasks archive 对 CRLF 源文件做换行还原时二次转换产生双重 CR（`\r\r\n`），读取 active 任务统一归一为 LF、解析归档块剥离孤立 CR；文档修订：根 README 特性列表补零依赖 AI 技能包条目；skills/README.md 补 npm 包自带技能目录路径（node_modules/@fxri/toolkit/skills/）；fxri-plan-to-task 可选加速节补 `toolkit tasks normalize`

## 1.6.0

> 2026-09-04 发布

### ✨ 新增功能

- 新增零依赖 AI 技能包 skills/（fxri-plan-to-task、fxri-release-changelog）

  - 按 Agent Skills 开放标准沉淀方案落盘与发版 CHANGELOG 两套工作流，纯 Markdown 规范，不绑定语言与工具
  - README 与 SPEC.md 增加技能包交叉引用；skills/README.md 新增 `npx skills add fxri-net/toolkit` 安装方式
  - npm 包 `files` 加入 `skills`，安装 @fxri/toolkit 即随包获得技能目录

## 1.5.6

> 2026-09-03 发布

### ✨ 新增功能

- JSON 导出携带 `schemaVersion`，导入端读取更高版本时告警（仍按当前字段尽力解析）
- 测试补强：CSV/XLSX/JSON 往返、开关解析、时间过滤、底层模块（原子写/扫描/路径）直接用例，单测 71 例全绿
- vitest 覆盖率门槛（thresholds）接入 CI（新增 coverage job）
- CI 增加 Windows 回归 job 与 CLI `--help` 冒烟
- README 新增公共 API 表与「任务状态单一事实源」说明

### 🐛 问题修复

- archive 合并写回按原文件换行风格还原（LF/CRLF），避免 Windows 仓库追加新块产生混合换行
- 导出（CSV/JSON/XLSX）改原子写，中断不再残留半截文件
- 展示路径统一走公共 helper（`displayRel`），跨命令输出一致
- check 已归档索引增加 mtime 感知缓存，重复校验不重复读盘
- `normalize --fix` 错月迁移后清理遗留空月份目录
- 标题提取 / 状态枚举 / 日期解析收口到公共实现（list/query/validate/import/changelog 共用），消除多份近似代码
- tsconfig 开启 `noUncheckedIndexedAccess`，数组与索引访问显式兜底

## 1.5.5

> 2026-09-03 发布

### 🐛 问题修复

- archive/check/normalize 子命令统一「操作失败」兜底，不再抛原始 Node 堆栈
- `printTasks`（库 API）复用 board 渲染，分组顺序/日期口径/文案与 CLI 完全一致
- import 获取共享写锁（.archive.lock），防止并发导入互相覆盖
- 归档元数据段解析抽公共 `parseMetaSegments`（query 展示与补全复用）
- tsconfig 开启 `strict`（存量零错误基线）
- check 的待办词标记扫描跳过标题行，避免标题含「待办」等词误报
- import 输出路径统一为相对任务目录的 `/` 分隔
- 缺失 `depends_on` 指向已归档任务时，提示精确归档位置
- archive 汇总计数口径：按任务数统计（此前按日期文件数误报）

## 1.5.4

> 2026-09-03 发布

### 🐛 问题修复

- `tasks normalize` 增加 `--check` 显式只读别名，并与 `--fix` 互斥报错
- `--status` 非法值改为告警并忽略，不再静默
- 任务总览对 `STATUS_ORDER` 之外的未知状态以兜底分组展示，并在汇总计入「其他」（不再“数得到看不到”）
- `depends_on` 解析抽公共 `parseDepends`（validate/query 复用），消除双实现漂移
- 导出目标目录不存在时自动创建（CSV / XLSX / JSON）
- `normalize --fix` 会把放错月份目录的归档文件移动到正确月份目录
- archive 多日期归档逐日失败汇总（失败日不删除 active，可安全重试）

## 1.5.3

> 2026-09-03 发布

### 🐛 问题修复

- 补元数据整行重写改错状态：`normalize --fix` 现在保留原行已有的 负责人/状态/范围 段，仅补缺失项（防 `已放弃` 被误改成 `已完成`）
- `normalize --fix` 计数与行为对齐：降序重排、冗余分隔符清理计入修复数，并输出按文件的动作明细
- `printTasks` 日期列改为 created 优先（与 board/导出口径一致）
- `check` 对 active 根目录直放任务文件给出 {YYYYMM} 月份子目录软告警
- `--owner/--scope` 支持逗号分隔多值过滤
- changelog 域补单测（标题转换/去 hash/去重/补日期/脱敏/collect 排除），collect 排除 coverage；README 补充 changelog 中文润色示例

## 1.5.2

> 2026-09-03 发布

### 🐛 问题修复

- `.toolkitrc.json` 改为从当前目录向上查找最近一份（支持 monorepo 子目录运行）；脱敏作用范围与配置查找写入 README
- `printTasks` 分组顺序统一为 STATUS_ORDER；`check.pendingMarkers=false` 可关闭词标记扫描（复选框开关保留）
- `normalize` 检出放错月份目录的归档文件（如 archive/202608/20260903.md）
- archive / import / 归一化写文件原子化（临时文件 + rename），降低半截文件风险
- `tasks --strict`：任务目录不存在时报错退出（默认仍容错为空结果）
- 工程化：vitest v8 coverage（`test:coverage`）、eslint `--cache`、CI 增加自身 `.tasks` 体检、README 增加 CI badge

## 1.5.1

> 2026-09-03 发布

### 🐛 问题修复

- archive 合并覆盖归档文件自定义 header（改为保留既有头部，仅新文件用默认文案）
- 陈旧归档锁阻塞：锁文件超过 10 分钟视为进程残留自动清理接管，正常并发仍跳过
- `--target` 非法值校验报错退出（对齐 --view/--format 校验）
- 漂移块迁移到已含同名块的目标归档文件时给出重复告警
- `created`/`completed` 增加真实日期校验（月份/日期越界软告警，如 2026-02-31）

## 1.5.0

> 2026-09-03 发布

### ✨ 新增功能

- 任务校验增强：`depends_on` 引用自动归一（带 `.md` 后缀也能命中与成环检测）；新增软告警——缺 owner/created、created 与文件名日期不一致、文件命名不规范、`completed` 仅日期未补全；未勾选 `- [ ]` 默认纳入未闭合待办扫描（`check.includeCheckbox` 可关）
- 归档归一化增强：`normalize` 检出疑似任务块（元数据缺「完成时间」被并块）；`--fix` 自动把完成时间漂移块迁移到对应日期归档文件并清理冗余分隔符
- `completed` 落盘统一补 `00:00` 定宽；导入文件名冲突序号改为 `-1` 起，标题截断时告警
- 脱敏规则配置即时生效（移除模块级缓存）；自定义导入列映射英文键大小写不敏感
- 空态提示区分「视图为空 / 过滤无匹配」，默认视图带过滤空结果时给出 `--view` 引导提示
- 工程化：接入 vitest（20 用例）、eslint/typecheck 脚本与 GitHub Actions CI，补充 changesets 自举发版说明

## 1.4.2

> 2026-09-03 发布

### 🐛 问题修复

- 隐私脱敏对密钥新格式覆盖不全：补充 GitHub 细粒度 `github_pat_`、OpenAI 项目 `sk-proj-`、Slack app 级 `xapp-` 规则（均带长度门槛防误伤）；JWT 放宽为仅头段要求 `eyJ` 前缀，载荷/签名允许任意 base64url，避免真实载荷起始非 `eyJ` 时漏掩。

## 1.4.1

> 2026-09-03 发布

### 📝 文档更新

- README 补齐任务导出结构（终端 / CSV / XLSX / JSON 列定义与字段全集、排序与日期口径）、任务导入列别名内置表与 `.toolkitrc.json` 自定义示例、库 API 增补，供用户与 AI 查阅。

## 1.4.0

> 2026-09-03 发布

### ✨ 新增功能

- tasks 多视图查询与导入导出：`--view active/archived/all` 查看待完成/已归档/合并（状态分组 + 汇总），支持 `--owner/--scope/--status/--date/--since/--until` 过滤；`--export` 导出 CSV / XLSX（三 sheet）/ JSON，`--import` 从 CSV / XLSX / JSON 回读生成任务（内置列别名 + `.toolkitrc.json` 的 `tasks.importColumns` 自定义，目标 active/archive、可 dry-run、冲突自动加序号）。默认 `toolkit tasks` 行为不变。

## 1.3.3

> 2026-09-03 发布

### 🐛 问题修复

- `tasks` 归档块解析缺陷：`normalize` 将归档正文 `## ` 小节误判为任务块（`--fix` 会打散正文）、`archive` 合并时块体在正文 `---` 处被截断丢正文。统一为共享解析（标题后紧跟含「完成时间」元数据行才算任务块），并保留原文件行尾。

## 1.3.2

> 2026-09-03 发布

### 🐛 问题修复

- `changelog format`（及 `version` 自带格式化）未去掉 changesets changelog-git 写入的 commit hash 前缀，导致中文 CHANGELOG 条目带 `800a1cf: ` 这类前缀。

## 1.3.1

> 2026-09-03 发布

### 🐛 问题修复

- `tasks normalize --fix` 缺少排他锁，与归档并发时可能互相覆盖归档文件；收敛 README/SPEC/package.json 定位文案，融入「多人 + AI + 跨项目」。

## 1.3.0

> 2026-09-03 发布

### ✨ 新增功能

- changelog 全语言化：.toolkitrc.json 的 changelog.languages 支持自定义语言与覆盖内置 zh/en

### 📝 文档更新

- SPEC/README 语言描述改为「全语言支持」

### 🔗 依赖变更

- commander 14 → 15，changelog 自有选项改为置于子命令之前

## 1.2.0

> 2026-09-03 发布

### ✨ 新增功能

- 任务校验与归档归一化能力：

  - 新增 `tasks check` 校验 active（frontmatter 合法性、跨文件重名、depends_on 依赖闭环、未闭合待办）
  - 新增 `tasks normalize --check/--fix` 检查与修复归档块（元数据四字段、日期漂移、降序）
  - `tasks archive` 新增 `--dry-run` 预演与排他锁防并发覆盖
  - 软告警双向三档开关（`--warn/--no-warn`、`FX_CHECK_WARN`、`.toolkitrc.json`），默认开启
  - 隐私脱敏开关升级为双向（`--redact/--no-redact`、`FX_REDACT=0/1`）
  - changelog 协同软告警：归档时无变更集提示、发版时未归档提示
  - 统一配置读取（.toolkitrc.json）与开关解析，供各能力域复用

## 1.1.3

> 2026-09-03 发布

### 🐛 问题修复

- README 与 .tasks/SPEC 文档补充「归档与提交约束」：任务完成后先归档再提交，保证任务记录与代码变更同批入库。

## 1.1.2

> 2026-09-03 发布

### 🐛 问题修复

- package.json 补充 repository 字段，npm 包详情页展示 GitHub 仓库地址。

## 1.1.1

> 2026-09-03 发布

### 🐛 问题修复

- CLI 改用 Commander 实现，新增 --help/--version 与 tasks/changelog 子命令帮助，changelog 透传子命令支持未知选项；commander@^14 作为运行时依赖。

## 1.1.0

> 2026-09-03 发布

### ✨ 新增功能

- 隐私脱敏能力：落盘记录自由文本时默认对邮箱、手机号、身份证、IPv4、密钥、JWT、内网 URL 做掩码，支持 --no-redact / FX_REDACT / .toolkitrc.json 三档开关与自定义规则；归档任务改为按完成时间降序并规范化 completed；修复 CHANGELOG 日期补全重复插入。

## 1.0.2

> 2026-09-03 发布

### 🐛 问题修复

- README 新增「方案落盘（任务区）」章节，明确 npx→ 全局 → 兜底输出的调用优先级，以及 toolkit tasks 校验/归档与 changelog 变更集/发版的使用流程。

## 1.0.1

> 2026-09-02 发布

### ✨ 新增功能

- exports 条件导出，CJS 消费方可正常 require

### 🐛 问题修复

- CHANGELOG 格式化在 CRLF 文件下失效及正文中段重复条目无法合并的问题
- 发布日期后缀文案随语言切换，英文 CHANGELOG 不再混入中文「发布」
- changesets 调用改走进程内 node 与数组参数，规避跨平台 shell 差异
- changelog 域不带 --lang 时首命令被误删的问题
- 移除公开包元数据中的私有仓库地址

## 1.0.0

> 2026-09-02 发布

### ✨ 新增功能

- 任务管理域（tasks）：扫描、总览、归档 Markdown 任务文件
- 多语言 CHANGELOG 域（changelog）：封装 changesets，支持中英文标题格式化

### 🐛 问题修复

- 完善 npm 发布配置并为英文变更日志补充分类图标
