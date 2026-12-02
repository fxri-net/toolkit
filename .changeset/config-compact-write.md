---
"@fxri/toolkit": patch
---

- 优化：配置写入保持紧凑 JSON 格式，短数组与纯标量对象不再整体展开
- 修复：以 `…` 结尾的文档路径示例不再被识别为本机路径
- 修复：`config-edit.ts` / `scope/config-file.ts` 的测试映射别名消除「未映射到测试」误报
