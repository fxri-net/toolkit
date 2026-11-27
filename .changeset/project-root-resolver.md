---
"@fxri/toolkit": patch
---

- 新增：`toolkit status` 输出项目根与判定依据（JSON 增 `project: { root, source, gitRoot }`）
- 修改：项目根解析收敛为唯一实现，git 工作树根改由 `git rev-parse` 判定，worktree、`GIT_DIR` 与 bare 仓库等形态不再靠 `.git` 存在性猜测
