---
title: 文档站校验（docs theme / docs nav / docs titles）
---

# 文档站校验（docs theme / docs nav / docs titles）

> 按同一份数据契约校验导航结构、构建产物与页面标题文案；规则随包分发，各站点不再各自维护校验脚本。

```bash
toolkit docs nav check                # 校验 docs/site-nav.json 的结构与导航规则
toolkit docs                          # 默认全量校验：主题 + 导航 + 产物
toolkit docs check                    # 与裸 docs 等价的显式写法
toolkit docs nav check --format json  # 机器可读输出（含规则版本）
toolkit docs nav check --dir <path>   # 指定文档目录（默认 docs，可用 docs.dir 配置）
toolkit docs nav init                 # 从站点配置抽取 nav / sidebar 生成 site-nav.json
toolkit docs nav init --force         # 已存在 site-nav.json 时覆盖
toolkit docs nav format               # 规范化 site-nav.json 排版：叶子对象一行、分组与数组多行
toolkit docs nav format --dry-run     # 只预览，不写入
toolkit docs nav format --yes         # 跳过确认
toolkit docs titles check             # 校验页面 title/H1、目录表文案与首页卡片链接
toolkit docs titles check --dir <path> # 指定文档目录（默认 docs，可用 docs.dir 配置）
```

裸 `toolkit docs` / `toolkit docs check` 执行主题 + 导航 + 产物 + 标题与索引全量校验；只有检测到站点标记时才执行，普通 `docs/` 目录会被跳过。裸 `toolkit docs nav` / `toolkit docs titles` 打印各自子命令帮助（列出 `check`）。

## 数据单一真源

导航与侧栏写在 `docs/site-nav.json`，站点配置只做引用展开：

```ts
import siteNav from '../site-nav.json'

export default defineConfig({
  themeConfig: { nav: siteNav.nav, sidebar: siteNav.sidebar },
})
```

结构定义随包分发（`schemas/site-nav.schema.json`），编辑器可据此补全；`docs nav check` 先按同一份 schema 校验结构，字段拼错（如把 `link` 写成 `linkk`）或类型不符会直接报出字段路径，再进入导航规则。

结构定义已覆盖 VitePress 官方 `NavItem` / `SidebarItem` 的常用字段：`activeMatch`、`rel`、`target`、`noIcon`、`base`、`docFooterText`。用到清单外字段时须先扩充 schema；检查器遇到未支持的关键字会直接报错，不会静默放过。

⚠️ 文件缺失时命令报错并提示迁移，不会回退去解析 `config.mts`：源码解析对写法敏感，跨 VitePress 版本不稳定。

## 排版

默认紧凑排版：叶子对象写一行（`{ "text": "快速开始", "link": "/getting-started" },`），含 `items` 的分组、数组与对象形态侧栏多行，2 空格缩进，文件末尾换行。`toolkit docs nav init` 直接输出该格式；已有文件用 `toolkit docs nav format` 规范化，已是目标格式时不重写。

项目自有格式化配置优先：`.toolkitrc` 的 `docs.nav.itemFormat` 可设 `compact`（强制紧凑）或 `project`（跟随项目风格）。未显式配置时，从运行目录向上探测 Prettier 配置（`.prettierrc*`、`prettier.config.*`、`package.json` 的 `prettier` 字段）；命中即按 `project` 处理，排版规则与 `nav format` 都跳过。

## 规则清单

| 规则 id | 级别 | 判定 |
| --- | --- | --- |
| `nav/file-missing` | error | 未找到 `docs/site-nav.json` |
| `nav/schema-invalid` | error | 结构不符 schema |
| `nav/item-format` | warn | `site-nav.json` 排版不是紧凑格式（叶子对象未写在一行）；项目自有格式化配置或 `docs.nav.itemFormat=project` 时跳过 |
| `nav/max-items` | error | 顶栏一级项超过 5 个 |
| `nav/first-item` | error | 首项不是「快速开始」 |
| `nav/last-item` | error | 末项不是「帮助」 |
| `nav/help-children` | error | 「帮助」不是下拉，或缺少「常见问题」「更新日志」 |
| `nav/group-name-length` | error | 顶栏一级项或侧栏分组名超过 4 个显示单位（CJK 按字、空格分词语言按词） |
| `nav/not-found-page` | error | 缺少 `docs/404.md`，或其 frontmatter 缺 `search: false` |
| `nav/config-not-wired` | error | 站点配置未引用 `site-nav.json`，数据不会生效 |
| `nav/page-size` | warn | 单页正文超过 12000 字符（`changelog.md` 除外）；只统计本仓自身页面，依赖与产物目录下的 md 不计入 |
| `nav/link-missing` | error | 站内链接找不到目标页（页面缺失或路径写错） |
| `nav/link-slash` | error | 目录页链接未以 `/` 结尾（VitePress 会补 `.html`） |
| `dist/sitemap-missing` | error | 产物缺少 `sitemap.xml` |
| `dist/sitemap-404` | error | `sitemap.xml` 含 404 页 |
| `dist/not-found-title` | error | `docs/404.md` 缺一级标题，无法断言搜索索引 |
| `dist/search-404` | error | 站内搜索索引分块含 404 页标题 |
| `dist/search-index-missing` | warn | 未启用本地搜索，跳过 404 索引断言 |
| `title/h1-mismatch` | error | frontmatter `title` 与首个一级标题不一致 |
| `title/h1-missing` | error | 声明了 `title` 但缺少一级标题；`layout: home` 豁免 |
| `title/index-label` | error | 目录表链接文案 ≠ 目标页标题 |
| `title/index-target` | error | 目录表链接指向的文件不存在 |
| `home/feature-link` | error | 首页 `features` 的卡片缺少 `link` 或 `linkText`，或 `link` 找不到目标页（目录页须以 `/` 结尾；锚点不校验） |
| `home/hero-link` | error | 首页 `hero.actions` 的按钮缺少 `link`，或 `link` 找不到目标页（目录页须以 `/` 结尾；外链跳过） |

