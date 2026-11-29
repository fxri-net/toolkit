---
"@fxri/toolkit": patch
---

- 新增：`fxri-writing-skill` 明确技能可独立安装，跨技能引用必须带「技能源」兜底，不写无兜底的越界路径
- 修改：C-49 检查覆盖裸 `fxri-*/references/` 引用；补齐 plan-task / plan-review / base-safety / release-changelog 的降级说明
- 修改：`docs/guide/skills.md` 修正 `core` 必装表述，补跨技能引用降级说明
- 优化：`skill-distribution` 增加 `independent-install` 变体；C-66 / C-67 按技能已承载退休入载体归档
