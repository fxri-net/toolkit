---
title: 任务取证（task review）
---

# 任务取证（task review）

复核与建档前用它取结构化的现场证据，省去逐篇打开任务档。只读取证，不建档、不写盘、不执行任务动作。

```bash
toolkit task review --format json
toolkit task review --keyword "规范面" --keyword "全量走查" --format json
```

`data` 含四组：

- `duplicates`：active 与 archive 标题归一后的重复候选，只提示、需人工判别是否延续任务
- `issues`：与 `task check` 同源的校验问题，按级别与文件名给出
- `plans`：逐档列出计划标识、缓存是否可解析与表行数
- `surfaces`：按 `--keyword` 列出命中该词的 active 档，路径相对任务目录

`--keyword` 可重复传，只扫 active 正文，不传则该组为空。取证结果只作线索，门禁判定仍以 `task check` 与执行态入口体检为准。容器级汇总会话不支持此命令，需进入具体项目会话或显式 `--dir`。

工具不可用时按 [任务管理](./task) 的手工步骤逐篇核对，并在结论中说明降级。

## 相关页面

- 参考：[任务管理](./task)
