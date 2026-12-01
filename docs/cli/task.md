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
toolkit task archive --task 20261112-唐启云-示例任务 # 只归档指定任务（唯一键）
toolkit task archive --dry-run    # 归档预演（只预览，不落盘）
toolkit task check                # 校验 active 与变更集写法
toolkit task check --staged       # 校验暂存区是否带入 active 任务档（任务区在仓库外时提示边界）
toolkit task normalize            # 检查归档块（默认只读）
toolkit task normalize --fix      # 修复归档问题
toolkit task stats                # 周期统计：完成周期 / 滞留 / 吞吐
toolkit task stats --format json  # 统计结果 JSON 输出
toolkit task export 报表.xlsx     # 导出任务（写文件按扩展名识别 csv / xlsx / json）
toolkit task import 需求清单.csv --dry-run # 导入预演
toolkit task add --title "命令分组" --scope cli --yes # 新建任务档（TTY 无参进入交互；非 TTY 须 --yes）
toolkit task update 命令分组 --status 进行中 --yes # 改状态 / 字段；终态须同时给 --completed
toolkit task update 命令分组 --start-proof "全部开始，按计划执行" --yes # 补记开工凭据；无执行动作写 无需执行（仅评估/记录）
toolkit task --dir <path>         # 指定任务目录（CLI 参数 > 配置 task.dir > 默认 .tasks）
toolkit task check --strict       # 任务目录不存在时报错退出（默认容错为空结果）
```

## 任务域选项

| 选项 | 说明 |
| --- | --- |
| `--dir <path>` | 任务目录（优先级：CLI 参数 > 配置 `task.dir` > 默认 `.tasks`） |
| `--redact` / `--no-redact` | 开启/关闭隐私脱敏（默认开启） |
| `--warn` / `--no-warn` | 开启/关闭软告警（默认开启；作用于 `check` 的 warn 输出、归档时的变更集提醒） |
| `--strict` | 任务目录不存在时报错退出（默认容错为空结果） |

## 子命令

| 子命令 | 一句话 |
| --- | --- |
| `list` | 待完成看板（等价于裸 `task`；隐式子命令，帮助中不展示） |
| `init` | 初始化任务区：目录骨架、规范载体、技能入口壳、忽略片段与 prepare 钩子（幂等，已存在不覆盖；`--dry-run` 只输出动作清单；显式 `--dir` 默认写入项目层配置，`--no-save` 可关闭） |
| `add` | 按模板新建任务档；TTY 无参进入交互（标题、负责人、范围三次输入，按 ESC 取消且不建档），非 TTY 须 `--title` 与 `--yes` |
| `update <key>` | 改状态 / 负责人 / 范围 / 依赖；终态须提供 `--completed`，非终态自动清空；从 `搁置` 转出时自动删除 `## 搁置` 节（转 `已放弃` 保留）。`--start-proof <原句>` 写入或替换 `> 开工凭据：` 行；转 `已完成` 时缺有效开工凭据会报错 |
| `archive` | 把终结态任务按完成日期聚合归档；`--task` 只归档指定任务，`--dry-run` 预演；已完成任务缺有效开工凭据时拒绝归档 |
| `check` | 校验 active 任务、规范载体、入口壳、运行时产物忽略、变更集与文件卫生（只报不改） |
| `normalize` | 检查并修复归档块；`--fix` 修复，`--check` 显式声明只读 |
| `stats` | 周期统计（人用视图，不落盘） |
| `export [path]` | 导出任务：省略路径或 `-` 输出到标准输出；写文件时按扩展名识别 csv / xlsx / json，可用 `--format` 覆盖 |
| `import [file]` | 从文件或标准输入导入任务；`--target` 指定 active / archive，`--on-conflict` 控制同名文件处理 |

不带子命令时输出待完成看板，末尾的汇总和 `stats` 使用同一套统计维度；任务正文的 `> 批次：第 N 批（共 M 批）` 行会被解析进「按批次」汇总。

`task add` 交互的影响范围默认取自项目内最近一条任务（含归档），读不到时回落 `cli`；负责人默认取 git 用户名。

机器可读只在 `list` / `stats`（`--format json`）与 `export`（`--format json` 或标准输出）提供；
`check` / `archive` / `normalize` 为文本报告，不支持 `--format json`。

### init

