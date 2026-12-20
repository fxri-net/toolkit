---
layout: home
# 首页无正文 H1，显式给 title 避免浏览器标签出现重复站点名
# 本文件只提供结构与占位符：所有文案替换为项目自己的内容，不沿用其他项目的业务
title: <一句话价值主张>

# 可选：通用侧栏卡片；不需要可整段删除。component 填站点在 docs/.vitepress/site-theme/ 注册的组件名，卡片内容由站点组件读取
heroCard:
  component: FxHeroCard
  title: <卡片标题>
  steps:
    - role: <角色>
      text: <步骤说明>
    - role: <角色>
      text: <步骤说明>
  note: <摘要>

hero:
  name: <站点名称>
  text: <一句话价值主张>
  tagline: <两句话说明解决什么问题、给谁用>
  actions:
    - theme: brand
      text: 开始使用
      link: ./getting-started
    - theme: alt
      text: 项目主页
      link: https://<项目主页>

features:
  - icon: 🚀
    title: <能力标题>
    details: <能力说明，两行以内>
    link: ./getting-started
    linkText: 查看开始使用
---

## 开始使用

```bash
<安装命令>
```

详细步骤见 [开始使用](./getting-started)。

## 文档索引

| 文档 | 适合谁 |
| --- | --- |
| [开始使用](./getting-started) | 第一次接触 |
| [常见问题](./faq/) | 遇到问题先来这里找 |
