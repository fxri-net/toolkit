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
      text: 出方案并记成任务
    - role: 你 + AI
      text: 你确认后，AI 开始执行
    - role: 工具
      text: 验收 → 归档 → 沉淀
  note: 方案 → 任务档 → 执行 → 验收 → 归档 → 沉淀

hero:
  name: 方弦工具集
  text: 把 AI 协作沉淀为工程资产
  tagline: 专为多人 + AI 跨项目协作打造。AI 把方案和交付从对话带进仓库，做到可校验、可分发、可迁移。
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
  - icon: 🗂️
    title: 协作 · 方案落盘可追溯
    details: AI 把确认过的方案写成任务档，记录背景、步骤、影响范围和验证方式；之后的校验、归档和沉淀都有据可查。
    link: ./guide/tasks#方案落盘工作流
    linkText: 查看落盘流程
  - icon: 🔒
    title: 协作 · 多人协作不互踩
    details: 每个任务都有唯一标识，归档时加锁；多人、多个 AI 并行处理，也不会互相覆盖。
    link: ./guide/tasks#归档规则要点
    linkText: 查看归档规则
  - icon: 📊
    title: 协作 · 任务总览与统计
    details: 默认列出未完成任务，需要时也能连归档一起看；支持按状态、负责人和日期筛选，还能导出报表，不必逐个翻文件。
    link: ./handbook#总览与统计
    linkText: 查看任务用法
  - icon: 📐
    title: 协作 · 规范可以沉淀和体检
    details: AI 把任务里反复出现的做法提炼成规范，收进可检索的项目公约（`.toolkit/charter/`）；规范能分层路由、能体检、能迁移，不用再靠人记。
    link: ./guide/sessions#项目公约沉淀地
    linkText: 查看规范沉淀
  - icon: 📁
    title: 协作 · 多目录与工作区
    details: 在子目录或多仓目录里执行时，工具会自动找到对应项目，把生成的文件放回项目根，不会散落到当前目录。
    link: ./multi-project
    linkText: 查看工作区
  - icon: 📋
    title: 协作 · 一眼自查
    details: 一次自查汇总任务、项目公约、技能、配置和文档站的状态；带 `--check` 且存在错误级问题时退出 1，可接进 CI 当门禁。
    link: ./handbook#状态自查
    linkText: 查看自查方式
  - icon: 🧩
    title: 分发 · AI 技能包
    details: 零依赖的 Agent Skills，一份内容可以分发到各个 AI 工具；升级时替换技能源即可。
    link: ./guide/skills#ai-技能包-skills
    linkText: 查看技能分发
  - icon: 🧭
    title: 分发 · 全局规则可组合
    details: 按模块挑规则、排好顺序，一次同步到各个 AI 工具；升级后重新同步即可，不会留下过期规则。
    link: ./rules/
    linkText: 查看规则组合
  - icon: 🎯
    title: 分发 · 作用域按目录生效
    details: 默认在所有目录生效；可以按目录、项目标记或 git 远端收窄范围，跨项目不会互相串用。
    link: ./guide/skills#项目级激活模板
    linkText: 查看项目级激活
  - icon: 💡
    title: 分发 · 概念目录可采纳
    details: 按场景浏览可迁移的工程概念；点开即可看前置、步骤与变体，概念本身不绑定工具。
    link: ./concepts
    linkText: 查看概念清单
  - icon: 📈
    title: 分发 · 技能使用有据可查
    details: 默认关闭；开启后可以统计技能使用次数和会话，触发词需要单独开启采集；数据只留在本机，可随时导出。
    link: ./usage/
    linkText: 查看使用统计
  - icon: ⚙️
    title: 治理 · 配置体检
    details: 全局、项目、本地三层配置的来源和生效情况一目了然；查具体值时能看到各层来源，改动前可以先预览。
    link: ./config#配置体检
    linkText: 查看配置体检
  - icon: 🛡️
    title: 治理 · 隐私脱敏
    details: 本机路径按档位扫描；任务归档和更新日志写入前，会按配置掩码邮箱、手机号和密钥。
    link: ./guide/release#隐私脱敏
    linkText: 查看脱敏机制
  - icon: 🌍
    title: 治理 · 多语言日志
    details: 变更说明按类型分组，自动生成多语言更新日志；分组标题可以本地化，发版记录不用手写。
    link: ./guide/release#多语言-changelog
    linkText: 查看发版流程
  - icon: 🌐
    title: 治理 · 文档站工程化
    details: 主题、导航与构建产物随包检查，桌面和移动端都适配，死链提前发现。
    link: ./guide/release#文档站工程化
    linkText: 查看文档站工程化
  - icon: 🔄
    title: 治理 · 升级迁移可回滚
    details: 旧配置、技能旧名和状态数据可以一次迁移；先预览再写入，失败时按备份恢复。
    link: ./cli/upgrade
    linkText: 查看升级说明