- 项目初始化：建 `.tasks/` 骨架、规范载体与技能入口壳，补齐忽略片段与 prepare 钩子；本机接入（装技能 / 配规则 / 设范围）用 `toolkit setup`，两者不互相替代
- 显式 `--dir` 默认写入项目层 `task.dir`（相对项目根保存，跨盘保留绝对路径），后续命令无需重复传参；`--no-save` 只初始化、不写配置，`--dry-run` 只预览将写入的值
- 任务区位于项目根之外时，结束提示一次共享根建议：多个项目应各指向共享根下的独立子目录（如 `../.tasks/web`）
- 逐项输出动作（新建 / 更新 / 保持 / 追加 / 跳过）与原因，末尾汇总「改动 / 保持或跳过」数
- `--dry-run` 输出同一份动作清单，标明写入项目层，不写任何文件
- 已存在的目录与文件一律保持不覆盖；技能入口壳按「标记版本 + 正文比对」双判据就地更新（版本一致但正文与模板不同同样重写）；`--no-hooks` 跳过 `package.json` 的 prepare 钩子
- `AGENTS.md` 默认不改写：需要追加规范入口指针块时显式加 `--agents-pointer`（幂等，已含则不重复）；文件不存在时始终不新建
- `--workspace`：递归穿过纯文件夹、遇项目即止（`.git` 或项目标志；跳过隐藏目录 / `node_modules` / 符号链接，限深 6 层、上限 200），逐仓初始化并汇总
- `--workspace` 逐仓读取各自的 `task.dir`，不向任何仓库写配置；发现不可读目录时先告警「清单可能不完整」，不阻断其余项目
- 容器根批量初始化后，按同一份计划生成/刷新根路由壳；项目增删或入口变化后重跑即刷新

### archive

- 条件：`status` 为 `已完成` / `已放弃` 且带 `completed`，按完成日期聚合归档
- 已完成任务必须带有效 `> 开工凭据：用户原句「…」` 或 `> 开工凭据：无需执行（仅评估/记录）`；
  缺失、`（待补）` 或只写在代码块里的示例都会被拒绝归档。用 `toolkit task update <键> --start-proof "全部开始，按计划执行"` 补齐
- 归档后提交只带 archive 与代码；`.tasks/active/` 源文件默认不入库（用户明确要求才例外，校验放行 `FX_TOOLKIT_ALLOW_ACTIVE_TASKS=1`）
- `--task <唯一键>` 只归档指定任务；键不存在或尚未终结时报错退出（退出码 1），不落到全量
- 未指定 `--task` 且同时归档多个任务时，stderr 提示建议逐个归档以匹配逐任务提交（不阻断）
- 归档时「计划位置」为「待排期」的任务统一写「已归档」，保留前置 / 后继；已排期的保持原值
- 排他锁防并发；缺 `completed` 的终结态任务跳过并提示
- 完成时间晚于当前系统时间超过 14 小时（跨时区容差）或恰为零点整（疑似只填日期被补零）时软告警
- 文件名简述与正文标题不同源时在固化前软告警（归档块标题取自文件名，固化后不再改）
- 已放弃但正文缺 `> 放弃原因：` 时软告警（受 `--no-warn` 控制），不阻断归档
- 已完成任务正文仍残留 `## 搁置` 节时软告警（提示用 `task update` 改写状态触发自动删节；转 `已放弃` 时保留不计）

### archive 整理子命令

归档块只由工具渲染：历史整理时用它搬块、写合并记录、校验落位，不手改归档文本。

```bash
toolkit task archive merge --date 20261130 --target 20261130-甲-终态任务 \
  --absorbed 20261130-甲-被吸收任务 --conclusion 并入终态 --drop-absorbed
toolkit task archive materialize --date 20261130 --until "2026-11-30 12:00"
toolkit task archive materialize --date 20261130 --include 20261130-甲-终态任务 --out <路径>
toolkit task archive check --range 基线..HEAD
toolkit task archive check --range 基线..HEAD --pending
```

- `merge`：把被吸收任务渲染成 `## 过程摘要` 追加到终态块，条目写 `结论：完整被吸收标题 → 完整终态标题`，
  次数与编号自动重排；重复执行幂等。`--drop-absorbed` 同时删除被吸收块，`--dry-run` 只预览。
- `materialize`：输出只含指定块的归档文本，块序按完成时间降序、文件前言保留；`--until` 按完成时间截止，
  与 `--include` 同时给出时以 `--include` 为准；默认写标准输出。
- `check`：逐条提交校验落位——新增块须连续置顶、块完成时间不晚于提交时间、既有块只允许追加合并记录、不得删块；
  正文比较前按渲染规则归一，只补标题后空行等纯格式调整不算改写，改字、删行仍报；
  存在问题即退出码 1，`--format json` 输出机器可读结果。`--range` 与 `--pending` 至少给一个。
