---
name: fxri-release-changelog
description: 发版链路：变更说明、版本号、更新日志、标签、发布与推送边界的完整流程，也覆盖无 changesets 的手工模式。只要本次交付物落在这些产物与动作上——变更集文件（`.changeset/*.md`）、更新日志、版本号、标签、发布与推送——就默认加载；用户没点名发版也算。进入后按链路步取用，只做日常提交就直接退出。唯一不覆盖：日常提交（commit message 撰写与 git 提交，由提交规则承接）。
license: MIT
metadata:
  version: "1.4.49"
  tier: optional
  type: practice
  scope: general
  triggers: [变更集, 发版, CHANGELOG 格式化, 生成更新日志, 写变更集, 补变更说明, 变更集条目, 发布前综合, 版本块门禁]
  author: fxri
  source: https://github.com/fxri-net/toolkit
---

# 发版与 CHANGELOG

> 本技能版本 1.4.49（随 @fxri/toolkit 同批分发）。被问版本时即报此值（不读磁盘、不跑 CLI）；与 `toolkit skill status --session` 的预检结果不一致时重读技能正文（技能源见 `toolkit skill status`）。

## 何时使用

- 记录变更（创建变更集）、消费变更集发版、格式化 CHANGELOG（语义触发，不要求字面一致；触发词见 frontmatter `description`）
- 产物判据：本次交付物落在变更说明与发布产物上——变更集文件（`.changeset/*.md`）、更新日志、版本号、标签、发布与推送。满足即加载，不以是否说出「发版」「记录变更」为判据。
- ⚠️ **git 提交 ≠ 发版**：用户说「提交个版本 / 先提交一版 / 提交一下 / commit 这版」通常指把当前改动 git 提交（涉及任务时先走 fxri-plan-task / fxri-plan-recap 收尾再提交），**不触发本技能**；纯日常对话出现「版本」字样也不触发
- 拿不准用户意图时向用户确认，不猜；评估 / 整理 / 清理变更集先按 `references/changeset-curation.md` 只读盘点

**何时不使用**：日常 commit message 撰写、git 提交操作、与发版无关的文档修改。日常提交完成后的进度汇报交付见 `fxri-plan-task` 技能参考 `report.md`：`task report` 作为本轮最后一次工具调用（兄弟技能未装时读技能源目录同名文件）。

## 读取地图

| 你在做什么 | 必读 | 可跳过 |
| --- | --- | --- |
| 写版本块、改呈现格式、发布前综合、体量门禁 | `references/release-synthesis.md`（呈现层唯一事实源） | — |
| 写变更集条目、判 bump、语义分组 | `references/changelog-format.md`（记账层唯一事实源） | §4 多语言扩展 |
| 判定技能内容版本递增口径 | `references/changelog-format.md` 的「版本口径」小节 | 其余小节 |
| 写变更集条目、发布前合并净变更 | 本文件「changesets 流程」 | §4 多语言扩展 |
| 格式化 CHANGELOG、条目归类中间产物 | `references/changelog-format.md` §1–§2 | §3 指针 |
| 无 changesets 项目手工维护 | `references/changelog-format.md` §1–§4 | — |

文中引用 `fxri-plan-task` / `fxri-plan-recap` 时，若未单独安装，读 `toolkit skill status` 打印的「技能源」目录下同名文件。

## 前置检查

- ⚠️ 发版不是必经步骤：仅在用户明确要求，或用户全局 / 个人 / 项目规则约定时才进入本技能，不主动发版
- ⚠️ **发版是收尾动作，不是任务**：本技能不为发版本身建档——发版的输入是「已归档的任务改动」，发版过程及其固有产物（版本号、更新日志、标签）不构成任务、不作为建档对象。例外：过程中暴露的、需改仓库文件才能修复的缺陷（打包配置错误、发布渠道错误、版本号冲突）→ 走 fxri-plan-task 先建档再改
- `.tasks/active/` 存在未归档任务 → 发版前须已归档，归档方式按仓库既有约定（无专用流程时用 `toolkit task archive`，口径见 `fxri-plan-task`）；无任务区则跳过
- **覆盖核对**：本次待发布的改动逐项确认已有归档记录；出现「有改动却无归档记录」→ 先补归档再发版（同上，方式按仓库约定，`toolkit task` 可完成建档与归档）
- 项目根存在 `.changeset/` 目录 → 走「changesets 流程」
- 不存在 → 走「手工模式」（规范见 `references/changelog-format.md`）

