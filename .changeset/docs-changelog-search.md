---
"@fxri/toolkit": patch
---

- 优化：变更日志主页与历史归档页统一不进站内搜索索引，索引保持约 810KB，留出可预期余量
- 文档：文档站规范补「超长更新日志页排除搜索索引、索引体积由构建预算机械校验」
- 修改：`test:coverage` 同时产出文本、`json` 与 `json-summary` 报告，手工执行也能得到覆盖率门禁所需文件
- 修改：`scripts/check-coverage.mjs` 改动会带出 `coverage-gate` 测试，不再依赖手工补跑
