---
title: 工作区（workspace）
---

# 工作区（workspace）

> 按会话单位查看项目清单、项目根与项目上下文（任务区、规范载体入口、规则文件、项目面技能）。
> 只读：不写文件、不改技能形态、不代用户切换会话。

## 用途与场景

- 多仓 / 多层目录：容器会话里先看清有哪些项目、各自初始化到哪一步
- 准备改某个项目：先取到它的项目根，再以该目录作为会话根重新打开
- 排查「规范为什么没生效」：确认项目内是否真有 `AGENTS.md` / `.trae/rules` 与 conventions 索引

## 常用命令

```bash
toolkit workspace                        # 容器列项目清单；项目内打印项目根与来源
toolkit workspace open ../api            # 输出项目根与会话切换指引
toolkit workspace open                   # 容器按唯一信号给出唯一项目，多候选时列清单
toolkit workspace context                # 当前项目上下文（容器内逐项目输出）
toolkit workspace context --format json  # 统一信封，供 AI / 脚本消费
```

## 输出内容

| 字段 | 含义 |
| --- | --- |
| 项目根 / 依据 | 与 `toolkit status` 同一判定真源（git 工作树 / 项目配置 / 项目标志目录 / 多仓工作区 / 当前目录） |
| 任务区 | 按项目根解析的 `.tasks`（尊重 `task.dir`）与是否已初始化 |
| 规范载体 | `conventions/index.md` 是否存在；只给入口，不读正文 |
| 规则 | 根 `AGENTS.md` / `CLAUDE.md` / `.cursorrules` 与 `.trae/rules/*.md` 的文件清单 |
| 项目面技能 | 已存在的项目级技能目录（`.agents/skills` 等） |

## 参数

| 参数 | 说明 |
| --- | --- |
| `open [project]` | 指定项目路径；缺省取当前目录。容器多候选时列清单，不置失败退出 |
| `context` | 只读上下文；容器内逐项目输出，单项目输出自身 |
| `--format <format>` | 仅支持 `json`；非法值报错并按失败退出 |
| `--project <path>` | 全局参数，指定项目根；与 `context` 同用 |

## JSON 契约

顶层为统一信封（字段定义见[输出约定](../cli#输出约定)），`data` 字段：

| 字段 | 内容 |
| --- | --- |
| `root` / `source` | 会话起点解析出的项目根与来源 |
| `projects[]` | 逐项目上下文：`root` / `source` / `gitRoot` / `tasksDir` / `initialized` / `conventions{dir,index,exists}` / `rules[]` / `skillDirs[]` |

⚠️ 文本模式把 home 前缀折叠为 `~/…`；`--format json` 保留绝对路径供脚本定位。

## 边界

⚠️ 隔离单位是**会话根**，不是目录：根目录本身是项目时按该项目生效；容器会话按只读汇总使用
（写命令仍会按唯一信号自动选仓，显式 `--project` 更稳）。
`workspace open` 只打印项目根与指引，不改变当前会话；要让规范真正生效，须以该项目根重新打开会话。

⚠️ 容器根不承载项目规范：根级 `AGENTS.md` 只放路由与纪律，不放任何项目的条文；项目规范只住项目内。
`workspace context` 只列规范入口与文件清单，不把任何项目的正文带进容器上下文。

## 相关页面

- 参考：[CLI 参考](../cli) · [整体状态](./status) · [作用域](./scope)
- 指南：[多目录与工作区](../multi-project) · [适用场景](../scenarios)
