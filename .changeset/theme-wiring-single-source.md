---
"@fxri/toolkit": patch
---

- 新增：`width-init.ts` 导出 `DEFAULT_WIDTH` 与 `widthInitHeadEntry`，站点配置的默认宽度与 head 条目共用同一来源
- 修改：`docs theme check` 检查站点配置是否注册 `fxriMarkdownTables` 与宽度初始化脚本，缺失只告警并给可复制片段
- 修改：`docs theme write` 结束时打印接线提醒，缺注册项时直接给出片段
