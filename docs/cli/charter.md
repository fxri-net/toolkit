---
title: 项目公约（charter）
---

# 项目公约（charter）

> 项目公约（Charter）的读取路由、显式初始化、表格与索引单元格归一、只读体检、只读兜底指针与旧数据迁移。数据固定在项目根 `.toolkit/charter/`，按目标路径祖先链分层生效；路由与体检只读，不自动初始化。

```bash
toolkit charter context --path . --format json # 只读：解析生效链与索引条目（JSON 输出）
toolkit charter context --path src/app.ts --topic docs # 只读：返回各层命中的 docs 分册原文
toolkit charter init --dir ./repo     # 显式初始化：在指定项目目录建 .toolkit/charter/ 的 index.md 与 history.md 骨架
toolkit charter format --check        # 只读校验形态与单元格；需归一时退出码 1
toolkit charter format --dry-run      # 预演：只报告将归一的文件与行数
toolkit charter status --path ./repo  # 只读体检：公约层、索引与形态、旧任务区公约残留、旧版规范入口壳与忽略规则
toolkit charter status --format json  # JSON 输出：层、条目、主题分册、体检项与结论
toolkit charter sync --agent claude-code --yes # 可选：为指定 agent 写入只读兜底指针
toolkit charter sync --check          # 只读检测已启用兜底指针的漂移
toolkit charter upgrade --dry-run     # 预演：旧任务区公约迁移到 .toolkit/charter/ 并清理旧版规范入口壳
toolkit charter upgrade               # 执行旧数据迁移（保留条目、历史与退休记录）
```

裸 `toolkit charter` 打印本域帮助（列出 6 个子命令）。

| 子命令 | 行为 |
| --- | --- |
| `context` | 按目标路径解析生效链与索引条目，`--topic` 返回各层命中分册原文；默认只读 |
| `init` | 显式初始化 `.toolkit/charter/` 的 `index.md`（标题下的两行说明、端清单与索引）与 `history.md` 骨架；必须用 `--dir` 指定目标目录 |
| `format` | 归一公约表格紧凑形态与索引表可确定单元格（链接化 / 去包裹 / 去引号）；`--check` 只读校验，`--dry-run` 只报告不写盘 |
| `status` | 只读体检：公约层、索引与形态、旧任务区公约残留、旧版规范入口壳、AGENTS 指针块、gitignore 覆盖与兜底指针状态 |
| `sync` | 可选：为指定 agent 写入项目公约只读兜底指针；不自动创建，不默认全写；`--check` 只读检测漂移 |
| `upgrade` | 把旧任务区公约迁移到 `.toolkit/charter/` 并清理旧版规范入口壳；`--check` 与 `--dry-run` 只读 |

## 数据模型

- **固定位置**：项目公约在项目根的 `.toolkit/charter/` 下，与任务区目录配置 `task.dir` 解耦。公约是项目数据，应由 git 跟踪；被 `.gitignore` 覆盖时 `status` 会告警。
- **入口文件**：`index.md` 是唯一入口与权威，首行形态标记为 `<!-- toolkit-charter: v1.0 -->`。标题下固定两行说明（命中即读、无命中即止、跨层冲突取最内层，以及 `history.md` / `retired.md` 仅在审计或恢复时读），其后只设端清单与索引两节，索引表之后不设其他章节；只凭索引表判断适用哪些条文，再按归属读分册或单一事实源。
- **分册**：`common.md` 承载跨主题通用原则，其余按主题命名的 `.md` 为分册；分册名即归属名。索引表列固定为 `ID`、`规则`、`当前语义`、`归属`、`单一事实源`。
- **归档面**：`history.md` 记录语义演进，只追加、不改旧行。`retired.md` 是退休台账，冻结已作废条文退休时的语义与去向。
- **不自动生成**：`toolkit task init` 与 `toolkit init` 只建任务区，不创建项目公约，也不生成旧版规范入口壳或 AGENTS.md 指针块。公约只在显式 `toolkit charter init --dir <目录>` 或旧数据迁移时创建。

## 祖先链与分层继承

- **目标路径**：解析起点是目标路径；目标是文件时取父目录，目标是目录时取自身，目标不存在时取父目录。没有指定路径时默认当前工作目录。
- **向上遍历**：从起点目录起逐级检查每个祖先目录的 `.toolkit/charter/index.md`，凡存在都纳入生效链。该层缺少 `.toolkit/charter/index.md` 时，兼容期只读识别旧载体（旧默认 `.tasks/conventions/` 目录、`.tasks/conventions.md` 单文件，以及新默认 `.toolkit/task/` 与配置 `task.dir` 下的同名旧载体）为旧公约层并提示迁移；新旧载体并存时 `.toolkit/charter/` 始终优先，旧载体只读告警、不混入同层生效链。旧载体只读兼容将在 2.1 移除。
- **边界**：向上直到用户主目录（含）或文件系统根停止，不越出用户目录读取系统级目录。链只由目标路径的祖先决定，与会话根、git 仓库根无关。
- **叠加与冲突**：生效链按外层到内层排列，不冲突的层全部生效，外层提供通用基线、内层补充或细化；同一条文冲突时以最内层为准，各层文件不合并。
- **只读路由**：路由与读取不写盘、不创建目录、不自动初始化，没有公约即跳过。兄弟目录互不影响，不扫描子目录或其他仓库。

