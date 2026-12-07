---
title: 规范载体（convention）
---

# 规范载体（convention）

> 规范载体的结构升级、表格与索引单元格归一、只读体检。结构升级通常由 `toolkit upgrade` 一并完成；`toolkit convention upgrade` 保留为底层恢复入口，需单独重跑时使用。

```bash
toolkit convention upgrade                     # 把 v1 / v2 规范载体升级为 v3（幂等，先判后写）
toolkit convention upgrade --dry-run           # 预演：只预览将执行的动作，不写文件
toolkit convention upgrade --format json       # JSON 输出：ID 映射、内部引用改写、结构动作清单
toolkit convention status                      # 只读体检：形态 / 索引 / 入口层三块（只报不改，体检不阻断、退出码恒 0；仅 --format 传非法值时按参数错误退出）
toolkit convention status --format json        # JSON 输出：形态、条目数、入口壳现场与逐条体检项
toolkit convention status --dir ./repo/.tasks  # 跨仓体检：入口壳与检测入口按该目录所属项目根扫描；task check --dir 同口径
toolkit convention format                      # 归一任务区表格形态与索引表单元格：列对齐填充压回紧凑形态，单一事实源链接化、归属裸值、规则去引号
toolkit convention format --dry-run            # 预演：只报告将改动的文件与行数，不写文件
toolkit convention format --format json        # JSON 输出：status、目录、文件数、变更文件数、逐文件变更行号与待人工处理项
```

裸 `toolkit convention` 打印本域帮助（列出 3 个子命令）。

`convention check` 为 `convention status` 的别名，参数与输出完全一致（补命令名与直觉不一致的入口）。