## 发布与推送的授权边界

- 发布（`npm publish`）、推送（`git push`）、打远端标签属不可逆动作，默认**逐次授权**：计划表里列出发版、上一任务发过版、前几次会话推送过，都不构成本次授权
- 这三类动作与普通写操作走同一闸门：对象唯一 + 方案定稿 + 对当前闸门的肯定答复；单独说「发版 / 推送」是方案态，只有明确回应本卡片、指向执行该动作的答复才进入执行态。已授权时直接执行，回显随本轮结果在末尾展示；未授权时回显后结束本轮等待确认。
- 在一次「执行」里只覆盖卡上列明的动作与对象：只说发版未说推送，推送仍需询问；只说推某个远端，其余远端不推。执行前先说明要发布的版本、目标远端与标签名；对象不唯一时先出确认卡。
- 会话级授权只覆盖当次明确点名的动作与对象，仅本次会话有效；新增对象、对象不唯一或跨会话时重新确认，用户撤回即失效（通用原则见 `fxri-plan-task` 的闸门）
- 执行到不可逆步骤必须停下单独询问，不得以「已经发版了，不推送没办法」倒逼用户
- 授权只用结构化信号判定：对当前闸门的肯定答复，或专用开关；自由文本只作审计，不按关键词白名单授予或拒绝。

## 发布前 CI 预检与两种编排

发布与推送的先后由用户选定，等待只发生在当前编排确实需要的位置：

| 编排 | 发布前必须满足 | 发布后 |
| --- | --- | --- |
| 先推送后发版 | 同一提交在 GitHub 与 GitLab 两个平台的 CI 均 success，缺一不算通过 | 不再等待任何 CI |
| 先发版后推送 | 本地验证凭证覆盖当前内容（发版预检「已就绪」），或先跑一次本地全量 | 推送后的 CI 结果异步记录，不阻塞本次发布 |

- 「CI 通过」只认双平台 success；只绿一个、进行中或读取失败均按未通过处理并说明缺哪个平台。
- 凭证须落到本地可读处（流水线 artifact 或状态查询），读不到时明确提示，不冒充通过；提醒只出现一次。
- 先发版编排不要求推送后的 CI：失败走补丁版，不回滚已发布内容。

## changesets 流程

1. 记录变更：`npx changeset`（或项目包管理器等价脚本）
   - **写法**：变更描述逐条以 `- 类型：描述` 书写——`类型：` 前缀作归类信号（前缀表见 `references/changelog-format.md`：重大 / 新增 / 修改 / 优化 / 修复 / 文档 / 清理，中英对照与语义槽位同表），`- ` 列表标记让每条独立成项（缺标记的裸行会被 changesets 并入相邻条目作续行，整段塌成一条、只有首行归组剥前缀）
   - **级别**：默认 patch。minor / major 只能经 `.toolkit/cache/release/version-intent.json` 显式声明（含升级理由、迁移与弃用计划），不因出现破坏性自动升级。拿不准按 patch，升级须举证既有用法失效（含 SemVer 偏离与迁移护栏的完整口径见 `references/changelog-format.md` 的「版本口径」）。前缀只看变更性质，与 bump 正交，patch 也可挂 `重大：` / `新增：`
   - **归属**：变更集必须可归属到任务；允许同一发布主题的多个任务共用一个变更集（在条目或批次映射中列出任务唯一键），同一任务也可有多条变更集。默认一任务一变更集，同主题优先合并（任务粒度见 `fxri-plan-task`）
   - **早期自查**：写完可跑 `toolkit task check`，它扫 `.changeset/` 下待发布变更集，逐文件报出缺前缀条目与未加 `- ` 的裸行及条数（免得到发版、变更集源被消费删除后才由 changelog 侧兜底告警）