## 子命令细节

### 读取上下文（context）

- 参数：`--path <path>` 指定目标路径（默认当前目录），`--topic <topic>` 指定主题名称、分册文件名或条目 ID / 规则名，`--format json` 输出统一信封。
- `data` 含 `target`、`layers[]`（每层含 `dir`、`root`、`legacy`、`markerVersion`、`entries[]`）与 `topics[]`（`layer`、`file`、`content`）。
- 文本输出先生效链（外层到内层，逐层标注路径、版本与条目数），指定 `--topic` 时再按层输出命中分册原文全文，不截断、不合并。
- 旧载体层带「旧载体，建议迁移；旧载体只读兼容将在 2.1 移除」标注；找不到任何公约时明确回「未找到项目公约」，不伪装成功。

### 显式初始化（init）

- 参数：`--dir <path>` 必填，指定目标项目目录；省略时直接报错退出，不默认作用于当前目录或会话根。
- 在目标目录下创建完整的当前形态骨架：`index.md`（首行形态标记、标题、两行说明、端清单空表与五列空索引表）与 `history.md`（标题、元规则与演进记录表头）；返回 `dir`、`indexFile` 与 `created`。
- 目标目录不存在、目标不是目录或 `index.md` / `history.md` 已存在时，在写盘前报错退出，不覆盖、不半写。

### 形态归一（format）

- 扫描各生效层的 `index.md`、主题分册、`history.md` 与 `retired.md`（跳过 fenced code block），把表格行压成紧凑形态（单元格间单空格）。
- 索引表另做可确定单元格归一：单一事实源的可解析 `.md` 转为相对链接，归属去反引号与链接包裹，规则列去首尾引号；当前语义缺全角冒号或写成纯指针只告警不改写。
- 单一事实源支持 Markdown 链接、行内代码、裸路径及 `+`、顿号、逗号分隔的多个来源。链接目标相对索引所在目录解析；裸路径先按显式 `./`、`../`，再按项目根与公约目录兼容查找。链接显示文字不重复作为路径，同一目标只告警一次。
- 分册条文按 C-id 数值升序重排：只搬 `## C-<n>.` 整节（保留前言与代码块），幂等；`--check` 检出需重排时退出 1；`changes[]` 的 `reordered` 记录移动的条文标题原行号。
- 远端地址、页内锚点、通配符、绝对路径与 `<组织>/<项目>` 这类未填写占位符不做本地存在性检查；其他相对来源不存在时列入 `warnings` 只报不改，不写出死链。`history.md`、`retired.md` 与分册只做表格紧凑，不改单元格语义。
- 参数：`--path <path>` 指定目标路径（默认当前目录），`--check` 只读校验（需归一时退出码 1），`--dry-run` 预演，`--format json` 输出统一信封。
- `data` 含 `status`（`already-compact` / `needs-format` / `formatted`）、`target`、`files`、`changedFiles`、`changedLines`、`changes[]`（`file`、`lines`、可选 `reordered`）与 `warnings[]`。

### 只读体检（status）

- 参数：`--path <path>` 指定目标路径（默认当前目录），`--format json` 输出统一信封。
- 体检项覆盖：旧任务区公约残留（含 `toolkit charter upgrade` 迁移与 2.1 移除提示）、旧规范入口壳残留、`AGENTS.md` 旧指针块残留、`index.md` 缺失或形态异常、`.gitignore` 覆盖 `.toolkit/charter/`；索引完整性（ID 形态与重复、归属悬空、分册孤立、退休重叠、单一事实源断链、指向分册缺条文标题、通用条目仍指向 AGENTS.md）、`history.md` / `retired.md` 形态偏离、「当前语义」超长与索引表之后的其他章节与 `toolkit task check` 共用同一判据；新旧载体并存时提示。
- 分册条文顺序按 C-id 数值升序检查：乱序由 `charter status` 与 `task check` 软告警，`charter format` 可归一。
- `data` 含 `initialized`、`target`、`layers[]`（`dir`、`legacy`、`markerVersion`、`entries`、`topics[]`）、`items[]`（`level`、`scope`、`message`）、`warnings`、`summary` 与 `pointer`（`enabled`、`agents[]`、`drift[]`）。
- 文本首行给一句话结论，再列生效链、指针状态与逐条体检项；JSON 的体检项同时映射到顶层 `issues`。体检只读、不阻断，未找到公约且无待处理项时只回单条结论。

