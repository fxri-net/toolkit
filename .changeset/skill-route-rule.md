---
"@fxri/toolkit": patch
---

- 新增：`toolkit skill route` 输出技能路由卡（技能 → 能力首句 / 触发词 / 不用于），从各 `SKILL.md` 直接生成
- 新增：`node scripts/audit-skills.mjs` 在会话正文可读时反查漏触发候选，给消息片段、命中触发词与窗口内已加载技能
- 修改：会话解析同时产出用户消息与技能调用，按记录序号划窗口，无时间戳也可用；正文不可读时输出降级说明
- 修改：分发规则「技能触发」段给出一条只读引用，规则层不必再写本仓脚本路径
- 清理：移除 `scripts/skill-route.mjs`，路由卡数据源统一为 `SKILL.md`
