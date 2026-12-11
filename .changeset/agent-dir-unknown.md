---
"@fxri/toolkit": patch
---

- 新增：`workspace context` 在未识别当前 agent 时报告已登记项目技能目录的总数与未创建数，并给出 `workspace.agent` / `FX_TOOLKIT_AGENT` 的确认方式
- 修改：`workspace context --format json` 的 `projects[]` 增加 `agentSkillCandidates[]`（`dir` / `agents[]` / `exists`）
- 优化：不按 home 目录猜 agent，未识别时不自动创建任何目录
