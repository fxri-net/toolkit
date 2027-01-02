---
"@fxri/toolkit": patch
---

- 重大：发布面判定不再读取 `package.json` 的 `files`，只认项目声明的 `changelog.surface`；迁移：在该配置写清发布面路径清单
- 重大：技能随包判定不再读取 `package.json` 的 `files`，只放行检查根内；迁移：把跨根引用的目标收进技能目录或改为随技能分发
