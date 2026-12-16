---
title: 升级迁移（upgrade）
---

# 升级迁移（upgrade）

`toolkit upgrade` 会把旧工程与本机契约数据迁移到当前版本，包括：配置段名与旧闸门键、`package.json` 的 prepare 钩子与旧命令名、技能旧名登记、任务区默认地址迁移（旧默认 `.tasks/` 合并到 `.toolkit/task/`）、项目公约迁移（旧任务区公约迁到 `.toolkit/charter/`）、历史 `.bak`，以及技能状态、使用事件、使用索引、上报队列、上传账本和回收站清单的 `schemaVersion`。迁移只改形态与版本写法，不改业务行为；迁移后再跑 `toolkit task init`，应该不会再产生改动。

## 常用命令

```bash
toolkit upgrade --dry-run         # 只看计划，不写盘
toolkit upgrade --diff            # 计划 + 行级差异，不写盘
toolkit upgrade --check           # 只读检查；有可自动处理的残留时退出 1
toolkit upgrade                   # TTY 下预览后交互多选，默认不全选
toolkit upgrade --all             # 显式全选；TTY 下仍确认
toolkit upgrade --all --yes       # 非交互全量执行（CI / 脚本）
toolkit upgrade --only config:project --yes # 非交互只迁移指定项
toolkit upgrade --skip-events     # 只跳过使用事件文件的版本重写
toolkit upgrade --restore latest  # 从最近一次备份恢复
toolkit upgrade --prune-backups   # 清理迁移备份（--dry-run 预览、--keep 1 保留最近一次）
```

## 参数

| 参数 | 说明 |
| --- | --- |
| `--cwd <path>` | 项目根目录，缺省当前工作目录 |
| `--check` | 只读检查；仅「可自动处理却未处理」的残留计入退出码 |
| `--dry-run` | 输出迁移计划，不写盘 |
| `--diff` | 输出迁移计划与行级差异，不写盘 |
| `--yes` | 配合 `--all` / `--only` / `--skip`：跳过确认；非交互环境必须显式给出 |
| `--all` | 全选所有可自动迁移项；与 `--only` / `--skip` 互斥 |
| `--skip-events` | 跳过使用事件文件的契约版本重写（默认一并迁移） |
| `--fail-fast` | 遇到首个失败即中止，后续迁移项标 `blocked`（默认继续执行独立项并汇总失败） |
| `--format json` | 输出八键信封到 stdout |
| `--layers <layers>` | `global` / `project` / `local`，逗号分隔，缺省三层全迁（含全局面） |
| `--only <ids>` / `--skip <ids>` | 按迁移项 id 只做 / 跳过；两者同时出现时沿用「先 only 后 skip」 |
| `--prune-legacy` | 删除已被新段覆盖或写错层的旧段（本就不生效）；`--dry-run` / `--diff` 可预览 |
| `--allow-old-dependency` | 项目依赖低于当前 major 时仍继续（默认拒绝） |
| `--restore [path]` | 从备份恢复；省略或 `latest` 取最近一次 |
| `--overwrite` | 恢复时覆盖迁移之后被修改过的文件 |
| `--prune-backups` | 清理迁移备份目录与本包已知的 `.bak`；与 `--restore` 互斥，`--dry-run` 预览；缺省只清当前项目（`~` 下只清全局面）；含数据迁移的备份被清理时会额外提示 |
| `--keep <n>` | 配合 `--prune-backups`：每个备份根保留最近 n 个目录（缺省 0，全部清理） |
| `--no-trash` | 永久删除迁移备份与旧产物（默认进项目内回收站） |

## 本机契约数据

契约版本统一为 `MAJOR.MINOR` 两位后，读取端兼容历史整数（`1` 视为 `1.0`），但磁盘上的旧写法不会自动改变。`toolkit upgrade` 会把下列数据的 `schemaVersion` 重写为当前契约版本，写入前统一进入备份会话，可 `--restore` 回滚：

| 数据 | 位置 | 说明 |
| --- | --- | --- |
| 技能状态 | `~/.agents/.toolkit-skills.json`、`<仓库根>/.toolkit/state.json` | 只改版本字段，条目与来源原样保留 |
| 使用事件 | 使用数据目录下 `events/*.jsonl` | 逐行重写，保留未知字段与无法解析的行；`--skip-events` 跳过 |
| 使用索引 | 使用数据目录下 `index.json` | 事件均已为当前版本时按事件重建，否则就地改版本，避免清空去重数据 |
| 上报队列 | 使用数据目录下 `state/queue/*.json` | 逐条改版本 |
| 上传账本 | 使用数据目录下 `upload-ledger.json` | 改版本，已发送记录保留 |
| 回收站清单 | `<仓库根>/.toolkit/trash/*/manifest.json`、`~/.toolkit/trash/*/manifest.json` | 只改清单，不动条目文件；恢复仍走 `toolkit trash restore` |