2. 发布前综合与润色：按 `references/release-synthesis.md` 评估「上一 tag → 当前 HEAD」终态产物，变更集只作线索；只保留用户可见终态，按升级用户视角重写发布说明（能力主题、剔除过程性内容、破坏性附迁移）。先跑 `release audit` 与 `release synthesize --draft`（只提示，草案只是原料），再写发布说明（默认 `.toolkit/cache/release/release-notes.md`）。**发布说明贴入回复供用户确认后再 `release bump`**；评估类请求先出清单，删除 / 合并须二次确认。
   - ⚠️ **润色在各自文件内完成**：改写 / 删除条目只作用于原文件，禁止合并成 `consolidated-*` 聚合文件；`release audit`、变更集概览与 `task check` 遇到聚合文件直接报错
   - 判定基准、归并类型、边界与折叠清单留痕按 `references/changelog-format.md` §3 执行；无法确认是否同源时保留原条目，不猜
   - 删除或改写被覆盖的变更集文件后，按净变更重新核对 bump：新能力被整体回退时，相应的 minor 不再成立
3. 消费发版：`toolkit release bump`（工具不可用时 `npx changeset version`）——从发布说明写版本块，版本号与日期由 changeset 结果注入；工具不可用时由 AI 按综合规范模板写块。默认必须写发布说明；`--allow-auto` 仅作显式降级，使用前须向用户确认并说明未经综合。
4. 格式化与门禁：按 `references/changelog-format.md` 剥离类型前缀并格式化；语义分组只在 `--history` 追溯或草案中间产物中使用（示例：`### Patch Changes` 下 `- 修复：xxx` 在 `--history` 下归入 `### 🐛 问题修复`）。分组只看类型前缀、与 bump 正交，默认只处理最新块。格式化后跑 `release check` 校验三段式结构、版本意图、过程动词、过程性内容、破坏性迁移与行数上限；失败须回第 2 步重新润色与综合。
5. 归一：`toolkit release bump` 已在写镜像前自动归一历史块——changesets 写入会把「父条目 + 缩进子项」重排成松散列表（条目之间插空行），不归一会把这个中间态写进归档页，下次归一又整体回退，形成每次发版都出现的空行抖动。AI 润色若改动了条目间距，再补跑一次 `toolkit release changelog --history`；项目另有更新日志镜像页（如 `docs/changelog.md`）且手动跑过 `--history` 时，再跑一次 `toolkit release mirror`，否则镜像一致性校验会失败
6. 清理：删除已消费的 `.changeset/*.md`
7. 门禁：先跑发版预检判断验证凭证是否覆盖当前内容；五面凭证齐全则跳过全量，缺口才补跑一次项目的**全量**验收命令——**关卡设在发布前而非推送前**：发布不可逆、推送可重推；任一步失败即中止发版，不进入提交、打标签、发布
   - 文档站的规则版本表页新增行的「首次发布」须与本次版本一致；不一致先改文档再跑门禁
8. 发布：提交版本与 CHANGELOG 改动 → 打 `vX.Y.Z` 标签 → 按项目渠道发布（如 `npm publish`）

⚠️ 自动生成的条目必须由 AI 按规范重写润色，与仓库既有 CHANGELOG 风格保持一致。

## 手工模式（无 changesets 项目）

版本号与 CHANGELOG 全部手工维护：版本标题、发布日期行、分组标题与条目格式见 `references/changelog-format.md`；多语言四段结构（语义分组 / 标题替换映射 / 依赖更新文案 / 发布日期后缀）同文件。

## 失败模式

