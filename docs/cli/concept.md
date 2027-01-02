---
title: 概念目录（concept）
---

# 概念目录（concept）

`toolkit concept` 读取随包分发的概念目录，列出可迁移到任意项目的工程概念、变体与采纳步骤。它面向 AI 与脚本：默认输出人读摘要，加 `--format json` 输出统一信封，便于 AI 直接取用。人读的完整详情已就地展开在 [概念清单](../concepts)，本页只说明命令与机器输出。概念配套的可执行检查统一由 `concept run` 分发，一级命令不随概念数量增长。

概念分两层：`concepts/catalog.json` 是概念本体，不含任何具体工具；`concepts/reference.json` 单独登记参考实现，只在安装 @fxri/toolkit 后可见，供已用本工具的用户对照。

> 概念是可选采纳的工程取舍，不是硬性规则；摘要与变体按常见场景表述，采纳时以项目实际与概念包声明为准。安全、合规、授权等被写成「必须 / 不得」的条目属于护栏，采纳后应按硬约束执行，不因概念整体可选而放宽。

## 常用命令

```bash
toolkit concept                          # 列出全部概念（同 list）
toolkit concept list --category safety   # 只看安全类
toolkit concept list --adoption generic  # 只看无需配套工具的
toolkit concept list --match 文档质量    # 咨询类：本仓还能用什么
toolkit concept route "整理历史"         # 按原话路由到候选概念
toolkit concept show 质量门禁            # 按名称查看单个概念（也可用 id）
toolkit concept show quality-gate --format json
toolkit concept run history-compaction   # 列出该概念的配套动作
toolkit concept run history-compaction check --range origin/main..HEAD
toolkit concept run history-compaction files --range v2.0.50..HEAD
```

人读输出统一为 `名称（id）`：名称用于选择与交流，id 只作机器键。

## 参数

| 参数 | 说明 |
| --- | --- |
| `--category <category>` | 按分类过滤：`engineering` / `delivery` / `safety` / `collaboration` / `distribution` / `platform` |
| `--adoption <level>` | 按落地形态过滤：`generic`（照步骤即可做）/ `tooling`（需配套脚本或工具） |
| `--match <text>` | 按触发词 / 别名 / 名称 / 摘要匹配：两侧去空白与标点，多词全部命中；字面辅助，语义优先 |
| `--limit <n>` | 仅 `route`：返回候选数，默认 3，须为正整数 |
| `--range <range>` | 仅 `run`：检查范围，默认 `origin/main..HEAD` |
| `--write` | 仅 `run`：写动作默认只预览，显式加此参数才落盘 |
| `--format <format>` | `json`，输出统一信封到 stdout |

## 行为

- 裸命令默认 `list`，与 `toolkit trash` 等查询域一致。
- 概念目录随包分发，路径为 `concepts/catalog.json`；不依赖网络。
- `show` 接受名称、别名或 id：三者均未命中时报错并以退出码 `1` 结束，附带相近名称。
- `route` 对名称 / 触发词 / 别名 / 信号 / 摘要取最长公共片段打分，权重依次降低；默认返回 3 个候选，低于阈值不返回，无匹配时输出空列表并退出 `0`，由调用方回落到 `list`。
- 整句口语用 `route`，`--match` 只做字面辅助。
- 概念条目只描述可迁移内容：`triggers`（用户口语触发词）、`variants`（变体）、`related`（相关概念）与 `adoption`（前置、步骤、涉及文件）。
- `triggers` 是示例语料（每个概念必填），不是闭集；匹配以语义与 `signals` 为主，`--match` 只做字面辅助。
- `show` 输出前置条件、变体摘要与采纳步骤。命中参考实现或配套工具时，末尾单独输出「配套实现（执行前加载技能）」，高风险概念写「高风险，执行前必须加载技能」。JSON 的 `reference` 字段为 `null` 或该条目的命令 / 技能 / 模板 / 检查；配套工具按 `toolkit concept run <id> <action>` 列出，工具集仓库自检项标注「不随包，用户项目不可用」。
- 参考实现是可选的：只有能登记具体命令 / 技能 / 模板 / 检查的概念才登记，其余概念只提供本体与采纳步骤；未登记不影响 `show` 输出概念详情。
- 概念包（`bundles`）把一组概念按场景组合，与规则预设、技能推荐包分属不同层。
- `run <id>` 不带 action 时列出该概念的可用动作；未知 id 或 action 报错并提示可用项。
- 只读动作直接执行；写动作默认只预览，须显式 `--write`，并按 `fxri-base-safety` 披露影响与回滚。
- 首个动作是 `history-compaction check`：逐提交解析 JSON / JSONC / TS / JS / Vue / Svelte（首个提交与合并提交读整树，其余只读变更文件；解析按文件内容去重），发现中间提交的结构破坏；输出「已检查 / 已跳过」扩展名摘要，按去重文件计数，跳过项不会被静默放过。TS 优先用项目内 `typescript`（`.mjs` 也由其解析），缺失时降级为结构平衡检查与 Node 语法检查。
- `history-compaction preflight` 预检工作区：把未提交改动分为 active 任务档与其他改动；仅 active 任务档未入库时输出定向 stash / 还原命令，有其他改动时列为阻塞项并退出 1；任务区在仓库外时报告无需处理。
- `history-compaction files` 核对归档登记：逐提交按 `Task:` 尾注匹配归档块，比对 `- 文件：` / `- 文档触达：` 与该提交实际改动，报出「登记了但该提交未改动」「提交改动了但未登记」与「登记项不是路径」；占位写法（`无` / `不涉及` 及带括注说明）视为未登记，不算路径也不报错；只豁免任务区自身目录，变更集、更新日志与镜像按普通路径核对（偏差直接改写登记行），目录登记按前缀覆盖，旧 `.tasks/` 路径按当前目录等价归一。该动作面向本次整理范围，历史全量差异不作治理判定。
- 该检查只做语法层校验，不替代类型检查、lint 与测试；未覆盖的语言（如 Python、Go、YAML）请用项目自己的检查命令。

## JSON 契约

`data` 字段：

| 命令 | 字段 |
| --- | --- |
| `list` | `category` / `adoption` / `match` / `concepts`（每个概念见 `concepts/catalog.json`） |
| `route` | `query` / `matches`（每项含 `id` / `name` / `score` / `hits`） |
| `show` | `concept` / `reference` |
| `run` | `id` / `action` / `readOnly` / `range` / `commits` / `files` / `checked` / `skipped` / `issues` |

`files` 为范围内的去重文件数（同一路径跨提交只计一次）；`checked` / `skipped` 为扩展名到去重文件数的映射；`preflight`（仅 preflight 动作）与 `summary`（仅自带摘要的动作，如 `files`）为附加字段，存在时分别替代默认摘要。结构定义见随包分发的 [`concept-catalog.schema.json`][schema] 与 [`concept-reference.schema.json`][reference-schema]。

[schema]: https://github.com/fxri-net/toolkit/blob/main/schemas/concept-catalog.schema.json [reference-schema]: https://github.com/fxri-net/toolkit/blob/main/schemas/concept-reference.schema.json

## 退出码

复用 [退出码与解析错误](./exit-codes)：`0` 成功（含 `route` 无匹配）、`1` 参数错误、概念 / 动作不存在或检查发现问题。

## 相关页面

- [概念清单](../concepts) · [一图看懂](../overview) · [CLI 参考](../cli) · [推荐技能包](../packages)