任务归档另有「完成时间补秒」项：把 `task.dir` 下 `archive/**/*.md` 的归档块完成时间从分钟精度补到秒—— 引入该块的提交时间可查且日期与分钟吻合时用真实秒，否则补 `:00`；补完按秒重排，同样先备份、可 `--restore`。该项只在显式升级时全量扫描一次，日常命令不做归档遍历。

- 只迁移「当前版本或更旧」的写法；检测到高于当前 toolkit 的契约版本时只列人工项并提示先升级 toolkit，绝不降级写入。
- 版本状态判定见 `src/contract-version.ts`：整数与低版本为 legacy，等于当前为 current，高于当前为 newer。
- 使用数据目录取 `usage.storage.dir` / `FX_TOOLKIT_USAGE_DIR` / 默认 `~/.toolkit/usage`，与 `usage` 命令同源；`--cwd` 只影响工程侧，不改变使用数据目录。
- 事件检测会读取全部事件文件；事件量很大时，`--check` / `--dry-run` 的耗时与备份占用会随数据量增长。建议在低峰执行；只需迁移其它数据时可用 `--skip-events` 跳过事件文件。

## 行为

- 顺序固定：配置 → 工程文件 → 技能 → 项目公约 → 备份归集 → 本机契约数据；事件先于索引；项目公约迁移按迁移后的配置解析任务目录。
- 任务区默认地址迁移属项目层自动项 `project:task-dir-legacy`：检测旧默认 `.tasks/` 残留、项目层 / 本地层显式 `task.dir: .tasks`、`.prettierignore` 的旧 `.tasks/` 排除行，任一命中即出项；复用现有升级预览、确认、JSON 与备份会话基座。
  - 旧目录合并规则：目标 `.toolkit/task/` 可已存在，按「旧数据并入新址」合并；`active/` 按相对路径迁入，目标不存在则移入、内容一致则去重、路径相同且内容不同转人工冲突；`archive/` 按月文件与任务唯一键合并归档块（保持完成时间降序与块结构），同键内容不同或无法安全合并时保留双方并转人工清单，不覆盖。合并成功后清理旧目录空树（旧文件已纳入升级备份，可 `--restore` 恢复），有冲突或失败时保留旧目录与冲突文件，重复执行幂等。
  - 配置与忽略改写：项目层 / 本地层显式 `task.dir: .tasks` 原位改写为 `.toolkit/task`（其余字段与格式保持原样），`.prettierignore` 中归本工具管理的旧 `.tasks/` 排除行改写为 `.toolkit/task/`；全局层 `task.dir` 属跨项目个人偏好，不改写，仅提示自行调整；其他自定义 / 外置路径不改。
  - 移除窗口：旧 `.tasks/` 只读兼容将在 2.1 移除；2.0.x 保留只读兼容，日常命令检测到旧目录时在 stderr 告警并提示运行 `toolkit upgrade`。
