---
"@fxri/toolkit": patch
---

- 新增：`workspace init --adopt` 创建 `.toolkit-workspace.json`，带 `.git` 的根目录可按容器发现下级项目
- 修改：容器标记优先于 git 工作树，根自身 `.git` 不计为项目
