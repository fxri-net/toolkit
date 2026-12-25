# 配置参考

> 目标读者：需要按项目定制行为的用户。字段枚举与 `src/config.ts` 解析代码同源。

## 解决什么问题

不同项目对脱敏、告警、语言、导入列映射的需求不同；`.toolkitrc.json` 让这些定制随仓库走、团队共享。个人偏好（关升级提示、个人脱敏规则等）不必污染团队配置，按作用域分两处落：跨项目的放全局文件 `~/.toolkitrc.json`，仅本项目的放本地文件 `.toolkitrc.local.json`（默认不入库）。

## 配置文件三层

| 层 | 文件 | 定位方式 | 用途 |
| --- | --- | --- | --- |
| 全局层 | `~/.toolkitrc.json` | 固定路径 | 个人跨项目偏好，不随 git 分发，换机器需手动迁移 |
| 项目层 | `.toolkitrc.json` | 自 `process.cwd()` 向上逐级查找最近一份（**止于 home**） | 团队共享配置，随仓库走 |
| 本地层 | `.toolkitrc.local.json` | 自 `process.cwd()` 向上逐级查找最近一份（**止于 home**） | 个人按项目、仅本人可见，默认被 git 忽略 |

- **各自独立查找**：项目层与本地层分别向上查找最近一份，不要求命中同一目录——monorepo 子目录只放本地文件时不会吞掉上层团队配置
- **项目层止于 home**：向上查到 `~` 即停，避免把全局层 `~/.toolkitrc.json` 误当项目层读取 （同一文件被两层重复读取会让全局配置顶掉团队配置）；cwd 不在 home 之下时该边界不触发，退化为查到盘根为止。**home 本身不作为项目根**：在 `~` 执行时项目层 / 本地层写入被拒绝，避免项目层落点与全局文件同址
- **本地层止于 home**：向上查到 `~` 即停，避免把 `~/.toolkitrc.local.json` 误当项目下的本地层命中（全局层读的是 `~/.toolkitrc.json`，两者并非一对）； ⚠️ cwd 不在 home 之下时（如 Windows `D:\…`、home 在 `C:\Users\…`）该边界不触发，退化为查到盘根为止。`toolkit config status` 检测到 home 下存在 `.toolkitrc.local.json` 时会给出 `info` 级提示，指明该文件不参与查找
- **命中路径可能位于仓库根之上**：向上查找不设仓库根边界，父目录散落的本地配置文件也会被命中；`toolkit config status` 可作排查入口——绝对路径仅在 `--format json` 输出可见，文本模式折叠 home 前缀为 `~/…`
- **版本下限**：读取 `.toolkitrc.local.json` 需要支持本地层的版本（2.0 起均为标配）；更早版本静默忽略该文件（不报错），团队版本不一时会呈「我本地生效、同事机器不生效」

## 合并语义

三层统一**深合并**：对象逐层递归合并，数组与标量整体替换；`null` 与未写等价（视为不覆盖）。

| 层间跳变 | 粒度 | 数组字段行为 |
| --- | --- | --- |
| 全局层 → 项目层 | 深合并（对象递归） | 整体替换 |
| 项目层 → 本地层 | 深合并（对象递归） | 整体替换 |

⚠️ **数组字段**的覆盖是**整段替换、非追加**：个人想「补一条」脱敏规则，实际会顶掉团队整组规则（安全相关）——要追加规则应改项目层并与团队协商。

⚠️ 本地层**不支持删除 / 清空团队键**：字段写 `null` 与未写等价（团队值保留）；将来若需清空能力，会以独立提案引入显式哨兵。

⚠️ 任一层的**段值为非对象**（如 `"redact": "off"`、`"task": 123`、`"task": null`）时告警 + **整段按未写处理**（不覆盖 / 不顶掉其他层的同类段，安全侧优先）。

**三层取值示例**（同一份配置在全局 / 项目 / 本地各写一段，演示逐层合并）：

```json
// ~/.toolkitrc.json（全局层）
{ "updateCheck": { "enabled": false } }

// .toolkitrc.json（项目层）
{ "redact": { "enabled": true, "disable": ["手机号"], "rules": [{ "name": "内网域名", "pattern": "…" }] } }

// .toolkitrc.local.json（本地层）
{ "redact": { "enabled": false }, "task": { "dir": ".toolkit/task-mine" } }
```

