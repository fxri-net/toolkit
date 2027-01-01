---
title: 发版与更新日志（release）
---

# 发版与更新日志（release）

> 基于 changesets 的发版与多语言更新日志维护。

```bash
toolkit release status               # 默认：待发布变更集概览（只读，不消费）
toolkit release bump                 # 消费变更集 + 格式化（含历史块归一）+ 同步镜像（默认中文）
toolkit release bump --allow-auto    # 无发布说明时生成最小风格 B 块并告警
toolkit release bump --lang en       # 指定语言
toolkit release bump --history       # 兼容旧写法：现已默认归一，无需再传
toolkit release changelog            # 默认只剥离类型前缀并格式化；--history 追溯归组
toolkit release changelog --history  # 连带追溯改写历史版本块
toolkit release audit                # 列出同对象净变更候选（只提示不改写）
toolkit release synthesize --draft   # 按能力主题聚类输出主题、噪声草案与建议去向（只读）
toolkit release check                # 校验最新版本块的结构、版本意图与内容规则（只读）
toolkit release check --all          # 审计全部历史版本块的分区、风格与过程性内容（只读）
toolkit release check --notes        # 只校验发布说明载体（只读）
toolkit release mirror               # 生成/更新文档站更新日志镜像
toolkit release mirror --check       # 逐页比对（主页 + 归档页），不写文件
toolkit release mirror --dry-run     # 只列出将写入与清理的文件
toolkit release publish              # 优先执行项目声明的 release / publish 脚本，未声明时透传给 changesets
toolkit release changeset add        # 创建变更集（透传给 changesets）
toolkit release changeset list       # 待发布变更集只读简表
toolkit release changeset status     # 待发布变更集状态（透传给 changesets）
```

`status` 为默认命令，只读概览；`bump` / `changelog` / `mirror` / `audit` / `synthesize` / `check` 为本包自处理子命令，选项写在各自子命令之后（`release changelog --history`、`release bump --lang en`）。`synthesize` 默认即草案模式（`--draft` 为兼容写法），与 `audit` 一样只提示不改写，有发布面来源时逐条给出「亮点 / 本仓变化 / 丢弃」的建议去向。

`check` 只读校验最新版本块的结构（三段式 + 可选本仓变化段）、版本意图、体量与内容规则，失败设非零退出码；`check --notes` 只校验发布说明载体，供草稿阶段在贴出确认前单独运行。

内容规则（`process-record` / `repo-asset` / `internal-detail` / `theme-length`）的级别由 `changelog.lint` 的「规则 → 级别」对象决定，缺省全部只提示；结构项（概述行、主题数、子项、破坏性迁移、主区行数）始终阻断。个别误伤可在条目末尾写 `<!-- lint-ignore: 规则名 -->` 豁免。

归属判定用 `changelog.surface` 与项目清单的发布文件列表推导发布面（Node 项目默认取 `package.json` 的 `files`），两者都不可得时跳过该规则；`repo-asset` 只判含 `/` 的路径形态对象，自然语言资产由综合与人工确认。

`changeset add` / `changeset status` 的参数原样透传给 changesets；`changeset list` 为只读简表，与 `status` 概览同源。`status` / `changeset list` 的 `--format json` 走统一信封（`data` 内含 `total` / `changesets`）；`changeset add` / `status` 属透传数据流，保持 changesets 自身的输出格式，不套信封。

`release publish` 优先执行项目配置声明的 `release.publish`（命令字符串，转发参数按平台转义后追加）；未配置时读取项目根 `package.json` 的 `release` / `publish` 脚本，按 `packageManager` 声明的包管理器经 shell 执行；两者皆无时，项目根存在 `.changeset` 才回退 changesets publish，否则非零退出并提示声明方式。项目没有可识别的清单时，用 `release.publish` 声明入口即可。

`release status` 现为只读概览，不再是 changesets 透传；旧写法 `changelog version` / `format` / `doc` / `add` 仍可用，命中时 stderr 给出弃用提示，后续版本移除。

