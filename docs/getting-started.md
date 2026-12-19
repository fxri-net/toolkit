# 快速开始

> 目标读者：刚接触本工具的人。真正干活的是 AI，你负责安装、确认与验收；读完能装好工具，并把一条任务闭环交给 AI。不确定自己属于哪类？先看 [适用场景](./scenarios) 对号入座，再回来按本节操作。

本工具用一套**纯 Markdown 任务文件 + 一条 CLI**，把方案、决策与规范留在仓库里，而不是随会话消失；发版 CHANGELOG 的写法见 [完整攻略 · 多语言 CHANGELOG](./guide/release#多语言-changelog)。

## 先看：三句话交给 AI

装好之后日常不必记命令，这三句覆盖一条任务闭环：

| 你说什么 | 会发生什么 |
| --- | --- |
| 「新项目，先初始化任务区」 | AI 建任务区骨架（默认 `.toolkit/task/`）并补齐忽略片段；项目公约按需显式 `toolkit charter init --dir <目录>` |
| 「把刚才确认的方案落盘为任务」 | AI 建档并校验；多任务或多仓方案先出计划表，确认后一次建完 |
| 「任务做完了，归档」 | AI 归档并做任务级规范沉淀，回报清单给你确认 |

收尾、恢复上下文、查总览、修正历史时间等说法见 [操作手册](./handbook)；确实要手工兜底时，等价命令是 `toolkit task init`（初始化）、`toolkit task check`（校验）、`toolkit task archive`（归档）。

任务之外的能力同样一句话可调：说「把这套技能装到本机」去 [技能分发](./cli/skill)、说「组合一份全局规则给我」去 [全局规则](./cli/rule)、说「记一下这次改动 / 发个版」去 [发版与更新日志](./cli/release)、说「看下配置值从哪来」去 [配置参考](./config)。

## 30 秒上手

首次使用需要你执行两条命令，装完回到上面三句话即可：

```bash
pnpm add -g @fxri/toolkit  # 首次安装；npm / yarn / bun 与内网装法见下文「完整安装」
toolkit setup              # 接入本机：装技能、配规则、设生效范围（交互向导，任意目录可执行）
```

**接好之后不必再记命令。**进项目首次用到时，技能会自行初始化任务区；项目公约按需显式初始化（`toolkit charter init --dir <目录>`），不在任意目录自动创建。建档、格式校验、归档与规范沉淀随你的工作自动完成，你照常说需求、确认方案即可。文件名与 frontmatter 规范见 [完整攻略 · 任务文件规范](./guide/tasks#任务文件规范)。

> 已装过旧版本：升级 CLI 后让 AI 在项目里跑 `toolkit upgrade`，把旧工程与本机契约数据迁到当前版本（自带预览与确认）；随时可让 AI 跑 `toolkit status` 自查。

## AI 用户（让 AI 替你操作）

上面三句是最短路径；以下是完整说法与细节，按需查阅：

- 「新项目，先初始化任务区」→ AI 跑 `toolkit task init` 建任务区骨架（默认 `.toolkit/task/`）并补齐 `.gitignore` 片段；项目公约需显式 `toolkit charter init --dir <项目目录>` 才创建；存量项目旧 `.tasks/` 只读兼容，运行 `toolkit upgrade` 合并迁移，兼容将在 2.1 移除
  - 宿主疑似用 prettier 时另托管 `.prettierignore` 排除任务区，避免格式化器把表格填充出大量空白层
  - 项目本地依赖含 `@fxri/toolkit` 时写入 `prepare` 刷新钩子
  - 逐项报告实际动作
- 「把刚才确认的方案落盘为任务」→ AI 会在任务区 `active/` 下建档（默认 `.toolkit/task/`）；方案涉及多个任务或多个仓库时，AI 先出一张纯展示计划表，确认后说「开始」即一次建完全部任务档并校验，再按表顺序逐个交付、逐个提交
- 「任务做完了，归档」→ AI 归档任务并做任务级规范沉淀（终点；提交、发版、推送不是必经步骤，默认按你的规则约定，指令明确且对象唯一时回显后直接执行）
- 「任务做完了，归档并提交」→ AI 先归档与沉淀、后提交，归档文件与代码变更同一 git 提交
- 「现在有哪些没做完的任务」→ AI 会跑总览给你
- 会话收尾说「会话要结束了，把结论记下来 / 今天先到这」→ AI 全量回放本会话 → 先给你核对任务清单 → 逐条落盘归档 + 规范沉淀（1.7.0 新增技能）
- 新会话开头说「恢复上下文 / 上次做到哪了」→ AI 读 active 全部与近期归档，接上上次现场（1.7.0 新增技能）
- 发现历史任务时间不准时说「修正历史任务时间」→ AI 取证给你逐条确认后修正（1.8.0 新增）

**配好之后要管多少？**日常零操作：建档、校验、归档与规范沉淀全部由 AI 按全局规则自主完成，AI 干完会回报清单请你确认（防写错仓库文件的安全设计，不是操作负担）。仅三个时刻需要你出手：

1. **首次安装**：安装命令由你执行（AI 规则明确不自行全局安装）
2. **升级**：看到版本提示后执行升级命令并开新会话；在项目内再跑一次 `toolkit upgrade`，迁移旧工程与本机契约数据（自带预览与确认）
3. **工具不可用兜底**：AI 会把方案完整输出到对话，由你手动保存

**记录范围**：只沉淀工作产出（功能改动、结论、**决策及理由**——决策散在对话里会话一关就丢）；与产出无关的闲聊不记录；你明确说「把这句记下来」时 AI 照记。

前提是 AI 侧已装 skills（见下文「关于 AI 技能包」）。术语对照：AI 说「建档」= 创建任务文件；「归档」= 移入任务区 `archive/`；「check」= 语法与规范校验。

## 不想把任务区放项目里

配置 `"task": { "dir": "../my-tasks-repo" }` 指向独立仓库（或每次用 `--dir` 传参）。多个项目共用一个工作区根时，各项目指向共享根下的独立子目录（如 `../.toolkit/task/web`），避免任务与归档混放。详见 [配置参考 · 校验与任务区](./config/check-tasks) 与 [多目录与工作区](./multi-project#多项目共用一个任务根)。

## 完整安装

> 环境要求：Node.js >= 18.17.0（Node 18 已 EOL，仅保证可运行）。

**官方推荐：全局安装。**工具全局装、技能全局装（见下文 skills 安装），所有项目开箱即用，每人只需安装与升级各一次。团队一致性靠纪律而非逐项目安装：约定锁定全局版本 `pnpm add -g @fxri/toolkit@X.Y.Z`，下个稳定版全员统一执行升级命令。

方式二 devDependency 受支持，适用于无全局安装能力或需要仓库自包含的场景；两者并存时项目内安装优先；方式三用于零安装试用。本工具面向任意本地项目目录，不绑定语言、框架与包管理器；git 只提供自动选仓等增强（无 git 见下文）。

### 方式一：全局安装（官方推荐）

```bash
pnpm add -g @fxri/toolkit      # pnpm（bin 落在 pnpm home，不受 nvm 切版本影响）
npm add -g @fxri/toolkit       # npm（bin 硬链在 Node 目录，切版本需重装）
yarn global add @fxri/toolkit  # yarn 1.x；2+ 无全局安装，改用 yarn dlx
bun add -g @fxri/toolkit       # bun
```

升级用同一条安装命令即可。各包管理器的全局安装语法并不统一（yarn 1.x 是 `global add`，2+ 没有全局安装），上表按管理器列出可直接复制的命令。

配合全局技能分发（`toolkit skill install`）与全局规则组合（`toolkit rule compose`），一次配置所有项目直接可用。

适合统一管理多个项目：每人装一次、升级一次，所有项目同时跟上版本。

⚠️ 使用 nvm/fnm 等切换 Node 版本的工具时，npm 的全局包**绑定在安装时的 Node 版本上**，切版本后会「消失」。重新执行安装命令即可（pnpm 全局目录独立于 Node 版本，或用方式三规避）。

### 方式二：项目 devDependency（受支持，官方推荐全局安装）

```bash
pnpm add -D @fxri/toolkit
```

- 适用于没有全局安装能力的包管理器（yarn 2+ 等），或需要仓库自包含的 CI
- 装后命令前加 `pnpm exec`（npm 用户 `npx toolkit`）；两者并存时项目内安装优先；本方式不解决版本一致性，团队仍应锁定同一个全局版本

没有全局安装的包管理器（yarn 2+ 等）：`yarn add -D @fxri/toolkit` 后跑 `yarn toolkit skill install --scope project`，技能真源放在 `<仓库根>/.agents/skills/`，随仓库一起入库、队友 clone 后即可使用；临时执行可用 `yarn dlx @fxri/toolkit <命令>`。技能落点与包管理器的「全局」概念无关，换管理器不影响技能位置。

### 方式三：不安装、临时执行

```bash
pnpm dlx @fxri/toolkit task  # pnpm
npx @fxri/toolkit task       # npm / yarn
bunx @fxri/toolkit task      # bun
```

零安装先体验。⚠️ 首次执行有下载耗时，且每次都解析最新版本，不适合高频使用。

### 安装方式对比

|    | 方式一全局（官方推荐） | 方式二 devDep | 方式三临时执行 |
| --- | --- | --- | --- |
| 团队版本一致 | ✅ 约定锁定全局版本，统一升级 | ⚠️ 逐项目升级，负担随项目数增长 | ❌ 总是最新，无法锁定 |
| 离线可用 | ✅ | ✅ | ❌ |
| nvm 切版本影响 | npm ⚠️ 需重装；pnpm ✅ 不受影响 | 无 | 无 |
| 适合场景 | 所有场景（默认） | 无全局安装能力 / CI 自包含 | 一次性试用 |

### 无 git / 无包管理器

- **无 git**：项目根退化为项目标志目录或当前目录；`.toolkitrc.json`、`FX_TOOLKIT_PROJECT`、`--project` 都能划边界，建档、校验、归档照常。
- **无包管理器**：CLI 无法安装，只用技能即可（纯 Markdown、零依赖，AI 按技能流程手工建档与归档）。

### 关于 AI 技能包（skills）

本工具的完整工作流已沉淀为零依赖的 Agent Skills（纯 Markdown 规范），**skills 可以独立工作，不装 CLI 也能让 AI 按同一套规范建档、校验、归档**；CLI 提供的是自动校验、自动归档等加速。

- 推荐两者都装，体验最完整
- 只装 skills：AI 仍能跑通全流程（手工执行规范步骤）
- 只装 CLI：人可以用，但 AI 侧没有规范指引

安装 skills（一条命令，随 CLI 同批分发）：

> 快速接入用 `toolkit setup` 一步完成技能与规则；下面是分面与开关的进阶用法。

```bash
toolkit skill install                  # 全局分发（推荐；技能随包分发，与 CLI 同一发布批次）
toolkit skill install --scope project  # （可选、不推荐）项目面分发：技能随仓库入库、队友 clone 即用
```

- **默认**：软链真源，链接创建失败自动降级副本；`--yes` 跳过交互
- **作用域**：`--scope` 缺省按 CLI 安装位置判定；`~` 不作为项目根，用户主目录下按全局面处理，项目面请进仓库执行
- **分面与开关**：`status` 查现场、`uninstall` 卸载；`--mode package` 纯包管理器模式、`--no-skills` 仅本次零装
- **外部来源**：`--source <name|path>` 临时纳入（已登记来源名、目录或 Git 地址），`--save` 登记为永久来源

也可用上游安装器（技能走 GitHub 拉取，与 CLI 两条供应链，易版本漂移）：`pnpm dlx skills add fxri-net/toolkit --global`。完整选项与现场体检见 [完整攻略 · AI 技能包](./guide/skills#ai-技能包-skills)，命令契约见 [技能分发](./cli/skill)。

GitHub 拉不下来？国内网络走 [Gitee 镜像渠道](./faq/install#国内网络优先走哪条渠道)，内网 / 离线安装见 [FAQ · 内网或离线环境怎么装](./faq/install#内网或离线环境怎么装)。

## 几个术语，先说人话

如果你还没深入研究过 AI 编程生态，这张表先把几个词说清楚（都懂可直接跳过）：

| 术语 | 说人话 |
| --- | --- |
| AI 编程助手 | 装在编辑器里能帮你写代码的工具，如 Trae、Claude Code、Cursor |
| agent | 能自己读文件、跑命令、多步干活的 AI 助手（不是一问一答的聊天机器人） |
| skills（技能） | 给 agent 看的「岗位说明书」：一份 Markdown 文件，写清楚某类工作该怎么做。agent 遇到对应任务时自动照着执行 |
| MCP | agent 连接外部工具的通用插口（本工具不依赖它，知道有这回事即可） |
| CLI | 命令行工具，就是本文的 `toolkit` 命令 |
| 归档 | 把已完成的任务文件从「进行中」目录挪进「已归档」目录，像账本结账 |

一句话关系：**skills 教 AI 怎么做，CLI 帮人（和 AI）做得快**。

## 只想在部分项目生效

默认全域生效：装了全局技能后，所有项目都会命中。需要收窄时用 `toolkit scope`：

```bash
toolkit scope status               # 先看当前目录是否生效、命中的规则与来源
toolkit scope                      # 交互菜单：设范围、管目录、切换配置层
toolkit scope allow ~/work --tree  # 覆盖 ~/work 及其下所有项目（切到 allowlist 模式）
toolkit scope allow --paths ~/work --skill fxri-plan-review --delivery gated # 按策略规则收口
toolkit scope deny --paths ~/work --skill fxri-base-encoding # 排除指定技能
toolkit skill mount ~/work         # 在父目录下的项目里做项目面安装（技能物理落在仓库内）
```

- 旧 `activation` 字段的判定顺序：排除规则 → 排除标记 → 启用标记 → git 远端 → 白名单；不配置即全域生效
- 策略规则（条件 + 技能维度）依次比较配置层、具体度、`deny` 优先于 `allow`、后写覆盖，最后只取唯一命中；旧字段会编译成同层策略，再一起参与比较
- 需要「技能壳还在、正文只在激活项目加载」时，用 `skill.delivery` 规则或 `skill install --gate`；矩阵限制的技能会自动如此。要绝对干净则用 `skill mount`
- 命令契约见 [作用域](./cli/scope)，配置字段见 [作用域配置](./config/activation)

## 配置全局规则

> 快速接入已由 `toolkit setup` 覆盖；本节是单独组合、手动入口与后续更新的进阶用法。

全局规则会整段进入 Agent 上下文，按需组合、只留当前需要的模块：

```bash
toolkit rule compose         # 交互选模块 → 复制文本 → 多选要同步的 Agent（不选即仅复制）
toolkit rule compose --copy  # 仅复制到剪贴板，不写文件
toolkit rule apply           # 已配置后更新真源并刷新落点
toolkit rule remove          # 无参 TTY 多选移除本工具落点，默认保留真源
```

- 预设：`minimal`（极简）/ `recommended`（推荐，默认）/ `full`（全量）；也可选「自定义」逐项勾选
- 非交互环境（脚本 / CI）用 `--preset` 或 `--module`；`toolkit rule list` 查看模块、真源与落点状态
- `rule compose` 交互模式默认先复制文本，再让你选择同步到哪些 Agent；不选即仅复制，可粘贴到 GUI-only Agent 的全局规则入口（如 Trae 的规则设置、Cursor 的全局 Rules），入口以各工具官方文档为准
- 后续更新运行 `toolkit rule apply`；`rule remove` 只摘除本工具写入的落点，不删用户文件
- 也可在文档站 [规则组合器](./rules/) 里勾选模块后一键复制

## 相关页面

- 参考：[适用场景](./scenarios) · [操作手册](./handbook) · [完整攻略](./guide/) · [CLI 参考](./cli) · [配置参考](./config) · [常见问题](./faq/)
