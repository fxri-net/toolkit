---
"@fxri/toolkit": patch
---

- 新增：`scripts/check-text-form.mjs` 校验仓库文本落盘形态（无 BOM、末尾恰好一个换行、LF 行尾），纳入门禁并行阶段并补 `--self-test` 假现场
- 优化：清掉 14 处文件末尾多余空行与 10 处 BOM，`fxri-plan-task` 1.14.155 → 1.14.156（仅形态变化，正文语义未变）
