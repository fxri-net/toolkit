---
title: Git 纳管范围
---

# Git 纳管范围

| 路径 | 是否入库 | 原因 |
| --- | --- | --- |
| `.tasks/`（active + archive + conventions/） | ✅ 必须 | 任务记录是团队共享的工作记忆 |
| `.agents/skills/` 等技能目录（真源 + 别名薄壳） | ✅ 必须 | 队友 clone 即用、无需逐台重装 |
| `.toolkit/state.json` | ✅ 必须 | 项目态技能归属账，供刷新与清理定位 |
| `.toolkit/trash/` | ❌ 忽略 | 项目内回收站：运行时产物，恢复与清理由 `toolkit trash` 管理 |
| `.toolkit/backup/` | ❌ 忽略 | 迁移备份与历史整理过程档：可回滚点与执行期记录，均不入库、不随 git 分发 |
| `.toolkit/skills.lock` | ❌ 忽略 | 技能操作并发锁：机器与进程相关，残留即孤儿文件 |
| `.toolkit/*.bak` | ❌ 忽略 | 状态文件写盘前的旧副本，真源已在库 |
| `.toolkitrc.json` | ✅ 建议 | 团队统一脱敏、告警、语言配置 |
| `.toolkitrc.local.json` | ❌ 忽略 | 个人本地配置，默认不入库、不随 git 分发 |
| `.archive.lock` | ❌ 忽略 | 运行时排他锁，无共享价值 |
| 导出产物（`tasks.csv` 等） | 按需 | 一般为临时分析产物，默认忽略 |

`toolkit task init` 会生成 `.tasks/` 骨架、项目级技能入口壳与 `.gitignore` 片段；
项目本地依赖含 `@fxri/toolkit` 时还会写入 `prepare` 刷新钩子
（`toolkit skill install --scope project --refresh`，只刷新已有产物；`init --no-hooks` 可关）。
忽略片段缺失时 `toolkit task check` 会提示（运行时产物已出现却未忽略），重跑 `toolkit task init` 即补写。

⚠️ 发布型包注意：技能产物（`.agents/skills/`、各候选目录薄壳、`.toolkit/state.json`）与内置任务区都不在 `.gitignore` 忽略列表，
`npm` 无 `.npmignore` 时可能被打进包——请加入 `files` 白名单或 `.npmignore`（`init` 会提示、不代改）。

⚠️ 活跃任务不提交是常见反模式：换机器 / 工作区被清理后任务记录即丢失，且 `check` / 归档依赖的上下文无从恢复。

**任务区放项目外**：可配置 `"task": { "dir": "../my-tasks-repo" }` 指向独立文档仓库，
`.toolkitrc.json` 仍在项目内提交并声明外置路径；个人可在本地层覆盖 `task.dir`（相对路径基准为项目根）。
多个项目共用一个任务根时，各项目指向共享根下的独立子目录（如 `../.tasks/web`），不要写同一个 `active/archive/conventions` 目录。