---

## 按委托语找入口

不确定该找哪个能力时，直接对 AI 说这几句话即可，工具会自己落到对应能力：

| 你说什么 | AI 会做什么 | 细节 |
| --- | --- | --- |
| 「把刚才确认的方案落盘为任务」 | 建档并校验，之后按计划推进 | [操作手册](./handbook) |
| 「任务做完了，归档」 | 归档并做任务级规范沉淀 | [任务管理](./cli/task) |
| 「今天先到这 / 收个尾」 | 回放本会话，逐条归档并把规范沉淀进项目公约 | [会话沉淀](./guide/sessions) |
| 「恢复上下文 / 上次做到哪了」 | 读任务区与近窗归档，接上上次现场 | [会话沉淀](./guide/sessions) |
| 「现在有哪些没做完的任务」 | 跑总览并按负责人 / 状态筛选 | [任务管理](./cli/task) |
| 「把这条规范记进项目公约」 | 写索引行并归入分册，语义变更追加历史 | [项目公约](./cli/charter) |
| 「记一下这次改动 / 发个版」 | 写变更集、升版本号、生成多语言更新日志 | [发版与更新日志](./cli/release) |
| 「把这套技能装到本机」 | 装技能到 agent 全局目录并回报落点 | [技能分发](./cli/skill) |
| 「把全局规则同步到各个 AI 工具」 | 按模块组合并排序，写入 Trae、Claude Code 等工具的全局规则；也可只复制文本 | [全局规则](./cli/rule) |
| 「看下现在的状态」 | 汇总任务、项目公约、技能、配置与文档站现场 | [整体状态](./cli/status) |

## 按场景进入

| 你是… | 从这里开始 |
| --- | --- |
| 个人 AI 重度用户 | [适用场景 · 个人](./scenarios#个人-ai-重度用户)：跨会话不丢上下文 |
| 团队 AI 协作开发 | [适用场景 · 团队](./scenarios#团队-ai-协作开发)：多人多 AI 不互相覆盖 |
| 前后端多仓 / 多层目录 | [多目录与工作区](./multi-project)：自动选仓与旧落点处置 |
| 公司 / 组织内部统一 | [适用场景 · 组织](./scenarios#公司-组织内部统一)：统一规范、按目录生效 |
| 想把工具推给团队 | [内部推广](./adoption)：一句话介绍、试点方案与决策者问答 |
| 想知道为什么先落档后执行 | [为什么这样设计](./why-it-works)：方案细节、认可结论与踩坑经验如何留下来 |

## 30 秒上手

官方推荐先全局安装 CLI，再运行 `toolkit setup`，一次配好技能、规则和生效范围。按你的包管理器选一条安装命令：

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

内网方案与完整步骤见 [快速开始](./getting-started#完整安装)。进入项目后技能会自行初始化任务区，手工兜底用 `toolkit task init`；项目公约需要时显式运行 `toolkit charter init --dir <目录>`。官方只推荐全局安装：团队约定锁定全局版本，下个稳定版全员统一升级；工具面向任意本地项目目录，不绑定语言、框架与包管理器。

如果装过旧版本，先升级 CLI，再让 AI 在项目里运行 `toolkit upgrade`，把旧工程和本机数据迁到当前版本；升级前会先预览并等你确认。之后随时可以让 AI 运行 `toolkit status` 自查。

详细步骤见 [快速开始](./getting-started)。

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
- [AI 技能包 skills/](https://github.com/fxri-net/toolkit/tree/main/skills)：零依赖 Agent Skills，可用 `toolkit skill install` 分发到各 agent 全局技能目录

## 相关页面

- 参考：[推荐技能包](./packages) · [完整攻略](./guide/) · [常见问题](./faq/)
