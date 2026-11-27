---
"@fxri/toolkit": patch
---

- 修复：项目面技能分发（install / status / uninstall）以项目根为基准，仓库子目录执行不再把真源装到子目录
- 修复：项目层 / 本地层配置、`upgrade`、`trash` 项目面写操作在多仓工作区先选仓，不再落到无版本控制的容器根
- 新增：`skill status --scope project` 提示一级子目录里的残留产物（旧落点），只报不改
