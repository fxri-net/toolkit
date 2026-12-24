---
title: 技能校验（skill lint）
---

# 技能校验（skill lint）

> 可对任意技能目录运行的只读规范校验；规范真源在 toolkit，产品仓只调用命令、不复制规则。

```bash
toolkit skill lint                                 # 校验本包 skills/（缺省档：8000 字符告警，12000 字符报错；行数不作判据）
toolkit skill lint skills/ --base HEAD             # 技能内容相对基准有变更时，版本必须已递增
toolkit skill lint --dir ../other/skills --strict  # 外部仓技能目录：告警按失败处理
toolkit skill lint skills/ --format json           # JSON 输出：统一信封，data 含 files、issues（带 level）与 summary
toolkit skill lint skills/ --ignore 'fxri-temp-*'  # 跳过误报技能（按目录名或相对路径）
```

缺省检查本包 `skills/`，位置参数与 `--dir` 可同时给出以支持多根；目录本身就是技能或目录下逐个技能均可。

## 检查项

- **目录与 frontmatter**：目录名小写 kebab 且带 `--prefix` 前缀（默认 `fxri-`）；必填 `name` / `description` / `license` / `metadata.version` / `metadata.tier` / `metadata.author` / `metadata.source`；`tier` 仅 `core` / `optional`。`name` 与目录名一致
- **版本双写**：`metadata.version` 为严格 `x.y.z`，正文首部「本技能版本」必须存在且与 frontmatter 一致（缺失按错误处理）
- **description**：自足判据——只装这一个技能时，仅凭描述就能判断该不该加载。校验不引用其它技能名、不依赖兜底索引或路由卡、写了「不适用于」边界、第三人称（引号外不出现「你」）、长度不超过 400 字；不要求统一模板或固定段式
- **触发词**：`metadata.triggers` 须 6–10 个短触发词，且至少 2 个出现在 description 中，语料与描述脱节按错误处理
- **入口篇幅**：只按字符计，超告警线只告警，超硬上限报错；默认 8000 字符告警、12000 字符报错，`--budget` 可调字符硬上限，告警线按 2/3 推导。`--warn-lines` / `--max-lines` 已移除，传入即报迁移错误。`references/` 不计入
- **references**：相对引用必须可达，且不得越出本次检查根（同一检查根内的跨技能引用允许）；`references/` 下未被任何文档引用的文件报错
- **离线自包含**：`SKILL.md` 与 `references` / `assets` 正文里的远端链接须标注「可选」（`metadata.source` 行除外）；相对链接须指向检查根内或技能所属包 `package.json` 的 `files` 白名单（读不到 `files` 时按检查根内判定）；跨出检查根的兄弟技能引用须给出「技能源 / 包内真源」兜底句
- **敏感信息**：私钥块、常见令牌前缀、机器相关绝对路径（盘符 + 用户目录、`/Users/`、`/home/`）命中即错误；通用占位示例（如 `/home/<user>`、`C:\Users\<name>`）放行
- **通用性**：通用技能正文不得出现本仓开发命令、产物入口、仓库脚本路径与源码路径，命中即错误；生成物（`references/skill-dirs.generated.md`）豁免。该检查仅对声明了技能族表的检查根启用（本包为其 `skills/` 目录），外部技能目录跳过本仓模式三类检查，其余通用检查照常生效
- **任务区路径**：任务区目录名可经 `task.dir` 配置，正文出现 `.tasks` 字面且同行未声明「默认」时报错；写法改为 `<任务区>/…`，默认值只在定义处声明一次
- **平台数量**：入口与 `references/` 正文出现「双平台」「三平台」「三端」「四端」「四处 CI」即错误；平台与远端数量由项目声明，改为「项目声明的全部 CI 平台」或「全部远端」
- **重复与基准**：跨检查根同名技能报错；传 `--base <ref>` 时，技能内容相对基准有变更（行尾归一后比较）则版本必须更高

`--ignore` 按技能目录名或相对检查根的路径匹配；`--prefix` 传空串表示不要求前缀。敏感信息误报同样用 `--ignore` 跳过整个技能，不提供关闭整类检查的开关。

## 退出码与输出

无问题按成功结束；存在错误（`--strict` 下告警同样按失败处理）与用法错误（非法数值、传入已移除的行数参数、空 `--base` 等）均按 [退出码与解析错误](./exit-codes) 的对应约定结束。

stdout 只放校验数据（文本或 JSON），诊断信息写 stderr。JSON 走统一信封（字段见 [输出约定](../cli#输出约定)）：校验结果位于 `data`，问题项同时映射到顶层 `issues`；`--strict` 下告警按失败处理，此时 `code` 为 `422`、`extend.exitCode` 为 `1`。非 git 仓库、浅克隆缺基准或基准不存在时，`--base` 的递增校验会被跳过并在 stderr 说明原因，不静默通过。

## 外部仓接入

工具仓在 `verify` 中调用（不新增仓内脚本）：

```bash
toolkit skill lint skills/ --base <ref>
toolkit skill bump --dir skills --all patch
```

第一条守住规范与版本递增；第二条在发布前统一递增技能版本（版本独立于产品包版本）。

## 相关页面

- 参考：[技能分发](./skill) · [技能来源](./skill-sources) · [退出码](./exit-codes)