| 选项 | 适用子命令 | 说明 |
| --- | --- | --- |
| `--lang <lang>` | bump / changelog / mirror | 输出语言，默认 `zh`；内置语言见 [语言与镜像](../config/changelog)，其余经配置扩展；传入未定义语言时 stderr 告警并回落默认语言 |
| `--redact` / `--no-redact` | bump / changelog / mirror | 开启/关闭隐私脱敏（默认开启；作用于 CHANGELOG 终端展示与落盘） |
| `--warn` / `--no-warn` | bump / changelog / mirror | 开启/关闭软告警（默认开启；作用于发版前未归档任务提醒与无类型前缀条目计数告警） |
| `--history` | bump / changelog | `changelog`：追溯改写全部历史版本块（默认只处理 changesets 新写入块与无分组的最新版本块）；`bump`：只在归一被关闭的旧流程里有用，现已默认归一，传参仅为兼容 |
| `--all` | check | 审计全部历史版本块（含已发布块），逐版本检查结构、过程性内容、风格与细节边界；不校验版本意图与发布说明载体，用于口径对齐验收 |
| `--notes` | check | 只校验发布说明载体（默认 `.toolkit/cache/release/release-notes.md`），不读 `CHANGELOG.md`；载体缺失或不合规以 1 退出；与 `--all` 互斥 |
| `--allow-auto` | bump | 无发布说明时生成最小风格 B 块并告警；默认缺载体即失败 |
| `--exclude <dirs>` | bump / changelog | 额外跳过的目录，逗号分隔；默认已跳过依赖安装目录、构建产物与 gitignore 覆盖的目录 |
| `--include <dirs>` | bump / changelog | 强制处理的目录，逗号分隔；优先于默认跳过名单 |
| `--no-sync-doc` | bump | 发版后不自动同步镜像页 |
| `--check` | mirror | 逐页比对主页与归档页，不写文件；一次列出全部差异页、缺页与多页并汇总数量，有差异时以 1 退出 |
| `--dry-run` | mirror | 只列出将写入与清理的文件清单，不写盘 |
| `--from <path>` / `--to <path>` | mirror | 根 CHANGELOG 与镜像页路径，默认 `CHANGELOG.md` / `docs/changelog.md` |
| `--title <text>` / `--outline <value>` | mirror | 镜像页标题与 frontmatter outline |
| `--no-frontmatter` | mirror | 不写 frontmatter（默认按目标目录站点探测：检测到 VitePress 站点才默认写） |

行为细节：

- `audit`：只读扫描 `.changeset/*.md`，先按显式对象标识（反引号、`fxri-*`、`toolkit <命令>`、`--flag`）聚合，再用自然语言短语相似度兜底；遇到 `consolidated-*` 聚合文件直接报错，要求恢复原文件后逐文件处理
  - 同一对象出现至少两种净变更类型时列出候选，不修改任何文件
- `mirror`：从根 `CHANGELOG.md` 生成文档站镜像页，剥离源 H1、拼固定页头并校验至少一个版本块
  - 默认 `CHANGELOG.md` → `docs/changelog.md`
  - `--lang` 非默认语言（如 `en`）时默认路径追加语言后缀（`CHANGELOG.en.md` → `docs/changelog.en.md`），见 [语言与镜像](../config/changelog)
  - 按主版本分页（`changelogDoc.split`，默认 `major`）：主页保留最新主版本，其余主版本归档为 `docs/changelog/<major>.x.md`
  - 主页紧随页头追加一行「历史版本」入口；只有单一主版本时不拆页、不加入口，输出与原整篇镜像逐字一致
  - 归档目录取镜像目标去扩展名的同名目录（`docs/changelog.md → docs/changelog/`、`docs/changelog.en.md → docs/changelog.en/`），中英归档互不覆盖
  - 归档页带生成标记，同步只删除带标记且本次不再生成的页；无标记的多余页保留并提示人工处理
  - `--dry-run` 只打印将写入与清理的文件清单，不写盘；`--check` 逐页比对并以 1 退出表示待同步
  - `bump` 成功后自动执行一次（`--no-sync-doc` 关闭）；根文件或目标目录缺失只告警，内容同步失败（含标题前言缺失）以非零退出
