---
title: 文档站主题（docs theme）
---

# 文档站主题（docs theme）

> 校验与写入文档站主题模板，发现跨仓样式漂移。

```bash
toolkit docs theme check               # 只校验：入口与组件全文一致、custom.css 页头与公共段一致
toolkit docs theme write               # 写入或刷新模板，保留 brand-start / brand-end 之间的品牌段
toolkit docs theme write --force       # 既有文件缺少品牌标记时也覆盖
toolkit docs theme check --dir <path>  # 指定主题目录（默认 <文档目录>/.vitepress/theme，随 docs.dir）
```

裸 `toolkit docs theme` 打印子命令帮助（列出 `check` / `write`）。

主题目录默认取 `<文档目录>/.vitepress/theme`，随 `docs.dir` 生效；`--dir` 显式传参时按项目根解析，不支持 `~` 写法。

| 子命令 | 行为 |
| --- | --- |
| `check` | 校验主题与模板是否一致、版本标记与品牌段是否合规，并检查站点配置接线；不一致退出 1，接线缺失只告警 |
| `write` | 写入或刷新模板：迁移品牌令牌、冲突文件先备份再覆盖；缺标记行需 `--force`；结束打印接线提醒 |

`check` 的检查项：

- 模板目录下全部文件逐字一致，站点主题多出的文件按漂移报出。
- `custom.css` 首行版本标记一致、公共段逐字一致（报首个差异行号）。
- 品牌段只允许 `:root` / `.dark` 的令牌声明，出现选择器或普通属性即报错；仍用 1.x 的 `--site-*` 令牌时报废弃提示。
- 站点配置接线缺失时只告警并给可复制片段，不改退出码：`markdown.config` 未注册 `fxriMarkdownTables`、`head` 未接入 `widthInitHeadEntry` / `widthInitScript`、`themeConfig.fxri.defaultWidth` 未引用 `DEFAULT_WIDTH`。

`write` 的行为：

- 把模板目录下全部文件写入站点，保留既有品牌段。
- 把 `--site-accent` / `--site-glow` / `--site-shadow` / `--site-hero-angle` 迁移为 `--fx-*` 同名令牌。
- `index.ts` 与 `Layout.vue` 和模板不同时先备份为 `<文件>.toolkit-backup-<时间戳>` 再覆盖，其余模板文件原样覆盖。
- 既有 `custom.css` 缺少标记行时报错，需加 `--force` 才覆盖；结束时打印接线提醒，配置缺注册项时直接给出片段。

模板随包分发（`templates/docs-theme/`），`custom.css` 以 `/* fxri-docs-theme: 2.10 */` 标记版本 （视觉调整与向后兼容的扩展点升次版本，标记格式或品牌段语义变更升主版本；同一未发布批次内同影响改动只升一次，跳级由版本增量检查拦截），`brand-start` 与 `brand-end` 之间为品牌与装饰变量，其后的公共视觉规则须逐字一致。

模板源码只导入 `vitepress` 与相对模块，不直接导入 `vue`；下游不需要额外安装 `vue` 或 `vue-tsc` 即可在 IDE 中解析组件依赖，VitePress 构建期会处理 Vue 运行时。

模板版本是否已对外发布，以发布标签上的模板首行为准：`git show v<版本>:templates/docs-theme/custom.css`。未随任何版本发布的批次内不重复升版，本仓的提交次数不构成升版理由。

### 站点骨架

`templates/docs-site/` 提供配置、首页、404 与 tsconfig 骨架，配合主题文件一起复用：

```bash
toolkit docs theme write
cp templates/docs-site/config.example.mts docs/.vitepress/config.mts
cp templates/docs-site/index.example.md docs/index.md
cp templates/docs-site/404.example.md docs/404.md
cp templates/docs-site/tsconfig.example.json docs/tsconfig.json
```

通用接线保持模板内容（表格插件、宽度首帧脚本、`themeConfig.fxri.defaultWidth`、sitemap 404 排除、中文界面文案）；站点名、简介、仓库地址、部署子路径、页脚、logo / og 图、hero / features 与 `site-nav.json` 按站点替换。骨架只含结构与占位符，角色、步骤、能力与链接都由使用方替换，不预设业务；`heroCard` 是可选通用侧栏卡片，由站点组件承载内容。`docs theme check` 会核对 `themeConfig.fxri.defaultWidth` 是否引用 `DEFAULT_WIDTH`，缺失只告警。

### 整站宽窄切换

