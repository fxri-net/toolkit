---
"@fxri/toolkit": patch
---

- 文档：修订「先推送后发版」编排——先推未 bump 的代码提交等 CI，CI 绿后再本地消费变更集并发布，发布成功后才推送版本提交与标签；CI 失败直接修复再推，不提前消费变更集
- 修改：发版预检在版本提交仅改惰性面时继承待发布代码提交的 CI 凭证，`docs/changelog.md` 归 release 惰性面不参与 docs 指纹
- 文档：收口发版编排单一真源——`SKILL.md` 与 `AGENTS.md` 只留指针，惰性面路径由 `FACES` 的 release 面清单单源派生
