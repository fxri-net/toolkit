---
title: 发布、隐私与升级
---

# 发布、隐私与升级

## 隐私脱敏

写入记录中的自由文本（任务正文 / 标题、CHANGELOG 条目）时默认脱敏，`owner` 等结构化字段不脱敏；作用范围是**终端展示、导出文件与归档落盘**，`.tasks/active/` 源文件保持原样。

内置规则覆盖常见敏感信息（联系方式、证件、网络地址与各平台密钥等）；密钥类规则带长度门槛，避免误伤正常文本。完整清单与自定义方式见 [配置参考 · 隐私脱敏](../config/redact)。

开关为双向三档（CLI `--redact/--no-redact` > 环境变量 `FX_TOOLKIT_REDACT` > 配置 `redact.enabled` > 默认开启）。自定义规则与本地层「整段替换非追加」的合并语义见 [配置参考 · 隐私脱敏](../config/redact)。

## 多语言 CHANGELOG

封装 changesets，内置语言与扩展方式见 [配置参考 · 语言与镜像](../config/changelog)（差异只在语言表，结构为 `groups` / `replacements` / `deps` / `released` 四段）。

```bash
toolkit release changeset add        # 创建变更集（等价 changeset）
toolkit release bump                 # 发版 + 版本块 + 自动同步镜像页
toolkit release changelog --history  # 连带追溯改写历史版本块
```

发版流程、分组语义与跨语言边界见 [发版与更新日志 · 发版流程](../cli/release#发版流程)。

发布前按最终产物综合评估与润色：先跑 `toolkit release synthesize --draft` 输出主题与噪声草案（只作原料），再按升级用户视角重写发布说明。发布说明贴入回复确认后再 `release bump`，并用 `release check` 校验三段式结构、版本意图与版本块体量；发版后跑 `release mirror --check` 确认镜像与根日志一致。

同一能力多次改动只写终态、过程性内容不进主日志、亮点主题数上限 7、下限仅提示。版本默认 patch；minor / major 须在 `.toolkit/cache/release/version-intent.json` 写明升级理由、迁移与弃用计划。

发布说明默认放 `.toolkit/cache/release/release-notes.md`；缺失时 `release bump` 默认失败，显式 `--allow-auto` 才生成最小风格 B 块并告警，使用前须向用户确认产物未经综合。

整理历史时另跑 `toolkit release audit` 列出同对象候选，按净变更合并后再压缩提交，并同步镜像页与快照。未发布的日志不提前改写。

## 文档站工程化

主题、导航与构建产物随包检查；桌面和移动端响应式适配；死链与跨仓库不一致在构建前发现。命令与主题参数见 [文档站主题](../cli/docs-theme) 与 [文档站校验](../cli/docs-check)。

## 文档站部署

固定 GitHub Pages 自动构建（push main 触发）；构建命令、根路径与回链变量见 [文档站主题 · 站点部署](../cli/docs-theme#站点部署)。

## 升级与版本兼容

- 环境要求 Node.js >= 18.17.0（Node 18 已 EOL，仅保证可运行）；低于该版本时 CLI 会输出中文提示并以非 0 退出
- 开发与门禁需 Node.js >= 20.19（`rolldown` 等开发依赖要求，以 `.node-version` 为准）；它与运行时下限分开判定
- 运行时基线：CLI 只使用 Node 18.17 已稳定的 API，新增 API 须先在最低版本验证
- 升级：`pnpm add -g @fxri/toolkit`——默认软链模式下技能随 CLI 自动更新；副本形式需重跑 `toolkit skill install`；项目面由 `prepare` 钩子自动刷新。**升级后开新会话**使 AI 侧技能与 CLI 版本对齐
- 旧资产迁移：在项目内跑 `toolkit upgrade`（自带预览与确认），把旧工程与本机契约数据迁到当前版本；`toolkit status` 可自查
- CLI 内置升级检查提示：命令成功时按 `updateCheck.notify`（默认 `always`）在结尾给出一句话， TTY 走 stderr、非 TTY 走 stdout，帮助 / 版本 / JSON / 透传子命令不输出（见 [配置参考 · 升级检查](../config/update)）
- 不希望发起请求时设 `FX_TOOLKIT_NO_UPDATE_CHECK=1` 或配置 `updateCheck.enabled: false`

## 多版本运行时测试

多版本测试默认验证发布形态的运行时制品：用当前批次的最新代码构建并打包，不是已发布包。开发工具链（单测框架、构建工具）只保证项目基线版本，不能用它判定运行时下限。

```bash
pnpm build
npm pack
# 在干净目录只装生产依赖
npm install <tarball> --omit=dev --ignore-scripts
# 逐个 Node 版本运行打包后的 CLI
node node_modules/@fxri/toolkit/dist/cli.js --help
```

- 默认矩阵：声明的最低运行时版本、全部 LTS 与最新大版本；最低版本用发布制品验证。
- 非 LTS 只保证打包 CLI 可运行，不进回归基线。
- 开发门禁单独在 `.node-version` 执行；开发依赖要求的版本与运行时下限分开记录。
- 制品按当前批次最新代码构建，记录来源提交；版本号未递增时仍显示上次发版值，需在结论里注明，避免与已发布版本混淆。
- 矩阵结果作为交付证据随任务归档，不在文档里写死版本结论。
- 概念与操作口径见 `toolkit concept show version-matrix-testing`。
