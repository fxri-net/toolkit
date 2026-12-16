---
title: v1 → v2 升级
---

# v1 → v2 升级

> 2.0.0 的破坏面集中在「脚本里的命令名」与「JSON 解析」；工程侧迁移由 `toolkit upgrade` 一次完成。

## 统一入口迁移（推荐）

1. 升级 CLI：`pnpm add -g @fxri/toolkit`（可选：项目内安装时用 `pnpm add -D @fxri/toolkit@2`）
2. 在当前工程执行 `toolkit upgrade`（TTY 预览后确认；CI / 脚本用 `toolkit upgrade --all --yes`）
   - 需要只读门禁时用 `toolkit upgrade --check`（有可自动处理的残留时退出 1）
   - 自动处理三层配置段名、`package.json` 旧钩子与旧命令名、技能旧名登记、项目公约迁移（旧任务区公约迁到 `.toolkit/charter/`）、历史 `.bak`，以及技能状态、使用事件、索引、队列、上传账本和回收站清单的旧版本写法
3. 重建全局规则：运行 `toolkit rule compose` 重新选择模块并同步到各 Agent；仅需复制文本时用 `toolkit rule compose --copy --no-cache`（`--no-cache` 避免这次输出改写默认组合；已有真源后日常更新用 `toolkit rule apply`）

细节与退出码见 [升级迁移](./cli/upgrade)。迁移只改形态与版本写法、不改行为；迁移后再跑 `toolkit task init`，应该不会再产生改动。

## 手工兜底（自动迁移没覆盖到时）

- 项目配置：`toolkit task init`（只处理项目 / 本地层，原子写入，不再生成同级 `.bak`）
- 技能：`toolkit skill install --yes`（安装器会跟随曾用名迁移）
- 项目公约：`toolkit charter upgrade`（旧任务区公约迁到 `.toolkit/charter/`，保留条目、历史与退休记录）

## 已移除（无别名，须立即改）

| 旧写法 | 替代 |
| --- | --- |
| `toolkit usage rule` | `toolkit rule compose --module usage --no-cache` |
| 原规范入口命令 | `toolkit charter`（已有旧公约运行 `toolkit charter upgrade` 迁移） |

## 已改名（别名保留至 2.1.0）

旧命令命中时由 CLI 在 stderr 提示新路径，脚本可在 2.1.0 前逐步替换。

<!-- toolkit:command-table:start -->
| 旧路径 | 新路径 |
| --- | --- |
| `toolkit changelog` | `toolkit release` |
| `toolkit changelog add` | `toolkit release changeset add` |
| `toolkit changelog doc` | `toolkit release mirror` |
| `toolkit changelog format` | `toolkit release changelog` |
| `toolkit changelog version` | `toolkit release bump` |
| `toolkit rules` | `toolkit rule` |
| `toolkit skills` | `toolkit skill` |
| `toolkit skills gate` | `toolkit config get\|set skill.delivery.default` |
| `toolkit skills path` | `toolkit skill status --path` |
| `toolkit skills sources` | `toolkit skill source` |
| `toolkit tasks` | `toolkit task` |
<!-- toolkit:command-table:end -->

## 技能新旧名对照

| 旧名 | 新名 |
| --- | --- |
| `fxri-plan-to-task` | `fxri-plan-task` |
| `fxri-session-recap` | `fxri-plan-recap` |
| `fxri-skill-authoring` | `fxri-writing-skill` |
| `fxri-docs-writing` | `fxri-writing-docs` |
| `fxri-text-encoding` | `fxri-base-encoding` |
| `fxri-code-encoding` | `fxri-base-encoding` |
| `fxri-code-safety` | `fxri-base-safety` |

`fxri-plan-review` 与 `fxri-release-changelog` 保留原名；新增 `fxri-test-tty`（test 族）。旧名写入 `metadata.previousNames`，已保存选择集与安装迁移会自动跟随新名。

## 配置段名与键名

| 旧写法 | 新写法 |
| --- | --- |
| `skillsInstall` / `skillInstall` | `skill.install` |
| `skillsDelivery` / `skillDelivery` | `skill.delivery` |
| `projectSkills` / `projectSkill` | `skill.install.project` |
| `skills` | `skill` |
| `tasks` | `task` |
| `check.warnings` | `task.checkWarnings` |
| `check.includeCheckbox` | `task.includeCheckbox` |
| `check.pendingMarkers` | `task.pendingMarkers` |
| `skills.autoLink` / `skills.autoLinkReplaceForeign` | `skill.autoLink` / `skill.autoLinkReplaceForeign` |
| `skillDelivery.default` | `skill.delivery.default` |
| `docs.nav.dir` | `docs.dir` |
| `docs.nav.maxPageChars` / `docs.nav.pageSizeExclude` | `docs.pages.maxChars` / `docs.pages.exclude` |
| `docs.dist.dir` | `docs.dist.outDir` |

旧段名在加载期按新路径读取，命中时只登记迁移提示、不逐命令告警；**改名的键不做兼容读取**，配置文件里仍写旧键名时该键不生效、相关命令直接报迁移错误。

三层配置均由 `toolkit upgrade` 就地重写（含全局层 `~/.toolkitrc.json`）。新旧写法并存且内容不同、或键写错层时，先按 `toolkit upgrade --check` 的提示确认，再执行 `toolkit upgrade --prune-legacy` 删除已失效的旧写法 / 误放键；手工兜底时，项目层与本地层可用 `toolkit task init`，全局层用 `toolkit upgrade --layers global`。

## JSON 输出

报告类命令统一为八键信封（字段定义见 [CLI 参考 · 输出约定](./cli#输出约定)）：

```json
{
  "schemaVersion": "1.0",
  "command": "task stats",
  "code": 200,
  "message": "成功",
  "data": { "total": 3 },
  "extend": { "exitCode": 0 },
  "debug": {},
  "issues": []
}
```

读取变化：原顶层字段移入 `data`，`command` 标识命令来源，`code` / `message` 表达结论，`extend.exitCode` 承载进程退出码，`issues` 汇总问题。数据流保持原格式，不套信封：`usage data export`、`task export` 写出的文件、`release changeset` 透传。

## 全局工作目录

新脚本用 `toolkit --cwd <path> <命令>`；各命令原有的 `--cwd` 继续可用。

## 更新日志链接

文档站更新日志按主版本分页后，旧锚点迁到 `/changelog/1.x#…`，按站点内实际链接调整。

## 新命令

`task add` / `task update`、`rule check`、`upgrade`（v1 工程统一入口迁移）、`docs`（默认全量校验，`docs check` 同义）。

## 安装旧版本

v1 最后一个版本保留为 `1.x` 标签：`npm install -g @fxri/toolkit@1.x`。 v1 文档只存在于 `v1.17.8` 标签源码，不另建在线归档站。

## 相关页面

- [CLI 参考](./cli) · [完整攻略](./guide/) · [更新日志](./changelog)
