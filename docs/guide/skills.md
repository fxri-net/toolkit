---
title: AI 技能包与项目级激活
---

# AI 技能包与项目级激活

## AI 技能包 skills

零依赖 Agent Skills（纯 Markdown），遵循 [Agent Skills 开放标准](https://agentskills.io)，可被 Claude Code、Grok Build、Codex、Gemini CLI、Trae、DeepSeek Harness 等兼容 agent 按需加载。

| 技能 | 版本 | 用途 | 层级 |
| --- | --- | --- | --- |
| `fxri-base-adoption` | 0.1.84 | 工程做法的采纳与取舍：判断某类做法、工具或规范该不该引入，覆盖工程、交付、安全、协作与分发各域，并给出落地步骤与成本风险 | optional |
| `fxri-base-charter` | 0.1.2 | 项目公约路由：在任何项目操作前按目标路径祖先链加载 `.toolkit/charter/` 项目公约并分层叠加 | core |
| `fxri-base-encoding` | 1.3.11 | 文本字节形态：写脚本、配置或数据交换文本，跨进程或跨机器传递前按读取方的解码方式决定 BOM、行尾与非 ASCII 形态 | optional |
| `fxri-base-safety` | 0.2.19 | 不可逆动作安全：删除、清理、覆盖、迁移与改写历史前确认范围、回滚方式与用户授权，误删后按止损与恢复顺序处理 | core |
| `fxri-plan-recap` | 1.8.34 | 工作记忆的生命周期管理：会话收尾时补齐未建档与未归档的改动并归档，新会话开场按任务区恢复现场，也可批量修正历史任务时间 | core |
| `fxri-plan-review` | 1.2.34 | 已落档计划与任务拆分的复核：判断任务能否独立验收、是否漏项、粒度是否合适，并盘点跨任务的重合与废弃候选 | core |
| `fxri-plan-task` | 1.14.192 | 任务生命周期管理与改动留痕：把方案拆成任务、逐仓建档、流转状态、归档并沉淀规范，任何真实改动都走这条链路 | core |
| `fxri-release-changelog` | 1.4.82 | 发版链路：从变更集、版本号到更新日志、标签与发布推送的完整流程，也覆盖没有变更集的手工模式 | optional |
| `fxri-test-tty` | 0.2.10 | 交互式 CLI 的真终端验证：用伪终端驱动向导、单选多选与确认取消，断言退出码、落盘产物与沙箱隔离 | optional |
| `fxri-writing-docs` | 0.3.36 | 文档写作与文档站规范：写给人看的 README、docs 页面、导航与站内链接，结论先行、最短路径 | optional |
| `fxri-writing-skill` | 1.1.42 | 技能工程：新建、修改、改名或删除技能，调整入口结构、描述、触发词、版本与 references 拆分，并做技能文案评审 | optional |

表中按名称升序排列。族名与归属见 [skills/namespaces.json](https://github.com/fxri-net/toolkit/blob/main/skills/namespaces.json)。技能名统一为 `fxri-<族>-<主题>`。

版本号取自 `metadata.version`，层级取自 `metadata.tier`（`skills` 模式 `core` 必装、`optional` 可选；`package` 模式全部可选）。技能正文按「兄弟技能可能未安装」处理，不假设全套存在。

升级后第一次运行 `toolkit` 命令会在 stderr 提示一次「本会话技能上下文可能已过期」；先跑 `toolkit skill status --session` 查看落后项，重读该技能正文（技能源见 `toolkit skill status`）即可继续，不必开新会话；同一版本只提示一次。

**编写技能**：规范真源在 toolkit；加载 `fxri-writing-skill` 按统一骨架编写，门禁与版本递增分别用 `toolkit skill lint` / `toolkit skill bump`，产品仓不维护规范副本。

**安装**：装了 CLI 后一键分发（推荐，技能随包分发、与 CLI 同一发布批次）用 `toolkit skill install`；也可用上游安装器 `pnpm dlx skills add fxri-net/toolkit --global` 从 GitHub 拉取。命令、作用域与全部选项见 [技能分发](../cli/skill)。技能改名后直接重跑 `toolkit skill install` 即可：历史目标目录中的旧名链接会按 `previousNames` 一并清理，无需先 uninstall。

## 选择安装哪些技能

技能按 `SKILL.md` frontmatter 的 `metadata.tier` 分层，缺省按 `optional` 处理。

- `skills` 模式（默认）：`core` 必装、不可取消，`optional` 安装时可选
- `package` 模式（纯包管理器）：全部技能均可选、允许零选择

当前层级分布：

- `core`：`fxri-plan-task`、`fxri-plan-recap`、`fxri-plan-review`、`fxri-base-safety`
- `optional`：`fxri-release-changelog`、`fxri-base-encoding`、`fxri-writing-skill`、`fxri-writing-docs`、`fxri-test-tty`、`fxri-base-adoption`

模式优先级：`--mode package|skills` 先切换并持久化，再按新模式重建基线（`package` 为空、`skills` 为 `core`），不沿用旧模式的保存选择。

`--no-skills` 仅本次零装，不改模式与已保存选择，且与 `--skills` / `--all` / `--no-optional` / `--mode` 互斥。

选择优先级（从高到低）：

1. `--skills <names>`：只装指定技能（逗号分隔）；`skills` 模式下 `core` 技能恒装
   - 包内不存在的名称告警后剔除，全部非法时报错退出（退出码 1）
2. `--all`：安装全部技能；`--no-optional`：只装 `core` 技能
3. TTY 交互：未传上述参数且未传 `--yes` 时，以方向键多选列出技能（core 组在前，组内按名称升序）
   - `skills` 模式下 `core` 已选中且不可取消；`package` 模式下全部默认不选、`core` 可取消
   - `Enter` 确认；技能选择页按 ESC 取消、以 `0` 结束且不写任何文件
   - 目标选择页按 ESC 退回技能选择；确认页按 ESC 回目标选择，回答「否」按 `0` 退出
   - Ctrl+C 才按取消退出码 `130` 中断
4. 已保存选择：非 TTY 或传入 `--yes` 时按保存的选择回显（非交互不进入任何提示）
   - 全局层读 `~/.toolkitrc.json` 的 `skill.install.selection`；项目层读 `.toolkitrc.json` 的 `skill.install.project.selection`
   - 保存名单里的曾用名（来源声明的 `previousNames`）会迁移为现用名后再回显
   - 某个来源的整份名单都已不存在（来源整体改名 / 重构）时，按默认口径重算：内置源取 `core`、外部来源取全部，并向 stderr 告警一次
   - 只有部分名字失效时只剔除失效项并告警，新增技能不自动补选（避免来源往用户环境塞技能）
5. 首次（无保存选择）：`skills` 模式只装 `core` 技能；`package` 模式零装

选择集在安装成功后写回对应层配置（`--dry-run` 不写），项目面与全局面各自独立。某个来源本次零装时不写空数组（空名单会被当成「该来源一个都不选」），改按未保存处理，避免一次性的名单失效被固化成永久排除。

`SKILL.md` frontmatter `metadata.requires` 声明的依赖会自动补全：选择带依赖的技能时一并安装其依赖（可递归）；依赖缺失时告警并跳过该依赖，不阻断其余技能。

矩阵策略限制的技能会自动只发入口壳；也可用 `skill.delivery` 规则或 `skill install --gate` 显式指定，`--embed` 回退全文。

**全局面分发目标四层**：主目标 `~/.agents/skills/`（多家 agent 共读，清单与判定口径见 [配置参考 · 作用域与安装面](../config/skill#作用域与安装面)） → 注册表内「已安装」的各 agent 全局目录（数据见 `schemas/agents.json`） → 运行时发现的技能目录（注册表未收录也能识别，默认只报告、需 `--agent` 显式纳入） → `--dir` 兜底；未安装的 agent 只报告、不凭空造目录。升级前的 Codex / Pi 落点若仍有登记，`status` 会单列「历史落点残留」提示清理（只提示、不自动删除）。

默认**软链**（Windows 用 junction）。⚠️ 软链落点是**写入穿透**形态：改落点文件即改真源，要改技能内容请改真源。

**项目面分发（`--scope project`）**：真源放在 `<仓库根>/.agents/skills/`（完整副本），其余已存在的候选目录，每个技能各放一份指向真源的**项目面薄壳**，避免多目录重复；按 `skill.delivery` 判定为 `gated` 的技能在候选目录落**入口壳**（正文由 `toolkit scope guard` 读项目真源副本），`off` 不落产物。归属账写 `<仓库根>/.toolkit/state.json`，`prepare` 钩子在 `pnpm install` 时自动刷新，队友 clone 即用。

候选目录清单、逐技能现场状态与卸载口径见 [技能分发](../cli/skill)。

**与 CLI 的关系**：skills 是规范与流程（独立可用），CLI 是自动校验 / 归档 / 发版的加速器；技能内的「可选加速（不构成依赖）」节列出了对应命令（部分在 `references/tooling.md`），装了就用、没装技能流程照跑。技能可单独安装；技能间引用在兄弟技能未安装时降级读取包内技能源目录，不假设全套存在。部分技能依赖包级资源（概念目录 / 模板 / schema / 命名登记表）；单技能安装前先确认资源可见。

安装与共存、命名规范、发布核对清单见 [skills/README.md](https://github.com/fxri-net/toolkit/blob/main/skills/README.md)；国内网络受限时见 [常见问题](../faq/install#国内网络优先走哪条渠道)。

## 项目级激活模板

需求：**只在公司项目激活 toolkit 技能，个人项目不被插入**（全局安装 skills 会污染所有项目）。做法二选一：

目标选择按路径合并并备注支持 agent，`.agents/skills` 标注「通用，多家 agent 共读」。

**路径一 · 项目面分发（受支持，官方推荐全局安装；无全局安装能力或需仓库自包含时用）**：项目里以 devDependency 装 CLI，执行 `toolkit skill install --scope project`—— 技能真源与项目面薄壳一并入库，队友 `pnpm install` 即补齐；个人项目不装 CLI 即不受影响。`--scope` 缺省时按 CLI 安装位置自动判定（项目内装的走项目面，全局装的走全局面）。**用户主目录视为边界**：在 `~` 执行一律按全局面，不把 home 判成项目面。

**路径二 · 全局面 + rules 选择性引用**（仓库根放引用文件并提交）：

```markdown
<!-- AGENTS.md（Claude Code / Codex 等通用）或各 agent 的项目 rules 文件 -->
# 本项目协作约定

- 本项目启用 @fxri/toolkit 任务工作流，技能已分发到全局技能目录
- 方案确认后必须落盘为 .toolkit/task 任务文件；闸门确认后即一次建完全部任务档并校验，再按表顺序逐个任务交付提交；多任务 / 多仓方案先出纯展示计划表
```

**路径三 · 策略 / 技能矩阵**：全局技能照装，用 `toolkit scope allow|deny --skill`（可附带路径条件）按目录与技能维度收口；被矩阵限制的技能自动按入口壳分发，只在命中目录下发正文，个人项目不命中即不加载，规则见 [作用域配置](../config/activation)。

**个人项目**：不放上述文件即可（兼容 agent 仍可能按 `description` 自动触发）；若希望**稳定**启用，仍建议在项目 rules 中显式声明。用上游安装器时可把 `skills-lock.json` 一并提交；内置 `toolkit skill install` 随包同批分发，无需额外锁文件。

## 触发评测

技能加载前只看 `description`；真实命中率要在活会话里验证：用你会说的原话发指令，不点名技能，看是否正确加载并按其流程动作。

- 同一意图至少准备三种说法（口语、正式、带动作），相邻域也记负例，避免只覆盖一种话术（示例非穷举）。
- 观察点：是否加载、加载后是否真正参与（出方案、过闸门、建档）、是否误触发。
- 缺口归因：描述缺判据或边界、判据留在正文、触发词未覆盖用户说法，还是相邻域的通用请求没有排除。
- 修复后按同一语料复测，记录前后对比。
- `toolkit skill route` 输出会话启动路由卡（技能 → 能力首句 / 触发词 / 不用于），供会话开始或写前浏览；只读参考，不改加载机制。
- 写前 gate 与平台 hook 首版只做评估：可校验 active 任务档与任务登记，无法可靠校验「是否已读规范」。
