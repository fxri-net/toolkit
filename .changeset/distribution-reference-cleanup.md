---
"@fxri/toolkit": patch
---

- 修改：清理随包技能正文中用户安装后不可见的实现引用，改为分发后自洽的行为表述
- 修改：`concept show` 的参考实现检查项标注「工具集源码，不随包」，同步文档口径
- 修改：受影响技能 `fxri-plan-task`、`fxri-base-adoption`、`fxri-release-changelog`、`fxri-writing-docs` 版本递增
- 修改：`fxri-writing-skill` 明确随包技能只引分发物，不写源码仓文件名、模块名、函数名、常量名与内部标识
- 新增：`skill lint` 拦截未命中分发面白名单的裸源码文件名，保持模板与包内入口放行
- 新增：规范一致性检查拦截随包技能正文中来自 `src/` 或 `scripts/` 的内部符号泄漏，并补假现场测试