每条问题的 `message` 自带修复动作：写明要改的文件 / 行与目标形态，可用 CLI 的直接附 `toolkit config set` 或重跑命令。

## 迁移

已有站点用一次性助手抽取数据，省去手工搬运：

```bash
toolkit docs nav init                  # 读 docs/.vitepress/config.mts，生成 docs/site-nav.json
toolkit docs nav init --config <path>  # 指定站点配置文件
```

助手只解析字面量（字符串、数字、布尔、数组、对象）；遇到变量引用、函数调用、展开语法会报错并停下，不落半截文件。检测到 `locales` 多语言配置时直接拒绝，避免把某个语言包误当成全站数据。生成后须人工核对，再把站点配置改为引用展开。

## 配置

默认值即规范口径；站点可在 `.toolkitrc.json` 的 `docs` 段显式偏离（三层合并规则见 [配置参考](../config)）。

```json
{
  "docs": {
    "dir": "docs",
    "nav": {
      "maxItems": 5,
      "maxGroupUnits": 4,
      "firstItem": "快速开始",
      "lastItem": "帮助",
      "helpChildren": ["常见问题", "更新日志"]
    },
    "pages": { "maxChars": 12000, "exclude": ["changelog.md"] },
    "dist": { "outDir": ".vitepress/dist", "sitemap": "error", "searchProvider": "local" },
    "titles": { "extraFiles": [], "exclude": [] },
    "rules": { "nav/page-size": "off" }
  }
}
```

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `docs.dir` | `docs` | 文档目录（相对项目根解析，与 `task.dir` 同基准），`--dir` 优先 |
| `docs.nav.maxItems` | `5` | 顶栏一级项上限 |
| `docs.nav.maxGroupUnits` | `4` | 分组名显示单位上限（CJK 按字、空格分词语言按词）；旧键 `maxGroupHan` 继续读取，两者同时存在时以本键为准 |
| `docs.nav.firstItem` / `lastItem` | 快速开始 / 帮助 | 顶栏首末项文案 |
| `docs.nav.helpChildren` | 常见问题、更新日志 | 末项下拉的必备项 |
| `docs.nav.itemFormat` | `compact` | 导航排版：`compact` 强制紧凑 / `project` 跟随项目格式化配置 |
| `docs.nav.locales` | `{}` | 各语言包的首末项与帮助必备项，未声明则跳过语言相关规则 |
| `docs.pages.maxChars` | `12000` | 单页正文字符告警阈值；旧键 `maxPageLines` 已移除，配置后读取即报迁移错误 |
| `docs.pages.exclude` | `["changelog.md", "changelog/"]` | 不参与体量告警的文件或目录前缀（如 `changelog/` 整目录豁免） |
| `docs.dist.outDir` | `.vitepress/dist` | 产物目录，相对文档目录 |
| `docs.dist.sitemap` | `error` | sitemap 缺失时按 `error` / `warn` / `off` 处置 |
| `docs.dist.searchProvider` | `local` | 设 `none` 时跳过搜索索引断言 |
| `docs.titles.extraFiles` | `[]` | 额外扫描的文件（相对仓库根，如 `README.md`） |
| `docs.titles.exclude` | `[]` | 豁免的文件或 `文件#小节`，跳过其中的目录表 |
| `docs.rules` | `{}` | 按规则 id 覆盖级别，`off` 关闭该规则 |

⚠️ 类型非法或枚举取值不认识的键按未写处理并回落默认，不产出半截配置；存在规则覆盖时命令会打印覆盖清单。

⚠️ `docs.dir` 与 `--dir` 的相对路径一律按项目根解析，子目录执行仍找项目根下的文档目录；`~` 写法直接报错，改用项目根相对路径或绝对路径。

⚠️ **改名的键不做兼容读取**：`docs.nav.dir` / `docs.nav.maxPageChars` / `docs.nav.pageSizeExclude` / `docs.dist.dir` 写在配置里时直接报迁移错误，跑一次 `toolkit upgrade` 即改写为上表键名。

