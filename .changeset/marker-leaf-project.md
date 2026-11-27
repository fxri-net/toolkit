---
"@fxri/toolkit": patch
---

- 新增：工作区发现把项目标志目录（`.toolkitrc.json` / `.toolkit/state.json` / 项目技能目录）同样视为叶子，无 git 项目也能被自动发现与选仓
- 优化：`skill mount` 的递归扫描对显式项目标志同样剪枝，与工作区发现同口径
- 文档：多目录与工作区、适用场景、操作手册与任务命令说明同步
