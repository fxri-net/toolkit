# 归档文件与手工归档

> 隶属 `fxri-plan-task`。`task-spec.md` 只保留指针；归档文件结构、手工步骤与整理命令以本篇为准。

## 归档文件

- 命名 `{YYYYMMDD}.md`，日期 = 任务完成时间日期；放入 `archive/{YYYYMM}/`
- 文件头：`# {YYYYMMDD} 归档` + 引言（如自动生成说明）
- 每个任务块：

```markdown
## {YYYYMMDD}-{用户名}-{任务简述}

> 负责人：{owner}　状态：{status}　范围：{scope}　完成时间：{completed}

（任务正文）
```

- 块间以 `---` 分隔；**全文件按完成时间降序**（最新在前）
- 元数据行以 `> ` 开头、四字段齐全、以全角空格分隔；字段顺序固定为 `来源任务`（有则首行）→ `计划位置` → `计划` → `需求来源` → `用户原话` → `意图判定` → `判定说明` → `门禁豁免`；旧「延续 / 来源链」写法由 `normalize --fix` 归一到 `来源任务`

## 手工归档步骤（有序）

1. 确认任务 status 为终结态且 `completed` 已填。`已完成` 档必须有完整的用户原话与意图判定（`意图判定：执行` / `讨论` / `无需执行`）；缺失或结构不合格用 `toolkit task update <键> --user-message "<逐字原话>" --intent <执行|讨论|无需执行>` 补齐（`task archive` 拒绝归档，`task check` 记 error）。正文不得残留模板说明注释或模板占位；`task archive` 会自动清除说明注释，仍含占位的任务跳过并提示。
2. 计算目标文件 `archive/{completed 的 YYYYMM}/{completed 的 YYYYMMDD}.md`
3. 读取已有归档文件（不存在则新建含文件头），把任务块加入
4. 按 `completed` 降序确定新块位置并插入；**既有块正文保持原样**（归档只追加，不重渲染旧块），块间补 `---` 分隔
5. 写回归档文件
6. 删除 active 源文件；月份子目录与 `active/` 若已空则一并删除

项目启用 `privacy.localPaths`（`warn` / `error`）时，`task archive` 会在落盘前把本机绝对路径归一为 `<本机>/…/末段`、`~/…/末段` 并在 stderr 报数量；`off`（默认）时不做任何改写。归档块里已存在的路径只在该档位开启时由 `toolkit privacy scan --fix` 归一，属事实更正类最小改写。

⚠️ 多人同天归档、`pull` 后归档文件残留 git 冲突标记（`<<<<<<<` / `=======` / `>>>>>>>`，diff3 风格另有 `|||||||` base 段）时，按步骤 3-5 取冲突两侧任务块**并集、去重**后重新降序写回，删除全部标记行与 base 段即可；可跑 `toolkit task normalize --fix` 自动完成（按并集去重 + 完成时间降序确定性解决，无需人工逐块合并）。

## 归档整理（历史改写等场景）

```bash
toolkit task archive materialize --date <YYYYMMDD> --until "<YYYY-MM-DD HH:mm:ss>" --out <归档文件>
toolkit task archive check            # 检查本地未提交的归档变化
toolkit task archive check --range <基线>..HEAD   # 可选：历史审计
```

- 归档块只由工具渲染：`materialize` 按完成时间截止物化（`--include` 点名块集合，块序由渲染器定）、`merge` 渲染 `## 过程摘要`（幂等，`--drop-absorbed` 删块）、`check` 默认校验本地待提交落位（置顶、时间、只追加合并记录），`--range` 为可选历史审计；有问题退出码 1。一条提交只带自己业务的块，块序等于提交序。
- 计划级合并时，终态块正文须综合终态产物、全部被并入块的实际内容与计划指令重写（背景、实施方案、完成情况、影响范围、验证方式），保留返工原因，不能只按最终 diff 反写或只追加合并记录；过程摘要累计全部被并入任务（含既有摘要中的任务），条目可写「被吸收记录 → 本记录：一句贡献」。综合后仍以 `task archive check` 校验块序、时间与落位。
- 完成时间精度为秒；历史分钟精度块由 `normalize --fix` 补秒（优先真实秒，取不到补 `:00`），补完按秒重排。