- 旧公约迁移项调用 `toolkit charter upgrade` 同一实现：把旧任务区 v1 单文件与 v2 / v3 目录迁到项目根 `.toolkit/charter/`，保留条目、`history.md` 与 `retired.md`，并清理旧版规范入口壳与 `AGENTS.md` 旧指针块；目标已存在时列人工项，不自动合并。旧载体只读兼容同样在 2.1 移除；任务区默认切换后仍会定位旧 `.tasks/` 与新默认 `.toolkit/task/` 下的旧载体。
- 缺省迁移三层（含全局面）：在项目内执行会一并迁移 `~` 下的全局配置，只迁当前项目用 `--layers project`。
- 任务档旧字段名（`> 授权：` / `> 执行授权：` / `> 开工凭据：` / `> 执行意图：`）属项目层自动项 `project:task-field-legacy`，改名为 `> 需求来源：` / `> 用户原话：` / `> 意图判定：`；只扫任务区 `active/` 与 `archive/`（兼容期含旧 `.tasks/`，任务区默认 `.toolkit/task/`），先探测后改写、无命中不产项；在用户主目录执行时随 project 层一并跳过，不会误改全局。
- 配置以「段」为单位整体迁移：段内有未知子键时整段保留并列入人工项，不做半截搬移。
- 新旧段并存且内容不同、或段写错层时在检测阶段即判人工项（`--check` 不计入残留），提示含文件路径、两段内容与可执行命令；确认保留新段后加 `--prune-legacy` 删除旧段 / 误放段，只删本就不生效的内容。
- 旧 `activation` 段在名单、标记、远端均为空且模式为 `all` 时属可自动项，随配置项直接删除；含任何限制项时判人工，提示先用 `toolkit scope allow / deny` 改写再删段，避免自动迁移改变与 `policies` 的优先级。
- `skill.delivery.rules` 优先于策略，自动迁移会改变优先级，只列人工项并给出改写指引，不动原规则。
- 只支持「上一个 major → 当前 major」；跨多个 major 时命令会给出逐级升级步骤，不硬迁。
- 备份集中在 `.toolkit/backup/migration/<日期>-<时间>-<哈希>/`（全局面为 `~/.toolkit/backup/migration/…`），清单记录文件哈希；恢复时默认不覆盖迁移后被用户改过的文件，旧版 `backup/<时间>/` 仍可读取与清理。
- `--prune-backups` 只删已知备份根下含 `manifest.json` 的直接子目录与固定清单内的 `.bak`（配置文件、技能状态旁），外来目录跳过并回报；`--keep` 只作用于备份目录，`.bak` 随清理一并删除。
- `--restore` 只接受清单里位于项目根或用户主目录内的路径；越界路径跳过并在 stderr 告警，不删除或覆盖允许根外的文件。
- 落点残留检测：调用目录与项目根不一致且遗留 `.tasks` / `.toolkit` / 本地配置时列人工项（合并后删子目录副本）；多仓工作区按唯一信号先选仓（推断不出直接失败并给 `--project`），避免迁移与备份落到无版本控制的容器根；项目根内一级子目录各自是独立仓库（未声明 `.gitmodules`）时列人工项（确认子模块化或加入忽略）。两项都只提示，不自动搬运或删除。
- 迁移备份与旧产物默认进项目内回收站；`--no-trash` 才永久删除。
- `--prune-backups` 的缺省范围与迁移相反：项目内只清当前项目、`~` 下只清全局面；要清全局面需显式 `--layers global`。
- 人工项（需另行 `rule compose` 重建的规则快照、CI 文件里的旧命令名、无法确认归属的目录）只告警，不阻断 CI。
- 裸命令在 TTY 下预览后一律交互多选且默认不全选，与 `skill uninstall --all` 等同类批量命令一致；`--all` 显式全选，仍确认，`--yes` 跳过确认。
- 非 TTY 全量迁移必须 `--all --yes`；只给 `--yes` 报错并给用法。只迁移部分项用 `--only` / `--skip` 配合 `--yes`。
- `--all` 与 `--only` / `--skip` 互斥，同时出现时报错；`--check` / `--dry-run` 只读，不受 `--yes` 约束。
- 交互多选按「迁移项 id｜动作」展示，超宽截断为单行；答案行只显示 id；按 ESC 取消（提示文案已标注）、以 `0` 结束，Ctrl+C 才按取消退出码 `130`，均不写任何文件。
- `--diff` 的行级差异只覆盖会被文本改写的配置文件与 `package.json`；技能清理、项目公约迁移等非文本迁移仍以计划清单呈现。
- 用户主目录不作为项目根：在 `~` 执行时自动跳过项目层与本地层并向 stderr 提示，只迁移全局层；版本门禁仅在本计划含项目层项时生效。

## JSON 契约

`data` 字段：

| 字段 | 内容 |
| --- | --- |
| `plan[]` | 迁移项：`id / surface / action / risk / files / status / reason` |
| `diffs[]` | `--diff` 时的行级差异：`file / patch`（unified diff 文本） |
| `applied` / `failed` / `blocked` | 已执行 / 失败 / 因 `--fail-fast` 未执行的迁移项 id |
| `backups` | 本次备份目录 |
| `residue` | 复检后仍可自动处理的项 |
| `restore` | 恢复结果：`restored / removed / skipped / dir` |
| `pruneBackups` | 清理结果：`removed / skipped / kept / dataBackups / dryRun` |

## 退出码

| 码 | 含义 |
| --- | --- |
| `0` | 成功、已是当前形态，或无旧资产 |
| `1` | 存在可自动处理的残留、应用失败，或参数组合非法（如 `--prune-backups` 与 `--restore` 同用、`--all` 与 `--only/--skip` 同用） |
| `2` | 用法错误，或非 TTY 缺少 `--all --yes`（只给 `--yes` 也按缺参处理） |
| `130` | 交互中取消 |

## 边界与注意

- ⚠️ 迁移会改写 `package.json` 与配置文件；执行前先 `--dry-run`，必要时用 `--restore` 回滚。
- ⚠️ 建议在项目根执行；从子目录执行时，恢复允许根为「当前目录 + 项目根 + 用户主目录」，祖先目录的配置与 `.bak` 仍可恢复 / 收编。
- ⚠️ `--restore` 恢复配置、工程文件、技能状态与本机契约数据（事件 / 索引 / 队列 / 账本 / 回收站清单）；迁移时删除的技能产物已进回收站，需用 `toolkit trash restore` 找回。
- ⚠️ 全局规则由真源管理：升级后运行 `toolkit rule compose` 重新选择模块并同步；已有真源后日常更新用 `toolkit rule apply`。仅需复制文本时用 `toolkit rule compose --copy --no-cache`（`--no-cache` 避免这次输出改写默认组合）。`upgrade` 不改写各 Agent 的全局规则入口。
- ⚠️ 无法确认归属的技能目录不会删除，只列入人工项，避免误删上游安装器产物。
- ⚠️ `--prune-backups` 清理后的备份目录不可恢复；含本机数据迁移的备份被清理后，数据回滚点随之消失，命令会额外提示。

## 相关页面

- [v1 → v2 升级](../upgrade-v2) · [CLI 参考](../cli) · [退出码](./exit-codes)
