# API 参考

> 目标读者：把本工具作为库引入 Node 项目（自动化脚本、内部平台）的开发者。导出清单与 `src/index.ts` 实际导出同源。

## 解决什么问题

CLI 面向人与 AI 交互；库形态让你把任务管理、归档、校验、CHANGELOG 格式化、脱敏嵌入到自己的脚本或平台里。

## 安装与引入

```bash
pnpm add @fxri/toolkit   # 库使用时作为正式依赖
```

```typescript
import { listTasks, archiveTasks } from "@fxri/toolkit"
```

ESM 与 CJS 双形态入口（`import` / `require` 均可）；类型随函数返回值推断，无需单独引入。

## 任务读取

| 函数 | 说明 |
| --- | --- |
| `listTasks(dir?)` | 读 active 任务为 `Task[]`（含 frontmatter 与正文），默认目录 `.toolkit/task`（未配置 `task.dir` 时旧 `.tasks/` 只读参与合并视图，兼容将在 2.1 移除） |
| `listActiveTasks(dir?)` / `listArchivedTasks(dir?)` | 读为统一 `TaskRow[]`（active / archived 视图） |
| `parseArchiveTasks(file)` | 解析单个归档文件为块列表 `{ block, completed }[]` |
| `parseFrontmatter(content)` / `stripFrontmatter(content)` | frontmatter 解析 / 剥离 |
| `listTaskFiles(dir)` / `dateFromFileName(file)` | 目录扫描（一层年月子目录）/ 从文件名提取日期 |

## 查询与展示

| 函数 | 说明 |
| --- | --- |
| `queryTasks(dir?, view?, filter?)` | 过滤 + 排序 + 汇总，返回 `{ rows, summary }`；`view`: `active`/`archived`/`all` |
| `orderRows(rows)` / `buildSummary(rows)` | 统一排序 / 汇总统计（`{ total, byStatus, byOwner }`） |
| `printTasks(dir?, redact?)` | 终端总览 |
| `printTaskBoard(dir?, view?, filter?, redact?)` | 终端分组视图（按状态分组） |

`TaskFilter` 支持 `owner`/`scope`/`status`（数组多值）与 `date`/`since`/`until`（日期区间，互斥约束由调用方保证）。

## 归档与校验

| 函数 | 说明 |
| --- | --- |
| `archiveTasks(dir?, redact?, options?)` | 任务级归档；`options.dryRun` 预演、`options.warn` 软告警开关；内部含排他锁 |
| `validateTaskFile(file)` / `validateTasks(dir?)` | active 校验，返回 `CheckResult`（`errorCount`/`warnCount`/`issues[]`） |
| `checkArchive(dir?)` / `fixArchive(dir?)` | 归档归一化检查 / 修复，口径见下方说明 |
| `normalizeCompleted(completed)` | 完成时间定宽化 `YYYY-MM-DD HH:mm:ss`（修复路径用于归一旧形态；校验要求写入即为秒） |

`checkArchive` 只检查，`fixArchive` 直接修复（无 options）：补元数据、把日期漂移块迁到与完成时间一致的归档文件、降序重排、清理空文件。时间异常仅报告不自动改值：完成时间晚于当前系统超过 14 小时（跨时区容差），或恰为零点整（疑似只填日期被补零）。范围字段形态同理：顿号 / 逗号分隔由 `--fix` 归一半角加号，括号疑似注释仅报告、需人工确认。

校验与归一化的类型导出（与上述函数配对的 TS 类型，随 `src/index.ts` 同源导出）：

| 类型 | 说明 |
| --- | --- |
| `CheckIssue` / `IssueLevel` | 单条校验问题的结构（`level`/`file`/`line?`/`message`）与级别联合（`error`/`warn`）；`CheckResult.issues[]` 的元素类型 |
| `NormalizeIssue` / `NormalizeResult` | 单条归一化问题的结构（`file`/`message`/`fixable`）与结果结构（`issues[]`/`fixed`） |

## 导入导出

| 函数 | 说明 |
| --- | --- |
| `exportTasks(file, rows, summary, redact?)` | 按扩展名导出 `.csv` / `.xlsx` / `.json` |
| `toCSV(rows, redact?)` / `toJSON(rows, summary, redact?)` | 直接取文本（`.xlsx` 无纯文本形态） |
| `importTasks(file, dir?, opts?)` | 回读三种格式生成任务；`opts.target`: `active`/`archive`，`opts.importColumns` 自定义列映射，`opts.dryRun` 预演 |

