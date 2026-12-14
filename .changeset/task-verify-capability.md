---
"@fxri/toolkit": patch
---

- 修复：task verify 按项目实际具备的 eslint / 规范一致性脚本 / VitePress 站点 / 测试文件 / vitest / 覆盖率脚本执行，缺失时显式跳过并写明原因
- 修复：项目 scripts/verify.mjs 的 lint 与 consistency 步骤只在对应写死检查实际执行时才排除，避免检查真空
- 修改：映射测试只使用真实存在的测试文件，覆盖率只在映射测试实际运行时执行