- `bump`：项目根缺 `.changeset` 时前置报错并提示依赖 changesets，不把原始异常抛给用户。
- `bump` 流程：先校验版本意图（默认 patch，minor / major 须在 `.toolkit/cache/release/version-intent.json` 写明 `reason` / `migration` / `deprecation`，缺项即失败且不消费变更集），再校验发布说明载体（默认 `.toolkit/cache/release/release-notes.md`，缺失即失败，显式 `--allow-auto` 才生成最小风格 B 块），随后透传 changesets 消费变更集并做历史块归一与格式化。语义分组只作草案中间产物。
  - 写入前后保留首个版本标题之前的前言（标题与说明），changesets 丢弃时自动补回
  - 改写范围只覆盖本仓自身的包：跳过依赖安装目录（`vendor`、`node_modules`、`.venv` 等，含 composer `config.vendor-dir` 自定义目录）与构建产物目录、gitignore 覆盖的目录。判据不看文件是否被 git 跟踪，把 `vendor` 提交进版本库的项目同样不会改写第三方日志
  - 归类信号：`类型：` 前缀归入「新增功能 / 问题修复 / …」等分组；含英文源组的块内条目按前缀纠正到正确分组。以下归类只作用于历史块，新版本块来自发布说明载体
  - 分组生成：无 `###` 分组的版本块按前缀生成规范分组（默认只处理最新一块，`--history` 处理全部版本块）；无前缀条目按所属源组标题兜底、无源组时归入其他变更
  - 清理变更集条目重复前缀的问题：以 `- ` 开头的条目会被 changesets 再加一层前缀，变成 `- - 条目` 并缩进成续行，格式化时还原为顶层条目
  - 补发布日期。分组标题集合随版本演进，块内无法归入任何语义分组的其它分组连同标题原样附于块末、不丢弃
  - 历史块默认保留当时口径、不追溯改写
  - 加 `--history` 追溯：历史块内条目按其类型前缀归位、无前缀条目按既有组标题归位、无分组的块按前缀生成分组
  - 组标题统一为当前语言口径，无法识别的分组连同标题原样保留、不臆造归属
  - 自检与告警：归类前后做条目数自检。归类只应搬移条目、不应减少，减少即 stderr 告警提示人工核对；相邻重复条目保留并告警，不静默合并
  - 存在未归档 active 任务时软告警，变更集条目缺 `类型：` 前缀时计数软告警
