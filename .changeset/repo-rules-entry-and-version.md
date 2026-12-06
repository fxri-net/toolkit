---
"@fxri/toolkit": patch
---

- 修改：本仓 `.trae/rules/git-commit-message.md` 改由 `toolkit rule sync` 生成，带 `generated_by` 与 `generated_sha256`，不再手抄
- 修改：本仓 `.trae/rules/agents.md` 收敛为只指向仓库根 `AGENTS.md` 的薄壳
- 新增：规则入口同步检查，手改或未同步时由测试拦截
- 修改：规范载体标记与项目面薄壳标记统一为两段式 `v3.0` / `v1.0`，历史整数标记按 `N.0` 归一读取
- 重大：`toolkit convention status --format json` 的 `carrierVersion` 由数字改为两位字符串（如 `"3.0"`）；仅影响直接消费该 JSON 字段的脚本，读取旧整数标记不受影响，日常用法不变
- 文档：任务存档不再整段抄录用户原话、不单列目标章节，目标与约束写进背景；触达面未确定时不写「文档触达」行，禁止占位语
- 修改：任务流程适用面统一为 `skills/fxri-plan-task/references/scope.md` 单源，取消单文件 / 延续修正 / 过程型操作的例外；`task commit` 提交信息附 `Task:` 尾注，手工提交可追溯
- 修改：源仓库同样生成 `toolkit-conventions` 规范入口壳，移除入口层的源仓库特例
- 文档：`task init` 与 `status` 的源仓库口径同步