| 症状 | 处置 |
| --- | --- |
| version 后 CHANGELOG 分组标题仍是英文 | 按 references 的映射表补一次格式化 |
| CHANGELOG 出现「- - 条目」双前缀伪影（变更集条目以 `- ` 开头） | `toolkit release bump/changelog` 已自动还原为顶层条目；手工模式按 references 规则手动清理 |
| 条目与仓库既有风格不一致 | 由 AI 按规范改写为项目语言与句式，勿保留机器直译 |
| 变更集遗漏（发版后才发现功能未记录） | 补建变更集随下次发版；本次在发布说明中由 AI 补充 |
| `toolkit task check` 报「变更集条目缺类型前缀」 | 打开所列文件，给缺前缀的**顶层条目**按「类型：描述」补前缀（缩进续行随父条目迁属、无需加）；补前缀只改分类信号，不改变 bump 级别 |
| `toolkit task check` 报「变更集条目未加「- 」列表标记」 | 打开所列文件，把裸行改为 `- 类型：描述`（成因见流程第 1 步）；已发版才发现时按 references「事实更正」修 `CHANGELOG.md` 并重跑 `toolkit release mirror` |
| 改动已发布却无归档记录（有提交、无任务档） | 先补归档再继续发布后续步骤（归档口径见 `fxri-plan-task`，会话收尾沉淀见 `fxri-plan-recap`）；发版本身不补建档 |
| 发版后历史块内出现多余空行（`自举一致性` 类零改动用例失败） | `release bump` 已默认归一；仍出现时（旧版本、手工 `changeset version` 或手改）跑 `toolkit release changelog --history`，再补跑 `release mirror` |
| 格式化时 stderr 报「归类后条目数由 N 降为 M，疑似丢失内容」 | 归类只应搬移条目，减少即疑似丢内容：核对该版本块是否含非纯条目分组（标题下先出现正文）或被保留分组；若已在流程第 2 步按净变更合并，条目减少属预期，对照折叠清单确认后忽略，否则按 references 的归类规则修回 |
| 同一版本块同时出现「新增 X / 修改 X / 修复 X」，用户只需知道最终能力 | 按流程第 2 步做净变更合并：只折叠上一版不存在的能力；上一版已存在行为的修改 / 修复必须体现在最终条目中；输出折叠清单后再格式化 |
| 一批改动含新增能力 / 参数，却整批按 `修复：` 前缀登记（整块落 `问题修复` 组） | 前缀按变更性质逐条定：新增命令 / 参数 / 产物用 `新增：`，缺陷纠正用 `修复：`；分组只看前缀、与 bump 正交，patch 也可挂 `新增：`（口径见 references「版本口径」） |

## 可选加速（不构成依赖）

⚠️ 工具探测顺序（先全局、后项目内）：先 `toolkit --help`（全局安装，官方推荐），失败再 `pnpm exec toolkit --help`（项目内安装，npm 项目等价 `npx toolkit`，可选）；两者都不可用即工具未安装，按各步手工继续，**不安装、不阻塞**。探测成功后用对应前缀执行下列命令：

- `toolkit release changeset add`：创建变更集（等价 changeset）
- `toolkit release bump`：发版并按项目语言格式化分组标题
- `toolkit release audit`：扫描待发布变更集，列出同对象「新增 + 修改 / 修复 / 优化」候选（只提示，不自动改写）
- `toolkit release synthesize --draft`：按能力主题聚类变更集，输出主题草案、噪声候选与超限提示（只读，不改写）
- `toolkit release check`：检查最新版本块的三段式结构、版本意图与过程性内容，失败设非零退出码（只读）
- `toolkit release changelog`：默认只剥离类型前缀并格式化；`--history` 追溯归组既有版本块
- `toolkit release changelog --history`：连带追溯改写历史版本块（用户主动要求修正历史块时才加，默认不动）
- `toolkit release bump --lang <语言>`：切换输出语言（内置 zh / en，其余可配置扩展）
- `toolkit task check`：扫 `.changeset/` 下待发布变更集并逐文件报出缺前缀条目与未加 `- ` 标记的裸行（流程第 1 步的早期自查入口，归档前的 `task check` 即含此项）
- `toolkit skill install` / `toolkit skill status`：把本包 fxri-*技能分发到目标技能目录（`--scope` 缺省按 CLI 安装位置自动判定全局面 / 项目面；项目面真源落 `<仓库根>/.agents/skills/`、其余候选目录落入口薄壳，随仓库入库后队友 clone 即用）/ 查看链接、副本与项目面现场（技能随包同源分发，与 CLI 同一发布批次；技能内容版本独立编号，`skill status` 会打印各技能真源版本）
