---
"@fxri/toolkit": patch
---

- 新增：文档站主题 2.5，表格列数判定、外壳与字段标签在构建期完成，宽度偏好用 head 内联脚本在首帧前应用，消除刷新时的一次性样式跳变
- 新增：主题新增 `markdown-tables.ts` 与 `width-init.ts`（随 `docs theme write` 写入），并提供 `fxriMarkdownTables` 与 `widthInitScript` 配置助手
- 新增：概念目录加入「首帧稳定」，覆盖构建期定终态、首帧前初始化与占位不跳动
