---
"@fxri/toolkit": patch
---

- 修复：本地工具探测在子包目录未命中时向上查到工作区根（`pnpm-workspace.yaml` / `package.json` workspaces / `.git` 所在层），monorepo 提升依赖后不再被误判为未安装；跳过原因写明只认本地安装
