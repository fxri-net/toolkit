---
"@fxri/toolkit": patch
---

- 修复：任务体检仅在项目使用 changesets（存在 `.changeset/` 目录）时校验变更集面，未使用 changeset 的项目不再被要求填写
- 优化：本仓派生自检把用户可见面（README、SPEC 与用户文档）缺变更说明升级为阻断
