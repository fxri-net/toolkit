# 整站宽窄切换

适用 VitePress 文档站；主题公共段已内置两种整站宽度与顶栏开关，按下文判断和调整即可。

## 一个模型：整站两种框架宽度

| 令牌 / 选择器 | 作用 | 宽屏 | 窄屏 |
| --- | --- | --- | --- |
| `--fxri-shell` | 外壳，映射到 `--vp-layout-max-width`，顶栏、侧栏与页脚一起跟随 | 1440 / 1600 / 1728 | 1280 |
| `--fxri-frame` | 页面框架 = 顶栏内容区，`calc(var(--fxri-shell) - 64px)` | 1376 / 1536 / 1664 | 1216 |

| 视口 | 宽屏外壳 | 宽屏框架 | 窄屏框架 |
| --- | --- | --- | --- |
| < 1600 | 1440 | 1376 | 1216 |
| ≥ 1600 | 1600 | 1536 | 1216 |
| ≥ 1920 | 1728 | 1664 | 1216 |

- 宽屏默认，按视口取三档；窄屏模式由 `html.fx-narrow` 把外壳固定为 1280，顶栏、首页、文档页整体一起收窄。
- 首页 hero、卡片、首页正文与文档页整体始终取页面框架宽度，两种模式只差框架宽度，内部不再单独设阅读列。
- 正文宽度由框架自然决定（侧栏与目录占位后剩余空间），不要另加 `--fxri-doc` 之类的正文专用上限。

## 选择器要点

- 首页容器上限：`html .VPHome .VPHero .container`、`html .VPHome .VPFeatures .container`；
- 首页水平留白与顶栏 wrapper 一致：24（< 768）/ 32，写在 `html .VPHome .VPHero`、`.VPFeatures`、`.vp-doc.container`；
- 首页正文容器的 scoped 样式自带 64 内边距，必须覆盖，否则比顶栏少 32；它的上限取 `--fxri-shell`，内容边缘才与顶栏对齐；
- 文档页容器：`html .Layout .VPDoc .container`，并补 `html .Layout .VPDoc:not(.has-sidebar) .container` 压过 VitePress 的 992 / 1104；
- 正文取消组件写死的上限：`html .Layout .VPDoc .content-container` 与 `.has-aside` 两种；
- 无侧栏页另补 `:not(.has-sidebar) .content-container` 与 `:not(.has-sidebar) .content`（原为 752 / 784）；
- VitePress 组件样式带 scoped 属性，特异性比普通类选择器高一层，统一用 `html` 前缀压过。

## 顶栏开关

- 组件 `components/WidthToggle.vue` 挂到 `nav-bar-content-after`，用公共段的 `order` 排到 `.appearance` 左侧：`.fx-width-switch` 为 1、`.appearance` 为 2、`.social-links` 为 3、`.extra` 为 4；
- 竖线复用外观按钮自带的 `::before` 分隔，不要额外画边框，避免双线；
- 形态是文字内置的滑杆开关：滑杆位置与底色表示状态「宽屏 / 窄屏」，宽屏用浅品牌底、窄屏用中性底，不用重色；
- 左侧另有竖线隔离，首页与文档页都显示；状态切换瞬时生效，不加过渡动画；
- 偏好写入 `localStorage` 的 `fxri-site-width`（`wide` / `narrow`），默认 `wide`；< 1024px 隐藏。
- 组件源码只导入 `vitepress` 与相对模块，不直接导入 `vue`；下游无需声明 `vue` / `vue-tsc`， pnpm 严格布局下也不会再出现找不到 `vue` 的 IDE 报错；
- 宽 / 窄两态各有一个静态按钮，由 `html.fx-narrow` 与 CSS 决定显示；点击只切换根类与本地偏好，首屏状态由 `widthInitHeadEntry()` 提前写入，不依赖组件挂载。

## 可选：首页 hero 右侧展示

- 首页 frontmatter 写 `heroCard.component` 指定站点注册的卡片组件，组件自行读取 `frontmatter.heroCard` 的字段（如 `title` / `steps[]` / `note`）渲染内容；主题不提供默认流程卡，未指定 `component` 时保持单栏；
- 站点卡片组件放 `docs/components/`，在 `docs/.vitepress/site-theme/` 放扩展模块（默认导出 `(app) => void`，主题入口构建期自动加载）注册全局组件，再在首页 `heroCard.component` 填注册名；
- 组件根类统一写 `.fx-hero-card`，外壳样式由公共段统一定义（宽 100%、`padding: 16px`、1px 边框、16px 圆角、`--fx-bg` 背景、统一阴影、`--fx-text-1`、13px 字号、1.5 行高），组件只写内容样式；
- 未配置 `heroCard.component` 时不提供插槽，hero 保持单栏；不能用无条件插槽，否则会被判定为双栏、正文被挤窄；
- 双栏由 `Layout.vue` 提供的统一容器 `.fx-hero-card-slot` 触发。grid 左侧 `minmax(0, 1fr)` 自适应填满，右侧 `minmax(320px, var(--fx-hero-card-width, 34%))` 按比例分配，列间距 48。
- 站点在 `custom.css` 品牌段声明 `--fx-hero-card-width`（如 `40%`）覆盖右侧宽度；< 960 改单列时卡片铺满显示在按钮下方。
- 默认宽度只由 `theme/width-init.ts` 的 `DEFAULT_WIDTH` 决定（缺省 `wide`，可改 `narrow`），`themeConfig.fxri.defaultWidth` 与 head 条目都引用同一常量，不在站点配置另写字面量；
- `html` 类由 `widthInitHeadEntry()` 生成的 head 条目在首次绘制前应用（需要自组装标签时用 `widthInitScript()`）；站点在 `head` 接入后，默认窄屏与本地窄屏偏好都不再出现首屏切换；未接入时仍会有一次切换。
- `docs theme check` 会核对站点配置是否注册 `fxriMarkdownTables`、接入宽度脚本与 `themeConfig.fxri.defaultWidth: DEFAULT_WIDTH`，缺失只告警并给可复制片段；`docs theme write` 结束时同样打印接线提醒。

