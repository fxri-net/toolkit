---
title: 能力复读（capability）
---

# 能力复读（capability）

> 分组列出包内的规则模块、技能、概念与命令组；新会话、上下文压缩后或长任务开工前先跑一次，再决定加载哪些技能。

```bash
toolkit capability                # 分组摘要：名称 + 一句定位 + 版本
toolkit capability --brief        # 只列名称与版本，适合上下文紧张
toolkit capability --format json  # 机器可读（统一信封）
```

| 段 | 来源 | 内容 |
| --- | --- | --- |
| 规则模块 | `templates/rules/ruleset.json` | id、标题、摘要 |
| 技能 | 包内 `skills/*/SKILL.md` | 名称、版本、首句定位 |
| 概念 | `concepts/catalog.json` | id、名称、摘要 |
| 命令组 | 命令注册表 | 当前可用顶层命令与子命令，旧路径别名不计入 |

- 输出即时生成，不落盘、不缓存：新增技能、命令或概念后无需再同步第二份能力清单。
- 摘要模式按技能 description 首句截断（与 `skill list` 同一口径）；`--brief` 只保留名称与版本。
- 需要某条能力的细节时继续用 `toolkit skill list`、`toolkit concept show <名称|id>` 或对应命令的 `--help`。
- 本机未安装全局 toolkit 时，可在使用该包的项目内通过 `npx @fxri/toolkit capability` 或项目脚本调用。