### 只读兜底指针（sync）

- 可选增强：官方推荐安装完整工具与技能；指针是兜底，先检测 `fxri-base-charter` 技能是否存在，存在则按该技能路由读取，不存在时才直接读 `.toolkit/charter/index.md`。
- 不自动创建：`charter init` 不写指针；`charter sync` 必须显式指定 agent（`--agent <name>` 可重复，或 `--agents <names>` 逗号分隔）；不默认全写。
- 无参数：TTY 多选 agent（默认全不选，ESC 取消，预览后确认）；非 TTY 报错给用法与可用 agent，退出码 2，不写文件。
- 写入前预览并确认；`--yes` 跳过确认（非交互写入必填）；`--dry-run` 只预览。
- `--check` 只读检测已启用指针的漂移：未启用退出码 0，漂移退出码 1。
- 指针内容：`toolkit-charter-pointer` 命名空间区块，采用触发式文案（触发条件 + 读取顺序 + 不适用于），含 `schemaVersion`、兜底入口路径与 `由 toolkit 生成` 归属；不含 toolkit 版本、能力清单、技能内部命令或技能正文。
- 目标矩阵：统一注册表 `schemas/agents.json` 的 `charterPointer` 适配器只作目录（`block` 共享入口写区块、`file` 专用规则文件、`render` 带 frontmatter 的渲染文件、`manual` 无文件入口）。
- 目标合并与备注：同路径目标按路径合并为一条，选项文案为 `<路径>（<支持 agent 的显示名>）`；通用入口（`AGENTS.md`）标注「通用」；`--agent <name>` 按 agent 名解析到对应目标。
- 同路径多 agent 去重，只写一次；未知 agent 报错并给可用列表；旧载体提示先 `charter upgrade`。
- 共享入口（`block`）前置写入：无区块时置于文件顶部，已有区块原位更新，保留用户内容与行尾；专用文件已存在且非本工具生成时冲突不覆盖；标记损坏报错不覆盖。
- `data` 含 `mode`（`sync` / `check`）、`target`、`charterRoot`、`dryRun`、`items[]`（`agent`、`agents`、`path`、`action` / `status`、`message`）、`written`、`skipped`、`failed`；`--check` 另含 `enabled`、`agents[]`、`drift[]`。

### 旧数据迁移（upgrade）

- 把旧版任务区公约迁移到项目根 `.toolkit/charter/`：支持 v1 单文件（任务目录下的 `conventions.md`）与 v2 / v3 目录（任务目录下的 `conventions` 目录），也支持自定义任务目录（`--dir`）。兼容期无参运行会定位旧默认 `.tasks/` 与新默认 `.toolkit/task/` 下的旧载体；旧载体只读兼容将在 2.1 移除。
- 保留条目、`history.md`、`retired.md` 与分册原文，只改路径与首行标记为 `<!-- toolkit-charter: v1.0 -->`；不按内容语义合并或重写条文。
- 同时清理旧版规范入口壳（项目级技能目录下的旧版规范入口壳目录）与 `AGENTS.md` 旧指针块，并清理旧任务区公约目录或单文件。
- 参数：`--dir <path>` 指定任务目录（默认按项目配置），`--check` 只读检查，`--dry-run` 预演，`--format json` 输出统一信封。
- `data` 含 `status`（`none` / `migrated` / `would-migrate`）、`taskDir`、`legacyDir`、`legacyFile`、`targetDir`、`actions[]` 与 `cleaned[]`。
- 找不到旧任务区公约时返回 `none` 并提示无需迁移；目标 `.toolkit/charter/index.md` 已存在时拒绝自动合并并报错退出，需人工确认（项目公约不自动合并，不因任务区默认迁移允许合并而改变）。

## 只读边界

- 只读操作：`context`、`status`、`format --check`、`format --dry-run`、`sync --check`、`sync --dry-run`、`upgrade --check`、`upgrade --dry-run` 均不写盘。
- 写操作只在显式 `init`、未带 `--check` / `--dry-run` 的 `format`、`sync`（显式指定 agent）与 `upgrade` 时发生，且仅作用于上述公约路径、旧版规范入口壳清理与指定 agent 的兜底指针。
- 扁平文本输出走 stdout，告警与失败提示走 stderr；`--format json` 走统一信封（字段见 [输出约定](../cli#输出约定)）。

## 相关页面

- 指南：[完整攻略 · 项目公约沉淀地](../guide/sessions#项目公约沉淀地) · [完整攻略 · 存量项目公约迁移](../guide/sessions#存量项目公约迁移)
- 参考：[CLI 参考](../cli) · [术语表](../glossary) · [升级迁移](./upgrade)
