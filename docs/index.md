---
layout: home
# 首页无正文 h1，显式给 title 避免浏览器标签出现「方弦工具集 - 方弦工具集」重复
title: 把 AI 协作沉淀为工程资产

hero:
  name: 方弦工具集
  text: 把 AI 协作沉淀为工程资产
  tagline: 专为多人 + AI 跨项目协作打造。方案与交付离开对话、进入仓库：可校验、可分发、可迁移。
  actions:
    - theme: brand
      text: 30 秒上手
      link: ./getting-started
    - theme: alt
      text: 一图看懂
      link: ./overview
    - theme: alt
      text: 完整攻略
      link: ./guide

features:
  - icon: ✅
    title: 协作 · 方案落盘即约束
    details: 方案确认完就丢、AI 会话一关什么都不剩？任务文件落在仓库 .tasks/，格式自动校验、完成后自动归档，决策不再随会话消失。
    link: ./guide
    linkText: 查看工作流
  - icon: 📐
    title: 协作 · 规范载体可校验
    details: 任务里提炼的规范收进 .tasks/conventions/：v3 三分区、稳定 ID 索引、结构升级与表格 / 索引单元格归一，规范可检索也可体检。
    link: ./cli/convention
    linkText: 查看规范载体
  - icon: 🔒
    title: 协作 · 多人协作不互踩
    details: 任务唯一键 + 先查后写约定 + 归档排他锁，多人（含多个 AI）同时维护任务不会互相覆盖。
    link: ./cli/task
    linkText: 查看任务规范
  - icon: 📊
    title: 协作 · 全目录总览与统计
    details: 一条命令扫 .tasks/ 全目录，按状态/负责人/范围/日期过滤，可导出 CSV / XLSX / JSON。
    link: ./cli/task
    linkText: 查看任务管理
  - icon: 📁
    title: 协作 · 多目录与工作区
    details: 在子目录执行、前后端各自 git、多层目录混排：按改动自动选仓，任意层级都能找到项目，产物不乱跑。
    link: ./multi-project
    linkText: 查看多目录
  - icon: 📋
    title: 协作 · 一眼自查
    details: 一条命令汇总任务区、技能现场、配置层、文档站与升级项；带检查开关时可直接当门禁使用。
    link: ./cli/status
    linkText: 查看状态
  - icon: 🧩
    title: 分发 · AI 技能包
    details: 不装本工具，也能让 AI 按同一套规范干活——零依赖 Agent Skills，各 agent 全局技能目录通用。装了 CLI 后一条命令分发到各 agent，与 CLI 同一发布批次。
    link: ./cli/skill
    linkText: 查看技能分发
  - icon: 💡
    title: 分发 · 概念目录可采纳
    details: 可迁移的工程概念与采纳步骤，概念本体不绑定具体工具；已装工具时另可查看本仓参考实现。
    link: ./concepts
    linkText: 查看概念清单
  - icon: 🧭
    title: 分发 · 全局规则可组合
    details: 按模块组合、排序与复制 AI 全局规则（角色、输出、工作流、提交、使用统计等），预设与缓存随包分发，升级后重新组合即同步。
    link: ./cli/rule
    linkText: 查看规则组合
  - icon: 🎯
    title: 分发 · 作用域按目录生效
    details: 默认全域生效；只想在公司项目生效、个人项目不被插入时，按目录、标记、git 远端或技能矩阵设定生效范围。
    link: ./cli/scope
    linkText: 查看作用域
  - icon: 📈
    title: 分发 · 技能使用有据可查
    details: 统计技能在哪些会话、被哪句话触发、用了多少次；默认关闭、不联网、数据只留本机。
    link: ./cli/usage
    linkText: 查看使用统计
  - icon: 🌍
    title: 治理 · 多语言 CHANGELOG
    details: 封装 changesets，条目按变更类型（新增/修复/优化…）语义分组，分组标题不再被英文格式头绑架，任意语言可配置扩展。
    link: ./cli/release
    linkText: 查看发版
  - icon: 🛡️
    title: 治理 · 隐私脱敏
    details: 任务正文与 CHANGELOG 落盘前自动掩码邮箱、手机号、密钥等敏感信息，多人协作不泄密。
    link: ./cli/privacy
    linkText: 查看隐私体检
  - icon: 🌐
    title: 治理 · 文档站工程化
    details: 主题、导航与构建产物按随包规则校验，多仓文档站样式与导航漂移一条命令发现。
    link: ./cli/docs-theme
    linkText: 查看文档站主题
  - icon: 🔄
    title: 治理 · 升级迁移可回滚
    details: 旧工程配置、技能旧名与本机契约数据一次迁到当前版本，预演、复检与备份恢复齐备。
    link: ./cli/upgrade
    linkText: 查看升级迁移
  - icon: 🧰
    title: 治理 · 配置体检
    details: 三层配置的生效值与来源一目了然，写入走唯一入口，改动前可预演并回滚。
    link: ./cli/config
    linkText: 查看配置体检
