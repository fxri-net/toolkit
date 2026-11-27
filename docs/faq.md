# 常见问题

> 目标读者：遇到疑问来查答案的用户（含不熟悉 AI 生态的）。按主题分组，先答结论再给细节。

## 解决什么问题

快速开始讲最短路径、完整攻略讲全流程，但真实使用中的疑问是碎片化的。本篇按「问题 → 答案」直给；同一事实只在真源页维护一次，细节指回真源。没找到答案可去提问：

- [GitHub Issues](https://github.com/fxri-net/toolkit/issues)
- [Gitee Issues](https://gitee.com/fxri/toolkit/issues)

## 安装与环境

### 工具和 skills 都得装吗？

不是都得装。**skills 独立可用，工具是可选加速**：只装 skills 时 AI 照着技能里的规范纯手工跑通建档、校验、归档全流程（零依赖，纯 Markdown）；
只装工具时人可以用 CLI，但 AI 侧没有规范指引；两者都装时 AI 自动校验、自动归档，体验最完整（推荐）。
安装顺序见[快速开始 · 完整安装](./getting-started#完整安装)：全局装 CLI → `toolkit setup`（一次完成技能与规则接入）。

### 全局装还是每个项目里装？

**官方只推荐全局安装**：`pnpm add -g @fxri/toolkit` 后跑一次 `toolkit setup`，所有项目共用；升级同一条命令，软链技能随包更新（见「升级后要注意什么」）。
团队一致性靠纪律：约定锁定全局版本 `pnpm add -g @fxri/toolkit@X.Y.Z`，下个稳定版全员统一升级。
项目内安装（devDependency）仅作特殊环境兜底、官方不推荐；只想在公司项目生效见下文「只在公司项目激活」。

### 我只想当技能包管理器，不想装自带技能？

用 `toolkit skill install --mode package` 切换到纯包管理器模式：`core` 也不再强制，可以一个都不选。
之后按 `--source <name|path> --skills <names>` 只装外部来源技能。
只想本次零装、不改长期模式时用 `--no-skills`，它与 `--skills` / `--all` / `--no-optional` / `--mode` 互斥。

### 项目内装的技能放在哪、队友 clone 后要重装吗？

项目面分发（`toolkit skill install --scope project`；`--scope` 缺省时项目内装的 CLI 会自动走此面）只保留**一份唯一真源**：`<仓库根>/.agents/skills/`。
**用户主目录不作为项目根**：在 `~` 下缺省按全局面处理，显式 `--scope project` 报错——home 下的 `.agents/skills` 与全局面 canonical 目录同址，按项目面写入会互相覆盖。
其余**已存在**的候选目录各放**每个技能一个** `SKILL.md` 薄壳，description 从真源派生、正文指明真源路径与版本标记，不重复承载内容。
某个候选目录不存在就不凭空创建，候选目录清单见 [配置参考 · 作用域与安装面](./config/skill#作用域与安装面)。真源、薄壳与归属账（`<仓库根>/.toolkit/state.json`）都要**入库**。
队友 clone 后**不必逐台手动重装**：`prepare` 刷新钩子在 `pnpm install` 时自动刷新已有产物（仅当本地依赖含 `@fxri/toolkit`）；极少需要时也可手动重跑 install。
现场用 `toolkit skill status --scope project` 查，清理用 `toolkit skill uninstall --scope project --all`（只摘本包登记的产物）。

⚠️ 发布型包要把这些产物加入 `files` 白名单或 `.npmignore`，否则 `npm` 无 `.npmignore` 时可能被打进包。
`toolkit task init` 会提示但不代改，完整说明见[完整攻略 · Git 纳管范围](./guide#git-纳管范围)。

### 用 nvm 切了 Node 版本，全局装的 toolkit 不见了？

全局包绑定在安装时的 Node 版本上，切版本后各版本的 `node_modules` 相互独立。这是 nvm 类工具的机制，不是本工具的问题。
处置三种：新版本下重新安装（`pnpm add -g @fxri/toolkit` 或 `npm add -g @fxri/toolkit`）；
改用 pnpm 全局安装（pnpm 全局目录独立于 Node 版本）；确无全局安装条件时，项目内安装为可选兜底。

### 非 git 的项目能用吗？

能用。无 git 时项目根退化为项目标志目录或当前目录，建档、校验、归档照常；自动选仓与忽略规则依赖 git，缺失时不生效。

### 没有包管理器怎么办？

CLI 需要 Node ≥ 18.17 与安装渠道；完全没有时只用技能即可（纯 Markdown、零依赖）。

### Node 18 能用吗？

能。运行时下限为 Node.js >= 18.17.0，全部命令（含交互式选择与 `release` 透传子命令）在该版本上可用。
Node 18 已于 2025-04 EOL，只保证可运行、无安全补丁，建议升级 20.19+。
低于 18.17.0 时 CLI 会输出中文提示并以非 0 退出，不静默降级。
CLI 只使用该基线已稳定的 API，高版本才有的内置不会进入运行路径。
Node 19 / 21 / 23 等非 LTS 版本只保证可运行，不纳入回归；测试以 20 / 22 / 24 LTS 为基线。

### 内网或离线环境怎么装？

先判断你的网络卡在哪一档：

- **只卡 GitHub（npm registry 可达，最常见）**：CLI 照常用 `pnpm add -g @fxri/toolkit` 装；skills 随包分发、不走 GitHub，直接一键分发：
  ```bash
  toolkit skill install   # npm 用户先 npm add -g @fxri/toolkit
  ```
  随后跑一次 `toolkit setup` 完成规则配置与生效范围。
  若仍想用上游安装器，也可把已装 CLI 包目录当本地源：

  - pnpm：`pnpm dlx skills add "$(pnpm root -g)/@fxri/toolkit" --global`
  - npm：`npx skills add "$(npm root -g)/@fxri/toolkit" --global`
- **registry 也不可达（完全离线）**：换一台能联网的机器执行 `pnpm pack @fxri/toolkit`（npm 用户 `npm pack`）。
  把打出的 tgz 拷进内网后 `pnpm add -g <tgz 路径>` 离线装 CLI，再 `toolkit skill install`——技能随包分发，全程不碰 GitHub。
- **GitHub 有代理或镜像**：`pnpm dlx skills add fxri-net/toolkit --global` 直连即可，与正常安装无异。

### 国内网络优先走哪条渠道？

[Gitee 镜像](https://gitee.com/fxri/toolkit) 与 GitHub 同源同步，国内访问最省心：

- **源码浏览 / 克隆**：`https://gitee.com/fxri/toolkit`
- **skills 安装**：装 CLI 后直接 `toolkit skill install`，技能随包分发、不碰 GitHub。
- **上游安装器**：只认 GitHub 源与本地路径。GitHub 不稳时先 clone 镜像、再对本地目录安装：
  ```bash
  git clone https://gitee.com/fxri/toolkit fxri-toolkit
  pnpm dlx skills add fxri-toolkit --global    # npm 用户把 pnpm dlx 换成 npx
  ```
- **CLI 本体与 npm 源提速**：CLI 走 npm registry，与镜像无关；提速可 `pnpm config set registry https://registry.npmmirror.com`
  （npm 用户把 `pnpm config` 换成 `npm config`）

### 之前用 `npx skills` 装过，改用内置命令提示同名冲突怎么办？

上游安装器把技能落成 `~/.agents/skills/` 下的**实体副本**，且不在本包状态文件 `~/.agents/.toolkit-skills.json` 的登记内。
内置命令因此把它判为「同名非本包产物」并报成「同名冲突」。一条命令接管：

```bash
toolkit skill install --force   # 把各目标下的同名旧副本重建为软链（无权限建链时降级为副本）
```

`--force` 只解除「同名非本包产物」的跳过判定，按默认形态重建未登记目录；本包以 `--copy` 装出且已登记的副本不受影响。

⚠️ 迁移后别再用上游更新：`pnpm dlx skills update -g`（npm 用户 `npx skills update -g`）会写回实体副本，冲突复发；`skills-lock.json` 已无维护方，可删除。

### 卸载工具时 skills 怎么办？

**先清技能、再卸工具**：`toolkit skill uninstall --all` → `pnpm remove -g @fxri/toolkit`。
⚠️ 顺序别反：`skill uninstall` 要靠 CLI 与包内真源定位产物，CLI 卸了就没工具可用（重装一次再清即可）。
软链会随 CLI 卸载悬空，`remove` 会一并摘除，漏摘时手工删 `~/.agents/skills/` 与各 agent 全局技能目录下的 `fxri-*` 链接。
项目面产物用 `remove --scope project` 单独清（实体副本不随 CLI 卸载悬空）。完整步骤见[操作手册 · 升级与卸载](./handbook#七、升级与卸载)。

### 清理工具把开发环境删了怎么办？

先止损再重装：停掉清理任务与自动计划，用 `toolkit trash list --scope all`、清理工具日志与快照取证，再按 `fxri-base-safety` 的「误删恢复」顺序重建。
日常清理不要整目录删除 `AppData` 下的开发工具目录，白名单见[操作手册 · 本机清理工具与开发目录](./handbook#本机清理工具与开发目录)。

## 技能与规则

### skills 是什么？和插件、脚本有什么区别？

skills 是给 AI 编程助手看的「岗位说明书」：一份 Markdown 文件，写清楚某类工作（比如方案落盘、发版）的流程和规范。agent 遇到对应任务时自动读取并照着执行。
与插件/脚本的区别：**它不是可执行代码**，没有安装依赖、没有版本运行环境问题，任何兼容 Agent Skills 标准的 AI 工具（Trae、Claude Code、Cursor、Codex 等）都能直接读。
缺点也来自这里：它依赖 AI 去执行，所以配套 CLI 做自动校验兜底。

### skills 需要额外的仓库参考文件吗？

不需要。技能是**自包含**的：SKILL.md 主干 + 规范细节（references/）+ 模板资产（assets/）都在技能目录内，装好即完整。
唯一例外：只装 skills、未装 CLI，且项目里没有仓库根 SPEC.md 时，建档格式需按[任务文件规范](https://github.com/fxri-net/toolkit/blob/main/SPEC.md)参照。
装齐 CLI 或放一份 SPEC.md 即可消除。

### 我不用 AI，这个工具对我有用吗？

有用。任务管理（建档、校验、归档、导出报表）和 CHANGELOG 格式化都是纯 CLI 能力，不涉及 AI；
规范载体体检、规则组合、文档站校验与使用统计同样不依赖 AI，skills 部分不装即可。

### 配好全局规则后，我就完全不用管了？AI 能全程自主吗？

日常可以做到**零操作**：建档、校验、归档与规范沉淀全部由 AI 按全局规则自主完成，你只说自然语言。AI 完成后会回报清单请你确认，这是防写错仓库文件的安全设计。
三个时刻仍需你出手：首次安装（AI 规则明确不自行全局安装）、升级后开新会话、工具不可用时手动保存兜底方案。详见[快速开始 · AI 用户](./getting-started#ai-用户-让-ai-替你操作)。

### 我说了"开始"，AI 却反问或没动？

动手须满足：对象唯一、方案已定稿、对闸门的肯定答复。方案定稿后 AI 会出一行闸门（待执行：任务 X；回复「执行」开始），只有对闸门的肯定答复才动手。
「可以 / 定稿 / 落档 / 全部接受」属于方案层面的回应，不会放行；重复说「列计划表 / 复核任务」也不累积成授权。
不确定时 AI 会重出闸门，而不是猜你的意思；不可逆动作（发布、推送、删除、改写历史）还要单独再确认一次。
判定口径见[操作手册](./handbook)。

### AI 沉淀会话时，记什么不记什么？

只沉淀**工作产出**：功能改动、结论、以及对话中产生的**决策及其理由**（「为什么选方案 B 不选 A」——决策散落在对话里，会话一关就丢）。与产出无关的闲聊不记录；你明确要求记录的内容 AI 照记。

### 技能次数正常，但触发词 / 参数 / 结果是空的？

这是规则通道的预期表现：规则只上报技能名与次数，触发词、参数、结果与耗时靠工具反查会话记录补齐，读不到时字段留空、计数不受影响。
常见原因三种：会话正文不落可读文件（Trae）、格式尚未适配（dsh 为 v4 事件流）或记录已被清理；补救是 `usage log` 手工补录或改用 Hook 通道，只对之后生效。
命令与适用 Agent 见[Agent 接入 · 拿不到明细时的补救](./usage/agent-integration#拿不到明细时的补救)。

⚠️ 升级 Node 或安装 zstd 不会让 dsh 明细出现——它的会话格式尚未适配。

### 只在公司项目激活，个人项目不被插入怎么做？

全局装 skills 后，先用 `toolkit scope` 设生效范围（只在我选的目录 / 除了我选的目录），再在公司项目根显式引用 fxri 技能并提交；个人项目不放引用文件即可。
按技能维度收口用 `scope allow|deny --skill <名字>`；介于两者之间用**内容闸门**（`skill install --gate`），绝对隔离用 `skill mount <父目录>`。
兼容 agent 仍可能按 `description` 自动触发，需要稳定启用（而非碰运气）时个人项目也建议显式声明。
模板见[完整攻略 · 项目级激活模板](./guide#项目级激活模板)，判定与范围配置见[作用域配置](./config/activation)。

### 想让技能正文只在激活项目加载，怎么做？

默认全局技能是全文安装，`description` 命中即整篇进入上下文；矩阵策略限制的技能会自动改为入口壳，也可用 `skillDelivery` 规则或 `skill install --gate` 显式指定。
闸门形态只保留 `name` / `description` 与一句「先运行 `toolkit scope guard <技能名>`」，正文由 guard 按当前目录判定。
激活时输出正文，未激活以未激活退出码结束（stdout 为空，见[退出码](./cli/exit-codes)）。
`--embed` 可把本次安装回退全文；旧键 `skillInstall.gate` 与技能声明 `metadata.gate: false` 仍读时兼容。
契约见[技能分发](./cli/skill#策略与内容闸门)与[作用域 · 内容闸门](./cli/scope#内容闸门-guard)。

### 某个技能为什么是入口壳 / 不安装？改完配置要不要再手动装？

用 `toolkit skill status --matrix [--at <目录>]` 查看：逐技能列出产物形态、当前目录形态、命中规则的策略 id 与条件，
并提示仍在生效的旧 `activation` / `skillDelivery.rules`。
用 `scope allow` / `deny` / `remove` / `reset` / `profile` 写配置会自动按矩阵收敛产物（写前预览、写后逐技能报告），不需要再手动装；
只有手工改配置或队友 pull 了项目层配置时，才需要跑一次 `toolkit skill reconcile`。

⚠️ 入口壳只降低正文被读取的概率，不是物理隔离；需要绝对干净用 `toolkit skill mount` 或 `toolkit skill install --scope project`。

## 任务与流程

### `toolkit setup` 会顺便把任务区建好吗？

不会，这是有意分工：`toolkit setup` 只做本机接入（装技能、配规则、设生效范围），执行目录不一定是项目。
任务区由 `toolkit task init` 建（`.tasks/` 骨架、规范载体与技能入口壳）；进新项目首次用到时技能会自行初始化并建档。

### `.tasks/` 要提交到 git 吗？哪些文件该提交？

`.tasks/` 整体（active + archive）必须入库，任务记录是团队共享的工作记忆；`.toolkitrc.json` 建议提交。
`.toolkitrc.local.json`、`.archive.lock` 与 `.toolkit/` 下的回收站、迁移备份、技能锁、状态旧备份默认忽略（`task init` 自动写忽略行，存量项目重跑即补写）。
纳管表见[完整攻略 · Git 纳管范围](./guide#git-纳管范围)。

### 我一个人用，还有必要提交任务记录吗？

建议提交。除多人协作外，任务记录还是**跨会话的上下文载体**：AI 的新会话读不到旧会话的对话内容，但能读仓库里的任务文件——这正是「新会话恢复上下文」能力的基石（见下文「AI 换了个会话就不记得之前聊的了」）。

### AI 换了个会话就不记得之前聊的了，怎么办？

这是所有 agent 的共性约束：新会话读不到其他会话的内部上下文；解法是把记忆**沉淀进仓库文件**（`.tasks/`）。
结束前说「今天先到这 / 收个尾」，AI 全量回放本会话、清单经你核对后落盘归档并做规范沉淀；开头说「恢复上下文 / 上次做到哪了」，AI 读 active 与近窗归档接上现场。
完整流程见[完整攻略 · 会话沉淀](./guide#会话沉淀、恢复与历史修正)。

### 为什么 AI 建的档 check 不过？

常见原因三种：文件放错层级（必须在 `active/{YYYYMM}/` 下，漏掉月份目录会软告警且不被读取）、`created` 与文件名日期前缀不一致、终结态缺 `completed`。
跑 `toolkit task check`，按输出逐条修即可。建档交给 AI 时说「按 fxri-plan-task 技能建档」可从源头避免。

### 归档提示「本次无可归档任务」？

任务文件的 frontmatter 里 `status` 仍是 `待办`/`进行中`/`阻塞`/`搁置`（这四类都不归档），或终结态但缺 `completed` 完成时间。先打开任务文件确认 `status` 与 `completed`。

### 归档后发现敏感信息没脱敏？

脱敏只作用于**终端展示、导出文件与归档落盘**。`.tasks/active/` 源文件按原样保存（设计如此）。
若某类信息未被掩码，可能未命中内置规则：**团队规则**加到 `.toolkitrc.json`；**个人规则**加到 `.toolkitrc.local.json`
（仅本人可见、默认不入库），见[配置参考 · 隐私脱敏](./config/redact)。

### 除了开发，产品经理、项目经理这类非开发角色能用吗？

能用。任务管理部分对所有角色开放。产品经理把需求清单整理成 Excel/CSV（列名用常见叫法即可），
让 AI 执行导入（`toolkit task import 需求.xlsx`）转成规范任务文件，内置中文列名映射、非标准列可用配置自定义。
项目经理按负责人/状态过滤总览、导出 XLSX 汇报；测试、运维同样适用。发版部分面向有发版需求的软件项目。角色与边界见[适用场景 · 谁适合用](./scenarios#谁适合用-角色速查)。

### 任务做完必须马上归档吗？能不能攒一批？

工具会在任务收尾时自动归档，不需要刻意记；若同时提交代码，建议把归档文件与代码放在同一提交，便于追溯（不做也不影响使用）。
滞留 active 会丢失「完成时间→提交」的对应关系，攒批归档把缺口拉大，团队可在 CI 或 code review 中检查。

### 多人同一天归档，`pull` 时归档文件冲突了怎么办？

归档文件按完成日期聚合成单一文件（`archive/{YYYYMM}/{YYYYMMDD}.md`），多人同天归档、各自先提交后拉取时 git 会在同一文件留下冲突标记。
**不用手工逐块合并**：跑 `toolkit task normalize --fix`，按并集去重 + 完成时间降序确定性收敛（丢弃 diff3 base 段与全部标记行），`task check` 也会先把这类文件报出来。
若由 AI 代为推送与拉取，让其冲突后直接执行该命令即可。机制见[完整攻略 · 归档规则要点](./guide#归档规则要点)。

### 项目里已有历史的 `.tasks/conventions.md`，怎么升级到新形态？

说一句「把项目里的 conventions.md 迁到新形态」即可，AI 按三段式执行且**中途停下也不丢内容**。
旧文件整体搬为 `index.md` 后即原文快照，步骤与可中断说明见[操作手册 · 规范载体迁移](./handbook#四、规范载体迁移)。

### 载体已经是 `conventions/` 目录了，还要升级什么？

目录形态另有**结构版本**：最新为 **v3** 三分区（常驻 `index.md`、按需分册、归档面 `history.md` / `retired.md`，索引表首列为稳定 ID `C-<n>`）；
v2 有标记与稳定 ID 但无归档面，v1 连标记都没有。
升级说一句「把规范载体升到 v3」，或跑 `toolkit convention upgrade`：`--dry-run` 预演、幂等、异常形态拒绝写盘，v1 / v2 链式升级。
各版本差异见[完整攻略 · 存量规范载体迁移](./guide#存量规范载体迁移)。

### 载体表格里为什么有大量空格？怎么去掉？

那是宿主格式化器（prettier）对 GFM 表格做**列对齐填充**的结果，预览不显示、纯文本阅读时干扰。
两种处置：`toolkit task init` 在检测到 prettier 时幂等托管 `.prettierignore` 把任务区排除；
已存在的填充用 `toolkit convention format` 归一回紧凑形态（幂等、跳过 fenced code block）。见[完整攻略 · conventions/](./guide#conventions-规范沉淀地)。

### `toolkit task init` 生成的「规范入口壳」是什么？必须留着吗？

它是在**已存在的**项目级技能目录（如 `.agents/skills/toolkit-conventions/SKILL.md`）生成的**只作入口、不承载条文**的小技能壳。
多个候选目录并存时每处各写一份，都不存在则回落 `.agents/skills/`；它让 AI 在项目里按需发现 `.tasks/conventions/` 载体，正文指回 `index.md`。
属侵入性写入，`init` 逐项报告动作；落点被 `.gitignore` 覆盖时只提示（**不代改**），因为那样壳不会随 git 分发。
不需要可直接删除，重跑 `init` 会补回；壳标记落后或正文与模板不同时，重跑 `init` 都会就地更新为当前版本。

⚠️ 若只是某条旧规范过时（不换形态），走内容修订而非迁移：语义变更先在 `history.md` 留痕、再更新索引行；作废则迁入 `retired.md` 并删分册条文。
口径见[完整攻略 · conventions/](./guide#conventions-规范沉淀地)，场景说法见[操作手册 · 规范载体迁移](./handbook#四、规范载体迁移)。

### 在子目录执行命令，产物落在哪？

落在**项目根**（git 工作树根或项目标志目录），不是当前目录：子目录执行与仓库根等价，`.tasks/`、`.toolkit/` 都在仓库根。
判定顺序与 `status` 首两行读法见[多目录与工作区](./multi-project)。

### 前后端各自 git、父目录没仓库，怎么用？

这是多仓工作区：命令会按「唯一项目 / 唯一有未提交改动 / 唯一已初始化」自动选仓并打印依据，选错再加 `--project`。
推断不出才列候选让你选，`task init --workspace` 可一次初始化全部，见[多目录与工作区](./multi-project)。

### 之前建出的 `.tasks` / `.toolkit` 成了旧落点，怎么处理？

用 `toolkit status` 确认项目根，把旧任务档与配置合并进项目根后删除副本；`task check` 提示分裂产物、`upgrade` 列旧落点人工项，均只报不改。
合并前先确认旧档已在 git 里或有备份，细节见[多目录与工作区 · 落点分裂与旧产物](./multi-project#落点分裂与旧产物)。

### 低代码 / 平台配置的改动要建档吗？

要。任务看「有决策 + 有交付」，不看有没有仓库文件：平台、应用与对象标识写进任务档，
能导出就存快照，否则记变更清单与回滚；平台发布单独记录渠道与回滚，不走变更集。

## 发版与升级

### 升级后要注意什么？

旧版本升级后，项目内跑 `toolkit upgrade` 迁移旧工程与本机数据；`toolkit status` 自查。
技能**默认自动跟随** CLI 升级；副本形式需重跑 `toolkit skill install`，项目面由 `prepare` 钩子刷新；开新会话才读到新技能。
命令与检查步骤见[操作手册 · 升级](./handbook#升级)，Node 版本兼容见[完整攻略 · 升级与版本兼容](./guide#升级与版本兼容)。

### 任务做完必须提交、发版、推送吗？

都不必须。工具会在任务收尾时自动置终结态、归档并做任务级规范沉淀，到沉淀为止即为流程终点。提交、发版、推送由你的规则约定，也可在当次指令里直接授权。
⚠️ 若你同时要做这几件事，建议顺序是：归档与沉淀 → 跑项目验收 → 提交。技能会自动按这个顺序执行，你不需要记。
归档文件、规范变更与代码变更落在同一 git 提交，完整口径见[完整攻略 · 方案落盘工作流](./guide#方案落盘工作流)。

### 提交信息有格式要求吗？

本工具不强制 commit 格式；需要统一时可用 `toolkit rule` 的 commit 模块取模板（[提交信息规则](./rules/commit)），采纳与否仍由团队规则决定。

### fork 本仓库怎么部署文档站？

文档站固定部署 GitHub Pages，fork 后调整 `VITEPRESS_BASE` 即可自动构建发布，详见[完整攻略 · 文档站部署](./guide#文档站部署)。

## 相关页面
- 参考：[快速开始](./getting-started) · [操作手册](./handbook) · [完整攻略](./guide) · [CLI 参考](./cli)
