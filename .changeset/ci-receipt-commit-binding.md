---
"@fxri/toolkit": patch
---

- 修复：ci-status 凭证判定要求 receipt 属于当前或指定提交，旧提交的 success 不再算通过；发版预检默认要求 CI，`--no-ci` 放行先发版后推送。