公共段提供 `--fxri-shell`（外壳，即顶栏宽度）与 `--fxri-frame`（顶栏内容区，外壳两侧各留 32），按视口分档：

| 视口 | 宽屏外壳 | 宽屏框架 | 窄屏框架 |
| --- | --- | --- | --- |
| < 1600 | 1440 | 1376 | 1216 |
| ≥ 1600 | 1600 | 1536 | 1216 |
| ≥ 1920 | 1728 | 1664 | 1216 |

宽屏是默认模式；窄屏模式把 `--fxri-shell` 固定为 1280（框架 1216），顶栏、首页、文档页整体一起收窄。首页 hero、卡片、首页正文与文档页整体始终取页面框架宽度，与顶栏内容区对齐，两种模式只差框架宽度。顶栏开关是文字内置的滑杆开关：滑杆位置与底色表示状态，宽屏用浅品牌底、窄屏用中性底，左侧另有竖线隔离；偏好写入 `localStorage` 的 `fxri-site-width`，本地选择优先于站点默认；< 1024px 视口隐藏。

开关的两个状态各有一个静态按钮，由 `html.fx-narrow` 与 CSS 决定显示；点击只切换根类与本地偏好，首帧由 head 脚本在绘制前应用。

默认宽度只由 `theme/width-init.ts` 的 `DEFAULT_WIDTH` 决定（缺省 `wide`，可改 `narrow`），`themeConfig.fxri.defaultWidth` 与 head 脚本都引用它，不在站点配置里另写一份字面量。`html` 类若只在客户端挂载后添加，默认窄屏或本地选了窄屏的访客会看到一次「先宽后窄」的首屏切换；用 `widthInitHeadEntry()` 生成 head 条目即可在首次绘制前应用，需要自组装标签时改用 `widthInitScript()`：

```ts
import { DEFAULT_WIDTH, widthInitHeadEntry } from "./theme/width-init"

export default defineConfig({
  themeConfig: { fxri: { defaultWidth: DEFAULT_WIDTH } },
  head: [widthInitHeadEntry()],
})
```

脚本读取 `localStorage` 的 `fxri-site-width`，无本地选择时回落到 `DEFAULT_WIDTH`；`WidthToggle.vue` 与它共用同一存储键。`docs theme check` 会核对站点配置是否注册 `fxriMarkdownTables`、是否接入宽度脚本，缺失只告警；`docs theme write` 结束时也会打印接线提醒。写入时同步确保站点运行态（`.vitepress/cache`、`dist`、`.temp`）在项目 `.gitignore` 中被忽略；文档目录不在项目根内时跳过并提示。

### 可选：首页右侧展示

首页 `heroCard.component` 指定站点注册的卡片组件后，hero 右侧渲染该组件；不配置该字段时插槽不存在，保持单栏，不会空出半栏。单栏时大标题与副标题默认取消固定宽度上限（不再受 576 / 720px 约束），按容器整宽显示，较长标题不再提前折行。

双栏识别 `Layout.vue` 提供的统一容器 `.fx-hero-card-slot`，站点组件经 `heroCard.component` 指定后挂入该容器。grid 左侧自适应填满剩余空间，右侧取 `--fx-hero-card-width`（缺省 34%，最小 320px），列间距 48；站点可在 `custom.css` 品牌段声明该令牌（如 `40%`）覆盖右侧宽度。左列内部不再单独限宽：名称、标题、摘要、按钮行都随容器铺满，由左列容器统一约束。

< 960px 改单列，卡片铺满显示在按钮下方；隐藏默认图片的装饰底（`image-bg`）。卡片外壳由公共段 `.fx-hero-card` 统一定义：宽 100%、`padding: 16px`、1px 边框、16px 圆角、`--fx-bg` 背景、统一阴影、`--fx-text-1` 文字色、13px 字号与 `1.5` 行高。站点组件根类统一写 `fx-hero-card`，只写自己的内容样式。

站点卡片组件放在 `docs/components/`，在 `docs/.vitepress/site-theme/` 放扩展模块（默认导出 `(app) => void`，主题入口构建期自动加载）注册全局组件，再在首页 frontmatter 的 `heroCard.component` 指定注册名；卡片内容由组件自行读取 `frontmatter.heroCard` 的字段（如 `title` / `steps` / `note`）：

```ts
// docs/.vitepress/site-theme/hero-card.ts
import HeroCard from "../../components/HeroCard.vue"

export default (app: { component: (name: string, comp: unknown) => void }) => {
  app.component("FxHeroCard", HeroCard)
}
```

