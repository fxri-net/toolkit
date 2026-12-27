---
title: 全局规则（rule）
---

# 全局规则（rule）

> 规则正文只保留一份真源，再按 Agent 落点同步：`rule compose` / `rule apply` 负责生成与写入，`rule remove` 只移除本工具产物，`rule compose --copy` 保留仅复制通道。

## 用途与场景

- 全局规则会整段进入 Agent 上下文，可按需组合模块（清单见 [全局规则](../rules/)）。
- 预设：`recommended`（推荐，默认：`role` + `core` + `output` + `workflow` + `commit`，多数项目从零起步）、`full`（全部 6 个模块，适合已启用技能统计）。
- `usage` 仅在规则通道（`usage.channel=rule`）下需要；已启用 Hook 通道的项目可不采用，上报由 Hook 自动完成。
- 交互选择时每项附一行说明；显示名、模块清单与适用面取自 `templates/rules/ruleset.json`，与文档站组合器同源。
- 组合更新时间取所选模块的**最新锚点**；选择与顺序可缓存在 `~/.toolkit/cache/rules-selection.json`。

### 真源、状态与备份

| 内容 | 路径 | 说明 |
| --- | --- | --- |
| 真源 | `~/.agents/rules/toolkit-global-rules.md` | 全局规则正文的唯一来源，内容等于所选模块的组合结果 |
| 状态 | `~/.agents/.toolkit-rules.json` | 记录真源哈希、包版本、模块列表，以及各落点的路径、形态与备份位置 |
| 锁 | `~/.agents/.toolkit-rules.lock` | `apply` / `remove` 共用的运行时互斥；陈旧锁按 5 分钟与同机 pid 判定接管 |
| 备份 | `~/.toolkit/backup/rules/<时间戳>/` | 接管旧规则、覆盖手改文件或移除副本前写入，按 Agent 分子目录保留原文件名 |

以后更新只改真源：链接与引用型落点自动生效，渲染与副本型落点由下一次 `rule apply` 刷新。

## 落点形态

| 形态 | 适用对象 | 目标写法 | 更新方式 |
| --- | --- | --- | --- |
| `link` | 有专用规则文件的 Agent | 目标是指向真源的链接；POSIX 软链，Windows 先试软链再硬链 | 改真源即生效 |
| `import` | 支持 `@path` 的共享记忆文件 | 共享文件里一行 `@../.agents/rules/toolkit-global-rules.md` | 改真源即生效 |
| `render` | 必须带 frontmatter 的规则文件 | 带固定 frontmatter 的副本（如 Grok Build 桌面版 `.mdc`） | `rule apply` 刷新 |
| `block` | 固定共享入口文件 | 入口文件内的 `toolkit-rules` 托管区块，保留区块外用户内容 | `rule apply` 刷新区块 |
| `frontmatter` | 应用会改写 frontmatter 的专用规则文件 | 保留目标现有 frontmatter，只替换规则正文（如 WorkBuddy Code） | `rule apply` 刷新正文 |
| `copy` | 链接与引用都不可用的专用文件 | 内容副本 | `rule apply` 刷新 |
| `manual` | GUI 设置、数据库或未核实入口 | 不写文件，只给入口 | `rule compose --copy` 手动粘贴 |

首批已核实的 Agent：Trae、Trae CN、Claude Code、Gemini CLI、Qwen Code、Codex、OpenCode、Cline、Kiro、WorkBuddy Code、Copilot CLI。Grok Build 桌面版（原 Cursor）待实测，按渲染副本处理。Devin Desktop（原 Windsurf）走单文件托管区块，规则正文超过 6000 字符时阻断，不截断。

