---
title: Git 纳管范围
---

# Git 纳管范围

| 路径 | 是否入库 | 原因 |
| --- | --- | --- |
| `.toolkit/task/`（active + archive） | ✅ 必须 | 任务记录是团队共享的工作记忆；旧默认 `.tasks/` 只读兼容至 2.1，迁移后不再保留 |
| `.toolkit/charter/` | ✅ 必须 | 项目公约索引、分册、历史与退休台账，随 git 分发与分层生效 |
| `.agents/skills/` 等技能目录（真源 + 别名薄壳） | ✅ 必须 | 队友 clone 即用、无需逐台重装 |
| `.toolkit/state.json` | ✅ 必须 | 项目态技能归属账，供刷新与清理定位 |
| `.toolkit/trash/` | ❌ 忽略 | 项目内回收站：运行时产物，恢复与清理由 `toolkit trash` 管理 |
| `.toolkit/backup/` | ❌ 忽略 | `migration/` 迁移备份与 `history/` 执行期过程档：可回滚点与记录，均不入库、不随 git 分发 |
| `.toolkit/cache/` | ❌ 忽略 | 可随时删除的派生缓存，由 sweep / `toolkit clean cache` 回收 |
| `.toolkit/skills.lock` | ❌ 忽略 | 技能操作并发锁：机器与进程相关，残留即孤儿文件 |
| `.toolkit/*.bak` | ❌ 忽略 | 状态文件写盘前的旧副本，真源已在库 |
| `.tmp-*` | ❌ 忽略 | 原子写临时文件，进程中断时可能残留；不参与提交 |
| `.toolkitrc.json` | ✅ 建议 | 团队统一脱敏、告警、语言配置 |
| `.toolkitrc.local.json` | ❌ 忽略 | 个人本地配置，默认不入库、不随 git 分发 |
| `.archive.lock` | ❌ 忽略 | 运行时排他锁，无共享价值 |
| `.workbuddy/memory/` | ❌ 忽略 | 第三方工具的本机运行态目录（缓存、记忆等）：仅本机有效、不入库；目录存在才体检，可用 `!` 否定，已入库需 `git rm --cached` |
| 导出产物（`tasks.csv` 等） | 按需 | 一般为临时分析产物，默认忽略 |

## 命名分层

工具写入的路径、文件、标记与环境变量按所在命名空间分层；不同层各取各的前缀，不把 `fxri-` 与 `toolkit` 叠在同一处，也不统一改成 `fxri-toolkit`。判据以工具源码与仓库规范为准，本表只作速查。

| 命名空间 | 写法 | 示例 |
| --- | --- | --- |
| 包与命令 | 包名带 `@fxri` 作用域；命令名为 `toolkit` | `@fxri/toolkit`、`toolkit task init` |
| 项目 / 用户目录与配置 | 优先放进产品目录 | `.toolkit/`、`~/.toolkit/`、`.toolkitrc.json`、`.toolkitrc.local.json` |
| 环境变量 | 厂商 + 产品两层前缀 | `FX_TOOLKIT_*`（如 `FX_TOOLKIT_REDACT`） |
| 通用目录可见文件与标记 | 独立可见文件加 `toolkit-` 前缀 | `toolkit-global-rules.md`、`toolkit-workspace.md` |
| 用户主目录隐藏状态与锁 | 隐藏文件加 `.toolkit-` 前缀 | `.toolkit-rules.json`、`.toolkit-skills.lock` |
| `.toolkit/` 内产物 | 由目录承担归属，不再重复 `toolkit-` 或 `.toolkit-` 前缀 | `.toolkit/state.json`、`.toolkit/cache/` |
| 技能名 | 厂商前缀加技能族 | `fxri-plan-task`、`fxri-base-charter` |
| Agent 固定入口 | 沿用平台固定文件名，只在其中写指向真源的引用 | `AGENTS.md`、`CLAUDE.md`、`GEMINI.md` |
| 内部机器键 | 新增键用 `fxri.toolkit.<域>`；已发布的旧键与枚举保持兼容不改 | 已有 `fxri.toolkit.skills-state`、`toolkit-first-party` |
| 测试临时目录 | 仅内部测试与临时文件使用 | `fxts-tk-*` |

## 运行时产物命名契约

