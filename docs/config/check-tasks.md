---
title: 任务校验与任务区（task）
---

# 任务校验与任务区（task）

> 软告警开关、勾选框与词标记扫描，以及任务目录与导入列映射。

`task check` 另校验 `scope` 取值是否在项目公约 `.toolkit/charter/index.md` 的端清单内（`common` 恒合法），公约缺失或端清单为空表时跳过；只校验 active 任务，不回溯归档。

计划表检查：`task check` 对执行态（进行中 / 阻塞）任务校验七列结构、最新哈希、任务档计划位置、整表预建档与多需求项计划的需求项声明（`plan-requirement`）；搁置 / 待办任务在转进行中时由 `task update` 校验，不因旧计划缓存阻断任务区体检。`--plan-only` 只跑这些检查，供门禁前置步骤只读调用。`.changeset/` 下出现 `consolidated-*` 聚合文件按错误阻断，要求恢复原文件后逐文件处理。

## 任务校验开关与任务目录（task）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `dir` | string | `".toolkit/task"` | 任务目录，可放项目外（绝对或 `../`），不支持 `~`；CLI `--dir` 优先，未配置时旧 `.tasks/` 只读合并（2.1 移除）；公约固定在 `.toolkit/charter/` |
| `checkWarnings` | boolean | `true` | 软告警总开关（`task check` 的 warn 输出、归档/发版提醒、changelog 无前缀条目告警），被 `--warn/--no-warn` 与 `FX_TOOLKIT_CHECK_WARN` 覆盖 |
| `includeCheckbox` | boolean | `true` | `task check` 是否把正文未勾选的 `- [ ]` 扫为未闭合待办 |
| `pendingMarkers` | boolean | `true` | `task check` 是否扫描词标记（待办/待实施/…）；只认正文行首子项形态，跳过标题、代码块与引用块 |
| `importColumns` | object | 无 | 键 = 实际表头列名（匹配不区分大小写），值 = 标准字段名；优先级高于内置别名表 |

⚠️ 旧键 `check.warnings` / `check.includeCheckbox` / `check.pendingMarkers` 已迁到 `task`：写在 `check` 段不生效，跑 `toolkit upgrade` 自动改写。

`task.dir` 细则：

- 默认值为 `.toolkit/task`（相对项目根）；未配置且旧默认 `.tasks/` 仍存在时，只读能力把两者合并呈现（同一路径或同一任务键冲突以新目录优先，stderr 告警），写入一律落 `.toolkit/task/`，不向旧目录写回。
- 写操作命中仅存在于旧目录的任务时拒绝写入并提示先运行 `toolkit upgrade` 合并迁移；旧目录只读兼容将在 2.1 移除，2.0.x 保留并告警。
- 显式 `task.dir: .tasks` 仍按配置生效，不静默覆盖；`toolkit upgrade` 会把项目层 / 本地层的该项改写为 `.toolkit/task`（全局层跨项目偏好只提示、不自动改写）。
- 不支持 `~` 家目录写法（会直接拒绝），请用项目根相对路径或绝对路径。
- 多项目共用同一任务根时，各项目指向共享根下的独立子目录（如 `../.toolkit/task/web`），不要写同一个目录。
- `task init --dir` 默认把该目录写入项目层配置，`--no-save` 可关闭；旧段名 `tasks` 仍可读取，`toolkit task init` 自动重写。

`importColumns` 的标准字段名：`title` / `status` / `owner` / `scope` / `created` / `updated` / `completed` / `depends` / `body`。

```json
{
  "task": {
    "dir": "../my-tasks-repo",
    "importColumns": { "我的标题": "title", "Deadline": "completed" }
  }
}
```

## 相关页面

- 参考：[配置参考总览](../config) · [任务管理](../cli/task) · [配置体检](../cli/config)
