---
"@fxri/toolkit": patch
---

- 修改：`task verify` 的静态自检、规范一致性、覆盖率与补充测试映射改由项目声明 `scripts/task-verify.json` 驱动；项目无该声明时对应步骤跳过，不再按本仓脚本名与测试名探测，避免外部项目同名脚本被以本仓参数误调
