---
title: 整体状态（status）
---

# 整体状态（status）

> 一条命令汇总任务区、项目公约、技能现场、配置层、文档站、升级与版本 / 弃用项；只读、只汇总，不修复、不改任何文件。问题按所属区块标注，可直接对照各域命令处理。

```bash
toolkit status                # 人类摘要：逐区块一行结论 + 待处理项（只汇总现状，退出码恒 0）
toolkit status --check        # 存在 error 级问题时退出 1，并在末尾附只读的规格面取证
toolkit status --format json  # 统一信封输出到 stdout（诊断仍走 stderr）
```

## 输出内容

| 区块 | 取数来源 | 说明 |
| --- | --- | --- |
| 任务区 | `task check` 同一实现 | 待办任务数与 error / warn 列表（带文件与行号） |
| 技能现场 | `skill status` 同一实现 | 已选择技能数、安装目标数、待收敛项、版本双写位不一致 |
| 配置层 | `config status` 同一实现 | 命中层数与待处理项；**不打印任何配置值** |
| 文档站 | `docs check` 统一跑主题、导航、产物与标题 | 未检测到文档站时跳过；产物未构建只标注「跳过」、不算问题 |
| 项目公约 | `charterStatus` 同一实现 | 按目标路径输出生效链（层数、条目数、版本、主题分册）与体检项：旧任务区公约残留、旧版规范入口壳与 AGENTS 指针残留、gitignore 覆盖；未初始化时不报问题 |
| 升级 | `upgrade --check` 同一检测实现 | 仅当检测到旧形态（含本机数据旧版本写法）时出现；只提示、不自动修复，不产生 `issues` |
| 版本与弃用 | 包版本 + 命令注册表 | 已登记迁移目标的命令；`data.runtimeHits` 当前恒为空数组，旧命令命中记录由后续版本接线 |

输出首部固定两行：`起点`（调用目录）与 `项目根`（解析结果，附判定依据：git 工作树 / 项目配置 / 项目标志目录 / 当前目录）。多仓工作区按唯一信号（唯一项目 / 唯一有未提交改动 / 唯一已初始化）推断命中时，按该项目出整体状态，依据写「多仓工作区 · 唯一…」并提示可用 `--project` 覆盖；推断不出则列出候选（含未提交改动数与是否已初始化）。发现触顶（限深 6 层 / 上限 200）时提示清单已截断。容器会话另追加一行只读口径：规范与写入按项目会话生效，改代码请进入项目单独开会话。

容器现场还会显示 `根路由壳：已同步 / 缺失 / 已过期`；`--format json` 的 `data.workspaceShell` 同源，可用 `toolkit workspace init --check` 作 CI 漂移门。

项目存在项目面技能目录时，输出首部显示 `项目面技能：<dir>`（多个以顿号分隔）；默认只使用全局技能目录时不显示该行，也不提示目录缺失。`--format json` 的 `data.agentSkillDir` 与 `data.agentSkillDirMissing` 仍给出当前 agent 的项目技能目录及其是否已创建，供脚本判断；未识别当前 agent 时为 `null` / `false`。

JSON 信封的 `data` 同步带 `project: { root, source, gitRoot }`，工作区现场另带 `project.workspace`（清单）、`project.workspaceTruncated`（触顶）与 `project.workspaceSkipped`（不可读目录）；根路由壳体检的 `data.workspaceShell.skipped` 与后者同源。

`status` 只调用各域既有检查函数，不重写规则；与项目验收命令的分工：

- `status` 面向「我现在该修什么」：按域给出现场与待处理项
- `verify` 面向「能否交付」：聚合门禁，任一步失败即阻断

## 升级提示

检测到旧配置段、旧 `prepare`、旧技能名或本机数据旧版本写法时，追加「升级」区块；没有残留则整节省略，不制造日常噪音：

```text
⚠️ 升级：发现 3 项旧形态待升级
  可自动 2 项 / 需人工 1 项
  分布：配置 1、工程文件 1、技能现场 1
  运行 toolkit upgrade --check 查看完整清单（只提示，不自动修复）
```

只查项目层与本地层（全局层与当前工程无关）。升级项不进入 `issues`，`--check` 退出码不受影响。旧作用域与分发配置（`activation`、`skill.delivery.rules`）由技能现场区块提示，同样指向 `toolkit upgrade --check`，全局层命中也会显示。

