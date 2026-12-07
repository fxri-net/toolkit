---
"@fxri/toolkit": patch
---

- 修改：技能链接自愈只在 `setup`、`upgrade`、`skill install`、`skill uninstall`、`skill reconcile`、`skill mount` 触发；`skill status` 等只读 / 诊断命令不再先修后报
- 优化：自愈改为显式白名单 + 默认拒绝，新增命令默认不触发，避免逐条补漏
- 新增：规范 C-77「只读与副作用隔离」，约束只读命令不得触发写盘副作用