- `check` 同时输出整理候选 `candidates`：`multi-block` 表示单提交新增多个归档块，`pending` 表示工作区未提交的归档块；
  候选只提示、不阻断（退出码仍由落位问题决定），供历史整理判断拆分、合并或先逐任务提交。不进 `pnpm verify`。
- `archive` 归档前若发现未提交归档块，列出三项处置：合并同类需求（默认推荐）、按任务拆分提交、暂不处理；
  TTY 下用选择器，选合并或拆分时中止本次归档并打印命令，非 TTY 只打印后继续。`task check --staged` 同样提示单提交多块。

### check

校验 active 任务与下列形态，只报不改：

- **暂存区（`--staged`）**：读取一次 git 暂存区，`<任务区>/active/` 下的任务档默认不入库，命中即 error；
  先 `toolkit task archive` 再提交，确需提交时用 `FX_TOOLKIT_ALLOW_ACTIVE_TASKS=1` 放行；未传该选项不读取 git；
  流水线环境（`FX_TOOLKIT_PIPELINE` 非空且非 `0`）直接跳过，不启动 git
- **多仓工作区选仓**：写命令按唯一信号（唯一项目 / 唯一有未提交改动 / 唯一已初始化）自动选中并在 stderr 打印依据；
  推断不出时 TTY 交互选择、非 TTY 列候选（含改动数与初始化状态）并给 `--project` 命令；只读子命令同样处理但不改退出码
- **项目产物卫生**：当前目录另有 `.tasks` / `.toolkit` 而项目根在别处时提示「疑似分裂的项目产物」；
  父仓库跟踪了子仓库文件且未声明子模块时提示「嵌套仓库」（均软告警，只报不改；发现本身不进入仓库内部）
- **`--workspace`**：递归穿过纯文件夹、遇项目即止，逐个校验并汇总错误 / 警告数，任一项目有 error 即退出 1；与 `--project` 互斥。不可读目录会先告警「清单可能不完整」，不阻断其余项目
- **任务字段**：frontmatter 合法性、owner / created / 命名规范、重名、`updated` 早于 `created`（error 级）、`depends_on` 闭环、未闭合待办与 `- [ ]`；
  已完成任务缺有效开工凭据同为 error 级，不随软告警开关静音
- **文件名三段**：日期↔`created`、用户名↔`owner`、简述↔正文标题；简述须源出标题（不翻译 / 不音译 / 不缩写），并检查跨平台非法字符、Windows 保留设备名、结尾点或空格、NFC 与长度（均软告警）
- **时间**：completed 晚于当前系统时间超过 14 小时（跨时区容差）或恰为零点整时软告警
- **范围字段**：顿号 / 逗号疑似多值分隔（请改半角加号）、括号疑似注释（请移入正文）、含空格（端名与分类标签不得含空格）；取值须在 conventions 端清单内（`common` 恒合法），载体缺失时跳过
- **词标记**：只认正文行首子项形态（列表项或「标记词：」开头），跳过标题、代码块与引用块，叙述性引用不再误报
- **搁置节**：`status: 搁置` 的档须在正文第一个二级标题处有 `## 搁置` 节，四行顺序固定（搁置原因 / 重启条件 / 进度锚点 / 搁置日期）、
   全角冒号、搁置日期为 `YYYY-MM-DD`；非搁置档残留该节亦提示（转「已放弃」时保留不计）——均软告警
- **放弃理由**：`status: 已放弃` 的档须有非空 `> 放弃原因：` 行；其它状态残留该行亦提示——均软告警
- **阻塞节**：`status: 阻塞` 的档须在正文第一个二级标题处有 `## 阻塞` 节，三行顺序固定（阻塞原因 / 解除条件 / 阻塞日期）、
   全角冒号、阻塞日期为 `YYYY-MM-DD`；解除记录日期晚于阻塞日期时提示转回进行中；非阻塞档保留该节不校验——均软告警
- **文件位置**：游离于 `active/` 层级外的日期前缀文件
- **链接目录**：`active/` 或 `archive/` 的月份目录为 symlink / junction 时跳过扫描并软告警，避免读写任务区外的同名文件
- **本机路径**：`privacy.localPaths` 开启时并入同一扫描——归档与规范载体里的本机绝对路径按档位报 error / warn，`active/` 只提示（详见[隐私体检](./privacy)）
- **规范载体**：旧单文件 `conventions.md` 残留待迁移；
   `conventions/` 缺 `index.md`；形态异常（形态标记、`history.md` 与索引表首列 ID 三者不一致）；
   v3 索引表列集合偏离五列；`history.md` / `retired.md` 表头偏离固定列；