⚠️ `docs theme` 没有规则 id，不参与 `docs.rules` 覆盖；主题模板一致性由 `docs theme check` 判定，站点接线（表格插件与宽度脚本）缺失只给 `theme-wiring` 告警、不影响退出码。

## 数据结构

- 侧栏两种形态：分组数组，或「路径前缀 → 分组数组」的对象（多路径侧栏）；两种形态的分组名都参与命名校验。
- 站点两种形态：单语言 `{ nav, sidebar }`，或多语言 `{ locales: { root: {...}, en: {...} } }`。
- 多语言站须在 `docs.nav.locales` 为每个语言包声明首末项与帮助必备项；未声明的语言包只跑语言无关规则，并给一条 `nav/locale-unconfigured` 告警。

## 退出码与输出

- 存在 error 级问题退出 1，仅 warn 退出 0。
- 未检测到 `docs/` 目录，或未发现站点标记（`docs/.vitepress`、`docs/site-nav.json`、`docs/package.json` 的 `vitepress` 依赖）时，裸 `toolkit docs` 与 `toolkit status` 跳过文档站检查并退出 0；只有确认是站点后，缺主题或 `site-nav.json` 才按校验结论退出 1。
- 全量校验在产物目录缺失时跳过产物一项并退出 0，是否漏跑构建由调用方判断。
- `docs titles check` 在文档目录缺失时跳过并退出 0；文档目录存在时按校验结论退出。
- `--format json` 走统一信封（字段见 [输出约定](../cli#输出约定)）。
- `nav check` / `dist check` / `titles check` 的 `data` 含 `ruleVersion` / `problems`。
- `dist check` 的 `data` 另含 `skipped`，`titles check` 另含 `pageCount` / `tableCount`。
- 全量 `docs check` 的 `data` 按 `theme` / `nav` / `dist` / `titles` 分块。
- `problems` 每项含 `id` / `level` / `file` / `message` 四个字段；同一批问题映射到顶层 `issues[]`（`scope` 取规则 `id`），原始项保留在 `data` 内便于对照。
- `code` 反映本次校验结论：存在 error 级问题时为 `422`，否则为 `200`；`dist check` 因产物缺失而跳过时仍为 `200`。
- `ruleVersion` 独立于包版本，规则或结构变化时才递增，便于下游门禁比对；每次变更单步递增，同一提交最多一次，跳级由版本增量检查拦截。

### 规则版本

| 命令 | ruleVersion | 变更 | 首次发布 |
| --- | --- | --- | --- |
| `docs nav check` | 1.0.0 | 初版规则 | 1.16.11 |
| `docs nav check` | 1.1.0 | 支持顶栏二级分组；阈值改为可配置 | 1.16.12 |
| `docs nav check` | 1.2.0 | 字段对齐 VitePress；schema 关键字守卫 | 1.16.12 |
| `docs nav check` | 1.3.0 | 多路径侧栏与 `locales` 多语言 | 1.16.12 |
| `docs nav check` | 1.4.0 | 接线断言 `nav/config-not-wired` | 1.16.12 |
| `docs nav check` | 1.4.1 | 侧栏分组允许 `collapsed`（VitePress 官方字段） | 1.16.13 |
| `docs nav check` | 1.5.0 | 分组名长度改按显示单位计（CJK 按字、空格分词语言按词），配置键改为 `maxGroupUnits` | 1.17.7 |
| `docs nav check` | 1.5.1 | 校验站内链接存在性与目录页尾斜杠 | 2.0.13 |
| `docs nav check` | 1.6.0 | 新增导航排版规则 `nav/item-format`（叶子对象一行，项目自有格式化配置时跳过） | 2.0.15 |
| `docs nav check` | 1.6.1 | 单页体量阈值与豁免改由 `docs.pages.*` 承载，豁免提示键名同步 | 2.0.22 |
| `docs nav check` | 1.6.2 | 源码能力域目录与包路径辅助标识改名同步（行为不变） | 2.0.27 |
| `docs check` | 1.0.0 | 初版规则 | 1.16.11 |
| `docs check` | 1.1.0 | sitemap 可降级；产物目录与搜索实现可配 | 1.16.12 |
| `docs check` | 1.1.1 | 产物目录配置键改名 `docs.dist.outDir` | 2.0.22 |
| `docs titles check` | 1.0.0 | 初版规则：页面 title/H1 与目录表文案 | 2.0.10 |
| `docs titles check` | 1.0.1 | 首页特性卡片须带 `link` / `linkText`，且 `link` 指向存在的页面 | 2.0.13 |
| `docs titles check` | 1.0.2 | 目录页链接须以 `/` 结尾；新增首页 hero 按钮链接校验 `home/hero-link` | 2.0.13 |

## 相关页面

- 参考：[文档站主题](./docs-theme) · [退出码](./exit-codes) · [完整攻略 · 文档站部署](../guide/release#文档站部署)
