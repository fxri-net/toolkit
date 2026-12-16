---
"@fxri/toolkit": patch
---

- 修复：技能检查把裸技能名引用与未覆盖的兄弟技能兜底纳入 `offline-sibling-fallback`，避免文件级兜底掩盖漏项
