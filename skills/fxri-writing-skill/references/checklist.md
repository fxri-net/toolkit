# 技能自查清单

> 由 `../SKILL.md` 按需加载。可机械检出的项目以 `toolkit skill lint` 的输出为准，本清单只用于写作与评审时逐项确认。

## 一、触发面

- [ ] `description` 按四段式写：域定义、准入情形、退出条件、唯一不覆盖。
- [ ] 描述不列正文条款清单，排除项 ≤1 条；单条 ≤400 字。
- [ ] 触发词覆盖真实说法（含口语近义），不依赖某个特定 agent 的提示词。
- [ ] 不把多个互不相关的任务塞进同一个技能；确需合并时在入口写清分诊顺序。
- [ ] 加载前路由只在 `description`，`metadata.triggers` 只作检索语料；复核既有技能只核对这一结构事实，不因外部清单要求改写 `description`（仅当用户明确要求调整触发面时才改）。

## 二、结构

- [ ] 目录与 `name` 均为 `fxri-<族>-<主题>`，族已在 `namespaces.json` 登记，主题非空且不与族重名。
- [ ] `name` 与目录名一致。
- [ ] 入口按「何时使用 → 工作流 → 不做 → 参考」组织，读者从上到下即可执行。
- [ ] 首屏含分诊表与退出条件，读不到对应条款时可直接退出。
- [ ] 入口只放判断与最短步骤；长表格、平台差异、示例库已下沉到 references 目录。
- [ ] 拆出的 references 在入口或同技能文档内被引用，引用为相对路径；跨技能引用带「技能源」兜底，不假设兄弟技能已安装。
- [ ] 下沉按三条判据：该节 ≥30 行、只在少数分支需要、自身完整可独立读。

## 三、frontmatter 与版本

- [ ] 必填字段齐全：`name` / `description` / `license` / `metadata.version` / `metadata.tier` /
      `metadata.author` / `metadata.source`。
- [ ] 命名族元数据齐全：`metadata.type`（`profile` / `practice` / `template`）、`metadata.scope`、`metadata.triggers`。
- [ ] `metadata.tier` 使用既有取值，不新造层级。
- [ ] 正文首部存在「本技能版本」，且与 `metadata.version` 一致。
- [ ] 内容变更后用 `toolkit skill bump` 递增，两处同时更新；内容未变不递增。
- [ ] 两处版本不一致时先跑 `toolkit skill lint`；仍不一致时用 `toolkit skill bump --from frontmatter|body` 指定源头。

## 四、安全与边界

- [ ] 不含私钥、令牌或任何真实凭据。
- [ ] 不含机器绝对路径、本机用户名或内网地址；示例使用占位符。
- [ ] 不复制其他仓库的规范条文；跨仓共享时把规范放在 toolkit，其他仓只加载或调用命令。
- [ ] 产品仓不维护技能规范副本，门禁只调用 toolkit 命令。

## 五、收尾

- [ ] `toolkit skill lint skills/` 无错误；告警逐项确认是否需要处理。
- [ ] 技能表与文档索引已同步版本、层级与用途。
- [ ] 新技能或对外行为变化已补 patch 变更集。
