---
layout: home
# 首页无正文 h1，显式给 title 避免浏览器标签出现「方弦工具集 - 方弦工具集」重复
title: 把 AI 协作沉淀为工程资产

heroAside:
  title: 一条任务的一生
  steps:
    - role: 你
      text: 说出需求
    - role: AI
      text: 出方案并落成任务档
    - role: 你 + AI
      text: 你确认后 AI 执行
    - role: 工具
      text: 校验 → 归档 → 沉淀
  note: 方案 → 任务档 → 门禁 → 归档

hero:
  name: 方弦工具集
  text: 把 AI 协作沉淀为工程资产
  tagline: 专为多人 + AI 跨项目协作打造。AI 把方案与交付从对话带进仓库：可校验、可分发、可迁移。
  actions:
    - theme: brand
      text: 30 秒上手
      link: ./getting-started
    - theme: alt
      text: 一图看懂
      link: ./overview
    - theme: alt
      text: 完整攻略
      link: ./guide/

features:
  - icon: ✅
    title: 协作 · 方案落盘即约束
    details: AI 把确认过的方案落成任务档，含背景、步骤、影响范围与验证；校验、归档与沉淀按流程完成。
    link: ./guide/
    linkText: 查看工作流
  - icon: 📐
    title: 协作 · 规范载体可校验
    details: AI 从任务里提炼规范，收进可检索的载体；载体可升级、可体检，规则不靠人记。
    link: ./cli/convention
    linkText: 查看规范载体
  - icon: 🔒
    title: 协作 · 多人协作不互踩
    details: 任务用唯一键与归档锁隔离，并行任务各自成档、互不覆盖。
    link: ./cli/task
    linkText: 查看任务规范
  - icon: 📊
    title: 协作 · 全任务区总览与统计
    details: 一条命令扫全任务区，按状态、负责人与日期过滤；结果可导出，进度不用逐个翻文件。
    link: ./cli/task
    linkText: 查看任务管理
  - icon: 📁
    title: 协作 · 多目录与工作区
    details: 在子目录执行或混排多个仓库时，按唯一信号自动选仓，产物统一落在项目根；容器会话用根路由壳汇总项目入口，规范与写入仍按项目生效。
    link: ./multi-project
    linkText: 查看工作区
  - icon: 📋
    title: 协作 · 一眼自查
    details: 一条命令汇总任务、技能、配置与文档站状态；可接进 CI 当门禁，异常先于发布暴露。
    link: ./cli/status
    linkText: 查看状态
  - icon: 🧩
    title: 分发 · AI 技能包
    details: 零依赖 Agent Skills，一份内容分发到各 agent；升级只需替换技能源。
    link: ./cli/skill
    linkText: 查看技能分发
  - icon: 💡
    title: 分发 · 概念目录可采纳
    details: 按场景浏览可迁移的工程概念与采纳步骤；概念本体不绑定工具，换工具也能复用。
    link: ./concepts
    linkText: 查看概念清单
  - icon: 🧭
    title: 分发 · 全局规则可组合
    details: 按模块组合、排序并复制 AI 全局规则；升级后重新组合即可同步，快照不漂移。
    link: ./cli/rule
    linkText: 查看规则组合
  - icon: 🎯
    title: 分发 · 作用域按目录生效
    details: 按目录、项目标记或 git 远端限定技能生效范围，默认全域，跨项目不乱套。
    link: ./cli/scope
    linkText: 查看作用域
  - icon: 📈
    title: 分发 · 技能使用有据可查
    details: 统计技能被哪些会话、哪句话触发；数据只留本机，默认关闭，开启后可导出。
    link: ./cli/usage
    linkText: 查看使用统计
  - icon: 🌍
    title: 治理 · 多语言日志
    details: 变更集按类型分组生成多语言更新日志，分组标题可本地化，发版记录自动成稿。
    link: ./cli/release
    linkText: 查看发版
  - icon: 🛡️
    title: 治理 · 隐私脱敏
    details: 任务归档与更新日志落盘前按规则掩码邮箱、手机号与密钥，减少敏感信息入库。
    link: ./cli/privacy
    linkText: 查看隐私体检
  - icon: 🌐
    title: 治理 · 文档站工程化
    details: 主题、导航与构建产物按随包规则校验；跨仓样式漂移与死链会被检查出来。
    link: ./cli/docs-theme
    linkText: 查看文档站主题
  - icon: 🔄
    title: 治理 · 升级迁移可回滚
    details: 旧配置、技能旧名与契约数据一次迁移；先预演再落盘，失败可按备份回滚。
    link: ./cli/upgrade
    linkText: 查看升级迁移
  - icon: 🧰
    title: 治理 · 配置体检
    details: 三层配置的来源与生效情况一目了然；查具体值用 config get --explain，改动前可预演。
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

已装过旧版本：升级 CLI 后让 AI 在项目里跑 `toolkit upgrade`，把旧工程与本机契约数据迁到当前版本（自带预览与确认）；随时可让 AI 跑 `toolkit status` 自查。

详细步骤见[快速开始](./getting-started)。

## 文档索引

| 文档 | 适合谁 |
| --- | --- |
| [快速开始](./getting-started) | 第一次接触，想 30 秒跑起来 |
| [推荐技能包](./packages) | 按场景选择技能源（含外部来源） |
| [一图看懂](./overview) | 一张图看懂五类资产的组成、关系与配合 |
| [适用场景](./scenarios) | 按个人 / 团队 / 组织 / 沉淀者 / 维护者 / 存量迁移对号入座 |
| [内部推广](./adoption) | 组织内推广：一句话介绍、讲稿、试点方案与决策者问答 |
| [操作手册](./handbook) | 日常照着做：每个场景该说什么、做什么 |
| [多目录与工作区](./multi-project) | 子目录执行、多仓与多层目录：自动选仓与旧落点处置 |
| [完整攻略](./guide/) | 日常使用：工作流、Git 纳管范围、项目级激活、多语言 CHANGELOG |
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
| [常见问题](./faq/) | 遇到问题先来这里找 |
| [更新日志](./changelog) | 查各版本变更内容 |

## 环境要求

- Node.js >= 18.17.0（Node 18 已 EOL，仅保证可运行）

## 相关仓库文件

- [任务文件规范 SPEC.md](https://github.com/fxri-net/toolkit/blob/main/SPEC.md)：任务文件格式的单一事实源
- [AI 技能包 skills/](https://github.com/fxri-net/toolkit/tree/main/skills)：零依赖 Agent Skills，
   可用 `toolkit skill install` 分发到各 agent 全局技能目录

## 相关页面

- 参考：[推荐技能包](./packages) · [完整攻略](./guide/) · [常见问题](./faq/)
