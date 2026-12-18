---
"@fxri/toolkit": patch
---

- 修复：远程 git clone / fetch 在非交互环境禁用凭据提示与 GUI 凭据助手交互，交互环境保留登录；兼容 Windows 自带 ssh
- 修改：task commit 在非交互环境禁用 GPG 签名，交互环境保留用户签名配置
