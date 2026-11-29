---
"@fxri/toolkit": patch
---

- 新增：`toolkit docs nav format` 规范化 `site-nav.json` 排版，叶子对象一行、分组与数组多行，支持 `--dry-run` 与 `--yes`
- 新增：`toolkit docs nav init` 默认输出紧凑排版，`docs nav check` 增加 `nav/item-format` 告警
- 新增：`docs.nav.itemFormat` 配置键，未显式配置时检测到 Prettier 配置即跟随项目风格
