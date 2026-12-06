---
title: 语言与镜像（changelog / changelogDoc）
---

# 语言与镜像（changelog / changelogDoc）

> 多语言 CHANGELOG 的语言表，以及文档站更新页镜像的路径与页头。

## 语言表（changelog）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `languages` | object | 无 | 追加或覆盖语言；内置 `zh`/`en`，配置同名 key 覆盖内置，新 key 追加（同名 key 为**整体覆盖**，非字段级深合并：配了某语言，其未写的段也不会落到内置） |
| `notesFile` | string | `.toolkit/cache/release/release-notes.md` | 发布说明载体路径；默认项目缓存，`toolkit clean cache` 会删除 |

每个语言为四段结构：

```json
{
  "changelog": {
    "languages": {
      "en": {
        "groups": [
          { "slot": "breaking", "title": "### 🚨 Breaking Changes" },
          { "slot": "added", "title": "### ✨ New Features" },
          { "slot": "fixed", "title": "### 🐛 Bug Fixes" },
          { "slot": "other", "title": "### 📦 Other" }
        ],
        "replacements": { "### Major Changes": "### 🚨 Breaking Changes" },
        "deps": "- Updated dependencies",
        "released": "released"
      }
    }
  }
}
```

| 字段 | 说明 |
| --- | --- |
| `groups` | 语义分组表（可选、有序，组序即输出顺序），每项 `{ slot, title, prefixes? }`；缺省时不改分组结构，只剥离可识别前缀并应用 `replacements` |
| `replacements` | 兜底替换映射（源标题 → 目标标题） |
| `deps` | 依赖更新条目文案 |
| `released` | 发布日期后缀（同时用于识别既有日期行） |

`groups` 各字段：`slot` 取全局语义槽位（`breaking`/`added`/`changed`/`improved`/`fixed`/`docs`/`removed`/`deps`/`other`）；`title` 为本语言组标题；`prefixes` 为本语言自有类型前缀（可选，识别时与全局前缀表取并集）。

## 文档站更新页镜像（changelogDoc）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `source` | string | `CHANGELOG.md` | 根 CHANGELOG 路径；`--lang` 非默认语言时追加语言后缀 |
| `target` | string | `docs/changelog.md` | 镜像页路径 |
| `title` | string | `更新日志` | 镜像页 H1 |
| `outline` | string | `[2, 2]` | VitePress frontmatter outline |
| `frontmatter` | boolean | `true` | 是否写 frontmatter；`--no-frontmatter` 可本次关闭 |
| `note` | string | 内置来源说明 | 页头来源说明文案 |
| `split` | string | `major` | 是否按主版本分页：`major` 主页只保留最新主版本、其余主版本归档为 `<目标目录>/<major>.x.md`；`none` 退回整篇镜像；非法值告警后按 `major` 处理 |

`split` 为 `major` 时，归档目录取镜像目标去扩展名的同名目录：`docs/changelog.md → docs/changelog/`、`docs/changelog.en.md → docs/changelog.en/`，中英归档互不覆盖。只有单一主版本时不生成归档页、不加历史版本入口，输出与原整篇镜像逐字一致；多主版本时主页紧随页头追加一行「历史版本」入口。归档页带生成标记，同步只清理带标记且本次不再生成的页；无标记的多余页保留，并由 `--check` 报错提示人工处理。

`toolkit release mirror` 与 `release bump` 发版后的自动同步共用本段；CLI 显式参数优先。非法值告警后按默认处理。

## 相关页面

- 参考：[配置参考总览](../config) · [完整攻略 · 多语言 CHANGELOG](../guide/release#多语言-changelog) · [发版与更新日志](../cli/release)