## 下游接入

```bash
toolkit docs theme write   # 写入模板目录下全部文件（入口、组件、图示基座、构建期辅助与 custom.css）
toolkit docs theme check   # 校验模板目录全文一致、公共段逐字一致、站点多出文件与品牌段非令牌样式
```

- 从 2.5 及更早版本升级只需跑一次 `write`；模板 2.6 不再要求下游安装 `vue` / `vue-tsc`；
- 从 2.4 及更早版本升级还会补齐 `Layout.vue`、`components/WidthToggle.vue`、`components/ResponsiveTables.vue`、`markdown-tables.ts` 与 `width-init.ts`，否则 `check` 报缺少文件；再按 `docs theme` 文档在站点配置注册 `fxriMarkdownTables` 与 `widthInitHeadEntry`，消除表格与宽度的首帧切换；漏注册时 `check` 与 `write` 都会提示，不必等页面闪一次才发现。
- 从 2.9 升 2.10：先删除 2.9 及以前分发的默认流程卡组件文件，把首页 `heroAside` 改为 `heroCard` 并指定 `component`、品牌段 `--fx-hero-aside-width` 改为 `--fx-hero-card-width`，再跑一次 `write`；主题不再提供默认流程卡，卡片外壳由公共 `.fx-hero-card` 承载；
- `index.ts` / `Layout.vue` 被站点改过时写入前自动备份，`WidthToggle.vue` 按模板原样覆盖；
- 品牌段仍可覆写 `--fxri-shell` / `--fxri-frame`；旧变量 `--fxri-home` / `--fxri-home-content` 已移除，覆写过可直接删。

## 常见教训

- 只切正文列：顶栏、首页不动，用户会觉得「整站没变、正文被挤压」；切换必须落到 `--fxri-shell`。
- 只改外壳：首页 hero 与卡片的上限仍写死，窄屏模式下顶栏变窄、内容却没跟着收，边界再次错位。
- 首页正文漏内边距：容器上限对了但 padding 不同，窄屏模式下比顶栏少 32，肉眼差一条边。
- 窄屏模式过窄：1280 框架下侧栏 272 + 目录 256 + 内边距后正文约 590，若站点目录更长可再调宽度，但不要退化成正文单独收窄。
- 开关排序：只把组件塞进插槽不设 `order`，会跑到亮暗按钮右侧；竖线要么复用 `::before`，要么统一自绘，不能两套并存。
- 首屏闪烁：选了窄屏模式的用户刷新时会先见宽屏——接入 `widthInitHeadEntry` 生成的 head 内联脚本后消失，不要再靠挂载后改类硬扛。
- 组件缺失或漂移：只刷 `custom.css` 不补组件，`check` 报缺少文件；手改组件会被下一次 `write` 覆盖。
- 把站点私有选择器写进品牌段：`check` 会报「品牌段只允许令牌声明」；样式应放独立 CSS 或公共段，品牌段只留 `--fx-*` 令牌。
- 无条件提供 hero 插槽：没配置也会把 hero 判成双栏，右侧空着、正文变窄；插槽必须按配置存在。
- 把业务文案写进模板组件：分发出去会污染其他站点；组件只做通用渲染，内容走 frontmatter。
- 分发组件直接 `import "vue"`：下游只声明 `vitepress` 时，pnpm 严格布局下解析不到，IDE 报 2307；分发源码只允许导入 `vitepress` 与相对模块。
- 双栏按根类名匹配：2.9 及以前只认 `.fx-hero-aside`，站点自定义卡片根类不同会退化为单栏；2.10 起主题去默认流程卡并整体改名为 `heroCard`，统一由 `Layout.vue` 的 `.fx-hero-card-slot` 容器识别，排查双栏时先看 `heroCard.component` 是否配置、插槽是否包在统一容器内。
- 左侧定宽导致换行：沿用 592 / 680 的固定文案列，宽屏明明有空位标题仍折行；双栏要让左列 1fr 自适应。

## 验收

- 1356 / 1920 / 2560 三个视口，宽屏与窄屏两态各量一次：首页三段、文档页框架与顶栏内容区的左右边界差值应为 0；
- 窄屏模式下三者宽度都等于 1216（视口不足时等于可用宽度），宽屏回到对应档位；
- 首页与文档页都能看到开关，文字随状态在「宽屏 / 窄屏」间切换，刷新保持；
- 未配置 `heroCard.component` 时首页单栏；配置后右侧站点卡片在宽屏 / 窄屏两态都不溢出，外壳与其余站点卡片一致；
- 确认 `scrollWidth` 不超过视口，无横向滚动；卡片等高、侧栏与目录不重叠。
