---
outline: [2, 2]
search: false
---

# 更新日志

> 完整变更历史以根 `CHANGELOG.md` 为准，本页由 `toolkit release mirror` 自动同步，请勿手改。

历史版本：[1.x](./changelog/1.x)

## 2.0.18

> 2026-12-07 发布

本次发布：发版说明、任务计划、汇报、技能分发与规则接入统一为更可控的流程。

### 🚨 升级必读

- `convention status --format json` 的 `carrierVersion` 由数字改为两位字符串（如 `"3.0"`）；消费该字段的脚本需改为按字符串处理，读取旧整数标记不受影响
- `task report --shown` 现在必填 `--pasted`；旧用法需改为传入与打印正文一致的完整正文，否则直接失败
- `release bump` 的文档镜像内容同步失败改为非零退出；依赖旧告警行为的脚本需改为按失败处理

### ✨ 本次亮点

- 发版说明：发布说明驱动版本块，`release check` 按绝对风格校验，镜像同步失败不再只告警
- 执行责任：发版与任务流程按 AI 执行 / 用户确认重新分工，「人工」只指用户独有动作
- 任务计划：计划标识稳定并支持同日多计划，计划表与结束汇总各只打印一次
- 汇报收尾：简报与汇总单次打印，正文与提示分离，正文只贴一次、确认后不重复
- 技能分发：agent 目录改由注册表提供，支持自动发现与四层目标，新增技能版本会话预检
- 初始化与体检：`task init` 只列实际写入的忽略组，`status --check` 增加规格面取证与入口壳体检
- 规则接入：提交规则由 `rule sync` 生成，规则文件与入口壳统一为两段式版本标记

## 2.0.17

> 2026-12-04 发布

本次发布：把授权、计划展示与任务验收收敛为一套结构化协议，同步补齐概念体系、技能护栏与多版本验证。

### 🚨 升级必读

- 任务档字段 `开工凭据` / `执行意图` 迁移为 `用户原话` / `意图判定`；历史任务档一次性迁移，旧字段与旧参数不再接受
- `task init` / `task check` / `task list` / `task stats` 去掉 `--workspace`，改为按上下文自动判定；原命令直接删除该参数
- 配置键 `docs.nav.maxPageLines` 迁移为 `docs.nav.maxPageChars`（默认 12000），旧键读取即报迁移错误
- `skill lint` 去掉行数口径，`--max-lines` / `--warn-lines` 迁移为 `--budget`（告警线按 2/3 推导），旧参数传入即报迁移错误

### ✨ 本次亮点

- 授权闸门：开工、豁免、写入与发布共用闭集字段和上下文判据，授权原句只作审计；硬门不可豁免，长期偏离转配置
- 任务流程：计划表固定列序并登记哈希，支持重印与续租；开工前先复述需求，转进行中前校验任务档写实
- 任务级验收：新增 `task verify` / `task commit`，按改动面映射测试并采集改动行覆盖率，文档改动补跑站点构建
- 汇报与收尾：提交后自动输出进度或完成总结，JSON 输出提供可直接贴回的汇报文本；收尾顺序统一为验收、归档、沉淀、提交
- 概念体系：新增意图判定、分发优先、分层门禁、单一真源·穷尽分类等概念，清单页就地展开采纳步骤，支持按原话路由与配套工具
- 技能分发：仓库内自举，随包技能禁止写本仓实现标记，描述改为「场景命中即默认加载」并配触发语料评测
- 工具与验证：新增 `clean` 清理命令与运行时产物命名契约；`smoke:versions` 复用已装版本跑轻、全两档，全量门禁改为 CI 兜底

## 2.0.16

> 2026-11-30 发布

本次发布：分开任务档的回顾依据与准入证据，补齐概念与文档写作口径，并让生成物同步可自检。

### 🚨 升级必读