载体各文件表头与分隔行列数不等；`history.md` 数据行首列非稳定 ID；
「修订内容」列含禁用语料；
   分册内残留「确立来源」子项；索引表单元格形态偏离（单一事实源写成裸文件名或反引号分册名、归属含反引号或链接、当前语义缺全角冒号）——
   前两类可由 `toolkit convention format` 机械归一；任务区 md 表格列对齐填充同样由该命令归一
- **技能入口壳**：壳标记版本与当前 toolkit 不一致、标记一致但正文与模板不一致（文案漂移未抬版本）、或被 gitignore 覆盖不会随 git 分发；多落点并存时各合并为一条并内联落点路径
- **变更集写法**：扫 `.changeset` 下待发布变更集，缺类型前缀的顶层条目、未加「- 」列表标记的正文行各转一条并内联条数 / 行数
   （正文行会被 changesets 并入相邻条目作续行，说明性内容请并入条目写成 `- 修改：…`）；正文行**阈值 1 行即报**（单行段落同样会并入上一条目），
   跳过标题 / 引用 / 代码围栏 / HTML 注释；前缀识别取全局表与各配置语言自有前缀的并集，缩进续行随父条目迁属不参与
- **归档块**：复用 `task normalize` 的同一检查实现（见下）
- **文件卫生**：UTF-8 BOM、行尾多余空白、CRLF / LF 混用，统一软告警不阻断

告警文案自带可照做的修复动作：能用 CLI 的直接附最短命令（如 `toolkit task update <键> --owner`、`toolkit task normalize --fix`），
其余写明改哪个文件、哪一行、改成什么（如重命名目标、搁置 / 阻塞节模板）。

### normalize

检查归档块，可选修复：

- **检查项**：元数据四字段完整性、疑似任务块、同一文件内重复任务块（只报不自动删）、完成时间与归档日期漂移、
   完成时间晚于当前系统时间超过 14 小时（跨时区容差）或恰为零点整（仅报告，不自动改值）、降序排序、月份目录归属（链接月份目录跳过扫描并软告警）、
   范围字段形态（顿号 / 逗号分隔可 `--fix` 归一为半角加号，括号疑似注释仅提示人工）、git 冲突标记、文件 BOM（归档文件亦检查，可 `--fix` 去除）、
   文件格式非规范（多余空行、分隔符或标题与正文之间缺空行，可 `--fix` 按规范重写）
- **`--fix`**：自动补齐 / 迁移 / 重排 / 范围归一 / 格式规范重写 / 按并集去重 + 降序确定性解决冲突标记（多写者同天归档的 `pull` 冲突）；
  同时剥离 `active/` 与 `archive/` 下任务档的 UTF-8 BOM（只对带 BOM 的文件写回，输出附「去除 BOM N 个文件」）
- **旧字段名迁移**：检查项会报出仍是 `> 授权：` / `> 执行授权：` 的任务档（可 `--fix`）；
  `--fix` 按行首改名为 `> 需求来源：` / `> 开工凭据：`，保留原行尾形态，输出附「迁移旧字段名 N 行（M 个文件）」。
  先探测后改写：未命中的文件不解析、不写盘，重复执行零改动
- `--fix` 与 `--check` 互斥

### stats

