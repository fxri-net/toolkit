---
title: 任务管理（task）
---

# 任务管理（task）

> 任务区的日常操作：看板、归档、校验、归一、统计与导入导出。

## 常用命令

```bash
toolkit task                      # 待完成总览（默认）
toolkit task --view archived      # 仅已归档
toolkit task --view all           # 待完成 + 已归档（状态分组，来源可辨）
toolkit task archive              # 归档已完成任务
toolkit task archive --task 20261112-唐启云-示例任务 # 只归档指定任务（任务键）
toolkit task archive --dry-run    # 归档预演（只预览，不落盘）
toolkit task check                # 校验 active、变更集写法与变更集登记
toolkit task check --staged       # 校验暂存区是否带入 active 任务档（任务区在仓库外时跳过并说明）
toolkit task normalize            # 检查归档块（默认只读）
toolkit task normalize --fix      # 修复归档问题
toolkit task stats                # 周期统计：完成周期 / 滞留 / 吞吐
toolkit task stats --format json  # 统计结果 JSON 输出
toolkit task export 报表.xlsx     # 导出任务（写文件按扩展名识别 csv / xlsx / json）
toolkit task import 需求清单.csv --dry-run # 导入预演
toolkit task add --title "命令分组" --scope cli --plan-hash <hash> --yes # 新建任务档（TTY 无参进入交互；非 TTY 须 --yes）
toolkit task resume 命令分组      # 恢复：打印计划表并续租（贴正文后手动标记展示）
toolkit task report 命令分组      # 打印该条汇报（正文贴一次后标记展示并删除）
toolkit task update 命令分组 --status 进行中 --plan-hash <hash> --yes # 改状态 / 字段；转进行中须带计划哈希，终态须同时给 --completed
toolkit task update 命令分组 --user-message "【1、2、3】都要处理" --intent 执行 --yes # 记录用户原话与意图判定；仅评估写 --intent 无需执行
toolkit task --dir <path>         # 指定任务目录（CLI 参数 > 配置 task.dir > 默认 .toolkit/task）
toolkit task check --strict       # 任务目录不存在时报错退出（默认容错为空结果）
```

## 任务域选项

| 选项 | 说明 |
| --- | --- |
| `--dir <path>` | 任务目录（优先级：CLI 参数 > 配置 `task.dir` > 默认 `.toolkit/task`；不支持 `~` 家目录写法，会直接拒绝） |
| `--redact` / `--no-redact` | 开启/关闭隐私脱敏（默认开启） |
| `--warn` / `--no-warn` | 开启/关闭软告警（默认开启；作用于 `check` 的 warn 输出、归档时的变更集提醒） |
| `--strict` | 任务目录不存在时报错退出（默认容错为空结果） |

## 子命令

| 子命令 | 一句话 |
| --- | --- |
| `list` | 待完成看板（等价于裸 `task`；隐式子命令，帮助中不展示；工作区根自动逐项目聚合） |
| `init` | 初始化任务区：目录骨架、忽略片段与 prepare 钩子（幂等；不创建项目公约；显式 `--dir` 默认写入项目层配置，`--no-save` 可关闭） |
| `add` | 按模板建档；TTY 无参交互补齐，非 TTY 须 `--title` 与 `--yes`；非 `--dry-run` 须带 `--plan-hash`（超 24 小时需重印续租） |
| `plan` | 七列计划表；修订用 `--revise`、合并用 `--merge-into` / `--from`；`task plan --show <hash>` 重印、`--shown` 标记已展示 |
| `update <key>` | 改状态 / 负责人 / 范围 / 依赖；终态须 `--completed`，非终态清空；转 `进行中` / `阻塞` 校验计划哈希、用户原话 / 意图判定，`--user-message` 与 `--intent` 必填，搁置转出删节 |
| `archive` | 把终结态任务按完成日期聚合归档；`--task` 只归档指定任务，`--dry-run` 预演；已完成任务缺完整用户原话与意图判定时拒绝归档 |
| `check` / `review` | `check` 校验任务区；`review` 只读取证四组证据，只扫 active，不写盘 |
| `commit <key>` | 按登记文件提交：临时索引，其余改动不参与；同文件被多任务登记时中止 |
| `report` | 打印待交付汇报（不删除）；正文 stdout / 提示 stderr；正文贴一次后 `--shown [键] --pasted "<正文>"` 删除；`--format json` 取 `data.items`；未确认前阻断写命令 |
| `verify <key>` | 改动面验收：档写实、lint、静态预检（含类型）、映射测试、任务档体检一次列全；不含全量回归 |
| `normalize` | 检查并修复归档块；`--fix` 修复，`--check` 显式声明只读 |
| `stats` | 周期统计（人用视图，不落盘；工作区根逐项目统计并给合计） |
| `export [path]` | 导出任务：省略路径或 `-` 输出到标准输出；写文件时按扩展名识别 csv / xlsx / json，可用 `--format` 覆盖 |
| `import [file]` | 从文件或标准输入导入任务；`--target` 指定 active / archive，`--on-conflict` 控制同名文件处理 |