- 任务档字段 `> 授权：` / `> 执行授权：` 迁移为 `> 需求来源：` / `> 开工凭据：`，语义不再混用
- `task update --exec-auth` 迁移为 `--start-proof`，旧参数不再接受；已完成任务缺有效开工凭据仍拒绝归档
- `docs dist check` 并入 `docs check`，改用后者执行；前者不再可用，产物缺失时该一项按原样跳过

### ✨ 本次亮点

- 概念与写作：新增收件人优先、准入优先、自举、分发优先、按面定序、派生点同步等概念，写作规范补「收件人与委托语」
- 任务档迁移：`task normalize --fix` 与 `toolkit upgrade` 的 `project:task-field-legacy` 可一次性迁移 active 与 archive
- 归档操作：新增 `task archive merge` / `materialize` / `check`，合并记录由工具渲染、块序与落位可校验
- 顺序治理：新增排序台账 `scripts/order-policy.mjs` 驱动 `check-order`，`--fix` 自动修正确定性顺序且幂等
- 派生同步：新增 `pnpm check:derived`，按改动面列出未同步的生成物与人工确认项，`--fix` 直接补齐
- 验证时序：全量门禁每任务一次、位置固定在归档之后，归档前只做秒级派生自检与任务档体检
- 文档站：首页新增「按委托语找入口」，快速开始改为三句委托语，人工命令降为兜底通道

## 2.0.15

> 2026-11-30 发布

本次发布：新增工作区域，让多项目容器与根路由壳可由工具生成和校验。

### ✨ 本次亮点

- 工作区：新增只读 `toolkit workspace` 与 `workspace init`，生成根路由壳；`--check` 检测漂移，`--adopt` 创建容器描述
- 目录判定：容器标记优先于 git 工作树，根自身 `.git` 不计为项目；不可读目录列出并告警，不静默跳过
- 开工凭据：`--exec-auth` 写入或替换执行授权，已完成任务缺有效标记时拒绝转态
- 导航排版：新增 `docs nav format` 与 `docs.nav.itemFormat`，未显式配置时跟随项目 Prettier 风格
- 历史整理：扩展为四档力度，补三问判据与执行前确认单，禁止跨任务、非相邻提交合并
- 概念补强：新增结构性隔离与显式容器声明，安全删除与方案先行补齐不可恢复边界
- 缺陷修复：执行授权拒绝空内层与占位符，`skill status --scope project` 不再误报核心技能缺失，配置写入不再生成同级 `.bak`

## 2.0.14

> 2026-11-30 发布

本次发布：新增能力复读与数据导入导出，文档站主题升到 2.5 并解决首帧样式跳变。

### ✨ 本次亮点

- 能力复读：新增 `toolkit capability`，分组列出规则模块、技能、概念与命令组，支持 `--brief` 与 JSON 输出
- 数据流转：任务与使用数据的导入导出支持位置参数、标准输入 `-`、格式覆盖与无参向导，导入写盘前确认、同名可跳过
- 首帧稳定：表格列数与外壳在构建期定终态，宽度偏好经 head 内联脚本在首帧前应用，刷新不再跳样式
- 响应式表格：桌面为数据表外壳，移动端转记录卡，超列横滑兜底，多段内联代码不再被拆碎
- 技能规范：明确技能可独立安装、跨技能引用须带兜底、通用技能实现中立；`fxri-plan-task` 增加指令分解与授权台账
- 路径同一性：路径比较统一取磁盘真实形态，Windows 短名与 macOS 软链不再导致漏检与误报
- 校验与提醒：发版前给出 CI 预检提醒，`--format` 与扩展名或参数冲突时告警并写明生效项

## 2.0.13

> 2026-11-29 发布

本次发布：概念体系与文档站主题同时换代，多仓选仓与协作纪律收敛为单一口径。

### ✨ 本次亮点

