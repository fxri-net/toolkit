---
"@fxri/toolkit": patch
---

- 新增：`toolkit upgrade` 检测落点残留——调用目录与项目根不一致且遗留 `.tasks` / `.toolkit` / 本地配置时列出人工合并项
- 新增：项目根内一级子目录各自是独立仓库（未声明 `.gitmodules`）时列出人工确认项，两项均只提示不自动搬运
