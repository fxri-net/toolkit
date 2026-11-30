---
"@fxri/toolkit": patch
---

- 修改：产物校验并入 `docs check`，`docs dist check` 不再可用；规则未变，仍是 sitemap 与搜索索引不含 404 页
- 修改：`docs check` 保持全量（主题 + 导航 + 产物 + 标题与索引），产物缺失时按原样跳过该一项
- 文档：`docs/cli/docs-check.md`、`docs/cli.md`、`docs/cli/status.md`、`docs/config.md` 与词汇表同步去掉 `docs dist check`
