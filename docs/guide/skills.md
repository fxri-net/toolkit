---
title: AI 技能包与项目级激活
---

# AI 技能包与项目级激活

## AI 技能包 skills

零依赖 Agent Skills（纯 Markdown），遵循 [Agent Skills 开放标准](https://agentskills.io)，可被 Claude Code、Cursor、Codex、Gemini CLI、Trae、DeepSeek Harness 等兼容 agent 按需加载。

| 技能 | 版本 | 用途 | 层级 |
| --- | --- | --- | --- |
| `fxri-base-adoption` | 0.1.66 | 概念目录与能力采纳：按动作域触发（整理历史、文档排序、多版本运行时验证等），读取概念清单，按场景给候选与成本 / 风险，用户选择后逐步引入 | optional |
| `fxri-base-encoding` | 1.3.7 | 文本编码：写脚本 / 配置 / 数据交换文本与跨进程 / 跨机器传递前按「生产者 × 消费者」定字节形态（临时任务同样适用），含非 ASCII 丢失 / 变形、乱码反查与首行报错 | optional |
| `fxri-base-safety` | 0.2.12 | 破坏性操作安全：方案阶段披露影响与不可恢复部分，执行前限定范围并预览，用户可见删除优先进回收站，误删后按止损与恢复顺序处理 | core |
| `fxri-plan-recap` | 1.8.17 | 会话收尾全量沉淀 + 规范沉淀 / 新会话三层恢复 / 历史任务时间批量修正；`task check` 告警的轻量处置（确认 / 拒绝）；汇报按打印 → 贴正文 → 仅展示一次 → `--shown` | core |
| `fxri-plan-review` | 1.2.23 | 复核已落档任务拆分：输出新增疏漏与建议，按 `直接落档` / `需要确认` / `仅作提示` 标记后续是否落档；新增落档完整性复核（最近几轮全覆盖、共识清单、规范复核）；跨任务治理盘点合并 / 冲突 / 废弃候选，只读清单，逐条裁决后落档 | core |
| `fxri-plan-task` | 1.14.123 | 方案落盘：七列计划表（执行方式 / 整表预建档 / 展示确认去重 / 最新哈希）→ 逐仓建档 → 校验 → 归档 → 规范沉淀；落档覆盖最近几轮细节并做规范复核；汇报先打印、贴正文后标记展示；纯整理任务不归档、完成后删档 | core |
| `fxri-release-changelog` | 1.4.52 | changesets 发版与多语言 CHANGELOG 维护；润色在各自文件内完成，禁止 consolidated-* 聚合文件 | optional |
| `fxri-test-tty` | 0.2.7 | 交互测试：PTY 驱动向导与多选，含断言清单 | optional |
| `fxri-writing-docs` | 0.3.24 | 文档写作与文档站规范：页面写作（结论先行、最短路径、参考与叙事分离、收件人与委托语、文案与表格可读性、标题形态）、分类骨架、标题与索引、导航与 404、首页卡片落点、更新日志搜索索引、命令示例对齐 | optional |
| `fxri-writing-skill` | 1.1.24 | 技能编写规范：新建与修改既有技能、references 拆分、风格统一与触发评测，校验交给 lint、版本递增交给 bump | optional |

表中按名称升序排列。族名与归属见 [skills/namespaces.json](https://github.com/fxri-net/toolkit/blob/main/skills/namespaces.json)。技能名统一为 `fxri-<族>-<主题>`。

版本号取自 `metadata.version`，层级取自 `metadata.tier`（`skills` 模式 `core` 必装、`optional` 可选；`package` 模式全部可选）。技能正文按「兄弟技能可能未安装」处理，不假设全套存在。

升级后第一次运行 `toolkit` 命令会在 stderr 提示一次「本会话技能上下文可能已过期」；先跑 `toolkit skill status --session` 查看落后项，重读该技能正文（技能源见 `toolkit skill status`）即可继续，不必开新会话；同一版本只提示一次。

**编写技能**：规范真源在 toolkit；加载 `fxri-writing-skill` 按统一骨架编写，门禁与版本递增分别用 `toolkit skill lint` / `toolkit skill bump`，产品仓不维护规范副本。

**安装**：装了 CLI 后一键分发（推荐，技能随包分发、与 CLI 同一发布批次）用 `toolkit skill install`；也可用上游安装器 `pnpm dlx skills add fxri-net/toolkit --global` 从 GitHub 拉取。命令、作用域与全部选项见 [技能分发](../cli/skill)。技能改名后直接重跑 `toolkit skill install` 即可：历史目标目录中的旧名链接会按 `previousNames` 一并清理，无需先 uninstall。

矩阵策略限制的技能会自动只发入口壳；也可用 `skillDelivery` 规则或 `skill install --gate` 显式指定，`--embed` 回退全文。

**全局面分发目标四层**：主目标 `~/.agents/skills/`（多家 agent 共读，清单与判定口径见 [配置参考 · 作用域与安装面](../config/skill#作用域与安装面)） → 注册表内「已安装」的各 agent 全局目录（数据见 `schemas/agents.json`） → 运行时发现的技能目录（注册表未收录也能识别，默认只报告、需 `--agent` 显式纳入） → `--dir` 兜底；未安装的 agent 只报告、不凭空造目录。升级前的 Codex / Pi 落点若仍有登记，`status` 会单列「历史落点残留」提示清理（只提示、不自动删除）。

默认**软链**（Windows 用 junction）。⚠️ 软链落点是**写入穿透**形态：改落点文件即改真源，要改技能内容请改真源。

**项目面分发（`--scope project`）**：真源放在 `<仓库根>/.agents/skills/`（完整副本），其余已存在的候选目录，每个技能各放一份指向真源的**项目面薄壳**，避免多目录重复；按 `skillDelivery` 判定为 `gated` 的技能在候选目录落**入口壳**（正文由 `toolkit scope guard` 读项目真源副本），`off` 不落产物。归属账写 `<仓库根>/.toolkit/state.json`，`prepare` 钩子在 `pnpm install` 时自动刷新，队友 clone 即用。

候选目录清单、逐技能现场状态与卸载口径见 [技能分发](../cli/skill)。

**与 CLI 的关系**：skills 是规范与流程（独立可用），CLI 是自动校验 / 归档 / 发版的加速器；技能末尾的「可选加速」节列出了对应命令，装了就用、没装技能流程照跑。技能可单独安装；技能间引用在兄弟技能未安装时降级读取包内技能源目录，不假设全套存在。部分技能依赖包级资源（概念目录 / 模板 / schema / 命名登记表）；单技能安装前先确认资源可见。

安装与共存、命名规范、发布核对清单见 [skills/README.md](https://github.com/fxri-net/toolkit/blob/main/skills/README.md)；国内网络受限时见 [常见问题](../faq/install#国内网络优先走哪条渠道)。

## 项目级激活模板

需求：**只在公司项目激活 toolkit 技能，个人项目不被插入**（全局安装 skills 会污染所有项目）。做法二选一：

**路径一 · 项目面分发（可选、官方不推荐：无全局安装能力或需仓库自包含时用）**：项目里以 devDependency 装 CLI，执行 `toolkit skill install --scope project`—— 技能真源与项目面薄壳一并入库，队友 `pnpm install` 即补齐；个人项目不装 CLI 即不受影响。`--scope` 缺省时按 CLI 安装位置自动判定（项目内装的走项目面，全局装的走全局面）。**用户主目录视为边界**：在 `~` 执行一律按全局面，不把 home 判成项目面。

**路径二 · 全局面 + rules 选择性引用**（仓库根放引用文件并提交）：

```markdown
<!-- AGENTS.md（Claude Code / Codex 等通用）或各 agent 的项目 rules 文件 -->
# 本项目协作约定

- 本项目启用 @fxri/toolkit 任务工作流，技能已分发到全局技能目录
- 方案确认后必须落盘为 .tasks 任务文件；闸门确认后即一次建完全部任务档并校验，再按表顺序逐个任务交付提交；多任务 / 多仓方案先出纯展示计划表
```

**路径三 · 策略 / 技能矩阵**：全局技能照装，用 `toolkit scope allow|deny --skill`（可附带路径条件）按目录与技能维度收口；被矩阵限制的技能自动按入口壳分发，只在命中目录下发正文，个人项目不命中即不加载，规则见 [作用域配置](../config/activation)。

**个人项目**：不放上述文件即可（兼容 agent 仍可能按 `description` 自动触发）；若希望**稳定**启用，仍建议在项目 rules 中显式声明。用上游安装器时可把 `skills-lock.json` 一并提交；内置 `toolkit skill install` 随包同批分发，无需额外锁文件。

## 触发评测

本仓提供两个只读脚本：`node scripts/eval-triggers.mjs` 校验技能 description 是否覆盖「意图 × 范围 × 产物」并核对语料；`node scripts/audit-skills.mjs` 输出结构缺口，并在会话正文可读时反查漏触发候选。

`node scripts/audit-skills.mjs [--session <jsonl>] [--agent <名>]` 的漏触发反查依赖会话正文：Claude Code 的 jsonl 可读时，按用户消息与技能调用序列给「消息片段 → 候选技能 → 窗口内已加载」证据；Trae 正文不落可读文件、DeepSeek Harness 格式未适配时只输出降级说明，不判定漏触发。

候选来自 SKILL.md 的 `metadata.triggers` 命中，只说明「该加载」；脚本先读编译产物，改动源码后需 `pnpm build`。真实被动命中率需要活的 agent 会话，脚本不伪造。

`toolkit skill route` 输出会话启动路由卡（技能 → 意图 / 范围 / 产物 / 不适用），供会话开始或写前浏览；不改技能加载机制。写前 gate 与平台 hook 首版只做评估：可校验 active 任务档与任务登记，无法可靠校验「是否已读规范」。