- `changelog`：默认只剥离类型前缀并格式化；加 `--history` 才追溯改写历史版本块并做语义分组归组；遍历范围与 `bump` 相同，变更集条目缺类型前缀时同样计数软告警
- `check`：只读 `CHANGELOG.md` 最新版本块与发布说明载体。检查项一次列全不短路——概述行、亮点超限、破坏性缺迁移、过程动词开头、内容规则（按 `changelog.lint` 级别）、主区超限、版本意图不合规、载体结构不合规、说明与日志主题数不一致；「亮点不足」列为提示项、不影响退出码。失败时 stdout 给结论与全部问题、退出码非零；「本仓变化」段不参与亮点主题数，内容规则与亮点同源（一次性过程与验证结果）并加判内部细节
- `check` 的结构风格：亮点含缩进子项始终失败；主题行 >100 字归入 `theme-length` 规则，级别由 `changelog.lint` 决定（缺省提示），技术密度偏高只提示
- `check` 的规则输入：`process-record` 按发布面判据判一次性对象（提交 / 归档块 / 变更集 / 版本块 / 日志块 / 任务档）计数或加工、测试类主体加通过 / 失败的一次性状态、内部技能版本号与仓库过程短语；概述行、亮点与本仓变化共用同一信号目录（仓库过程短语只作用于亮点），升级必读只判一次性对象计数与内部版本号
- `check` 的其余规则输入：`repo-asset` 按发布面判亮点里的仓库资产；`internal-detail` 判「本仓变化」的内部编号 / 脚本 / 调试输出；`theme-length` 判主题行长度
- 条目末尾的 `<!-- lint-ignore: 规则名 -->` 在判定与展示前剥离
- `check` 的已发布块（按 `release.tagFormat` 拼出的标签存在，默认 `v{version}`）跳过内容规则、风格与载体主题比对，只做结构检查；`release.tagFormat` 缺 `{version}` 占位时告警并回落默认
- `check --all` 只读审计全部历史版本块，逐版本列出问题与提示并汇总；有错误时以 1 退出。不读版本意图与发布说明载体，内容规则最高只到提示（已发布块是不可变快照，审计只暴露口径偏差，不改历史版本块）
- `check` 的载体校验在载体存在时执行；缺失时跳过并提示，不阻断；内容规则与日志块共用同一判定实现
- `check --notes` 只校验发布说明载体，复用载体结构与内容规则（级别取 `changelog.lint`）；载体缺失以 1 退出并提示路径；与 `--all` 同时传参时报错
- 类型前缀只作归类信号：归类后条目已识别的 `类型：` 前缀被剥离（`- 修复：xxx` → `- xxx`），类型由分组标题承接，避免重复
  - 未识别的前缀（如正文里的 `说明：`）与依赖源条目 `- Updated dependencies`（续行承载包版本）原样保留
  - 语言未声明 `groups` 时不改分组、只剥离可识别前缀
- 其余子命令（`changeset add` / `changeset status` / `publish` / `changeset pre|tag|init`）原样透传给 changesets
- 发版相关配置（`release.*` 与 `changelog.*`）按项目根读取，与清单、`.changeset` 同一基准；`release changeset tag` 仍按 changesets 自身标签规则，自定义 `release.tagFormat` 与默认不一致时执行前告警
- `changeset add` 为 changesets 的交互式命令：非 TTY 下打印交互界面并以 0 结束、不创建变更集，请在真实终端运行
- 透传子命令的退出码原样返回，子进程被信号终止时按 `128 + 信号编号`（见 [退出码](./exit-codes)）
- 透传子命令以 changesets 2.27 为准；运行时下限 Node.js >= 18.17.0（Node 18 已 EOL，仅保证可运行）

## 发版流程

在项目根执行（下例按全局安装写；项目内安装时命令前加 `pnpm exec`）：

```bash
toolkit release changeset add        # 创建变更集（等价 changeset）
toolkit release bump                 # 发版 + 自动语义分组归类与组标题格式化（默认中文）
toolkit release changelog --lang en  # 指定语言仅格式化（内置 zh / en）
toolkit release changelog --history  # 连带追溯改写历史版本块
toolkit release mirror               # 生成/更新文档站更新日志镜像
toolkit release mirror --dry-run     # 预演：只列出将写入与清理的文件
```

`bump` 成功后自动同步镜像页（`--no-sync-doc` 关闭）；镜像页由根 `CHANGELOG.md` 剥离 H1 后拼固定页头生成，按主版本分页默认开启（`changelogDoc.split`），单一主版本时输出与整篇镜像逐字一致。路径等可用 `release mirror` 的 `--from` / `--to` / `--title` / `--outline` 或 `changelogDoc` 配置段覆盖。

⚠️ 跨语言边界：语言在**首次归组时确定**，换语言重跑不会重新归组既有块；确需改语言只能用 `replacements` 写死「源标题 → 目标标题」映射。分组语义与归类信号见上文「行为细节」。

## 相关页面

- 参考：[完整攻略 · 多语言 CHANGELOG](../guide/release#多语言-changelog) · [配置参考 · 语言与镜像](../config/changelog)