- 完成周期与分布（仅「已完成」，已归档任务创建日期从块标题恢复，缺失者跳过并计数）
- 活跃任务滞留时长（不含搁置：搁置是有意不投入，计入会把平均滞留长期拉高；搁置项在输出末单列「另有搁置 N 个」）
- 按完成月吞吐汇总
- 汇总块与 `toolkit task` 看板一致：按状态 / 负责人 / 范围 / 批次（范围多值拆段、空值与 `-` 归「未标注」；批次解析正文行 `> 批次：第 N 批（共 M 批）`，无该行归「未分批」）
- `--format json` 输出统一信封（字段见[输出约定](../cli#输出约定)），统计字段位于 `data`；
  过滤选项与视图查询一致（`--view` 默认 `all`，含归档）；JSON 的 `byOwner` / `byScope` 仍是完成样本吞吐口径，统一分布见 `summary` 字段，
  `view` 记录本次统计视图（`all` / `active` / `archived`）
- ⚠️ JSON 的 `active.count` / `avgStay` / `maxStay` 均为**不含搁置**口径（字段名未变、含义变更，新增搁置状态后的口径调整）；
  搁置项数在 `active.held` 中单列，读旧脚本时请据此调整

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

`--view active` 包含搁置项（它们仍在 `.tasks/active/`）。只看真正在推进的任务：

```bash
toolkit task --view active --status 待办,进行中,阻塞
```

只盘点搁置项：`toolkit task --status 搁置`。搁置行附「搁置 N 天」——天数按正文「搁置日期」计算，缺该行回落 `updated` 并标「近似」；
超 90 天标 `⚠️`、超 1 年提示「建议终结」。`--format json` 的 `data.items[]` 行对象含 `heldDays`（无搁置日期为空）与 `heldDaysApprox`。

## 导出与导入

| 子命令 | 说明 |
| --- | --- |
| `export [path]` | 导出任务。路径省略或传 `-` 输出到标准输出；写文件时按扩展名驱动：`.csv`（UTF-8 BOM 超集列）/ `.xlsx`（三 sheet）/ `.json`（`{ schemaVersion: "1.0", summary, items }`），`--format` 可覆盖扩展名；目录不存在自动创建；支持 `--view` 与过滤参数 |
| `import [file]` | 从文件或标准输入（`-`）导入；`--format` 指定来源格式（标准输入必填）；`--target active`（默认，生成任务文件）/ `--target archive`（直接写归档块）；`--dry-run` 预演；`--owner`/`--scope` 作为导入行缺失字段的默认值；`--on-conflict rename/skip` 控制同名任务文件处理 |

终端交互下两条命令都支持无参向导：`toolkit task export` 依次选择输出位置（终端 / 文件）、格式与视图；
`toolkit task import` 依次填写文件、目标与冲突策略，写盘前确认（`--yes` 跳过确认）。非交互环境不进入向导：
`export` 省略路径时直接输出 JSON，`import` 必须给出文件或 `-`。

```bash
toolkit task export                         # 标准输出 JSON（可管道给 jq 或 task import）
toolkit task export - --format csv          # 标准输出 CSV
toolkit task export 数据.txt --format json  # 扩展名不可用时用 --format 指定
toolkit task import - --format json         # 从标准输入导入
toolkit task import 需求清单.csv --on-conflict skip
```

标准输出与写文件的内容逐字一致（CSV 含 UTF-8 BOM），`task export | task import - --format json` 可直接串联；
`xlsx` 为二进制：直出终端会拒绝，重定向到文件允许；`--format` 与扩展名不一致时告警并写明实际格式。
数据写标准输出时状态提示改走 stderr，避免污染管道。

`--format json` 用于 `task` 总览与 `task stats` 时是报告类输出（统一信封，数据在 `data`）；
`task export` 的 JSON 是数据流例外，仍为 `{ schemaVersion: "1.0", summary, items }`，不套信封。

导出产物含派生列「搁置天数」（JSON items 为 `heldDays` / `heldDaysApprox`，非搁置行为空；归档 sheet 不含）：由正文「搁置日期」计算，
导入端不识别该列、按未知列忽略，不写入任何任务字段。

导入细节：兼容本工具三种导出产物（JSON 另兼容裸数组格式）；XLSX 自动跳过名为「汇总」的 sheet、支持表头不在首行；表头自动识别中英文别名（不区分大小写），
`.toolkitrc.json` 的 `task.importColumns` 自定义映射优先级最高；
同名任务文件默认追加序号不覆盖，`--on-conflict skip` 改为跳过并告警；带完成时间的行状态非终结态时自动置「已完成」并告警；
范围列含顿号/逗号/括号时提示按单值写入、多值请用半角加号（只提示不自动转换）。
导入上限：文件不超过 20 MB、数据行不超过 2 万行；超限直接报错，不进入解析。
`--target archive` 时，已放弃记录若来源未提供正文或正文缺 `> 放弃原因：`，合并为一条软告警（受 `--no-warn` 控制，不阻断导入）。

`--target archive` 的归档契约：按块标题去重——同名任务以**本次导入的内容覆盖**同名块，重复导入同一份文件不会产生重复块（幂等）；
块内元数据状态**取自数据**（如源行状态为「已放弃」则写「已放弃」，不强制改写为「已完成」）；缺完成时间的行无法直接归档，跳过并提示改用 `active` 目标。

## 相关页面

- 参考：[完整攻略 · 任务文件规范](../guide/tasks#任务文件规范) · [退出码](./exit-codes)