- 概念体系：契约 1.2 支持触发词与名称别名匹配，目录精简为 30 条，概念本体不写实现词汇，新增降级不静默
- 文档站：响应式主题支持流式字号、卡片 1/2/4 列、宽窄开关与默认宽度、可选 heroAside，表格分桌面外壳与移动记录卡
- 多仓与工作区：项目根解析收敛为唯一实现，按唯一信号自动选仓，`--workspace` 递归发现且与 `--project` 互斥
- 协作纪律：授权模型改为默认拒绝加闸门确认，重复规划指令不累积授权；`AGENTS.md` 改薄壳，通用规则随包分发
- 历史整理：默认只整理未推送历史，轻量配对为默认，整理前后校验树哈希与版本差异白名单
- 统一口径：改动面口径贯穿质量门禁、构建触发、覆盖率与测试分层，规则清单与缓存统一 `schemaVersion: "1.0"`
- 缺陷修复：JSON 信封版本写法、目录页链接尾斜杠与自锚点、768px 顶栏「更多」菜单横向溢出

## 2.0.12

> 2026-11-27 发布

本次发布：统一中文提示与术语口径，概念目录与文档站路由各归其位。

### ✨ 本次亮点

- 提示口径：CLI 中文提示统一用中文显示名，层名、安装面与档位不再裸用英文取值，报错按「中文（原值）」列出可选值
- 术语统一：「家目录」改为「用户主目录」，术语表补「用户主目录」与「档位」，随包技能同步
- 文案护栏：`pnpm verify` 增加 CLI 文案检查，裸枚举原值直接失败；README 能力矩阵覆盖全部命令域的机检
- 概念分层：目录只保留可迁移的工程概念，本仓命令、技能与模板迁入 `concepts/reference.json`，契约升到 1.1
- 文档站路由：概念页与一图看懂分离（`/concepts` 改 `/overview`），Agent 接入页改 `/usage/agent-integration`，避免与 `AGENTS.md` 同名被当作目录规则
- 入门路径：首次使用统一为装 CLI、`toolkit setup`、进项目说需求；任务区初始化统一为技能自动初始化、手工兜底 `toolkit task init`

## 2.0.11

> 2026-11-27 发布

本次发布：契约版本改两位口径，`toolkit upgrade` 能迁移并回滚本机数据。

### 🚨 升级必读

- 对外 JSON 与数据文件的 `schemaVersion` / `formatVersion` 由整数迁移为 `MAJOR.MINOR` 两位字符串（如 `1.0`）；读取端仍兼容历史整数，写出端统一两位
- 非交互执行 `toolkit upgrade` 须补 `--all --yes`，只给 `--yes` 会报错；原脚本迁移为 `upgrade --all --yes`
- `toolkit status` 的区块机器 id 由 `migrate` 迁移为 `upgrade`，按 id 过滤 JSON 的脚本需同步
- 非交互执行 `toolkit usage data purge` 的实际清理须加 `--yes`，否则报错退出 2

### ✨ 本次亮点

- 本机数据迁移：`toolkit upgrade` 检测并重写技能状态、使用事件与索引、上报队列、上传账本、回收站清单的版本，写前建备份会话，可 `--restore` 回滚
- 选择性迁移：`--skip-events` 跳过事件文件重写，`--all` 显式全选，`--all` 与 `--only` / `--skip` 互斥
- 迁移安全：遇到无法解析或版本缺失的文件整项判人工，不做部分重写；清理含数据迁移的备份时额外提示回滚点消失
- 任务告警处置：`fxri-plan-task` 与 `fxri-plan-recap` 接入 Tier 1 告警逐条确认后修复，映射统一在 `warning-actions.md`
- 概念：新增极简入口 `minimal-entry`，规范索引补 C-62 指针
- 契约治理：各契约独立声明版本常量、独立递增，不再共享同一版本号；运行时临时目录统一 `fxts-tk-` 前缀并补清理兜底

## 2.0.10

> 2026-11-27 发布

本次发布：技能族由 code 收敛为 base，授权判据与任务区治理同时成型。

