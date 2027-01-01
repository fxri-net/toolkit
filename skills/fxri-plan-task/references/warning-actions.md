# 任务流程内告警的轻量处置

> `task check` / `status` 已是任务流程的常规步骤；本文件只规定「看到告警后怎么问、怎么修」，不新增检查命令。只读命令保持只读，修复由用户确认后单独执行（确认 / 拒绝的表达不限）。

## 何时使用

- `toolkit task check` 或 `toolkit status` 报出可修复告警时
- 只处理 **Tier 1** 中当前命中的项；Tier 2 与只报告项不并入自动提议

## 交互规则

1. **按修复命令分组**：同一命令覆盖多个告警只征得一次确认；不同命令分别征得确认。
2. 每次给出**告警摘要 + 将执行的命令 + 影响范围**；有多个处置时同时给推荐项与理由，不把开放问题原样抛回。用户确认或拒绝即可，口头同意 / 选择确认 / 明确说不做等等价表达均可。
3. 用户确认 → 执行该命令；命令自身有预览 / 确认时按其流程走，不强行加 `--yes`。
4. 用户拒绝 → 记录并继续当前任务，不阻断。
5. 非 TTY / CI / `--format json`：**只报告，不询问、不写盘**。
6. `task check` / `status` 本身不写文件；修复命令是独立的写动作。

## Tier 1：可安全自动修复（按命令逐条征得确认）

| 告警 | 修复命令 | 说明 |
| --- | --- | --- |
| 本地配置未 gitignore、运行时产物未 gitignore | `toolkit task init` | 幂等；只写忽略行，不创建项目公约、不写旧版规范入口 |
| 任务区归档块 / BOM / 表格填充 | `toolkit task normalize --fix` | 只改任务区，可重复执行 |
| 项目公约表格填充与可确定单元格 | `toolkit charter format`（`--path <目标>`、`--check` 只读校验） | 幂等，跳过代码块；归一表格紧凑与可确定单元格（链接化 / 去包裹 / 去引号），语义列缺全角冒号只报不改 |
| 旧版任务区载体残留、旧版规范入口 / `AGENTS.md` 指针块 | `toolkit charter upgrade`（`--check` / `--dry-run` 预演） | 迁移到 `.toolkit/charter/` 并清理旧落点，不覆盖已有公约 |
| 旧段名、旧工程脚本、技能旧名、旧 `.bak` | `toolkit upgrade` | 自带预览 / 确认 / 备份 / `--restore` |
| 技能待收敛（缺失 / 悬空 / 副本漂移） | `toolkit skill install` | 只补齐已选技能与目标 |
| 规则快照与当前版本不一致 | `toolkit rule sync` | 重写项目内规则快照 |
| 使用索引与事件不一致、重复事件 | `toolkit usage data rebuild` / `toolkit usage data dedupe` | 派生数据，可重建 |
| 任务区本机路径 | `toolkit privacy scan --fix`（仅任务区） | 文档 / 技能中的路径仍人工处理 |

## 归档候选的处置

`task archive` / `task check --staged` 报出「未提交归档块」或「单提交多块」时，按下列顺序给出选项，默认推荐合并：

1. **合并同类需求的归档块（推荐）**：运行 `toolkit task archive merge --date <YYYYMMDD> --target <终态> --absorbed <被吸收...> --conclusion <结论>`，合成一条终态块后再提交一次。
2. **暂不处理**：保留现状并记录原因；若需逐任务提交，先撤回归档改动（恢复 active 档或还原归档文件），再按任务逐个 `toolkit task archive --task <键>` 与 `task commit`，同日归档文件无法按文件自动拆分块。

TTY 下用选择器，默认停在第一项；非 TTY / CI 只打印两项与推荐项，不写盘。用户选暂不处理有效，不强制合并；不同任务混批时以撤回归档后逐个处理为主。归档文件含其它任务新增未提交块时，`task commit` 只纳入本任务块，其它块留在工作区；既有块被改写或删除仍拒绝。

任务区位于当前 git 仓库之外时，`task check --staged` 只提示边界、不检查暂存文件（共享任务根属预期场景）；此时改用 `toolkit task check` 校验任务档，或在任务区所在仓库内归档后再提交。

## Tier 2：需预览或选择，不并入自动提议

| 告警 | 命令 / 动作 | 原因 |
| --- | --- | --- |
| 技能版本双写位不一致 | `toolkit skill bump <name> patch` | patch / minor 需按语义确认 |
| Hook 旧命令 / 路径失效 | `toolkit usage setup hooks install --agent <id>` | 写 Agent 配置，可能需确认目标 |
| 作用域产物未收敛 | `toolkit skill reconcile` | 写项目产物，先看漂移范围 |
| 文档主题漂移 | `toolkit docs theme --write` | 覆盖生成主题文件 |
| 未登记技能残留 / 旧名产物 | `toolkit skill uninstall --skills ...` | 删除动作，需单独确认 |

## 只报告，不提议

- 变更集缺类型前缀 / 裸行、项目公约异常形态、索引语义警告、索引单元格形态、历史 ID 补录；
- CI 配置里的旧命令、文档导航 / 产物 / 死链、规则锚点、任务依赖环；
- 文档 / 技能里的本机路径、无法自动改的 `.gitignore` 覆盖、`git rm --cached` 等；
- 项目产物卫生（疑似分裂的项目产物 / 嵌套仓库）：处置是合并旧落点或加 `--project` 指定项目根，没有单命令修复；嵌套仅在父仓库跟踪子仓文件时出现。

## 不做

- 不在 `task check` / `status` 内写盘；
- 不把 Tier 2 与只报告项包装成「一键修复」；
- 不在非交互环境询问或自动执行；
- 不为单个告警新增命令或开关。
