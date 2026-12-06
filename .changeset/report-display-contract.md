---
"@fxri/toolkit": patch
---

- 修改：汇报正文与提示分离——`task commit` 的 stdout 只输出正文，提示走 stderr；`--pasted` 保持必填，正文只贴一次，确认后不重复
