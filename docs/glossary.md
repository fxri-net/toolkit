---
title: 术语表（glossary）
---

# 术语表（glossary）

术语的唯一真源：任务区、规则、技能与变更集共用。本页按约束强度分三节——CLI 参数与机器键（命令选项、配置键、输出字段与枚举取值）、对象名（跨面共用的领域对象）、判断边界（易混词与同义取舍）。条目不再随每次改名扩张：只有跨面出现的新说法才登记，叙述中的同义说法不入表。

## 对象名

| 术语 | 含义 | 出现位置 |
| --- | --- | --- |
| 任务档 | 任务区（默认 `.toolkit/task/`）`active/` 下的任务文件；归档后进入 `archive/` | `task` 命令 |
| 任务键 | 任务唯一标识 `YYYYMMDD-负责人-简述`；CLI 的 `<任务键>` 参数统一用它 | `task` 命令 |
| 计划表 | 方案确认后由 `task plan` 打印的七列表格，行序即执行顺序；强调不落档时写「纯展示计划表」 | `task plan` |
| 计划标识 | `YYYYMMDD-<hash>`：计划身份的稳定标识，修订不换标识 | `task plan`、`task add --plan-hash` |
| 计划便笺 | 与计划表同键的 `.note` 本地缓存，写目标、决策与风险，不入库 | `task plan --format json` |
| 归档块 | `archive/` 里以 `## 日期-负责人-简述` 开头的一条终结记录，不可变；被并入的叫被吸收块 | 任务区、`task archive` |
| 开工凭据 | 任务档里的用户原话与意图判定两行，工具只校验结构与状态 | 任务档、`task check` |
| 待开工 | 开工闸门提示行的前缀，表示方案已就绪、等用户确认 | 技能、操作手册 |
| 落档 | 任务档维护（新建 / 更新 / 拆分 / 修订），不含代码改动 | 任务区 |
| 项目公约 | 仓库根 `.toolkit/charter/` 的索引、分册、历史与退休台账，按目标路径祖先链分层生效；与「概念目录」不同 | `toolkit charter` |
| 项目公约指针 | 写入各 agent 项目级入口的只读兜底指针区块，仅在未安装 `fxri-base-charter` 技能时使用；有技能时优先按技能路由；同路径目标合并并备注支持 agent；不含 toolkit 版本、能力清单与技能内部命令细节 | `toolkit charter sync` |
| 分册 | 项目公约里承载条文的 `.md` 文件：`common.md`、端分册与主题分册 | 项目公约、`toolkit charter` |
| 端清单 | `index.md` 标题下两行说明之后的表格，登记本项目所有端名；端名与任务 `scope` 取值一致 | 项目公约、`task check` |
| 载体 | 承载规范的项目公约文件集合：`.toolkit/charter/` 下的索引、分册与归档文件 | 项目公约、技能参考 |
| 读面 | 文件会被哪些场景读取；项目公约按读面分常驻（`index.md`）、按需（分册）、归档（`history.md` / `retired.md`） | 项目公约 |
| 常驻面 | 每个任务开始都要读的入口文件，项目公约里指 `index.md` | 项目公约 |
| 归档面 | 只在审计或恢复时才读的文件，项目公约里指 `history.md` / `retired.md` | 项目公约 |
| 演进记录 | 项目公约 `history.md`：只追加、不改旧行的规范语义变更记录 | 项目公约 |
| 退休台账 | 项目公约 `retired.md`：冻结已作废条文的退休时语义与去向 | 项目公约 |
| 触达面 | 能力变更需逐面核对的对象：代码、文档、技能、概念、变更集、规则 | 质量门 |
| 变更集 | `.changeset/` 下待发布的变更说明，逐条写 `类型：描述` | 发版页面 |
| 净变更 | 同一对象多次改动合并后的最终用户可见结果 | 发版页面 |
| AI 执行 / 用户确认 | 流程步骤默认由 AI 完成；只有登录、不可逆动作、外部目录与敏感放行等用户独有动作标「用户执行」 | 技能、规则、文档 |
| 闸门 | 方案定稿后请求开工授权的一行确认；未确认不进入执行态 | 全局规则 |
| 执行态 | 授权后允许写文件、归档与提交的状态 | 全局规则 |
| 需求来源 | 任务档里记录「任务因哪句话而立」的字段，只作回顾依据，不参与判定 | 任务档 |
| 用户原话 / 意图判定 | 任务档里记录「用户原话」与 AI 判定的「执行 / 讨论 / 无需执行」的字段；工具只校验结构与状态，语义由 AI 判断；伪造会暴露在记录里供复查 | 任务档、`task check` |
| 质量门 / 门禁 / 验收 | 依次为变更前核对、阻断交付的检查机制、执行检查并确认通过的动作 | 全局规则、项目验收命令 |
| 可见输出收尾 | 计划表、闸门、复核表、简报、总结、回显与披露之后不再发起工具调用；展示不阻断已授权执行 | 任务流程、技能 |

## CLI 参数与机器键

