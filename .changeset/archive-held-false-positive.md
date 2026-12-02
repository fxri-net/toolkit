---
"@fxri/toolkit": patch
---

- 修复：归档检查忽略模板 HTML 注释里的「## 搁置」，不再误报残留
- 优化：`task plan` / `task resume --format json` 的载荷统一构造并补单元测试
- 优化：`task verify` 补归档模块测试别名，消除 `archive.ts` 未映射提示
- 优化：`fxri-plan-task` 的归档文件与手工步骤拆至 `references/archive-spec.md`，任务规范恢复字符余量
- 优化：`docs/cli/task.md` 的提交细节移入任务指南「提交与验收」，CLI 页只留命令参考与指针
- 优化：`docs/cli/task.md` 的计划表与进度汇报细节移入任务指南，CLI 页恢复正文余量
- 优化：`fxri-plan-task` 入口把重复的建档检查项收敛为指针，恢复字符余量
- 修改：`task-plan-gate` 变更集改为「计划缓存保留 24 小时」
- 新增：`task commit --format json` 的 `data.reportText` 提供可直接贴回正文的简报 / 总结文本
- 优化：`fxri-plan-task` 写死回显口径，agent 取 `reportText` 在回复正文展示一次
- 修改：完成总结按计划任务的归档与状态判定，计划缓存过期、任务放弃或乱序执行时仍能汇总
- 修改：完成总结列出全部任务并标注已放弃，验证行改为「有交付物的任务」
- 修改：`task resume --format json` 补充 `hash`，与 `task plan` 契约对齐
- 新增：`task plan` 渲染计划表并写入 24 小时缓存，任务档登记计划哈希