> 机器 id 由 `migrate` 改为 `upgrade`；按 `sections[].id` 过滤 JSON 的脚本需同步。

## 规格面取证（--check）

带 `--check` 且项目已初始化时，在输出末尾追加一节只读取证，按项目资产的规格面逐项给结论：

```text
规格面取证（--check 只读，不计入退出码）：
  ✔ 任务区与项目公约：已达标
  ⚠️ 忽略片段：可自动补（运行时产物忽略不完整——未被 gitignore 覆盖：.toolkit/cache/（重跑 toolkit task init 可自动补写））
  · 变更集：不适用（未使用变更集）
```

- 面清单：任务区与项目公约、忽略片段、配置文件段名与字段、工程脚本命令名、项目面技能、文档站主题与导航、CHANGELOG 镜像、规则快照锚点、prepare 钩子、运行时产物目录、变更集。
- 每面结论为「已达标 / 可自动补 / 需人工 / 不适用」：可自动补写明对应命令，需人工写明判断依据。
- 取证只汇总现场，**不计入退出码**；`--check` 的退出码仍只由 error 级问题决定。
- `--format json` 带 `--check` 时 `data` 增加 `surfaceAudit[]`；不带 `--check` 时不输出该字段。

## 规则快照提示

项目内存在 `.trae/rules/git-commit-message.md` 且正文与当前版本不一致时，追加一条 `info` 级提示（只提示、不改文件）：

```text
规则快照：.trae/rules/git-commit-message.md 与当前版本不一致（当前 2.0.4），运行 toolkit rule sync 更新
```

`info` 不影响退出码；同步由用户显式执行 `toolkit rule sync`，`status` 与 `init` 都不自动改写该文件。

## 未初始化现场

找不到任务区目录时不逐域报错，只输出一行提示与下一步：

```text
当前目录未初始化：未找到任务区 .toolkit/task
下一步：运行 toolkit task init 创建任务区；项目公约需要时显式运行 toolkit charter init --dir <目录>
```

该现场仍按成功退出（含 `--check`），初始化后才会进入逐域汇总。

## 参数

| 参数 | 说明 |
| --- | --- |
| `--check` | 存在 error 级问题时按失败退出；warn / info 不影响退出码（与 `task check` 同口径） |
| `--format <format>` | 仅支持 `json`；非法值报错并按失败退出，不做聚合 |

## 退出码

与全工具口径一致：默认只汇总时成功退出；`--check` 存在 error 级问题、`--format` 取值非法均按失败退出。数值与含义见 [退出码与解析错误](./exit-codes)。

## JSON 契约

顶层为统一信封（字段定义见 [输出约定](../cli#输出约定)，由 `src/json-output.ts` 统一构造）。

| 字段 | 内容 | 稳定性 |
| --- | --- | --- |
| `command` / `code` / `message` / `extend.exitCode` / `issues[]` | 命令名、报告结论码、结论文案、进程退出码、聚合问题（`level` / `scope` / `message`） | 稳定契约 |
| `data.version` / `data.initialized` / `data.sections[]` / `data.deprecated[]` / `data.runtimeHits[]` | 版本、初始化标记、逐区块摘要、静态迁移项、运行时命中记录 | 可能随版本扩展 |
| `data.agentSkillDir` / `data.agentSkillDirMissing` | 当前 agent 的项目技能目录与是否已创建；未识别 agent 时为 `null` / `false`；仅 JSON 字段，文本不据此提示缺失 | 可能随版本扩展 |
| `data.surfaceAudit[]` | 规格面取证行（`id` / `label` / `state` / `note`），仅 `--check` 时出现 | 可能随版本扩展 |

⚠️ `issues[].level` 为 `error` / `warn` / `info`，`scope` 为 `任务区` / `项目公约` / `技能现场` / `配置层` / `文档站`；`code` 只在无 error 级问题时为 `200`（否则 `422`），而 `extend.exitCode` 仅在带 `--check` 且存在 error 时为 `1`。

⚠️ 文本模式把 home 前缀折叠为 `~/…`（避免共享日志泄露本机目录结构）；`--format json` 保留绝对路径供脚本定位。

## 相关页面

- 参考：[CLI 参考](../cli) · [任务管理](./task) · [配置体检](./config)
- 相关：[技能分发](./skill) · [文档站校验](./docs-check) · [退出码](./exit-codes)
