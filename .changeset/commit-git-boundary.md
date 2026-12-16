---
"@fxri/toolkit": patch
---

- 修复：`task commit` 在空仓库（无 HEAD）时以空树为基线，可完成首次提交；非 git 项目直接给出可读提示，不再输出 git 用法噪声
