---
title: 全局规则
---

<script setup> import RuleComposer from '../components/RuleComposer.vue' </script>

# 全局规则

> 整篇规则可直接复制；也可以在下方的组合器里自由勾选模块、调整顺序并一键复制。

## 用途与场景

- 全局规则会整段进入 Agent 上下文：只选当前需要的模块，避免无关纪律占用上下文。
- 预设的显示名、模块清单与适用面随包分发（`toolkit rule list` 可查），命令行交互与下方组合器同源：

| 预设 | 包含模块 | 适合谁 |
| --- | --- | --- |
| `recommended`（推荐，默认） | `role` + `core` + `output` + `workflow` + `commit` | 多数项目从零起步 |
| `full`（全量） | 推荐组合 + `usage` | 已启用 toolkit 技能统计，需连同上报纪律一并下发 |

- `commit` 与既有 Conventional Commits / commitlint 互斥；`usage` 仅在启用使用统计时参考。
- 三篇规则页是「整篇阅读」入口，组合器负责细粒度生成；两者内容由测试锁定同源。

## 规则组合器

<RuleComposer />

## 模块与组合口径

| 模块 | 内容 | 预设 |
| --- | --- | --- |
| `role` | 角色定位 | 推荐 / 全量 |
| `core` | 代码与数据规范 | 推荐 / 全量 |
| `output` | 输出与表达 | 推荐 / 全量 |
| `workflow` | 工作流 | 推荐 / 全量 |
| `commit` | 提交信息规则 | 推荐 / 全量 |
| `usage` | 技能使用情况 | 全量 |

- 组合更新时间取所选模块的**最新锚点**；`recommended` 默认不含 `usage`，`full` 为全部 6 个模块。
- 点预设会直接切换为该预设的选择与顺序（与 CLI `rule compose --preset` 一致），手动勾选或排序后视为自定义组合并显示「当前：自定义」。
- 「全部取消」清空选择且不写入记忆，刷新回落 `recommended`；空态下该按钮禁用。
- 清空全部模块不会持久化，刷新回落 `recommended`。
- 文档站记忆写在 `localStorage`（键 `fxri-toolkit:rules:v1`），仅当前浏览器；命令行记忆写在 `~/.toolkit/cache/rules-selection.json`，两端不自动同步。
- 「恢复默认」会清除本机记忆；禁用本地存储时组合器仍可使用，只是不保留选择。

## 维护者约束（不进规则模块）

以下两条约束规则与技能的协作结构，不是 AI 的日常行为要求，因此不写进可复制块，只在维护时参考：

- 分工：规则管常驻的输出表达、代码与数据规范、使用上报与提交格式；任务流程、授权判据、发版与文档流程由已装技能与项目文档承载
- 规则与技能各自独立安装、各自自洽，不互相复述；两边能力互补，同一纪律只在一处展开

## 整篇规则

| 规则 | 适用对象 | 复制方式 |
| --- | --- | --- |
| [AI 全局规则](./ai) | 通用 AI 协作纪律：角色定位、代码与数据规范、输出与表达、工作流 | 复制「规则全文」代码块 |
| [提交信息规则](./commit) | 统一 git 提交信息格式与语义 | 复制「规则全文」代码块；与 Conventional Commits / commitlint 互斥 |
| [技能使用情况规则](./usage) | 启用 toolkit 技能使用统计后，约束 AI 不重复补记、不外传数据 | 可选；复制「规则全文」代码块，或执行 `toolkit rule compose --module usage --no-cache` |

## 怎么落地

规则正文只存在一份真源：`~/.agents/rules/toolkit-global-rules.md`。日常用 `toolkit rule compose` 选模块后可把真源同步到所选 Agent，或仅复制文本手动粘贴；以后更新只改真源：

```bash
toolkit rule compose                  # 选模块 → 复制文本 → 多选要同步的 Agent（不选即仅复制）
toolkit rule apply                    # 更新真源并刷新已配置落点
toolkit rule remove --agent trae-cn   # 移除本工具写入的落点，默认保留真源
```

按 Agent 的落点形态：

| Agent | 落点形态 | 说明 |
| --- | --- | --- |
| Trae / Trae CN | `link` | 接管 `~/.trae*/user_rules/` 下的旧规则文件，保留原文件名；无旧文件时新建 `toolkit-global-rules.md` |
| Claude Code / Gemini CLI / Qwen Code | `import` | 在 `CLAUDE.md` / `GEMINI.md` / `QWEN.md` 加一行 `@../.agents/rules/toolkit-global-rules.md` |
| Codex / OpenCode / Copilot CLI / Devin Desktop（原 Windsurf） | `block` | 在固定入口文件内维护 `toolkit-rules` 区块，保留区块外用户内容 |
| Cline / Kiro | `link` | 专用规则目录下写入 `toolkit-global-rules.md` 链接；按公开配置登记，未实测 |
| WorkBuddy Code | `frontmatter` | 保留应用 frontmatter，只替换规则正文（`~/.codebuddy/rules/toolkit-global-rules.md`） |
| Grok Build 桌面版（原 Cursor） | `render` | 生成带 frontmatter 的 `toolkit-global-rules.mdc`，由 `rule apply` 刷新；待实测 |
| WorkBuddy | `manual` | 全局规则面暂无已核实文件入口（技能面走 `.workbuddy/skills`），需手动粘贴 |

边界：WorkBuddy Code 使用 `~/.codebuddy/rules/` 用户规则目录，应用改写 frontmatter 后仍可更新正文；WorkBuddy 若实测与 WorkBuddy Code 共用该目录才可复用同一落点，否则保持手动。Devin Desktop（原 Windsurf）单文件上限 6000 字符，超限时 `rule apply` 阻断并提示，不截断。

共享入口已改为托管区块，避免整文件链接被用户内容挡住。Qwen Code 的 `@` 引用已在官方记忆文档核实。旧规则接管按已知模块正文逐段严格匹配，用户追加内容不会被自动接管；显式 `--force` 接管前会备份原文件。

GUI-only 或未核实文件入口的 Agent 仍用手动入口：

| Agent | 手动入口 |
| --- | --- |
| Trae / Trae CN | 设置中的「规则 / Rules」，新建用户级规则后粘贴 |
| Claude Code | 用户目录下的 `CLAUDE.md`（亦可用 `AGENTS.md`） |
| Grok Build 桌面版（原 Cursor） | Settings → Rules → User Rules |
| WorkBuddy | 暂无已核实的全局规则入口；把 `rule compose --copy` 的文本按官方入口粘贴 |

入口名称与位置随工具版本变化，以各工具官方文档为准；未核实路径不自动写入，宁可手动。

## 相关页面

- 规则：[AI 全局规则](./ai) · [提交信息规则](./commit) · [技能使用情况规则](./usage)
- 参考：[CLI · 全局规则](../cli/rule) · [缓存目录](../config/cache)