`.toolkit/cache/` 与 `.toolkit/backup/` 下的文件由 toolkit 生成，一律遵守同一套命名契约；新增产物必须先在 `src/runtime-artifacts.ts` 登记 kind，并同步本文清单与测试，调用方不得自行拼接路径（单测会扫描并拦截）。

- 实体缓存 / 记录：`<YYYYMMDD>-<12hex>.<ext>`；过程档案与备份目录精确到秒：`<YYYYMMDD>-<HHmmss>-<12hex>.<ext>` 或同名目录。
- 单例指针 / 状态：`<kind>.json`，如 `cache/plan/latest.json`。
- 内容键缓存：`cache/skill-sources/<12–16hex>/`，对象身份即哈希，不加日期。
- 临时文件：`.tmp-<kind>-<12hex>`，由 sweep / `toolkit clean cache` 回收。
- 文件名一律 ASCII，分隔符统一 `-`，禁止中文与空格；扩展名按内容：`.json` 机器读、`.md` 人读、`.log` 原始输出。
- 记录类 JSON 必带 `schemaVersion / kind / createdAt / source`；状态型单例沿用自己的 schema。
- 仅对已发版布局保留有限只读兼容：旧 `backup/<时间>/manifest.json` 可读取与清理，旧 `history-redo-*` 可由 `clean history` 回收；新写入一律新布局，不做双写或回退。

目录按生命周期分层：

| 位置 | 内容 | 清理入口 |
| --- | --- | --- |
| `.toolkit/cache/<kind>/` | 可随时删除的派生数据 | 自动 sweep / `toolkit clean cache` |
| `.toolkit/backup/migration/<时间戳>/` | 迁移备份（含 `manifest.json`） | `toolkit upgrade --prune-backups` |
| `.toolkit/backup/history/<日期>-<时间>-<哈希>.md` | 历史整理等执行期过程档案 | `toolkit clean history` |
| `.toolkit/trash/` | 删除回收站 | `toolkit trash` |

已登记 kind：`plan`、`plan-shown`、`plan-note`、`report`、`verify`、`version-intent`、`release-notes`、`history`、`migration`、`rule-target`、`full-run-reason`、`full-run-attempts`、`skill-source`、`update-check`、`version-notice`、`deprecations`、`rules-selection`、`setup-selection`。

`toolkit task init` 会生成 `.toolkit/task/` 骨架与 `.gitignore` 片段；本地依赖含 `@fxri/toolkit` 时还会写入 `prepare` 刷新钩子（`toolkit skill install --scope project --refresh`，只刷新已有产物；`init --no-hooks` 可关）。忽略片段缺失时 `toolkit task check` 会提示（运行时产物已出现却未忽略），重跑 `toolkit task init` 即补写。

项目公约只在显式 `toolkit charter init --dir <目录>` 或旧数据迁移时创建，`task init` 不自动生成。

目录型忽略组（`.toolkit/trash/`、`.toolkit/backup/`、`.toolkit/cache/`）按目录自身判定是否已覆盖：项目里已有 `*.tsbuildinfo`、`manifest.json` 这类宽泛通配时，不会被当成目录已忽略而跳过写入。`task check` 对已入库的运行时产物同样提示 `git rm --cached`。

⚠️ 发布型包注意：技能产物（`.agents/skills/`、各候选目录薄壳、`.toolkit/state.json`）与内置任务区都不在 `.gitignore` 忽略列表，`npm` 无 `.npmignore` 时可能被打进包——请加入 `files` 白名单或 `.npmignore`（`init` 会提示、不代改）。

⚠️ 活跃任务不提交是常见反模式：换机器 / 工作区被清理后任务记录即丢失，且 `check` / 归档依赖的上下文无从恢复。

**任务区放项目外**：可配置 `"task": { "dir": "../my-tasks-repo" }` 指向独立文档仓库，`.toolkitrc.json` 仍在项目内提交并声明外置路径；个人可在本地层覆盖 `task.dir`。多项目共享任务根时，各项目指向其下独立子目录（如 `../.toolkit/task/web`），不要共用 `active/archive`；公约固定在各自项目根 `.toolkit/charter/`，不随共享根移动。共享根若仍用旧默认 `.tasks`，只读兼容在 2.1 移除，请用 `toolkit upgrade` 或调整 `task.dir`。
