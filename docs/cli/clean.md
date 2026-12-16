---
title: 统一清理（clean）
---

# 统一清理（clean）

`toolkit clean` 把 `.toolkit` 下可再生成或只服务于本地过程的目录集中到一处清理：缓存、备份残留与历史整理过程档。默认只预览，不指定清理方式与确认时不会删除任何内容。

## 常用命令

```bash
toolkit clean                              # 终端内多选类别与清理方式，确认后执行
toolkit clean --scope cache --older-than 30 --dry-run
toolkit clean --scope history --all --yes
toolkit clean --scope all --keep 5 --yes
toolkit clean --scope backup --all --dry-run
```

## 参数

| 参数 | 说明 |
| --- | --- |
| `--scope <list>` | 类别：`cache` / `backup` / `history`，多个用逗号分隔，`all` 表示三类；非交互环境必须显式给出 |
| `--target <target>` | 位置：`project` / `global` / `all`；缺省在项目内取项目根、在用户主目录取 `global` |
| `--older-than <days>` | 清理早于指定天数的条目 |
| `--keep <n>` | 每类保留最近 n 项，其余清理 |
| `--all` | 清理所选类别全部条目；与 `--older-than` / `--keep` 三选一 |
| `--dry-run` | 只预览，不删除 |
| `--yes` | 非交互环境确认执行；未加时只预览 |
| `--format <format>` | `json`，输出八键信封到 stdout |

## 清理类别

| 类别 | 范围 | 边界 |
| --- | --- | --- |
| `cache` | `.toolkit/cache/` 下的计划（含便笺）、汇报、验收戳、全量门禁记录与构建缓存 | 被 active 任务引用的计划与汇报缓存不删 |
| `backup` | 项目根与用户主目录的 `.toolkit/backup/` 下不含 `manifest.json` 的残留与旧版散落目录，含规则落点备份 | 迁移备份在 `backup/migration/`，改用 `toolkit upgrade --prune-backups` |
| `history` | `.toolkit/backup/history/` 过程档案与旧版 `history-redo*` 记录 | 历史整理备份分支与 reflog 不在此范围 |

## 行为

- **默认只预览**：未给出 `--older-than` / `--keep` / `--all` 时列出可清理项但不删除；给出方式但未加 `--yes`（非交互）时同样只预览。
- **交互可选范围**：终端内无参运行时先多选类别，再选择清理方式与天数 / 保留数，预览后确认。
- **保护引用**：扫描任务区 `active/`（默认 `.toolkit/task/`，兼容期含旧 `.tasks/active/`）登记的计划哈希，对应计划（表 / 标记 / 便笺）与汇报缓存不参与清理。
- **迁移备份分离**：含 `manifest.json` 的迁移备份由 `upgrade --prune-backups` 管理，`clean` 只提示数量。
- **规则落点备份**：`rule apply` / `rule remove` 在用户主目录 `.toolkit/backup/` 下写入的规则备份同属 `backup` 类别，按 `--target global` 或 `all` 扫描。
- **不默认全清**：`--all` 也只在显式指定类别后生效，且执行仍需 `--yes` 或终端确认。
- 删除统一走安全删除入口：目标必须在项目根或用户主目录内，越界即拒绝。

## JSON 契约

`data` 字段：

| 字段 | 说明 |
| --- | --- |
| `categories` | 本次选择的类别 |
| `roots` | 实际扫描的根目录 |
| `selection` | 清理方式；`null` 表示只预览 |
| `items` | 全部可清理项（category / path / bytes / mtimeMs） |
| `removed` | 已删除（预演时为将删除）的路径 |
| `kept` | 按 `--keep` 或未命中条件保留的路径 |
| `protectedItems` | 因被 active 任务引用而跳过的路径与原因 |
| `migrationBackups` | 交由 `upgrade --prune-backups` 的迁移备份目录 |
| `dryRun` | 是否为预演 |

## 相关页面

- [回收站（trash）](./trash)：用户可见删除的恢复与按策略清理
- [升级迁移（upgrade）](./upgrade)：迁移备份的清理与恢复