---

## 按场景进入

| 你是… | 从这里开始 |
| --- | --- |
| 个人 AI 重度用户 | [适用场景 · 个人](./scenarios#个人-ai-重度用户)：跨会话不丢上下文 |
| 团队 AI 协作开发 | [适用场景 · 团队](./scenarios#团队-ai-协作开发)：多人多 AI 不互相覆盖 |
| 前后端多仓 / 多层目录 | [多目录与工作区](./multi-project)：自动选仓与旧落点处置 |
| 公司 / 组织内部统一 | [适用场景 · 组织](./scenarios#公司-组织内部统一)：统一规范、按目录生效 |
| 想把工具推给团队 | [内部推广](./adoption)：一句话介绍、试点方案与决策者问答 |

## 30 秒上手

官方推荐路径：全局装 CLI → `toolkit setup` 一步完成技能、规则与生效范围。按你的包管理器选一条安装：

::: code-group

```sh [pnpm]
pnpm add -g @fxri/toolkit
```

```sh [npm]
npm add -g @fxri/toolkit
```

```sh [yarn]
yarn global add @fxri/toolkit
```

```sh [bun]
bun add -g @fxri/toolkit
```

:::

```sh
toolkit setup  # 装技能、配规则、设生效范围（交互向导，可在任意目录执行）
```

内网方案与完整步骤见[快速开始](./getting-started#完整安装)。进入项目后技能会自行初始化任务区与规范载体，手工兜底用 `toolkit task init`。
官方只推荐全局安装：团队约定锁定全局版本，下个稳定版全员统一升级；工具面向任意本地项目目录，不绑定语言、框架与包管理器。

已装过旧版本：升级 CLI 后在项目内跑 `toolkit upgrade`，把旧工程与本机契约数据迁到当前版本（自带预览与确认）；`toolkit status` 可自查。

详细步骤见[快速开始](./getting-started)。

## 文档索引

| 文档 | 适合谁 |
| --- | --- |
| [快速开始](./getting-started) | 第一次接触，想 30 秒跑起来 |
| [推荐技能包](./packages) | 按场景选择技能源（含外部来源） |
| [一图看懂](./overview) | 一张图看懂五件套的组成、关系与配合 |
| [适用场景](./scenarios) | 按个人 / 团队 / 组织 / 沉淀者 / 维护者 / 存量迁移对号入座 |
| [内部推广](./adoption) | 组织内推广：一句话介绍、讲稿、试点方案与决策者问答 |
| [操作手册](./handbook) | 日常照着做：每个场景该说什么、做什么 |
| [多目录与工作区](./multi-project) | 子目录执行、多仓与多层目录：自动选仓与旧落点处置 |
| [完整攻略](./guide) | 日常使用：工作流、Git 纳管范围、项目级激活、多语言 CHANGELOG |
| [概念清单](./concepts) | 按场景浏览可迁移的工程概念与采纳档位 |
| [CLI 参考](./cli) | 查命令、参数、默认值、退出码 |
| [配置参考](./config) | 查 `.toolkitrc.json` 字段 |
| [API 参考](./api) | 作为库引入 Node 项目，写脚本或二次开发 |
| [全局规则](./rules/) | 规则组合器：模块自由勾选、排序与一键复制 |
| [AI 全局规则](./rules/ai) | 想让 AI 助手按本工具的最佳实践协作 |
| [提交信息规则](./rules/commit) | 想让 AI 按统一格式写 git 提交信息 |
| [技能使用情况规则](./rules/usage) | 启用本机使用统计后，约束 AI 不重复补记、不外传数据 |
| [技能使用情况概览](./usage/) | 启用后查技能调用次数、触发词与采集边界 |
| [v1 → v2 升级](./upgrade-v2) | 从 1.x 迁移：统一入口迁移与手工兜底 |
| [常见问题](./faq) | 遇到问题先来这里找 |
| [更新日志](./changelog) | 查各版本变更内容 |

## 环境要求

- Node.js >= 18.17.0（Node 18 已 EOL，仅保证可运行）

## 相关仓库文件

- [任务文件规范 SPEC.md](https://github.com/fxri-net/toolkit/blob/main/SPEC.md)：任务文件格式的单一事实源
- [AI 技能包 skills/](https://github.com/fxri-net/toolkit/tree/main/skills)：零依赖 Agent Skills，
   可用 `toolkit skill install` 分发到各 agent 全局技能目录

## 相关页面

- 参考：[推荐技能包](./packages) · [完整攻略](./guide) · [常见问题](./faq)