| 术语 | 含义 | 出现位置 |
| --- | --- | --- |
| 层 | 配置文件层级：全局（global）/ 项目（project）/ 本地（local） | `--layer`（scope 写命令；`source notify` 的 `--layer` 是它的别名） |
| 面 | 技能安装面：全局面（global）/ 项目面（project） | `skill install --scope`、`skill status` / `uninstall` |
| 名单 | 作用域白名单（include）与黑名单（exclude） | `scope` 菜单与写命令、`scope status --lists` |
| 策略 | 作用域规则条目：条件 + 技能维度 + allow / deny；按层与具体度取唯一命中 | `scope allow` / `deny`（带条件选项时）、`scope status --policies` |
| 档案 | 可复用的技能名单，供策略 `skills.profiles` 引用 | `scope profile`、`skillProfiles` 配置段 |
| 预演 | `--dry-run`：只打印将执行的动作，不写文件 / 剪贴板 / 缓存 | 全部写命令 |
| 回收站 | 用户可见删除先移入项目内回收站，由用户决定恢复或彻底清理 | `toolkit trash`、`skill uninstall --no-trash`、`upgrade --no-trash` |
| 概念目录 | 可迁移的工程概念清单，含变体、成本与采纳步骤，概念本体不绑定具体工具；与「项目公约」不是一回事 | `toolkit concept` |
| 概念包 | 一组概念的预设组合（bundle），与规则「预设」、技能「推荐包」区分 | `toolkit concept list --format json` |
| 确认 | 写前展示预览并交互确认；`--yes` 跳过确认 | `usage` / `skill` / `config` 写命令；`scope` 写命令在非 TTY 带显式参数直接执行 |
| 来源 | 技能安装来源：内置 `toolkit` 源与 `--source` 外部来源 | `skill`、`skill source` |
| 技能来源类别 | usage 统计的技能归属：内置（`toolkit-first-party`）/ 第三方（`toolkit-third-party`）/ 未托管（`unmanaged`）/ 未知（`unknown`）；人读文案只显示中文标签 | `usage show stats`、`usage config origins` |
| 目标 | 技能安装目标：agent 全局目录 / 项目薄壳目录；不用于指规则落点 | `skill install`、`skill status` |
| 真源 | 全局规则的唯一正文文件 `~/.agents/rules/toolkit-global-rules.md`，各 Agent 落点指向它 | `rule apply`、`rule compose` |
| 落点 | 某 Agent 的全局规则入口文件及形态（link / import / render / block / frontmatter / copy / manual） | `rule apply`、`rule remove`、`rule list` |
| 引用行 | `import` 形态写入共享记忆文件的一行 `@../.agents/rules/toolkit-global-rules.md` | `rule apply` |
| 渲染副本 | 带 frontmatter 的规则副本（如 Grok Build 桌面版 `.mdc`），由 `rule apply` 刷新 | `rule apply` |
| 托管区块 | 写入共享入口文件内的规则区块（`block` 形态），保留区块外用户内容 | `rule apply`、`rule list` |
| frontmatter 落点 | 保留应用已有 frontmatter、只维护规则正文的落点（如 WorkBuddy Code） | `rule apply`、`rule remove`、`rule list` |
| 剪贴板复制 | 把组合文本写入系统剪贴板、不写文件；与 `copy` 落点的文件副本区分 | `rule compose`、`rule compose --copy` |
| 移除 | `rule remove` 摘除本工具写入的落点，不等于删除用户文件；默认保留真源 | `rule remove` |
| 范围 | 按上下文区分：作用域命中范围（scope）或技能统计范围（usage） | `scope` / `usage config scope` |
| 名单模式 | 作用域的缺省判定：全部生效（all）/ 仅名单内生效（allowlist）/ 全部生效（denylist 兼容读取） | `scope status` / `status --lists` / `default` |
| 命中策略 | 当前目录最终命中的那条作用域策略；名单配置生成的规则显示中文名，新策略保留 `policy:<id>` | `scope status`、`scope status --policies` |
| 判定目录 | 判定所依据的目录：优先 git 根，其次最近的项目标志目录，都没有则当前目录 | `scope status` |
| 技能入口壳 | 技能分发内容闸门的产物：只保留名称与描述，正文由 `scope guard` 按作用域下发；与已移除的旧版规范入口壳不是同一对象 | `skill status`、`skill.delivery` |
| 旧版规范入口壳 | 旧版任务区公约的入口壳，已移除；仅保留迁移识别与清理 | `toolkit charter status` / `toolkit charter upgrade` |
| 项目面薄壳 | 项目面安装时指向真源的别名壳；历史文档中的「入口薄壳」「薄壳」均指它 | `skill install --scope project`、`task init` |
| 内容闸门 | 按目录控制技能正文是否可读的机制，不是产物名 | `scope guard`、`skill.delivery` |
| 全文安装 | 技能正文直接落盘，不经过内容闸门 | `skill.delivery.default=full` |
| 技能统计 | usage 域：采集通道、技能模式、轮转、更新提示频率 | `usage` |
| 错误级 | 文档中的「error 级」指 JSON `level: error`；文本输出显示为「错误」 | `status --check`、`task check` |
| 用户主目录 | 当前用户的主目录，命令与文档中以 `~` 表示；不作为项目根 | 全部命令与文档 |
| 档位 | 脱敏严格度：关闭（off）/ 告警（warn）/ 阻断（error）；文本输出只写中文，需要手写配置时才写「中文（原值）」 | `privacy.localPaths`、`privacy` 命令 |

## 判断边界

- 同一对象只用一个词：作用域里「策略」指 `policy`，「规则」只指全局 `rule`；技能入口壳是内容闸门产物，项目面薄壳是安装别名。
- 质量门、门禁、验收不是同义词：质量门是概念，门禁是机制，验收是动作。
- 落档、建档、登记不是同义词：落档是任务档维护，建档是新建任务档，登记是写入条目。
- 「多面一致」是正文用词；「多方一致」「三方一致」只作概念别名，不用于正文。