- `redact`：全局层未配该段，项目层的 `disable` / `rules` 生效；本地层深合并只把 `enabled` 改成 `false`，`disable` / `rules` 仍在
- `task.dir`：仅本地层写 → 取本地层的 `.toolkit/task-mine`（个人任务区，团队不受影响）
- `updateCheck.enabled`：仅全局层写 → `false`
- 若项目层也写了 `changelog` 段，其 `languages` 与全局同名字段**逐键深合并**：项目层写过的键覆盖全局、未写的键仍取全局

⚠️ 深合并是 `skill.install` / `skill.install.project` 这类「同一段内分属不同层」的键能各写各的前提：若仍按段级整体覆盖，项目层写出 `skill.install.project` 会把全局层的 `skill.install.mode` 从合并结果里挤掉，`config get skill.install.mode` 会误报未配置。

## 配置体检

`toolkit config status` 只读查看三层配置的命中文件、来源层与生效情况，不打印配置值；`config get <key> --explain` 展开单个键的三层覆盖链；`config set <key> <value> --dry-run` 在写入前预览改动。命令细节见 [配置体检（config）](./cli/config)。

## 其余规则

- 覆盖链：CLI `--flag` > 环境变量 > 本地层 > 项目层 > 全局层 > 默认值
- 某级文件存在但非法（JSON 解析失败、或顶层非对象）：跳过该级继续向上，都不合法视为无配置。**降级不静默**：命中时 stderr 告警一次（同一进程内同一「文件 + 键」只提示一次），提示按「未配置」处理
- 配置段显式写出但类型不符（非对象）同样告警后按未配置处理
- **字段级类型校验**：`task.dir`（须**非空**字符串）、`redact.enabled` / `updateCheck.enabled` / `task.checkWarnings`（须布尔）类型不符时 stderr 告警并**按未写处理**（回落团队值 / 默认值）；`task.dir` 写空字符串同样告警并按未写处理、回落默认 `.toolkit/task`
- 降级告警均给出回改路径：已登记的键可直接运行 `toolkit config set <键> <值> --layer <层>` 改写，或 `toolkit config unset <键> --layer <层>` 清除；未登记的键写明应改的配置文件；整文件解析失败则提示修正 JSON 后重试
- 带 UTF-8 BOM 的配置文件可正常解析（Windows 下 PowerShell 写出场景）
- 未找到：全部使用默认值
- 不设强制 schema/版本字段：未知字段忽略，配置项变更随主版本记录于 CHANGELOG，读取向后兼容
- **`task.dir` 相对路径的解析基准为项目根**（git 工作树 / 项目标志目录），monorepo 子目录执行与仓库根一致
- **不支持 `~` 家目录写法**：`~/.toolkit/task` 会被直接拒绝并提示改用项目根相对路径或绝对路径（各平台家目录语义不一致，不做展开）
- 多项目共用一个任务根时，各项目把 `task.dir` 指向共享根下的独立子目录（如 `../.toolkit/task/web`），不要写同一个目录；`task init --dir` 默认把该目录写入项目层配置，`--no-save` 可关闭
- **默认值与只读兼容**：未配置 `task.dir` 时默认目录为 `.toolkit/task/`；旧默认 `.tasks/` 只读兼容并参与合并读取（同一路径或同一任务键冲突以新目录优先，stderr 告警），写入一律落 `.toolkit/task/`，不向旧目录写回；写操作命中仅存在于旧目录的任务时提示先运行 `toolkit upgrade` 合并迁移。旧目录只读兼容将在 2.1 移除（2.0.x 保留并告警），`toolkit upgrade` 会合并迁移旧目录并改写项目层 / 本地层显式 `task.dir: .tasks` 与 `.prettierignore` 旧排除行
- 任务区位于项目根之外时任务生命周期照常（计划表、建档、状态流转、任务级验收、归档与沉淀都作用于任务库），只是归档不随代码提交，项目内检查（暂存区、提交范围）跳过并说明原因

## 本地配置文件为何默认被 git 忽略

本地层属个人私有配置，默认不入库，落地三机制：

