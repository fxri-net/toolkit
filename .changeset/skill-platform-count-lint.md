---
"@fxri/toolkit": patch
---

- 新增：`skill lint` 增加平台数量机检（`platform-count`），技能入口与 `references/` 出现「双平台 / 三平台 / 三端 / 四端 / 四处 CI」即报错
- 修改：发布综合把「只认双平台 success」改为「只认项目声明的全部 CI 平台 success」
- 修改：不可逆动作示例把「推送三端」改为「推送全部远端」，不写死远端数量