### 🚨 升级必读

- 技能族 `code` 收敛为 `base`：`fxri-code-encoding` 迁移为 `fxri-base-encoding`，`fxri-code-safety` 迁移为 `fxri-base-safety`，旧名可迁移
- 更换技能名后需重跑 `toolkit skill install` 清理旧名产物；状态与配置中的旧名可用 `toolkit upgrade` 迁移

### ✨ 本次亮点

- 授权判据：开工从关键词闭集改为「执行指向明确、范围唯一、方案已定稿」，补三类不构成授权、反问只问一次与只读诉求优先
- 安全与回收站：新增 `fxri-base-safety` 核心技能与 `toolkit trash list|restore|prune|stats`，用户可见的删除默认进回收站，`--no-trash` 才永久删除
- 概念体系：新增概念目录与 `toolkit concept` 查询命令，配套 `fxri-base-adoption` 采纳引导
- 任务区治理：`task check --staged` 拦截 active 入库，忽略片段按 gitignore 语义判定，项目根判定收敛为 git 根、项目配置与项目产物
- 升级与清理：新增 `--prune-backups` / `--prune-legacy` 清理迁移备份与旧段，`--clean-backups` / `--drop-legacy` 随之改名
- 版本口径：默认 patch，minor 与 major 须举证既有用法失效，技能内容版本同步同一口径
- 安全加固：拒绝含路径分隔符的技能名、校验远程 git ref、升级凭据只发可信源且不跟随重定向

## 2.0.9

> 2026-11-25 发布

本次发布：交互选择记住上次结果，一次性操作与默认组合不再互相污染。

### ✨ 本次亮点

- 接入记忆：`toolkit setup` 记住上次确认的勾选并作为下次初始值，`--dry-run`、ESC 取消与 `--yes` 既不读也不写
- 规则组合记忆：`rule compose` 带 `--out` / `--copy` 时也记住本次组合，一次性取片段用 `--no-cache` 显式跳过
- 组合预设：交互默认高亮上次选中的预设，`rule list` 的 JSON 增加 `selectionPreset`
- 缺陷修复：`task add` 交互的影响范围默认值改为项目内最近任务（含归档），读不到才回落 `cli`

## 2.0.8

> 2026-11-25 发布

本次发布：发版技能补版本口径示例——只增不改记 patch，改动既有判定口径或用法才评估 minor。

### ✨ 本次亮点

- 版本口径：发版技能补示例——只增不改记 patch，改动既有判定口径或用法才评估 minor

## 2.0.7

> 2026-11-25 发布

本次发布：发版写入时自动归一历史块，镜像页不再出现中间态。

### ✨ 本次亮点

- 发版写入：`release bump` 在同步镜像前归一新写入的历史块，多行条目的重排不再把中间态写进归档页，`--history` 保留为兼容参数
- 全局规则：「不自行安装」拆为「不自行安装」与「安装需求进方案」两条，验证所需的安装与临时环境须在方案里一次列清
- 交互修复：多选列表不再把「退出 / 返回」放进选项，改由提示标注 ESC 语义，按 `a` 全选不会再勾上出口

## 2.0.6

> 2026-11-24 发布

本次发布：接入向导改为选择后仍要确认，交互基座的取消与退出语义统一。

### ✨ 本次亮点

- 接入向导：勾选「安装 AI 技能」「配置全局规则」后进入各自选择，上次结果只作默认勾选，确认后才执行，`--yes` 才按默认值直接执行
- 交互基座：多选提示与取消文案统一，确认问句按动作区分，子流程菜单统一「…」后缀并写明结束后行为
- 退出语义：`scope`、`rule compose`、`upgrade`、`usage setup init`、`task add`、`skill install` 等首步补齐退出项与 ESC 取消，ESC 按 `0` 结束，`130` 只留给 Ctrl+C

## 2.0.5

> 2026-11-24 发布

