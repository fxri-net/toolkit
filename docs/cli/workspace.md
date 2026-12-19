---
title: 工作区（workspace）
---

# 工作区（workspace）

> 按会话查看项目清单、项目根与项目上下文（任务区、项目公约入口、规则文件、项目面技能）。默认只读；`init` 是唯一写入口，用于生成/刷新根路由壳。

## 用途与场景

- 多仓 / 多层目录：容器会话里先看清有哪些项目、各自初始化到哪一步
- 准备改某个项目：先取到它的项目根；跨项目时按目标路径读项目公约生效链（`toolkit charter context`），不必重开会话
- 排查「规范为什么没生效」：确认项目内是否真有 `AGENTS.md` / `.trae/rules` 与 `.toolkit/charter/index.md` 索引
- 让容器会话知道「在哪个项目就按哪个项目规范」：用 `workspace init` 生成根路由壳
- 工作区根执行 `task init` / `task check` 时逐仓读取各自的 `task.dir`；共享任务根下按项目分别初始化与汇总

## 常用命令

```bash
toolkit workspace                        # 容器列项目清单；项目内打印项目根与来源
toolkit workspace open ../api            # 输出项目根与会话切换指引
toolkit workspace open                   # 容器按唯一信号给出唯一项目，多候选时列清单
toolkit workspace context                # 当前项目上下文（容器内逐项目输出）
toolkit workspace context --format json  # 统一信封，供 AI / 脚本消费
```

```bash
toolkit workspace init                       # 生成/刷新根路由壳（按当前 agent）
toolkit workspace init --dry-run             # 只预览，不写盘
toolkit workspace init --agent claude --yes  # 显式指定 agent 并写入
```

```bash
toolkit workspace init --check  # 只读检测是否过期
```

```bash
toolkit workspace init --adopt  # 把带 .git 的根声明为容器
```

## 带 .git 的容器（--adopt）

根目录带 `.git` 但仍要管理下级项目时，用 `workspace init --adopt` 创建 `.toolkit-workspace.json`：

- 标记优先于 `.git`，toolkit 按容器处理，根自身 `.git` 不计入项目；
- 只创建标记，不生成根路由壳；随后再跑 `workspace init`；
- 无下级项目时拒绝；非 TTY 需 `--yes`；
- 标记 JSON 非法或版本过高时报错，不静默当项目；
- 误建的空 `.git` 也可直接删除（不可逆，需授权）。

## 漂移检测（--check）

`workspace init --check` 只读重算期望区块并与磁盘比对，不写任何文件：

- 内容漂移 / 缺失 / 标记损坏 / 版本落后：退出 `1`，提示重跑 `workspace init`。
- 当前 agent 指针缺失、项目发现触顶、存在不可读目录（`projects-unreadable`）：仅告警，退出 `0`，避免团队不同 agent 互相卡 CI。
- 容器根是项目或没有项目：不适用，退出 `0`。
- 区块版本高于当前 toolkit：仅告警、不覆盖。

## 生成根路由壳（init）

`init` 生成根 `AGENTS.md` 的 `toolkit-workspace` 区块，并按当前 agent 只生成对应薄指针；区块只含路由与纪律，不含任何项目规范正文。

| agent | 薄指针 |
| --- | --- |
| Trae / Trae CN | `.trae/rules/toolkit-workspace.md` |
| Claude Code | `CLAUDE.md` 区块 |
| GitHub Copilot | `.github/copilot-instructions.md` 区块 |
| Gemini CLI | `GEMINI.md` 区块 |
| Codex / 未识别 | 无（直接读 `AGENTS.md`） |

- 识别优先级：`--agent` > `FX_TOOLKIT_AGENT` > `workspace.agent` 配置 > 会话变量 > 项目目录 > home 配置目录 > 未识别。
- 显式 / 环境变量确认的 agent 会写入全局 `workspace.agent`；该键仅允许全局 / 本地层，项目层写入会被拒绝。
- 区块内 `schemaVersion: 1.0`；结构变更才升版，项目增删不升版。
- 根路由块与薄指针采用触发式文案（触发条件 + 动作 + 不适用于），不点名 toolkit 能力或命令；共享入口（根 `AGENTS.md` 与各 agent 薄指针）前置写入：无区块时置于文件顶部，已有区块原位更新，区块不在顶部按漂移处理。
- agent 取值统一为注册表 name（`claude-code`、`github-copilot`、`gemini-cli`），旧别名 `claude`、`copilot`、`gemini` 兼容；薄指针目标从统一注册表 `workspace` 适配器读取。
- 只更新当前 agent 的区块，不删除其他 agent 指针；区块外用户内容保留。
- 未识别时只写 `AGENTS.md` 并提示 `--agent`；非法值直接报错，不静默回落。