1. `toolkit task init` 幂等补齐 `.gitignore` 忽略行（首次追加片段，之后按原位置就地重建；已被既有规则覆盖则跳过；存量项目升级后需**重跑 `toolkit task init`** 补写，幂等可安全重跑）。不想改团队 `.gitignore` 者，可自行把该行写进 `.git/info/exclude`（本地排除、不进版本控制，同样被 `git check-ignore` 识别）
2. `toolkit task check` 检测到该文件存在但未被忽略时**软告警**（warn 级，不阻断）；已跟踪态提示 `git rm --cached`（`git check-ignore` 对已跟踪文件恒返回「未忽略」，须先移除跟踪）；非 git 仓库、或文件位于**当前仓库工作树之外**时判定不适用、不告警
3. `toolkit config status` 只读展示三层生效情况与来源，其「本地配置文件未纳入忽略」提示**不受任何配置开关影响**（除 `--format` 非法外恒输出）

⚠️ **自指关系**：`task check` 的上述软告警受 `task.checkWarnings` 支配，而该开关可被本地层（那个未入库的文件本身）设成 `false` → 告警被同一个文件静音、团队无从察觉。故不以 `task check` 为唯一自查通道，改由 `config status` 的对应提示兜底（它不受开关影响）。命令用法见 [CLI 参考 · 配置体检](./cli/config)。

## 字段总览

```json
{
  "redact":        { "enabled": true, "disable": [], "rules": [] },
  "privacy":       { "localPaths": "off" },
  "check":         {},
  "task":          { "dir": ".toolkit/task", "checkWarnings": true, "includeCheckbox": true, "pendingMarkers": true, "importColumns": {} },
  "changelog":     { "languages": {}, "lint": {}, "surface": [] },
  "changelogDoc":  { "source": "CHANGELOG.md", "target": "docs/changelog.md" },
  "updateCheck":   { "enabled": true },
  "skill":         { "autoLink": true, "autoLinkReplaceForeign": false, "install": { "mode": "skills" }, "delivery": { "default": "full", "rules": [] } },
  "workspace":     { "agent": "trae" },
  "usage":         { "enabled": false, "sources": {}, "skill": {}, "capture": {}, "storage": {}, "upload": {} },
  "docs":          { "dir": "docs", "nav": {}, "pages": {}, "dist": {}, "titles": {}, "rules": {} },
  "activation":    { "mode": "all", "include": [], "exclude": [], "markers": { "include": [], "exclude": [] }, "gitRemotes": [] },
  "policies":      [],
  "skillProfiles": {},
  "release":       { "publish": "", "tagFormat": "v{version}" }
}
```

⚠️ `usage` 段只读全局层 `~/.toolkitrc.json`；项目层与本地层误写只告警、不生效，避免克隆仓库后被动开启采集。

⚠️ `workspace.agent` 用于选择根路由壳的平台（取值见 [工作区](./cli/workspace)），仅允许**全局层 / 本地层**；项目层写入会被拒绝，避免团队仓库强行指定 agent。

⚠️ `privacy.localPaths` 默认关闭（`off`）：任务写盘与归档都不做路径归一、扫描也不执行；改成告警（`warn`）/ 阻断（`error`）后才把盘符与用户主目录路径归一为 `<本机>/…/末段`、`~/…/末段`，并由 [隐私体检](./cli/privacy) 按档位决定提示或阻断。开源仓库可开启，业务仓库通常保持默认，以便归档保留本地路径。

⚠️ `docs.dir` 与 `task.dir` 用同一基准：相对路径以项目根为准，子目录执行不会把文档站落到子目录下；`~` 写法直接报错，改用项目根相对路径或绝对路径。

⚠️ **段名与键名统一为单数能力域**，旧写法按下述迁移：

- 段级：`skillsInstall` / `skillInstall` → `skill.install`，`skillsDelivery` / `skillDelivery` → `skill.delivery`
- 段级：`projectSkills` / `projectSkill` → `skill.install.project`，`skills` → `skill`，`tasks` → `task`
- 键级：`check.warnings` → `task.checkWarnings`，`check.includeCheckbox` → `task.includeCheckbox`，`check.pendingMarkers` → `task.pendingMarkers`
- 键级：`skills.autoLink` / `skills.autoLinkReplaceForeign` → `skill.autoLink` / `skill.autoLinkReplaceForeign`
- 键级：`skillInstall.mode` / `.targets` → `skill.install.mode` / `.targets`，`projectSkill.mode` / `.targets` → `skill.install.project.mode` / `.targets`
- 键级：`skillDelivery.default` → `skill.delivery.default`
- 文档键：`docs.nav.dir` → `docs.dir`，`docs.nav.maxPageChars` / `docs.nav.pageSizeExclude` → `docs.pages.maxChars` / `docs.pages.exclude`，`docs.dist.dir` → `docs.dist.outDir`
- 使用情况键：`usage.skills.mode` / `usage.skills.include` / `usage.skills.exclude` → `usage.skill.mode` / `usage.skill.include` / `usage.skill.exclude`（旧键读时兼容并提示，`upgrade --layers global` 重写）

