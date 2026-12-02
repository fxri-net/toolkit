---
title: 校验与任务区（check / task）
---

# 校验与任务区（check / task）

> 软告警开关、勾选框与词标记扫描，以及任务目录与导入列映射。

## 校验与告警（check）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `warnings` | boolean | `true` | 软告警总开关（`task check` 的 warn 输出、归档/发版提醒、changelog 无类型前缀条目告警）；被 `--warn/--no-warn` 与 `FX_TOOLKIT_CHECK_WARN` 覆盖 |
| `includeCheckbox` | boolean | `true` | `task check` 是否把正文未勾选的 `- [ ]` 扫为未闭合待办 |
| `pendingMarkers` | boolean | `true` | `task check` 是否扫描词标记（待办/待实施/…）；只认正文行首子项形态，跳过标题、代码块与引用块 |

`task check` 另校验 `scope` 取值是否在 `.tasks/conventions/index.md` 的端清单内（`common` 恒合法），载体缺失或端清单为空表时跳过；只校验 active 任务，不回溯归档。

## 任务目录与导入列映射（task）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `dir` | string | `".tasks"` | 任务目录，支持绝对路径或 `../` 相对路径，可放项目外；不支持 `~`；被 CLI `--dir` 覆盖，`init` / `tasks` / `conventions` 同口径 |
| `importColumns` | object | 无 | 键 = 实际表头列名（匹配不区分大小写），值 = 标准字段名；优先级高于内置别名表 |
| `startProofFallback` | enum | `"ask"` | 未命中开工词族时的处置：`ask` 提示反问 / `deny` 直接拒绝 |
| `startProofMarkers` | string[] | `[]` | 追加开工词族（中英执行 / 动作 / 交付 / 委托词）；默认内置词族，未命中走反问兜底 |

`task.dir` 细则：

- 不支持 `~` 家目录写法（会直接拒绝），请用项目根相对路径或绝对路径。
- 多项目共用同一任务根时，各项目指向共享根下的独立子目录（如 `../.tasks/web`），不要写同一个目录。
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