不带子命令时输出待完成看板，末尾汇总同 `stats`；正文 `> 批次：第 N 批（共 M 批）` 行进入「按批次」汇总。

工作区根下 `task` / `list` / `stats` 自动逐项目聚合，JSON 逐条带 `project`；`--project` 收窄，`--dir` 按单目标。

`task add` 交互的影响范围默认取自项目内最近一条任务，读不到时回落 `cli`；负责人默认取 git 用户名。

机器可读：`list` / `stats` / `report`（`--format json`）与 `export`（json 或标准输出）；其余仅文本。

### 计划表（plan）

- 渲染固定七列计划表并缓存到计划结束；类型 / 授权 / 状态各取闭集。
- 输出含计划抬头与七列表格；贴入正文后 `task plan --shown <标识>`。同一计划只展示一次；`--format json` 另给 `notePath`（同键 `.note` 便笺，本地缓存、不入库）。
- 修订用 `--revise`；合并用 `--merge-into` / `--from`；`--expect-revision` 作乐观锁。
- 未 `--shown` 时 `add` / 转进行中 / `verify` / `commit` 被拒；`task resume` 重印后仍需 `--shown`。
- 完整口径见 [任务指南](../guide/tasks#计划表与进度汇报)

### 初始化任务区（init）

- 项目初始化：默认建 `.toolkit/task/` 骨架，补齐忽略片段与 prepare 钩子；检测到旧 `.tasks/` 时提示运行 `toolkit upgrade`。不创建项目公约（需要时显式 `toolkit charter init --dir <目录>`），本机接入用 `toolkit setup`
- 显式 `--dir` 默认写入项目层 `task.dir`（相对项目根保存，跨盘保留绝对路径），后续命令无需重复传参；`--no-save` 只初始化、不写配置，`--dry-run` 只预览将写入的值
- 任务区在项目根外时，结束提示一次共享根建议：多个项目应各指向共享根下的独立子目录（如 `../.toolkit/task/web`）
- 逐项输出动作（新建 / 更新 / 保持 / 追加 / 跳过）与原因，末尾汇总「改动 / 保持或跳过」数
- `--dry-run` 输出同一份动作清单，标明写入项目层，不写任何文件
- 已存在的目录与文件保持不覆盖；`--no-hooks` 跳过 `package.json` 的 prepare 钩子
- 不创建项目公约、不生成旧版规范入口壳，也不改写 `AGENTS.md` 指针块
- 工作区根执行时自动批量：递归穿过纯文件夹、遇项目即止（`.git` 或项目标志；跳过隐藏目录 / `node_modules` / 符号链接，限深 6 层、上限 200），逐仓初始化并汇总，之后刷新根路由壳
- 批量模式逐仓读取各自的 `task.dir`，不向任何仓库写配置；显式 `--dir` 按单目标处理，发现不可读目录时先告警「清单可能不完整」，不阻断其余项目

### 归档任务（archive）

- 条件：`status` 为 `已完成` / `已放弃` 且带 `completed`，按完成日期聚合归档
- 归档前置：须先过 `task verify`（验收戳有效），未验收或验收后改过交付文件即拒绝
- 已完成任务必须带完整 `> 用户原话：…` 与 `> 意图判定：执行 / 讨论 / 无需执行`；缺失、`（待补）` 或只写在代码块里的示例都会被拒绝归档。用 `toolkit task update <键> --user-message "<逐字原话>" --intent 执行` 补齐
- 归档后提交只带 archive 与代码；`.toolkit/task/active/` 源文件默认不入库（用户明确要求才例外，校验放行 `FX_TOOLKIT_ALLOW_ACTIVE_TASKS=1`）
- 旧 `.tasks/` 仍有活动任务时归档被拒，提示运行 `toolkit upgrade` 合并迁移（兼容至 2.1）
- `--task <任务键>` 只归档指定任务；键不存在或尚未终结时报错退出（退出码 1），不落到全量
- 未指定 `--task` 且同时归档多个任务时，stderr 建议逐个归档以匹配逐任务提交（不阻断）
- 「计划位置」为「待排期」的写「已归档」，保留前置 / 后继；已排期保持原值
- 归档前自动清除任务模板说明注释；正文仍含模板占位（如 `（补充需求来源与现状）`）时跳过并提示，补齐后再归档
- 归档只追加：既有归档文件的块正文保持原样，新块按完成时间降序插入；同名块以新内容替换，不整文件重渲染
- 排他锁防并发；缺 `completed` 的终结态任务跳过并提示
- 完成时间晚于当前超过 14 小时（跨时区容差）或恰为零点整（疑似只填日期）时软告警
- 文件名简述与标题不同源时固化前软告警（归档块标题取自文件名，固化后不再改）
- 已放弃缺 `> 放弃原因：` 时软告警（受 `--no-warn` 控制），不阻断归档
- 已完成档残留 `## 搁置` 时软告警（用 `task update` 改写状态可自动删节；转 `已放弃` 保留不计）
- 归档成功即逐任务出简报，批量按计划顺序升序输出

### 校验任务档（check）

校验 active 结构、规范面、变更集写法与登记，详见下方任务体检。「影响范围」缺 `- 规范面：` 结论报 error 并阻断归档提交，机检只保证记录存在，语义合规由入口体检判断。复核取证见 [任务取证](./task-review)。

### 归档整理子命令（archive）

归档块只由工具渲染：历史整理时用它搬块、写合并记录、校验落位，不手改归档文本。

```bash
toolkit task archive merge --date 20261130 --target 20261130-甲-终态任务 \
  --absorbed 20261130-甲-被吸收任务 --conclusion 并入终态 --drop-absorbed
toolkit task archive materialize --date 20261130 --until "2026-11-30 12:00"
toolkit task archive materialize --date 20261130 --include 20261130-甲-终态任务 --out <路径>
toolkit task archive check                     # 检查本地未提交的归档变化
toolkit task archive check --fix               # 按完成时间降序重排未提交的归档文件
toolkit task archive check --range 基线..HEAD  # 可选：历史审计
```

- `merge`：把被吸收任务渲染成 `## 过程摘要` 追加到终态块，条目写 `结论：完整被吸收标题 → 完整终态标题`，次数与编号自动重排；重复执行幂等。`--drop-absorbed` 同时删除被吸收块，`--dry-run` 只预览。写入前获取归档锁。
- `materialize`：输出指定块的归档文本，块序按完成时间降序、保留前言；`--until` 按完成时间截止，与 `--include` 同时给出时以后者为准；默认写标准输出。
- `check`：默认只查本地未提交的归档变化——新增块须在文件前部连续、完成时间不得晚于当前超过 10 分钟；正文改动须有合并记录：终态块带 `## 过程摘要` 可综合重写，被删块须在摘要留名，其余改写与删块仍报。`> 前身：` 只是改名记录；比较前归一纯格式、受控元数据迁移（旧字段转用户原话/意图判定、完成时间补秒）与本机路径；有问题退出码 1，`--format json` 输出机器可读结果。
- `check --fix`：只重排存在未提交改动的归档文件，不改正文、不去重；`check --range` 为可选历史审计。
- `check` 同时输出整理候选 `candidates`：`multi-block` 为单提交新增多个块、`pending` 为工作区未提交块；只提示不阻断，供历史整理判断拆分或合并。
- 归档前发现未提交归档块时列出三项处置（合并 / 拆分 / 暂不处理）：默认继续归档，选合并或拆分才中止并打印命令，非 TTY 直接继续；`task check --staged` 同样提示。
- 任务区在仓库外时 `check` 整步跳过并说明原因：归档文件不在仓库内，提交范围与工作区扫描都覆盖不到，既不报错也不假绿。

### 任务验收（verify）

- 读任务「影响范围」登记路径：源码有本地 eslint 时跑 eslint，未安装时跳过并说明原因。
- 按触达面与项目能力补齐：技能有 `skills/` → `skill lint`，有规范一致性脚本 → 规范一致性，有 VitePress 站点 → `docs check` 与构建，有本地 vitest 与测试文件 → 映射测试，缺失跳过；覆盖率仅按实际运行判定；始终跑任务档体检。
- 未登记业务改动：业务面改动减去登记路径与任务区后一次列全；默认仅提示，`--strict` 阻断。
- 开工状态：登记文件已有改动而任务仍为待办 / 搁置时判为不通过，提示先转进行中；仓库外或无 git 时跳过。
- 各步不短路：任一步失败仍继续执行，一次列全问题。
- 任务档登记 `> 门禁豁免：<id>（用户原句「…」）` 时，对应策略门只提醒并标注「已按授权豁免」；类型、测试、覆盖率、隐私、破坏性删除等硬门不可豁免。
- 全部通过后写验收戳，失败即清戳（哈希不含任务区文件）。
- 不含全量类型检查、覆盖率与全量测试；输出会写明由全量门禁兜底，推导不到测试时提示补登记。
- 文本模式实时输出进度日志到 stderr；`--format json` 只输出 JSON。

### 提交任务（commit）

```bash
toolkit task commit <键> -m "类型：描述"
```

只提交任务档登记的文件，提交前校验验收戳与在途任务占用；未验收或验收后有改动即拒绝。提交只输出摘要，不再生成简报。适用范围、失败处置与提交后的索引刷新见 [提交与验收](../guide/tasks#提交与验收)。

### 进度汇报（report）

```bash
toolkit task report <键>           # 打印该条汇报（stdout 正文 / stderr 提示；不删除记录）
toolkit task report                # 只有一条待交付时打印
toolkit task report --format json  # 机器可读：data.items（只列出、不删除）
toolkit task report <键> --shown   # 确认已贴入回复正文并删除记录
```

- `task archive` 成功即把简报正文打到 stdout，提示走 stderr；正文贴一次后 `--shown --pasted`。
- `--pasted` 不一致或缺失即拒绝并保留记录；重复运行只返回「已展示，待确认」，未打印直接 `--shown` 被拒。
- 多条待交付须指定任务键；未确认前阻断写命令与新建计划，详见 [任务指南](../guide/tasks#计划表与进度汇报)。

### 任务体检（check）

校验 active 任务与下列形态，只报不改：

- **在途登记冲突**：同一路径被多个进行中 / 阻塞 / 已完成未提交任务登记时软告警，待办 / 搁置不计入
- **开工状态**：待办 / 搁置任务的登记文件已有改动时报 error，提示先转进行中；已归档、仓库外或无 git 时跳过
- **计划标识**：每个任务须登记 `> 计划：<YYYYMMDD>-<hash>`；缺失告警；同日多计划合法，归属按「计划 + 标题」判定
- **暂存区（`--staged`）**：读取一次 git 暂存区，`<任务区>/active/` 下的任务档默认不入库，命中即 error；先 `toolkit task archive` 再提交，确需提交时用 `FX_TOOLKIT_ALLOW_ACTIVE_TASKS=1` 放行；未传该选项不读取 git。流水线环境（`FX_TOOLKIT_PIPELINE` 非空且非 `0`）直接跳过，不启动 git
- **多仓工作区选仓**：写命令按唯一信号（唯一项目 / 唯一有未提交改动 / 唯一已初始化）自动选中并在 stderr 打印依据；推断不出时 TTY 交互选择、非 TTY 列候选（含改动数与初始化状态）并给 `--project` 命令；只读子命令同样处理但不改退出码
- **项目产物卫生**：当前目录另有 `.tasks` / `.toolkit` 而项目根在别处时提示「疑似分裂的项目产物」；父仓库跟踪了子仓库文件且未声明子模块时提示「嵌套仓库」（均软告警，只报不改；发现本身不进入仓库内部）
- **工作区根自动批量**：逐仓校验并汇总错误 / 警告数，任一仓有 error 即退出 1；项目内只校验当前项目，`--project` 收窄，显式 `--dir` 按单目标。不可读目录先告警「清单可能不完整」，不阻断其余项目
- **任务字段**：frontmatter 合法性、owner / created / 命名规范、重名、`updated` 早于 `created`（error 级）、`depends_on` 闭环、未闭合待办与 `- [ ]`；已完成任务缺完整用户原话与意图判定同为 error 级，不随软告警开关静音；`进行中` / `阻塞` 须意图判定为 `执行`、重复行报 error
- **文件名三段**：日期↔`created`、用户名↔`owner`、简述↔正文标题；简述须源出标题（不翻译 / 不音译 / 不缩写），并检查跨平台非法字符、Windows 保留设备名、结尾点或空格、NFC 与长度（均软告警）
- **时间**：completed 晚于当前系统时间超过 14 小时（跨时区容差）或恰为零点整时软告警
- **范围字段**：顿号 / 逗号疑似多值分隔（请改半角加号）、括号疑似注释（请移入正文）、含空格（端名与分类标签不得含空格）；取值须在项目公约 `.toolkit/charter/index.md` 端清单内（`common` 恒合法），公约缺失或端清单为空表时跳过；`- 文档触达：` 路径须真实存在
- **词标记**：只认正文行首子项形态（列表项或「标记词：」开头），跳过标题、代码块与引用块，叙述性引用不再误报
- **搁置节**：`status: 搁置` 的档须在正文第一个二级标题处有 `## 搁置` 节，四行顺序固定（搁置原因 / 重启条件 / 进度锚点 / 搁置日期）、全角冒号、搁置日期为 `YYYY-MM-DD`；非搁置档残留该节亦提示（转「已放弃」时保留不计）——均软告警
- **放弃理由**：`status: 已放弃` 的档须有非空 `> 放弃原因：` 行；其它状态残留该行亦提示——均软告警
- **阻塞节**：`status: 阻塞` 的档须在正文第一个二级标题处有 `## 阻塞` 节，三行顺序固定（阻塞原因 / 解除条件 / 阻塞日期）、全角冒号、阻塞日期为 `YYYY-MM-DD`；解除记录日期晚于阻塞日期时提示转回进行中；非阻塞档不校验—均软告警
- **文件位置**：游离于 `active/` 层级外的日期前缀文件
- **链接目录**：`active/` 或 `archive/` 的月份目录为 symlink / junction 时跳过扫描并软告警，避免读写任务区外的同名文件
- **本机路径**：`privacy.localPaths` 开启时并入同一扫描——归档与项目公约里的本机绝对路径按档位报 error / warn，`active/` 只提示（详见 [隐私体检](./privacy)）
- **项目公约**：旧任务区公约残留提示迁移；缺形态标记、形态标记与 `history.md` 及索引表首列 ID 不一致、索引表列集合偏离五列、`history.md` / `retired.md` 表头偏离固定列、表头与分隔行列数不等、索引完整性（ID 形态与重复、归属悬空、分册孤立、退休重叠、断链）、`history.md` 首列非稳定 ID、「修订内容」含禁用语料、分册残留「确立来源」
- 索引表单元格形态偏离（单一事实源写成裸文件名或反引号分册名、归属含反引号或链接、当前语义缺全角冒号或纯指针）与表格填充态软告警：表格形态与可确定单元格用 `toolkit charter format` 归一（语义列缺全角冒号与纯指针只告警不改写），索引行「当前语义」超 120 字符软告警（阈值同 `toolkit charter status`，不阻断）
- **变更集写法**：扫 `.changeset` 下待发布变更集，缺类型前缀的顶层条目、未加「- 」列表标记的正文行各转一条并内联条数 / 行数（正文行会并入一条目，说明内容写成 `- 修改：…`）；正文行**阈值 1 行即报**（单行也会并入上条），跳过标题 / 引用 / 代码围栏 / HTML 注释；前缀取全局表与各语言自有前缀的并集，缩进续行随父条目迁属
- **归档块**：复用 `task normalize` 的同一检查实现（见下）
- **文件卫生**：UTF-8 BOM、行尾多余空白、CRLF / LF 混用，统一软告警不阻断

告警文案自带可照做的修复动作：能用 CLI 的直接附最短命令（如 `toolkit task update <键> --owner`、`toolkit task normalize --fix`），其余写明改哪个文件、哪一行、改成什么（如重命名目标、搁置 / 阻塞节模板）。

### 归档归一（normalize）

检查归档块，可选修复：

- **检查项**：元数据四字段完整性、疑似任务块、同一文件内重复任务块（只报不自动删）、完成时间与归档日期漂移、完成时间异常（超未来 14 小时或零点整，仅报告）、降序排序、月份目录归属（链接目录跳过扫描并软告警）、元数据块空引用行、旧来源写法、字段乱序、裸计划标识（`--fix` 归一）、范围字段（顿号 / 逗号可 `--fix` 归一为加号，括号提示）、 git 冲突标记、文件 BOM（归档文件亦检查，可 `--fix` 去除）、文件格式非规范（多余空行、分隔符或标题后缺空行，可 `--fix` 重写）
- **`--fix`**：自动补齐 / 迁移 / 重排 / 范围归一 / 格式规范重写 / 按并集去重 + 降序确定性解决冲突标记（多写者同天归档的 `pull` 冲突）；同时剥离 `active/` 与 `archive/` 下任务档的 UTF-8 BOM（只对带 BOM 的文件写回，输出附「去除 BOM N 个文件」）
- **旧字段名迁移**：检查项报出旧字段（`> 授权：` / `> 执行授权：` / `> 开工凭据：` / `> 执行意图：`）可 `--fix` 改名，并为旧凭据补意图判定；保留行尾、未命中不写盘、重复执行零改动
- `--fix` 与 `--check` 互斥

### 周期统计（stats）

- 完成周期与分布（仅「已完成」，已归档任务创建日期从块标题恢复，缺失者跳过并计数）
- 活跃任务滞留时长（不含搁置：搁置是有意不投入，计入会把平均滞留长期拉高；搁置项在输出末单列「另有搁置 N 个」）
- 按完成月吞吐汇总
- 汇总块与 `toolkit task` 看板一致：按状态 / 负责人 / 范围 / 批次（范围多值拆段、空值与 `-` 归「未标注」；批次解析正文行 `> 批次：第 N 批（共 M 批）`，无该行归「未分批」）
- `--format json` 输出统一信封（字段见 [输出约定](../cli#输出约定)），统计字段位于 `data`；过滤选项与视图查询一致（`--view` 默认 `all`，含归档）；JSON 的 `byOwner` / `byScope` 仍是完成样本吞吐口径，统一分布见 `summary` 字段，`view` 记录本次统计视图（`all` / `active` / `archived`）
- ⚠️ JSON 的 `active.count` / `avgStay` / `maxStay` 均为**不含搁置**口径（字段名未变、含义变更，新增搁置状态后的口径调整）；搁置项数在 `active.held` 中单列，读旧脚本时请据此调整

`check` / `normalize` 的问题清单逐条输出为 `文件:行号: 描述`（有行号时便于编辑器跳转）；文件级问题（如重名、游离文件、归档块问题）无对应行，省略行号段，输出为 `文件: 描述`。

## 视图与过滤选项

| 选项 | 说明 |
| --- | --- |
| `--view <view>` | `active`（默认）/ `archived` / `all` |
| `--owner <name>` | 按负责人过滤，逗号分隔多值 |
| `--scope <scope>` | 按范围过滤，逗号分隔多值；任务文件内范围多值以半角加号存储（如 `web+server`），过滤值命中任一段即中 |
| `--status <status>` | 按状态过滤，逗号分隔多值；部分取值非法时 stderr 告警并剔除（能继续执行），全部取值非法时报错退出（退出码 1） |
| `--date <date>` | 单日过滤（`YYYY-MM-DD`），与 `--since`/`--until` 互斥 |
| `--since <date>` | 起始日期（含当天） |
| `--until <date>` | 结束日期（含当天） |

⚠️ 过滤只作用于所选视图；不指定 `--view` 时默认只查待完成，过滤落空会附 `--view` 引导提示。日期口径：待完成任务按创建与更新时间，已归档任务按完成时间。

`--view active` 包含搁置项（它们仍在 `.toolkit/task/active/`）。只看真正在推进的任务：

```bash
toolkit task --view active --status 待办,进行中,阻塞
```

只盘点搁置项：`toolkit task --status 搁置`。搁置行附「搁置 N 天」——天数按正文「搁置日期」计算，缺该行回落 `updated` 并标「近似」；超 90 天标 `⚠️`、超 1 年提示「建议终结」。`--format json` 的 `data.items[]` 行对象含 `heldDays`（无搁置日期为空）与 `heldDaysApprox`。

## 导出与导入

| 子命令 | 说明 |
| --- | --- |
| `export [path]` | 导出任务：省略路径或 `-` 输出到标准输出；按扩展名识别 csv / xlsx / json，`--format` 可覆盖；支持 `--view` 与过滤参数 |
| `import [file]` | 从文件或标准输入（`-`）导入；`--format` 指定来源格式，`--target` 选 active / archive，`--on-conflict` 控制同名处理 |

终端交互下两条命令都支持无参向导：`toolkit task export` 依次选择输出位置（终端 / 文件）、格式与视图；`toolkit task import` 依次填写文件、目标与冲突策略，写盘前确认（`--yes` 跳过确认）。非交互环境不进入向导：`export` 省略路径时直接输出 JSON，`import` 必须给出文件或 `-`。

```bash
toolkit task export                  # 标准输出 JSON（可管道给 jq 或 task import）
toolkit task export - --format csv   # 标准输出 CSV
toolkit task export 数据.csv         # CSV 含 UTF-8 BOM、超集列
toolkit task export 数据.xlsx        # 生成三 sheet 的工作簿
toolkit task export 数据.txt --format json # 扩展名不可用时用 --format 指定
toolkit task import - --format json  # 从标准输入导入
toolkit task import 需求清单.csv --on-conflict skip
```

标准输出与写文件的内容逐字一致（CSV 含 UTF-8 BOM），`task export | task import - --format json` 可直接串联；`xlsx` 为二进制：直出终端会拒绝，重定向到文件允许；`--format` 与扩展名不一致时告警并写明实际格式。数据写标准输出时状态提示改走 stderr，避免污染管道。

`--format json` 用于 `task` 总览与 `task stats` 时是报告类输出（统一信封，数据在 `data`）；`task export` 的 JSON 是数据流例外，仍为 `{ schemaVersion: "1.0", summary, items }`，不套信封。

导出产物含派生列「搁置天数」（JSON items 为 `heldDays` / `heldDaysApprox`，非搁置行为空；归档 sheet 不含）：由正文「搁置日期」计算，导入端不识别该列、按未知列忽略，不写入任何任务字段。

导入细节：兼容本工具三种导出产物（JSON 另兼容裸数组格式）；XLSX 自动跳过名为「汇总」的 sheet、支持表头不在首行；表头自动识别中英文别名（不区分大小写），`.toolkitrc.json` 的 `task.importColumns` 自定义映射优先级最高。同名任务文件默认追加序号不覆盖，`--on-conflict skip` 改为跳过并告警；带完成时间的行状态非终结态时自动置「已完成」并告警；范围列含顿号/逗号/括号时提示按单值写入、多值请用半角加号（只提示不自动转换）。导入上限：文件不超过 20 MB、数据行不超过 2 万行；超限直接报错，不进入解析。

`--target archive` 时，已放弃记录若来源未提供正文或正文缺 `> 放弃原因：`，合并为一条软告警（受 `--no-warn` 控制，不阻断导入）。

`--target archive` 的归档契约：按块标题去重——同名任务以**本次导入的内容覆盖**同名块，重复导入同一份文件不会产生重复块（幂等）；块内元数据状态**取自数据**（如源行状态为「已放弃」则写「已放弃」，不强制改写为「已完成」）；缺完成时间的行无法直接归档，跳过并提示改用 `active` 目标。

## 相关页面

- 参考：[完整攻略 · 任务文件规范](../guide/tasks#任务文件规范) · [退出码](./exit-codes)
