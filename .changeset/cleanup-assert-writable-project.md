---
"@fxri/toolkit": patch
---

- 清理：移除已被选仓逻辑取代的 `assertWritableProject` 及其转出，不再保留旧口径错误文案
- 优化：补多层工作区自动选仓的 CLI 契约用例（唯一脏仓自动选中、候选无差别时报错并给 `--project`）
