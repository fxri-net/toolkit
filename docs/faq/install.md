---
title: 安装与环境
---

# 安装与环境

## 工具和 skills 都得装吗？

不是都得装。**skills 独立可用，工具是可选加速**：只装 skills 时 AI 照着技能里的规范纯手工跑通建档、校验、归档全流程（零依赖，纯 Markdown）；只装工具时人可以用 CLI，但 AI 侧没有规范指引；两者都装时 AI 自动校验、自动归档，体验最完整（推荐）。安装顺序见 [快速开始 · 完整安装](../getting-started#完整安装)：全局装 CLI → `toolkit setup`（一次完成技能与规则接入）。

## 全局装还是每个项目里装？

**官方推荐全局安装**：`pnpm add -g @fxri/toolkit` 后跑一次 `toolkit setup`，所有项目共用；升级同一条命令，软链技能随包更新 （见 [发版与升级 · 升级后要注意什么](./release#升级后要注意什么)）。团队一致性靠纪律：约定锁定全局版本 `pnpm add -g @fxri/toolkit@X.Y.Z`，下个稳定版全员统一升级。项目内安装（devDependency）受支持，适用于无全局安装能力或需要仓库自包含的场景；两者并存时项目内安装优先；只想在公司项目生效见 [技能与规则 · 项目级激活](./skills)。

## 我只想当技能包管理器，不想装自带技能？

用 `toolkit skill install --mode package` 切换到纯包管理器模式：`core` 也不再强制，可以一个都不选。之后按 `--source <name|path> --skills <names>` 只装外部来源技能。只想本次零装、不改长期模式时用 `--no-skills`，它与 `--skills` / `--all` / `--no-optional` / `--mode` 互斥。

## 项目内装的技能放在哪、队友 clone 后要重装吗？

项目面分发（`toolkit skill install --scope project`；`--scope` 缺省时项目内装的 CLI 会自动走此面）只保留**一份真源**：`<仓库根>/.agents/skills/`。**用户主目录不作为项目根**：在 `~` 下缺省按全局面处理，显式 `--scope project` 报错——home 下的 `.agents/skills` 与全局面 canonical 目录同址，按项目面写入会互相覆盖。

其余**已存在**的候选目录各放**每个技能一个** `SKILL.md` 薄壳，description 从真源派生、正文指明真源路径与版本标记，不重复承载内容。某个候选目录不存在就不凭空创建，候选目录清单见 [配置参考 · 作用域与安装面](../config/skill#作用域与安装面)。真源、薄壳与归属账（`<仓库根>/.toolkit/state.json`）都要**入库**。

队友 clone 后**不必逐台手动重装**：`prepare` 刷新钩子在 `pnpm install` 时自动刷新已有产物（仅当本地依赖含 `@fxri/toolkit`）；极少需要时也可手动重跑 install。现场用 `toolkit skill status --scope project` 查，清理用 `toolkit skill uninstall --scope project --all`（只摘本包登记的产物）。

⚠️ 发布型包要把这些产物加入 `files` 白名单或 `.npmignore`，否则 `npm` 无 `.npmignore` 时可能被打进包。`toolkit task init` 会提示但不代改，完整说明见 [完整攻略 · Git 纳管范围](../guide/git)。

## 用 nvm 切了 Node 版本，全局装的 toolkit 不见了？

全局包绑定在安装时的 Node 版本上，切版本后各版本的 `node_modules` 相互独立。这是 nvm 类工具的机制，不是本工具的问题。处置三种：新版本下重新安装（`pnpm add -g @fxri/toolkit` 或 `npm add -g @fxri/toolkit`）；改用 pnpm 全局安装（pnpm 全局目录独立于 Node 版本）；确无全局安装条件时，项目内安装为可选兜底。

## 非 git 的项目能用吗？

能用。无 git 时项目根退化为项目标志目录或当前目录，建档、校验、归档照常；自动选仓与忽略规则依赖 git，缺失时不生效。

## 没有包管理器怎么办？

CLI 需要 Node ≥ 18.17 与安装渠道；完全没有时只用技能即可（纯 Markdown、零依赖）。

## Node 18 能用吗？

能。运行时下限为 Node.js >= 18.17.0，全部命令（含交互式选择与 `release` 透传子命令）在该版本上可用。 Node 18 已于 2025-04 EOL，只保证可运行、无安全补丁，建议升级 20.19+。低于 18.17.0 时 CLI 会输出中文提示并以非 0 退出，不静默降级。 CLI 只使用该基线已稳定的 API，高版本才有的内置不会进入运行路径。 Node 19 / 21 / 23 等非 LTS 版本只保证可运行，不纳入回归；测试以 20 / 22 / 24 LTS 为基线。

## 内网或离线环境怎么装？

先判断你的网络卡在哪一档：

- **只卡 GitHub（npm registry 可达，最常见）**：CLI 照常用 `pnpm add -g @fxri/toolkit` 装；skills 随包分发、不走 GitHub，直接一键分发：
  ```bash
  toolkit skill install   # npm 用户先 npm add -g @fxri/toolkit
  ```
随后跑一次 `toolkit setup` 完成规则配置与生效范围。若仍想用上游安装器，也可把已装 CLI 包目录当本地源：

  - pnpm：`pnpm dlx skills add "$(pnpm root -g)/@fxri/toolkit" --global`
  - npm：`npx skills add "$(npm root -g)/@fxri/toolkit" --global`
- **registry 也不可达（完全离线）**：换一台能联网的机器执行 `pnpm pack @fxri/toolkit`（npm 用户 `npm pack`）。把打出的 tgz 拷进内网后 `pnpm add -g <tgz 路径>` 离线装 CLI，再 `toolkit skill install`——技能随包分发，全程不碰 GitHub。
- **GitHub 有代理或镜像**：`pnpm dlx skills add fxri-net/toolkit --global` 直连即可，与正常安装无异。

## 国内网络优先走哪条渠道？

[Gitee 镜像](https://gitee.com/fxri/toolkit) 与 GitHub 同源同步，国内访问最省心：

- **源码浏览 / 克隆**：`https://gitee.com/fxri/toolkit`
- **skills 安装**：装 CLI 后直接 `toolkit skill install`，技能随包分发、不碰 GitHub。
- **上游安装器**：只认 GitHub 源与本地路径。GitHub 不稳时先 clone 镜像、再对本地目录安装：
  ```bash
  git clone https://gitee.com/fxri/toolkit fxri-toolkit
  pnpm dlx skills add fxri-toolkit --global    # npm 用户把 pnpm dlx 换成 npx
  ```
- **CLI 本体与 npm 源提速**：CLI 走 npm registry，与镜像无关；提速可 `pnpm config set registry https://registry.npmmirror.com` （npm 用户把 `pnpm config` 换成 `npm config`）

## 之前用 `npx skills` 装过，改用内置命令提示同名冲突怎么办？

上游安装器把技能落成 `~/.agents/skills/` 下的**实体副本**，且不在本包状态文件 `~/.agents/.toolkit-skills.json` 的登记内。内置命令因此把它判为「同名非本包产物」并报成「同名冲突」。一条命令接管：

```bash
toolkit skill install --force   # 把各目标下的同名旧副本重建为软链（无权限建链时降级为副本）
```

`--force` 只解除「同名非本包产物」的跳过判定，按默认形态重建未登记目录；本包以 `--copy` 装出且已登记的副本不受影响。

⚠️ 迁移后别再用上游更新：`pnpm dlx skills update -g`（npm 用户 `npx skills update -g`）会写回实体副本，冲突复发；`skills-lock.json` 已经没有维护者，可以删除。

## 卸载工具时 skills 怎么办？

**先清技能、再卸工具**：`toolkit skill uninstall --all` → `pnpm remove -g @fxri/toolkit`。 ⚠️ 顺序别反：`skill uninstall` 要靠 CLI 与包内真源定位产物，CLI 卸了就没工具可用（重装一次再清即可）。软链会随 CLI 卸载悬空，`remove` 会一并摘除，漏摘时手工删 `~/.agents/skills/` 与各 agent 全局技能目录下的 `fxri-*` 链接。项目面产物用 `remove --scope project` 单独清（实体副本不随 CLI 卸载悬空）。

完整步骤见 [操作手册 · 升级与卸载](../handbook#七、升级与卸载)。

## 清理工具把开发环境删了怎么办？

先止损再重装：停掉清理任务与自动计划，用 `toolkit trash list --scope all`、清理工具日志与快照取证，再按 `fxri-base-safety` 的「误删恢复」顺序重建。日常清理不要整目录删除 `AppData` 下的开发工具目录，白名单见 [操作手册 · 本机清理工具与开发目录](../handbook#本机清理工具与开发目录)。