## 输出内容

| 字段 | 含义 |
| --- | --- |
| 项目根 / 依据 | 与 `toolkit status` 同一判定真源（git 工作树 / 项目配置 / 项目标志目录 / 多仓工作区 / 当前目录） |
| 任务区 | 按项目根解析的 `.toolkit/task`（尊重 `task.dir`；兼容期也认旧 `.tasks`）与是否已初始化 |
| 项目公约 | `.toolkit/charter/index.md` 是否存在；只给入口，不读正文 |
| 规则 | 根 `AGENTS.md` / `CLAUDE.md` / `.cursorrules` 与 `.trae/rules/*.md` 的文件清单 |
| 项目面技能 | 已存在的项目级技能目录（`.agents/skills` 等） |
| 当前 agent 技能目录 | 显式 / 配置 / 会话变量可确定 agent 时，给出其项目技能目录与是否存在；缺失时提示 `task init` 补齐 |
| 未识别 agent | 给不出具体目录时，只报已登记项目技能目录的总数与未创建数，并提示用 `workspace.agent` 或 `FX_TOOLKIT_AGENT` 指定；不按 home 猜测 agent |

## 参数

| 参数 | 说明 |
| --- | --- |
| `open [project]` | 指定项目路径；缺省取当前目录。容器多候选时列清单，不置失败退出 |
| `context` | 只读上下文；容器内逐项目输出，单项目输出自身 |
| `init` | 生成/刷新根路由壳；`--adopt` 声明带 `.git` 的容器，`--check` 只读检测，`--dry-run` 预览，`--yes` 非交互写入，`--agent` 指定平台 |
| `--format <format>` | 仅支持 `json`；非法值报错并按失败退出 |
| `--project <path>` | 全局参数，指定项目根；与 `context` 同用 |

## JSON 契约

顶层为统一信封（字段定义见 [输出约定](../cli#输出约定)），`data` 字段：

| 字段 | 内容 |
| --- | --- |
| `root` / `source` | 会话起点解析出的项目根与来源 |
| `projects[]` | 逐项目上下文：`root` / `source` / `gitRoot` / `taskDir` / `initialized` / `charter` / `rules[]` / `skillDirs[]` |

`projects[]` 另含 `agentSkillDir` / `agentSkillDirMissing`：当前 agent 的项目技能目录与是否缺失；未识别 agent 时前者为 `null`，另带 `agentSkillCandidates[]`（逐条 `dir` / `agents[]` / `exists`）。

`workspace init` 的 `data` 另含：`agent` / `detectedBy` / `schemaVersion` / `projects[]`（`name` / `entry`）/ `files[]`（`path` / `action`）/ `written` / `skipped[]`（不可读目录的 `dir` / `code`）；`--dry-run` 时附 `agentsContent` / `pointerContent`。

`--check` 的 `data` 含 `state`（`up-to-date` / `drift` / `missing` / `not-applicable`）与 `issues[]`（`code` / `level` / `message`）。`--adopt` 的 `data` 含 `adopt` / `root` / `marker` / `projects[]` / `written`。`workspace context`、`--check` 与 `--adopt` 同含 `skipped[]`（不可读目录的 `dir` / `code`，无则空数组）。

⚠️ 文本模式把 home 前缀折叠为 `~/…`；`--format json` 保留绝对路径供脚本定位。

## 边界

⚠️ 规范与写入的归属单位是**目标项目**，不是会话根：同一会话可跨项目操作，规范按被操作对象所属项目分别适用，不把一个项目的规范套到另一个项目。会话根本身是项目时按该项目生效；容器会话按只读汇总使用（写命令仍会按唯一信号自动选仓，显式 `--project` 更稳）。`workspace open` 只打印项目根与指引，不改变当前会话；跨项目时按目标路径读项目公约生效链，目标路径变化时重读。

⚠️ `workspace` 默认只读，`init` 是唯一写入口；它只写根 `AGENTS.md` 区块、当前 agent 薄指针与容器标记，不落任务 / 配置产物。根级 `AGENTS.md` 只放路由与纪律，不放任何项目的条文；项目规范只住项目内。`workspace context` 只列项目公约入口与文件清单，不把任何项目的正文带进容器上下文。容器裸命令会在项目清单后追加「任务概览」：按项目列出进行中 / 阻塞任务与计划标识，便于跨仓对照，同样只读。

## 相关页面

- 参考：[CLI 参考](../cli) · [整体状态](./status) · [作用域](./scope)
- 指南：[多目录与工作区](../multi-project) · [适用场景](../scenarios)