WorkBuddy 全局规则面暂无已核实文件入口，列手动。Cline、Kiro 按公开配置登记，未实测；Qwen Code 的 `@` 引用已在官方记忆文档核实。完整清单与手动入口见 [全局规则 · 怎么落地](../rules/#怎么落地)。

## 常用命令

```bash
toolkit rule list             # 模块、预设、缓存、真源与 Agent 落点状态
toolkit rule compose          # 交互选模块 → 复制文本 → 选择同步到哪些 Agent
toolkit rule compose --copy   # 仅复制到剪贴板，不写文件
toolkit rule compose --preset full --out rules.md # 只写指定文件，不写 Agent 落点
toolkit rule apply            # 更新真源并刷新已配置落点
toolkit rule apply --dry-run  # 只预览真源与落点动作
toolkit rule apply --agent trae-cn --agent claude-code
toolkit rule apply --all-agents --yes
toolkit rule apply --preset full
toolkit rule remove                  # 无参 TTY 多选移除已配置落点
toolkit rule remove --agent trae-cn --dry-run
toolkit rule remove --all-agents --yes
toolkit rule remove --all-agents --purge-source --yes
toolkit rule reset  # 只清组合缓存
toolkit rule check  # 校验模块与规则页的更新锚点（只报不改）
toolkit rule sync   # 只同步项目内提交规则 .trae/rules/git-commit-message.md
```

无参且处于 TTY 时进入交互（预设 / 自定义 → 复制 → 落点多选）；非 TTY 或显式传 `--preset` / `--module` 时保持确定性输出，供脚本使用。交互选择与显式 `--preset` / `--module` 都会写入缓存，下一次 `toolkit rule compose` 以缓存为默认勾选；只需要一次产物、不想改默认组合时加 `--no-cache`。

## 组合与交付（compose）

1. 选择预设或自定义模块，组合文本输出到 stdout。
2. 交互模式先把文本复制到剪贴板，再询问「同步到哪些 Agent 的全局规则？」。
3. 多选只默认勾选已配置落点，新增默认不勾；不选或按 ESC 即仅保留剪贴板复制，可手动粘贴到 GUI-only Agent。
4. 选完 Agent 后先展示「将同步全局规则：」预览：真源、各落点动作与路径、接管或替换的备份路径、状态文件与备份目录；确认后才写盘，ESC 只跳过写入，Ctrl+C 才按取消退出。

`--copy` 只复制文本，`--out` 只写文件，两者都不写 Agent 落点；`--copy` 与 `--out` 不能同时使用。非 TTY 或显式 `--preset` / `--module` 时不进入落点多选，行为与旧版一致。

## 子命令与选项

| 子命令 | 说明 | 主要选项 |
| --- | --- | --- |
| `list` | 列出模块、锚点、预设归属、当前缓存，以及真源与 Agent 落点状态 | `--format json` |
| `compose` | 组合输出；交互模式复制文本并可选同步 Agent | `--preset`、`--module`（可重复 / 逗号分隔）、`--no-anchor`、`--out`、`--copy`、`--no-cache`、`--dry-run` |
| `apply` | 更新真源并同步到所选 Agent；已配置替换、未配置新增 | `--agent`、`--all-agents`、`--preset`、`--module`、`--no-anchor`、`--force`、`--dry-run`、`--yes` |
| `remove` | 移除本工具写入的全局规则落点，默认保留真源 | `--agent`、`--all-agents`、`--force`、`--purge-source`、`--dry-run`、`--yes` |
| `reset` | 清除组合缓存 | — |
| `check` | 校验 `templates/rules/*.md` 与 `docs/rules/*.md` 的更新锚点：格式合法且页面锚点等于所含模块最大值 | `--cwd`、`--format json` |
| `sync` | 只把 `commit` 模块同步到项目内 `.trae/rules/git-commit-message.md` | `--yes`、`--dry-run` |

### 同步（apply）

- 组合取值：显式 `--module` > `--preset` > 组合缓存 > 推荐组合 `recommended`；`--module` 与 `--preset` 不能同时使用。
- 目标取值：TTY 交互可多选，默认只勾已配置落点。非交互必须显式给出 `--agent` / `--all-agents` 并加 `--yes`；`--agent` 指定单个或多个，`--all-agents` 处理本机已检测到的全部可写落点。
- 默认只勾选已配置落点，新增落点默认不勾；`--force` 才接管链接指向别处、渲染副本 / 区块被手改、含用户内容的目标等冲突，写入前先备份原内容。
- 预览逐个列出真源路径与动作：新增、替换、接管、追加引用、追加区块、已是最新、跳过（含用户内容）、跳过（超限）或冲突。
- 非 TTY 必须同时给出 `--yes` 与 `--agent` / `--all-agents`，否则按无交互退出码结束；`--dry-run` 只预览，不写盘。
- 真源先写；单个落点失败逐项告警并以非 0 退出，其余落点保留，可重跑。真源内容未变、链接正确、引用行已存在或副本哈希一致时跳过写入。

### 移除（remove）

- 无参 TTY 进入多选，只列已配置落点且默认全部不勾；`--agent` / `--all-agents` 供脚本与非交互使用。
- 链接 / 硬链只摘除链接，不动真源；目标已被换成普通文件或指向别处时默认冲突，`--force` 备份后移除。引用行只删除状态里记录的那一行；删除后文件为空时先备份再移除空文件。
- 渲染副本 / frontmatter 正文 / 托管区块哈希与状态一致才删除；手改内容默认冲突，`--force` 备份后移除。
- 未被 `apply` 写入的落点不在状态里，`remove` 不会处理；需要停止使用时按各 Agent 入口手动删除。
- `--purge-source` 仅在全部落点移除后删除真源与状态；仍有落点保留时只移除所选落点。
- 非 TTY 同样必须同时给出 `--yes` 与目标选择；`--dry-run` 只预览。

## 旧 Trae 规则迁移

首次 `apply` 会逐落点检查：无文件则新增；已有本工具链接 / 引用则同步；已有旧 `compose` 产物（首行是规则更新时间锚点，且每个二级标题段与已知模块正文逐段一致）则备份后接管。签名按模块正文的二级标题与正文比对，不使用规则集显示标题，`工作流` / `技能使用情况（必做）` 这类历史标题也能识别；用户在任意章节追加或改写内容后不再判为旧规则。

已登记落点旁仍有遗留旧规则文件时，`apply` 会预览接管旧文件并移除新建登记；旧文件先备份。已登记落点被用户替换或不是链接时列冲突，不自动删除。

以 `~/.trae-cn/user_rules/rule-*.md` 为例：

1. 识别为旧 `compose` 产物后，备份到 `~/.toolkit/backup/rules/<时间戳>/trae-cn/<原文件名>`。
2. 把原文件替换为指向真源的链接；Windows 用硬链。
3. 保留原文件名，Trae 的规则列表身份不变，不会多出第二条重复规则。
4. 文件含用户内容或追加内容、或同目录命中多个旧规则文件时列冲突 / 手动，不删除、不改写用户内容；显式 `--force` 时先备份原文件再接管。

## 边界与注意

- **Windows**：文件软链需开发者模式或管理员权限，失败自动转硬链；硬链要求同卷，跨卷或不支持时降级副本并告警。编辑器原子替换会断开硬链，`rule apply` 检测 inode 不一致后修复。
- **共享文件**：只加一行精确引用，保留 BOM、行尾与用户内容；引用路径按落点文件到真源计算相对路径，跨盘符用绝对路径；`remove` 只删该行。
- **上限**：逐 Agent 的字符上限写入落点注册表（如 Devin Desktop 6000 字符），超限阻断并提示，不静默截断。
- **手改**：真源、渲染副本、frontmatter 正文或托管区块被手改时默认冲突，`--force` 覆盖或替换前先备份原内容；链接本身不复制内容，无手改问题。
- **安全**：只写注册表登记的 Agent 路径，拒绝目录当文件与路径穿越，不删除未登记文件。
- **落点合并与备注**：同路径落点按路径合并为一条，选项文案为 `<路径>（<支持 agent 的显示名>）`；`--agent <name>` 按 agent 名解析到对应落点。
- **失败与并发**：真源写失败即中止，不碰落点；`apply` / `remove` 共用 `.toolkit-rules.lock`。
- `list` / `check` 的 `--format json` 走统一信封（字段见 [输出约定](../cli#输出约定)）：`rule list` 的 JSON 增加 `source`（路径、是否存在、哈希、模块）与 `targets`（各 Agent 落点状态）；`check` 的锚点问题同时映射到顶层 `issues`，存在 error 级问题时 `code` 为 `422`、`extend.exitCode` 为 `1`。
- `rule reset` 只清组合缓存，不影响真源、状态与落点；需要移除落点用 `rule remove`。
- `usage` 模块与 `toolkit rule compose --module usage` 同源；原 `toolkit usage rule` 已移除，替代写法即此命令。
- 模块正文是唯一真源（`templates/rules/`）；文档站各规则页与 `--preset full` 的组合结果由测试锁定逐字一致。

### 项目内提交规则快照（sync）

`rule sync` 与用户级全局规则无关，只写项目内 `.trae/rules/git-commit-message.md`（当前只有 Trae 需要项目内提交规则）。文件首部记录 `generated_by` 版本与正文摘要，正文与 `commit` 模块逐字一致（不含首行更新时间锚点），生成说明行不进可复制块。

- 无差异：只输出「已是最新（版本 X）」，不提问、不写盘
- 有差异：先给目标路径、当前版本、最新版本与 `+N −M` 差异摘要，再按「写入最新版本 / 保留当前文件 / 查看完整内容」处理，不默认写入
- 文件被手改（正文摘要与记录不符，或文件不是本命令生成的）：提示「与上次生成内容不一致」，默认停在「查看」
- 文件不存在：询问是否创建
- `--dry-run` 只显示差异与将创建的目标，不写盘
- `--yes` 为显式选择直接写入；非 TTY 且无 `--yes` 按无交互退出码结束
- 不挂自动化：不进 `prepare` 钩子、不进 `init` 默认流程；漂移由 `toolkit status` 只提示、不改文件

## 相关页面

- 规则：[全局规则](../rules/) · [AI 全局规则](../rules/ai) · [技能使用情况规则](../rules/usage)
- 参考：[CLI 参考](../cli) · [缓存目录](../config/cache)