三者的 `--format json` 均走统一信封（字段见 [输出约定](../cli#输出约定)）：下表所列报告字段位于 `data`；`status` 的体检项同时映射到顶层 `issues`（`level` / `scope` / `message`），体检不阻断时 `extend.exitCode` 恒为 `0` （报告含 error 时 `code` 仍为 `422`，结论与退出码分离）。

| 子命令 | 行为 |
| --- | --- |
| `upgrade` | 把 v1 / v2 载体升为 v3 三分区；幂等，未初始化或形态异常在写盘前拒绝；细节见下文 |
| `status` | 只读体检、只报不修，按形态 / 索引 / 入口层三块输出；体检不阻断、退出码恒 0；细节见下文 |
| `format` | 归一任务区表格形态与索引表单元格；只动形态、不改语义；细节见下文 |

### 升级细节（upgrade）

- **v1 → v2**：首行补形态标记、标题归一、「演进记录」节抽为独立 `history.md`、索引表首列 `#` 改为 `ID`、内部引用改写为稳定 ID `C-<n>`。
- **v2 → v3**：删索引表「状态」「确立来源任务」两列；`history.md` 表头首格归一为 `ID`；状态为 `已废弃` 的行迁入 `retired.md` 并从索引与分册删除。`history.md` 首列补 `C-<n>`、来源列补录；复核 `index.md` 表外残留的 v2 措辞；首行标记升 v3。
- 无法机械判定的项列入 `reviews`，只报不改。
- **幂等**：已是 v3 返回 `already-v3`；缺 `index.md` 或形态异常（标记 / `history.md` / 索引表首列不一致）在写盘前拒绝并给非 0 退出码。
- `--dry-run` 只报告；`--format json` 输出 `status` / `idMap` / `refs` / `changes` / `reviews`（ID 映射不落盘）；实跑后提示执行 `toolkit convention format` 归一索引表单元格。

### 状态检查项（status）

- **形态**：
  - v1 / v2 提示可升级；形态异常；旧单文件与目录并存。
  - 表格存在列对齐填充（可跑 `format` 归一）；索引表被空行隔断后仍有条目；分册残留「确立来源」子项。
  - `history.md` 修订内容列含禁用语料。
- **载体表头**：索引表须为 `ID | 规则 | 当前语义 | 归属 | 单一事实源` 五列，`history.md` / `retired.md` 表头须逐格一致；各文件表头与紧随分隔行的列数须相等（跳过 fenced code block）；`retired.md` 存在时同样校验表头。
- **稳定 ID**：`history.md` 数据行首列非稳定 ID 时提示人工补录；活跃 ID 不在索引表、源列重复本行 ID 时各报一条。
- **索引**：`当前语义` 超 120 字符、归属不在端清单、分册小节无对应条目、分类标签分册识别失败、`common` 条目含端限定语时给出下沉提示。
- **索引表单元格形态**：单一事实源写成裸路径或可解析却未链接的行内代码、归属含反引号或链接、当前语义缺全角冒号或写成「采用某概念 / 技能」的纯指针，各聚合为一条并给出首个命中行；前两类可跑 `toolkit convention format` 机械归一。
- **入口层**：壳标记与当前 toolkit 不一致、正文与模板不一致、壳被 gitignore 覆盖；多落点并存时合并为一条并内联全部路径；标记不一致或正文漂移可重跑 `toolkit task init` 就地更新。无壳仅提示（本包源仓库除外）。
- 三块逐条按 `[形态]` / `[索引]` / `[入口层]` 前缀输出；一句话结论为 `载体 <形态>，<n> 条规范，入口壳 <m> 个，无待处理项 / <k> 项待处理`；未初始化只回单条结论。
- 体检不阻断、退出码恒 0；仅 `--format` 传非法值时按参数错误退出。

### 归一细节（format）

- 表格：把列对齐填充压回紧凑形态（单元格间单空格），分隔行横线压为 `---`（保留对齐标记）。
- 范围：任务目录下全部 `.md`（载体三件 + active + archive），跳过 fenced code block（```` ``` ```` 与 `~~~` 块内表格原样保留）。
- 索引表：单一事实源中可解析到具体 `.md` 的路径（含载体外文件）转为相对链接，通配与不可解析项保持行内代码；归属去反引号与链接；规则去首尾引号。
- **当前语义不改写**：缺全角冒号只进待人工处理清单；目标不在载体内时原样保留并告警，不写死链。
- **幂等**：已合规返回 `already-compact`；任务目录不存在时在写盘前报错并以非 0 退出。
- `--dry-run` 只报告；`--format json` 输出 `status` / `tasksDir` / `files` / `changedFiles` / `changedLines` / `changes` / `warnings`；文本输出最多列 10 条待处理项，JSON 输出全量。

⚠️ `upgrade` 只做机械结构升级，不改条文语义；索引表单元格沿用原写法，升级后建议跑一次 `toolkit convention format` 归一。升级过程可中断、重复执行安全。

⚠️ `format` 只动形态、不改语义（紧凑是规范形态、填充是偏离；链接化只改「写在代码里还是链接里」）；当前语义的措辞重写无法机械化，缺全角冒号时只出清单。任务区外置或改名时，`index.md` 里的载体外路径按调用方项目根解析，不再取任务目录的上一级。`task check` 与 `convention status` 会对填充态与单元格形态偏离给软告警、指向本命令，`task normalize --fix` 不代改空白层。

`status` 的每条告警同样带修复动作：写明改 `index.md` / `history.md` 的哪一列、删哪行、迁 `retired.md` 还是补登记端名，能用 CLI 的直接附命令（如 `toolkit convention upgrade`），避免只报事实。

⚠️ 读取模型由 `index.md` 路由：按索引行的适用面判断是否命中，命中即读其「归属」分册或「单一事实源」，**无命中即止**；`common.md` 不再是恒读面，只是跨面原则所在的一个普通分册。

载体结构（v1 / v2 / v3 形态、三分区、稳定 ID、`history.md` / `retired.md`）与读写细则见 [完整攻略 · conventions/：规范沉淀地](../guide/sessions#conventions-规范沉淀地)。

## 存量载体归一

新读取模型下，索引行的「当前语义」承担路由职责：它决定本轮任务要不要读该条分册。旧载体结构合法，但语义若写成整段要求，路由会退化为「写得含糊 → 漏读」。按四步归一：

1. **体检**：跑 `toolkit convention status`，先看形态 / 索引 / 入口层的现成告警（含语义超 120 字符与单一事实源断链的提示）
2. **索引改路由写法**：逐行把「当前语义」压成「何时适用 + 一句话要求」，条文细节留在归属分册
3. **归属纠偏**：跨面原则留 `common`，只适用某端或某主题的移入对应分册，避免 `common` 成为暂存区
4. **承载核对**：确认每条索引行的「单一事实源」指向真实存在的位置，分册小节 ID 与索引条目一一对应

判定标准：一句话能说清「做什么任务时读它」，即为合格的路由行。反例是把整段要求塞进索引——读完仍不知道何时适用，等于没有路由。

⚠️ 旧载体不改也能跑：读取侧无兜底，但索引写得含糊只会降低命中率，不会报错。

## 相关页面

- 参考：[完整攻略 · conventions/](../guide/sessions#conventions-规范沉淀地) · [完整攻略 · 存量规范载体迁移](../guide/sessions#存量规范载体迁移)