```yaml
heroCard:
  component: FxHeroCard
  title: <卡片标题>
  steps:
    - role: <角色>
      text: <步骤说明>
  note: <摘要>
```

组件样式用 `--fx-*` 令牌并写在组件内。双栏由 `.fx-hero-card-slot` 统一容器识别，不依赖卡片内容类；站点可在 `custom.css` 品牌段声明 `--fx-hero-card-width` 调整右侧宽度。`site-theme` 目录不在主题目录内，不参与 `docs theme check` 的模板比对。主题不提供默认流程卡，未指定 `heroCard.component` 时保持单栏。

### 响应式与表格

公共段按 390 / 480 / 640 / 768 / 960 / 1280 / 1600 断点适配：标题与代码块流体字号、卡片 1 / 2 / 4 列、代码块块内横滑、图示可横滑。

表格在桌面渲染为带外框的数据表：表头 12px / 600、行分隔、整行悬浮、首列强调；窄内容区允许在壳内横滑。 ≤ 768px 改为记录列表：2 列为定义行（左标签右值），3–6 列为记录卡（首列标题，其余字段标签与值同行，768px 字段两列）； ≤ 480px 记录卡字段改为上下排列，长标签不再与值争用同一行。超过 6 列才保留横滑兜底并显示顶部提示。5–6 列宽表在桌面壳内横滑（最小宽 760px），保持列宽可读，不固定首列；仅当桌面且实际溢出时外壳可聚焦，移动端记录卡与无溢出的宽屏不产生假焦点。无表头、嵌套表格不改写，记录卡通过 `role` 补回表格语义。

列数判定、外壳与字段标签由 `theme/markdown-tables.ts` 在构建期写入，首帧即为移动端最终形态；在站点配置注册插件后生效（`docs theme write` 只写主题文件，不改站点配置）：

```ts
import { fxriMarkdownTables } from "./theme/markdown-tables"

export default defineConfig({
  markdown: { config: (md) => md.use(fxriMarkdownTables) },
})
```

未注册时由 `ResponsiveTables.vue` 在客户端兜底改写，功能一致但会出现一次「桌面表格 → 移动端记录列表」的切换；运行期兜底仍保留，用于覆盖组件内动态渲染的表格。

### 间距与表面

公共段提供 `--fx-space-1` 至 `--fx-space-7`（4 / 8 / 12 / 16 / 24 / 32 / 48），内外边距优先从刻度取值；图标、最小高与行高等结构性尺寸不在此限。标题、段落、列表、引用属文字流，只设块间外边距；代码块、表格、折叠块、提示块、卡片与图片属背景表面，统一外边距、内边距与圆角，内部首尾 margin 清零。移动端表面元素一律内缩、左右与正文对齐，折叠块 summary 最小高 44px。窄屏顶栏「更多」菜单去掉负外边距，768px 不再出现横向滚动。

模板共九个文件（含图示基座），`check` 逐个校验、`write` 一并写入：

| 文件 | 作用 | 站点可定制 |
| --- | --- | --- |
| `index.ts` | 扩展默认主题、挂载 Layout 并自动加载站点 `site-theme` 扩展 | 可，覆盖前自动备份 |
| `Layout.vue` | 顶栏开关、首页 `heroCard.component` 插槽（统一容器承载站点卡片）与表格增强 | 可，覆盖前自动备份 |
| `components/WidthToggle.vue` | 宽窄开关与偏好存储 | 否，按模板覆盖 |
| `components/ResponsiveTables.vue` | 动态表格的运行时兜底与宽表可聚焦 | 否，按模板覆盖 |
| `components/diagrams/DiagramFrame.vue` | 图示层框（层号 + 层名 + 说明 + 插槽） | 否，按模板覆盖 |
| `components/diagrams/DiagramNode.vue` | 图示节点卡（可选序号 + 标题 + 说明） | 否，按模板覆盖 |
| `markdown-tables.ts` | 构建期表格增强插件（列数判定、外壳、字段标签） | 否，按模板覆盖 |
| `width-init.ts` | 宽度偏好首帧初始化（`DEFAULT_WIDTH`、head 内联脚本与 head 条目生成） | 否，按模板覆盖 |
| `custom.css` | 品牌段 + 公共视觉规则 | 品牌段保留，公共段逐字一致 |

`ConceptMap` / `ModelMap` / `TaskJourney`、`RuleComposer` 等本站内容组件不在通用主题内，放在站点 `docs/components/` 下。

