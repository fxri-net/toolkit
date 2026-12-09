---
"@fxri/toolkit": patch
---

- 新增：`toolkit rule apply` 把全局规则真源同步到所选 Agent，已配置替换、未配置新增，支持 `--agent` / `--all-agents` / `--preset` / `--module` / `--force` / `--dry-run` / `--yes`
- 新增：`toolkit rule remove` 移除本工具写入的全局规则落点，无参 TTY 多选，支持 `--agent` / `--all-agents` / `--force` / `--purge-source` / `--dry-run` / `--yes`
- 修改：`toolkit rule compose` 交互模式保留剪贴板复制并追加 Agent 多选，不选即仅复制；同步落点前展示真源、落点、备份与状态文件并等待确认
- 修改：全局规则改为单真源与 link / import / render / copy / manual 落点；旧规则按模块正文标题识别，备份后保留原文件名接管
- 修改：`rule list` 显示真源与 Agent 落点状态，JSON 增加 `source` 与 `targets`
- 修改：工具产物统一前缀分层，可见文件与标记用 `toolkit-`、隐藏状态与锁用 `.toolkit-`，并沉淀 C-80 规范
- 文档：更新全局规则、接入向导、快速开始、Agent 接入、升级、清理、术语与缓存页面的真源同步、落点形态与移除说明
