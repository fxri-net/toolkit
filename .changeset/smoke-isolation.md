---
"@fxri/toolkit": patch
---

- 新增：本仓本地多版本矩阵冒烟脚本 `scripts/smoke-versions.mjs` 与 `pnpm smoke:versions` 入口，对已安装的 Node 18、19、21–26 复用打包制品跑 CLI 冒烟，未安装版本只提示、不下载
- 优化：`fxri-base-adoption` 的多版本运行时测试参考补充「本地已装版本矩阵」通用做法（已装即跑、同大版本多补丁分别跑、低于下限不测）
- 修改：skill install 新增 --no-source-refresh，显式跳过远程来源缓存刷新，直接复用现有缓存
- 优化：冒烟脚本改用独立临时 HOME 并传入 --no-source-refresh，并行运行不再争用真实用户配置与来源缓存
