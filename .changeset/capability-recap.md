---
"@fxri/toolkit": patch
---

- 新增：`toolkit capability` 能力复读命令，分组列出规则模块、技能、概念与命令组，支持 `--brief` 与 `--format json`
- 修改：`fxri-plan-recap` 恢复流程先跑 `toolkit capability --brief` 复读能力，覆盖新会话、上下文压缩后与长任务开工前