旧段名仍可读取，命中时按新段名生效、加载期不再逐命令告警；`toolkit config status` 会列出迁移提示；`toolkit upgrade --prune-legacy` 或 `toolkit task init` 会把**项目层 / 本地层**配置文件里的旧段名重写为新段名（原子写入，不再生成同级 `.bak`），全局层用 `toolkit upgrade --layers global`。新旧段并存且内容不同、或段写错层时，先按 `toolkit upgrade --check` 的提示确认，再加 `--prune-legacy` 删除已失效的旧段 / 误放段。

⚠️ **改名的键默认不做兼容读取**：配置文件里仍写旧键名时该键**不生效**，`docs.*` 旧键由命令直接报迁移错误（如 `docs.nav.dir 已更名为 docs.dir`），其余由 `toolkit config status` 列为待处理项；跑一次 `toolkit upgrade`（或手工把键名改成新键）即可恢复。例外：`usage.skills.*` 读取时兼容旧键并提示一次，`config status` 显示读取兼容与迁移指引，`toolkit upgrade --layers global` 可自动重写为 `usage.skill.*`，2.1 起移除旧键兼容。

⚠️ `check` 段的 `warnings` / `includeCheckbox` / `pendingMarkers` 已全部迁到 `task`：段名留在字段总览只为让 `config status` 识别尚未重写的旧配置，写在 `check` 段不生效。

旧 `activation` 段空名单时由 `toolkit upgrade` 直接删除；含名单、标记或存在 `skill.delivery.rules` 时只列人工项——两者优先级高于 `policies`，自动迁移会改变行为。2.1.0 移除兼容。

写入入口统一为 `toolkit config set`（`list` 查看可写键，`get --explain` 展示来源层与覆盖链）；可写范围仅简单叶子键，字符串数组键如 `docs.nav.helpChildren`、`docs.pages.exclude` 可用逗号分隔写入，嵌套简单叶子键如 `changelog.notesFile`、`skill.install.mode` 可直接写；`redact.rules`、`changelog.languages`、`changelog.lint` 等对象 / 复杂嵌套字段仍手改文件。

段名清单（`CONFIG_KNOWN_SECTIONS`）与本段总览由单测锁定一致；`config status` 遇到未知段时会附带列出可用段名。

## 配置分页

| 分组 | 内容 |
| --- | --- |
| [任务校验与任务区（task）](./config/check-tasks) | 软告警开关、勾选框与词标记扫描、任务目录与导入列映射 |
| [技能分发偏好（skill）](./config/skill) | 软链自愈、分发形态（全文 / 入口壳 / 不安装）与全局、项目面安装偏好 |
| [作用域配置（activation / policies）](./config/activation) | 按项目 / 目录决定技能是否生效；默认全域生效 |
| [隐私脱敏（redact）](./config/redact) | 内置规则清单、按名禁用与自定义规则 |
| [语言与镜像（changelog / changelogDoc）](./config/changelog) | 语言表与文档站更新页镜像 |
| [升级检查（updateCheck）](./config/update) | 提示频率、通道、registry、缓存与诊断 |
| [缓存目录](./config/cache) | 本机缓存布局、迁移与清理 |
| [使用情况配置](./usage/configuration) | 总开关、来源、技能范围、字段、存储与上传；仅全局层（跨组） |
| [文档站校验（docs theme / docs nav / docs titles）](./cli/docs-check#配置) | 导航阈值、产物目录、sitemap 策略、搜索实现、标题扫描范围与豁免、规则开关（跨组） |

## 相关页面

- 参考：[完整攻略 · 隐私脱敏](./guide/release#隐私脱敏) · [CLI 参考](./cli)