本次发布：本机接入收敛为 `toolkit setup` 一个入口，v1 顶层命令与 wizard 别名退出。

### 🚨 升级必读

- `scope wizard` / `usage setup wizard` / `skill plan` 三个入口移除且不留别名；迁移为裸 `toolkit scope`、裸 `toolkit usage setup`、`toolkit skill install --dry-run`
- v1 顶层 `init` 迁移为 `toolkit task init`，`--dir` / `--no-hooks` 随能力迁入 task 域；本机接入改用 `toolkit setup`
- `scope policy` / `scope skills` / `scope list` 三组子命令移除；名单与策略迁移为 `scope allow` / `deny`，覆盖由 `scope remove` / `default` / `reset` 承担，档案走 `scope profile`
- `rule list --format json` 的 `presets` 由模块 id 数组迁移为含 `label` / `summary` / `modules` 的对象
- 全局规则模块由 7 个合并为 6 个，`personal` 与 `env` 合并为「推荐做法」（`practices`）；预设重排为极简、推荐、全量，`complete` 预设删除

### ✨ 本次亮点

- 接入向导：`toolkit setup` 统一负责安装 AI 技能、配置全局规则与设置生效范围，四项勾选附「做什么、写到哪里」，已就绪项默认不勾
- 试运行：`task init`、`privacy scan --fix`、`usage setup init` 补 `--dry-run`，输出与真实执行同构的动作清单且不写盘
- 提交规则同步：`toolkit rule sync` 把提交信息规则同步到项目内 `.trae/rules/git-commit-message.md`，带生成版本与摘要，被手改时停在查看不覆盖
- 报告口径：`skill install` 与 `task init` 统一三段式报告——作用层、逐项动作、完成跳过失败汇总并给重试命令
- 文档站：新增「一图看懂」「适用场景」「内部推广」三页，首页按场景进入，导航按实用性重排
- 规则预设：显示名、模块清单与适用面统一由 `ruleset.json` 派生，模块改语义自述，单独复制即可读通
- 交互与退出码：非 TTY 强制交互统一 `--interactive`，`--yes` 与设置生效范围、开启统计互斥

## 2.0.4

> 2026-11-23 发布

本次发布：技能选择与列表统一按面分组、单行展示，超长答案折叠。

### ✨ 本次亮点

- 卸载选择：`skill uninstall` 多选按面分组并展示技能简介，答案行显示「面｜名称」
- 列表口径：`skill list` 文本行统一为「名称 · 简介 · 版本 · 形态」，目标目录数只留在 JSON 的 `targets`
- 交互基座：目标选择、项目列表与迁移项统一单行展示，长路径按中段省略，多选答案超过 6 项折叠为「前 5 个 等 N 项」

## 2.0.3

> 2026-11-23 发布

本次发布：作用域支持分发形态与隐私路径归一，已装技能可一键对齐与逐目录查看。

### ✨ 本次亮点

- 分发形态：作用域策略新增 `delivery`（`full` / `gated` / `off`），同一规则同时给出生效结论与内容形态，可表达同一技能在 A 目录入口壳、在 B 目录全文
- 隐私归一：新增 `privacy.localPaths` 档位，开启后任务写入把本机绝对路径归一为占位形态；`toolkit privacy scan [--fix]` 按档位扫描，任务与规范载体阻断、文档与技能只提示
- 产物对齐：作用域写命令执行后按矩阵自动收敛技能产物，写前预览、写后逐技能报告；新增 `toolkit skill reconcile` 一键对齐
- 现状可视：新增 `skill list` 与 `skill status --matrix`，逐技能列出形态、当前目录形态与命中规则依据，支持 JSON
- 选择体验：技能列表与选择列表共用简介、宽度截断与分组口径，中文按 2 列计算
- 缺陷修复：`delivery: off` 时 guard 不再输出正文，改为按未激活结束；`scope list` 不再把通配符条目误报为路径不存在
- 覆盖范围：白名单条目默认不覆盖子目录，新增 `--tree` 显式覆盖

