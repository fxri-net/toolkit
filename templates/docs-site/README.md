# 文档站站点骨架模板

配合 `toolkit docs theme write` 使用：主题文件由命令写入 `docs/.vitepress/theme/`，本目录提供站点配置、首页、404 与 tsconfig 骨架。

## 复制

```bash
toolkit docs theme write
cp templates/docs-site/config.example.mts docs/.vitepress/config.mts
cp templates/docs-site/index.example.md docs/index.md
cp templates/docs-site/404.example.md docs/404.md
cp templates/docs-site/tsconfig.example.json docs/tsconfig.json
```

复制后按站点替换占位符：站点名、简介、仓库地址、部署子路径、logo / og 图、页脚与社交链接。

## 通用与个性化

- 通用（保持接线）：`fxriMarkdownTables`、`widthInitHeadEntry`、`themeConfig.fxri.defaultWidth: DEFAULT_WIDTH`、sitemap 404 排除、中文界面文案、`outline` / `docFooter` / `lastUpdated` 文案。
- 个性化（按站点替换）：`SITE_NAME` / `SITE_DESC`、`base`、`githubRepo` / `siteUrl`、页脚、logo 与 og 图、hero / features 内容、`docs/site-nav.json`。
- 骨架只含结构与占位符：首页示例中的角色、步骤、能力、链接全部由使用方替换，不预设业务；`heroCard` 是可选通用侧栏卡片，需在站点 `docs/.vitepress/site-theme/` 注册卡片组件并用 `heroCard.component` 指定，主题只提供统一容器、宽度规则与 `.fx-hero-card` 卡片外壳。

`docs theme check` 会核对 `themeConfig.fxri.defaultWidth` 是否引用 `DEFAULT_WIDTH`；缺失时只告警并给出可复制片段。
可选体积守卫按团队需要自行加入，不属于主题模板。