⚠️ 定制边界：颜色与间距走公共 `.fx-hero-card` 外壳与品牌段，品牌段只允许 `:root` / `.dark` 的 `--fx-*` 令牌；需要覆盖首页右侧宽度时在品牌段声明 `--fx-hero-card-width`（缺省 `34%`）；站点私有样式写独立 CSS 文件并在站点入口引入。

宽度默认值走 `width-init.ts` 的 `DEFAULT_WIDTH`，即 `themeConfig.fxri.defaultWidth` 引用它；右侧内容走首页 `heroCard.component` 指定的站点组件或 `hero.image`。模板目录整体由 `check` 逐字比对，结构性改版请 fork 主题并自行承担漂移检查，不要直接改被分发的组件。

⚠️ 从 2.9 升 2.10：主题不再提供默认流程卡并整体改名为 `heroCard`。先删除旧的 `theme/components/HeroAside.vue`，将首页 frontmatter 的 `heroAside` 改为 `heroCard` 并指定 `component`，把品牌段的 `--fx-hero-aside-width` 改为 `--fx-hero-card-width`，再跑一次 `toolkit docs theme write` 刷新 `Layout.vue` 与 `custom.css`。

⚠️ 从 2.8 升 2.9：跑一次 `toolkit docs theme write`，站点获得 `heroAside.component` 与 `docs/.vitepress/site-theme/` 扩展点；不改站点配置。

⚠️ 从 2.7 升 2.8：跑一次 `toolkit docs theme write`，站点获得 hero 标题与副标题整宽显示（取消宽度上限），公共段分发说明同步为当前口径；不改站点配置。

⚠️ 从 2.6 升 2.7：跑一次 `toolkit docs theme write`，站点获得 480px 断点与 HeroAside 窄屏规则；不改站点配置。

⚠️ 从 2.5 及更早版本升级：跑一次 `toolkit docs theme write`；模板 2.6 起源码不再直接导入 `vue`，下游无需改 `package.json` 或安装 `vue` / `vue-tsc`。

从 2.4 及更早版本升级还会补齐 2.5 新增的 `Layout.vue`、`components/WidthToggle.vue`、`components/ResponsiveTables.vue`、`markdown-tables.ts` 与 `width-init.ts`，否则 `docs theme check` 会报缺少文件；`components/HeroAside.vue` 已在 2.10 移除，升级时按上文删除。

再按上文在站点配置注册 `fxriMarkdownTables` 与 `widthInitHeadEntry`，否则首帧仍会切换一次；品牌段覆写过 `--fxri-home` / `--fxri-home-content` 的可删，宽度统一由 `--fxri-frame` 决定。下游站点仍可在品牌段覆写 `--fxri-shell` / `--fxri-frame` 调整宽度。

⚠️ 公共段承载中性画布与文字令牌、`--fx-*` → `--vp-*` 映射（含行内代码与主按钮）、首页首屏氛围、hero 标题整宽、右侧卡片公共外壳 `.fx-hero-card`、卡片描边与悬浮、卡片内图标与标题同行、表头底色、代码块圆角、侧边栏强调、键盘焦点与动效偏好；需要站点差异时只改品牌段里的 `--fx-accent` / `--fx-accent-strong` / `--fx-accent-soft` / `--fx-shadow` / `--fx-hero-angle`，需要覆盖首页右侧宽度时声明 `--fx-hero-card-width`，不要把站点样式写进公共段。

自定义令牌统一用 `--fx-` 前缀，`--vp-` 保留为 VitePress 契约层，不在品牌段直接改写。

⚠️ 主题文件是跨仓库复制分发，`docs theme check` 是唯一能发现漂移的入口；建议接入各仓库的聚合验收命令，未安装全局 toolkit 时自行跳过。

## 站点部署

文档站（VitePress）固定部署在 GitHub Pages，push main 自动构建发布：

| 平台 | 站点 | 方式 |
| --- | --- | --- |
| GitHub Pages | https://fxri-net.github.io/toolkit/ | `deploy-docs.yml` workflow，push main 自动构建部署（默认 `/toolkit/`，可用 `VITEPRESS_BASE` 覆盖） |

构建统一为 `pnpm docs:build`，站点根路径由 `VITEPRESS_BASE` 适配；默认「在 GitHub 上编辑此页」与 sitemap / og 回链 GitHub 主仓库，值经 `SITE_URL` / `REPO_URL` 环境变量注入，不写进仓库源码。

## 相关页面

- 参考：[完整攻略 · 文档站部署](../guide/release#文档站部署) · [API 参考](../api)
