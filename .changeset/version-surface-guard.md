---
"@fxri/toolkit": patch
---

- 新增：版本面注册表与版本增量检查，拦截跳级、同一未发布批次重复递增、内容与版本不联动与镜像不一致
- 修改：`toolkit skill bump` 缺省按 `--base HEAD` 幂等，内容未变或已相对基线递增过时不再 +1；`--force` 可强制递增
- 修改：`toolkit skill bump` 缺省同步 `skills/README.md` 与 `docs/guide/skills.md` 两张技能表，`--no-sync-tables` 可关闭
