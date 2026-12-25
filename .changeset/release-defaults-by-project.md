---
"@fxri/toolkit": patch
---

- 新增：`release.publish` 声明发布命令，非 Node 项目不再依赖 `package.json` 才能发布
- 新增：`release.tagFormat` 配置已发布标签格式（默认 `v{version}`），标签习惯不同的项目不再误判已发布块
- 修复：`release publish` 与发版相关配置按项目根读取，转发参数按平台转义，`packageManager` 未声明或未知时告警并回落 npm
- 修改：`release mirror` 的 frontmatter 默认值按目标目录站点探测，检测到 VitePress 才默认写
- 优化：`release bump` 缺 `.changeset` 时前置报错并提示依赖 changesets
- 优化：`release changeset tag` 在自定义标签格式与 changesets 默认不一致时执行前告警
- 新增：发布说明检查规则可按项目调级（`changelog.lint` 为「规则 → 级别」对象映射，缺省只提示），支持条目级 `<!-- lint-ignore: 规则名 -->` 豁免
- 新增：`changelog.surface` 补充发布面路径，`release synthesize --draft` 有发布面来源时逐条给出亮点 / 本仓变化 / 丢弃的建议去向
- 修复：`process-record` 不再把产品能力里的「变更集合并」误判为过程记录，`repo-asset` 只判路径形态对象