## 2.0.2

> 2026-11-23 发布

本次发布：统一交互措辞，列表只展示会变化的信息。

### ✨ 本次亮点

- 措辞统一：Hook 状态行改为「本机未检测到该 agent」，卸载多选提示改用「空格切换」，禁用提示统一为「必装，不可取消」
- 列表信息：层选择不再展示不会写入的配置路径，安装目标去掉与禁用原因重复的括号后缀，改按主目标、agent、自定义分组

## 2.0.1

> 2026-11-23 发布

本次发布：搁置节随状态流转自动清理，技能选择按来源分组。

### ✨ 本次亮点

- 状态流转：`task update` 从「搁置」转出时自动删除 `## 搁置` 节（转「已放弃」保留作终结理由），归档对残留软告警
- 技能选择：`skill install` 多选按来源分组并插入分隔标题，组内按名称升序，选择语义不变
- 检索：npm 关键词补充 AI 协作与工具链相关词

## 2.0.0

> 2026-11-23 发布

本次发布：命令域单数化、技能命名收敛为三段式，报告输出统一为八键信封；旧名别名保留到 2.1.0，迁移统一用 `toolkit upgrade`。

### 🚨 升级必读

- 顶层命令单数化：`tasks` / `skills` / `rules` / `conventions` 迁移为 `task` / `skill` / `rule` / `convention`，旧名保留别名并提示弃用，2.1.0 后移除
- 发版域 `changelog` 迁移为 `release`，子命令为 `status` / `bump` / `changelog` / `mirror` / `publish` / `audit` / `changeset`
- 技能名收敛为 `fxri-<族>-<主题>`：`plan-to-task` → `plan-task`、`session-recap` → `plan-recap`、`skill-authoring` → `writing-skill`、`docs-writing` → `writing-docs`、`text-encoding` → `code-encoding`；旧名写入 `metadata.previousNames`，选择集与安装自动跟随，已装技能用 `toolkit upgrade` 迁移旧名
- 配置段名单数化：`skillsInstall` / `skillsDelivery` / `projectSkills` / `tasks` 迁移为 `skillInstall` / `skillDelivery` / `projectSkill` / `task`，旧段名读时兼容并提示，`init` 就地重写项目层与本地层
- 报告类 `--format json` 改为八键信封 `{ schemaVersion, command, code, message, data, extend, debug, issues }`，退出码移入 `extend.exitCode`；`usage data export`、`task export <path>` 与 `release changeset` 保持原格式
- 一键迁移：`toolkit upgrade` 覆盖配置段名、旧闸门键、`package.json` 旧钩子与旧命令、技能旧名与历史 `.bak`，支持 `--check` / `--dry-run` / `--diff` / `--restore`；对照表见 `docs/upgrade-v2.md`

### ✨ 本次亮点

- 配置写入：`config list` / `get` / `set` / `unset` 成为唯一写入口，键清单单源维护，非法键给出最接近候选，未写键显示默认值
- 状态聚合：`toolkit status` 一条命令汇总任务区、技能现场、配置层、文档站与弃用项，支持 `--check` 与 JSON
- 发版镜像：`release mirror` 按主版本分页，旧主版本归档到 `<major>.x.md`，`--check` 逐页比对缺页与内容差异
- 任务建档：`task add` / `task update` 按模板建档改字段，非交互写入须 `--yes`；`fxri-plan-task` 增加执行态冲突体检
- 命名与门禁：`skills/namespaces.json` 族表配合 `skill lint` 校验族归属、主题与元数据，`rule check` 校验更新锚点同源
- 一致性与自包含：生成块（候选目录、环境变量清单、升级对照表）接入 `pnpm verify`，技能与工具离线可用
- 交互与退出码：根级 `--cwd` 统一工作目录入口，缺参、断管、非 TTY 与信号终止的退出码按文档契约收敛