JSON 结构：`{ schemaVersion: "1.0", summary, items }`；`items` 为英文 key 完整字段（`view/title/status/owner/scope/created/updated/completed/depends[]/file`）。

CLI 报告类 `--format json` 走统一信封，字段定义见 [CLI 参考 · 输出约定](./cli#输出约定)；`toJSON` / `exportTasks` 属于导出数据流，仍为上述 `{ schemaVersion, summary, items }` 结构，不套信封。

## CHANGELOG

| 函数 | 说明 |
| --- | --- |
| `collectChangelogs(dir)` | 收集 CHANGELOG 文件 |
| `formatChangelog(file, today, lang, redact?, history?)` | 格式化单个文件；`history` 为真时追溯改写历史版本块（默认 `false`，保留历史块当时口径） |
| `formatChangelogs(dir, today, lang, redact?, history?)` | 格式化目录下全部 |
| `localDate()` / `languages` / `DEFAULT_LANG` | 本地日期 / 语言表 / 默认语言键（`zh`） |
| `SLOT_PREFIXES` / `LEGACY_TITLE_SLOTS` / `SemanticSlot` / `LanguageGroup` / `ChangelogLanguage` | 语义槽位前缀表 / 历史组标题到槽位表 / 槽位类型 / 语义分组项 / 语言配置 |

`LEGACY_TITLE_SLOTS` 供追溯历史块时按旧组标题归位；`SemanticSlot` 取值：`breaking` / `added` / `changed` / `improved` / `fixed` / `docs` / `removed` / `deps` / `other`。

```typescript
// 发版后按语义分组归类并把组标题转为中文
formatChangelogs(".", localDate(), languages[DEFAULT_LANG])
// 追溯改写历史版本块（把旧口径组标题与条目一次性重排为当前口径）
formatChangelogs(".", localDate(), languages[DEFAULT_LANG], true, true)
// 自定义或覆盖语言：直接挂到 languages 对象（同名 key 覆盖内置；groups 可选，缺省时不改分组、只剥离可识别前缀）
languages.en = {
  groups: [
    { slot: "breaking", title: "### 🚨 Breaking Changes" },
    { slot: "added", title: "### ✨ New Features", prefixes: ["New:"] },
    { slot: "fixed", title: "### 🐛 Bug Fixes" },
    { slot: "other", title: "### 📦 Other" },
  ],
  replacements: { "### Major Changes": "### 🚨 Breaking Changes" },
  deps: "- Updated dependencies",
  released: "released",
}
```

归类完成后，条目已识别的 `类型：` 前缀会被剥离（`- 修复：xxx` → `- xxx`），类型由分组标题承接；未识别的前缀（如正文里的 `说明：`）与依赖源条目 `- Updated dependencies`（缩进续行承载包版本）原样保留，剥离后文本为空也不改动。

`ChangelogLanguage` 四段结构：`groups`（语义分组表，每项 `{ slot, title, prefixes? }`，可选；缺省时不改分组、只剥离可识别前缀）/ `replacements`（兜底替换映射）/ `deps`（依赖更新条目文案）/ `released`（发布日期后缀，同时用于识别既有日期行）。

⚠️ 跨语言边界：语言在首次归组时确定——标题→槽位的反查只认目标语言自己的 `groups[].title` 与 `LEGACY_TITLE_SLOTS`（无跨语言别名），换语言重跑不会重排既有块的组标题。重排发生在含英文源组（`### Major/Minor/Patch/Dependent Changes`）的块与无 `###` 分组的最新版本块上（`history=true` 时放宽为全部版本块）；块内识别不到槽位的分组不臆造归属，连同标题原样附于块末，故不存在静默丢弃。跨语言改标题只能用 `replacements` 写死原文映射。

## 隐私脱敏与开关

| 函数 | 说明 |
| --- | --- |
| `redactText(text, enabled)` | 按内置 + 自定义规则掩码自由文本 |
| `parseBool(value, fallback)` | 布尔解析（认 `0/1`、`true/false`、`on/off`、`yes/no`） |
| `resolveEnabled(cli, envKey, config, fallback)` | 三档开关合并：CLI 参数 > 环境变量 > 配置 > 默认 |

## 子进程执行

| 函数 / 类型 | 说明 |
| --- | --- |
| `runChild(options)` | 运行子进程并按 `mode` 处理输出，返回 `ChildRunResult`；模式取 `live` / `prefix` / `capture` / `inherit` |
| `ChildRunOptions` / `ChildOutputMode` | 命令、参数、工作目录、环境变量、shell、输出模式、输出目标、心跳、显式超时 `timeoutMs` 与取消信号 `signal`（均缺省不启用） |
| `OutputSink` / `ChildHeartbeat` / `ChildRunResult` | 输出目标最小接口、静默心跳配置与统一返回结构（`code` / `signal` / `stdout` / `stderr` / `seconds` / `error?`） |

四个模式分别为：`live` 实时转发并捕获完整输出，`prefix` 按行加前缀转发，`capture` 只捕获不回显，`inherit` 直接继承 stdio。默认不设墙钟超时，适合本地构建、安装、单测、冒烟等长任务，由用户 Ctrl+C 或外部信号中断。`timeoutMs` 与 `signal` 均为显式 opt-in，触发时终止整个子进程树，在返回结果的 `error` 与 `stderr` 中给出诊断并保留已产出输出；网络或后台可选请求需要短超时时由调用方自行设置并处理降级，不把超时静默当作无数据。

```typescript
import { runChild } from "@fxri/toolkit"

const result = await runChild({
  command: "pnpm",
  args: ["test"],
  mode: "live",
  heartbeat: { intervalMs: 60000, label: "单测" },
})
```

## 会话反查（审计用）

| 函数 | 说明 |
| --- | --- |
| `detectAgent(env?)` | 按显式变量与各 Agent 会话变量 / 配置目录识别 agent；识别不出返回 `unknown` |
| `lookupSessionTranscript(agent, sessionId)` | 读 Claude Code 的会话 jsonl，返回用户消息与技能调用；正文不可读的 Agent 返回 `null` |
| `parseSessionTranscript(text)` | 解析会话文本为 `{ messages, calls }`，按记录序号排列，无时间戳也可用 |
| `findLeakCandidates(transcript, index)` | 按触发词与消息窗口反查候选漏触发，给消息片段、命中触发词与窗口内已加载技能 |

候选只说明「该加载」，不直接判为漏触发；Trae 正文不落可读文件、DeepSeek Harness 格式未适配时只能看结构与 usage 缺口。

## 配置

| 函数 | 说明 |
| --- | --- |
| `loadToolkitConfig(startDir?)` | 加载配置并缓存：三层深合并（对象逐层递归、数组与标量整体替换）；传 `startDir` 时按该起点现算、不写缓存 |
| `getConfigSection(key)` | 取某能力域配置段（对象），不存在返回 `undefined` |
| `resolveTaskDir(cliValue?)` | 解析任务目录三档：CLI 参数 > 配置 `task.dir` > 默认 `.toolkit/task`；⚠️ 相对路径按项目根解析；旧段名 `tasks` 仍可读；未配置时旧 `.tasks/` 只读合并（2.1 移除） |
| `resetToolkitConfigCache()` | 失效缓存（长驻进程 / 测试中改配置后调用） |
| `configStatus(cwd?)` | 三层配置只读体检报告（命中层级 / 叶子键来源层 / 环境变量层 / 待处理项）；起点缺省 `process.cwd()`，按起点现算、不写全局缓存 |

`loadToolkitConfig` 的三层来源：全局取 `~/.toolkitrc.json`；项目级从 `process.cwd()` 向上找最近 `.toolkitrc.json`；本地级再向上找 `.toolkitrc.local.json`（止于 home）。

合并粒度与覆盖链见 [配置参考](./config#合并语义)；配置字段枚举见 [配置参考](./config)。

## 最小示例

```typescript
import { queryTasks, exportTasks, archiveTasks, redactText } from "@fxri/toolkit"

// 查全部已归档中某负责人的任务并导出 Excel
const { rows, summary } = queryTasks(".toolkit/task", "all", { owner: ["张三"] })
await exportTasks("tasks.xlsx", rows, summary)

// 归档前预演
archiveTasks(".toolkit/task", true, { dryRun: true })

// 脱敏
redactText("联系 someone@example.com", true) // → "联系 s*****@*****.com"
```

## 相关页面

- 参考：[CLI 参考](./cli) · [任务文件规范](./guide/tasks#任务文件规范)
