# fxri Skills

零依赖 AI 技能包：纯 Markdown 规范 + 流程指令，不绑定编程语言、框架或任何工具，AI 仅凭文件读写即可完整执行；`@fxri/toolkit` 仅作为可选加速器出现（各技能内的「可选加速（不构成依赖）」节，部分在 `references/tooling.md`）。

遵循 [Agent Skills 开放标准](https://agentskills.io)（`SKILL.md` = YAML frontmatter + Markdown 正文），可被 Claude Code、 Grok Build、Codex、Gemini CLI 等兼容 agent 按需加载。

## 技能列表

| 技能 | 版本 | 用途 | 层级 |
| --- | --- | --- | --- |
| [fxri-base-adoption](./fxri-base-adoption/SKILL.md) | 0.1.85 | 工程做法的采纳与取舍：判断某类做法、工具或规范该不该引入，覆盖工程、交付、安全、协作与分发各域，并给出落地步骤与成本风险 | optional |
| [fxri-base-charter](./fxri-base-charter/SKILL.md) | 0.1.2 | 项目公约路由：在任何项目操作前按目标路径祖先链加载 `.toolkit/charter/` 项目公约并分层叠加 | core |
| [fxri-base-encoding](./fxri-base-encoding/SKILL.md) | 1.3.11 | 文本字节形态：写脚本、配置或数据交换文本，跨进程或跨机器传递前按读取方的解码方式决定 BOM、行尾与非 ASCII 形态 | optional |
| [fxri-base-safety](./fxri-base-safety/SKILL.md) | 0.2.19 | 不可逆动作安全：删除、清理、覆盖、迁移与改写历史前确认范围、回滚方式与用户授权，误删后按止损与恢复顺序处理 | core |
| [fxri-plan-recap](./fxri-plan-recap/SKILL.md) | 1.8.34 | 工作记忆的生命周期管理：会话收尾时补齐未建档与未归档的改动并归档，新会话开场按任务区恢复现场，也可批量修正历史任务时间 | core |
| [fxri-plan-review](./fxri-plan-review/SKILL.md) | 1.2.34 | 已落档计划与任务拆分的复核：判断任务能否独立验收、是否漏项、粒度是否合适，并盘点跨任务的重合与废弃候选 | core |
| [fxri-plan-task](./fxri-plan-task/SKILL.md) | 1.14.200 | 任务生命周期管理与改动留痕：把方案拆成任务、逐仓建档、流转状态、归档并沉淀规范，任何真实改动都走这条链路 | core |
| [fxri-release-changelog](./fxri-release-changelog/SKILL.md) | 1.4.83 | 发版链路：从变更集、版本号到更新日志、标签与发布推送的完整流程，也覆盖没有变更集的手工模式 | optional |
| [fxri-test-tty](./fxri-test-tty/SKILL.md) | 0.2.10 | 交互式 CLI 的真终端验证：用伪终端驱动向导、单选多选与确认取消，断言退出码、落盘产物与沙箱隔离 | optional |
| [fxri-writing-docs](./fxri-writing-docs/SKILL.md) | 0.3.36 | 文档写作与文档站规范：写给人看的 README、docs 页面、导航与站内链接，结论先行、最短路径 | optional |
| [fxri-writing-skill](./fxri-writing-skill/SKILL.md) | 1.1.42 | 技能工程：新建、修改、改名或删除技能，调整入口结构、描述、触发词、版本与 references 拆分，并做技能文案评审 | optional |

表中按名称升序排列，能力族与归属见 [namespaces.json](./namespaces.json)；技能名统一为 `fxri-<族>-<主题>`。

版本号取自各 SKILL.md 的 frontmatter `metadata.version`（`toolkit skill status` / `skill install` 打印的真源版本），与正文首部版本声明双写一致；层级取自 frontmatter `metadata.tier`（`skills` 模式 `core` 必装不可取消，`package` 模式全部可选、允许零选；`optional` 安装时可选，缺省按 `optional` 处理）。

## 安装

### 方式一：内置命令（推荐，技能随包分发）

安装了 CLI 后，技能取自包内 `skills/`，随包同源分发（与 CLI 同一发布批次；技能内容版本独立编号，看的是各 SKILL.md 自己的版本），**不需要第二条供应链、不需要访问 GitHub**：

```bash
pnpm add -g @fxri/toolkit  # 1. 装 CLI（npm 用户 npm add -g @fxri/toolkit）
toolkit skill install      # 2. 把包内技能装到各 agent 的全局技能目录
                            #    先按 tier 选技能：core 必装、optional 可选（TTY 下方向键多选；--mode package 时 core 也可取消）
                            #    再选目标：canonical + 已检测 agent（--agent / --all-agents / --no-save-agents）
                            #    --skills <names> / --all / --no-optional / --yes 可跳过技能与目标交互
                            #    --scope project 换项目面：真源落 <仓库根>/.agents/skills/、其余候选目录落入口薄壳
                            #    --from <path|url> 临时外部来源（副本）；--save [name] 登记永久来源（默认软链）
toolkit skill status       # 查现场状态（悬空 / 指向其他版本 / 副本漂移 / 缺失 / 同名冲突 / 未选择但已安装；历史落点与疑似残留单列提示；--scope project 查项目面）
                            # 前五类重跑 toolkit skill install 补齐，同名冲突需 toolkit skill install --force 覆盖，未选择产物加 --prune 清理
                            # 来源已无此名的旧名（改名后）用 toolkit skill uninstall --skills <旧名> 清理
toolkit skill uninstall       # 卸载本包装的产物（只清自己装的，不碰用户自装技能；--skills 只清指定技能，含未登记的旧名；--scope project 清项目面；--no-trash 永久删除，默认进回收站）
```

- 真源唯一：技能取自已装 CLI 包内的 `skills/`；软链锚在 pnpm 稳定入口，升级 CLI 后自动指向新版（副本形式需重跑 `toolkit skill install`）
- 目标四层：主目标 `~/.agents/skills/` → 注册表内**已安装**的各 agent 全局技能目录 → 运行时发现的技能目录（需 `--agent` 显式纳入，扫描结果缓存 24 小时）→ `--dir <path>` 兜底
  - 主目标由多家 agent 共读，写一次即全部覆盖；`toolkit skill status` 把它们单列为「经 canonical 共读的 agent」
  - 共读 agent：Cline、Codex、Dexto、Kimi Code CLI、Loaf、Pi、Sarvam Code、Warp、Zed、DeepSeek Harness
  - 安装交互的「自动发现」组默认不勾选；勾选即纳入长期选择，后续安装持续刷新
  - `--dir` 可多次指定，供表外 agent 使用；只在当次安装时写入，技能增删后需带相同 `--dir` 重跑 `toolkit skill install`
  - 升级前的 Codex / Pi 历史落点（`~/.codex/skills`、`~/.pi/agent/skills`）若仍有本包登记，`toolkit skill status` 会单列「历史落点残留」提示清理（只提示、不自动删除）
  - 指向技能源缓存或本包技能目录、却未在任何来源 / 状态登记的链接，`toolkit skill status` 会单列「疑似残留」提示清理（同样只提示，确认后按名字用 `toolkit skill uninstall --skills`）
- **技能改名**：外部来源可在 `skills.json` 条目或 `SKILL.md` frontmatter 声明 `previousNames`
  - 安装时选择集与状态按别名迁移、旧名产物按归属清理；新名冲突或失败时保留旧名，沿用既有冲突 / 失败报告
  - 未声明时也不会丢：旧名断链保留登记并在 `status` 报出，来源整份名单失效时按默认口径重算（内置取 `core`、外部取全部）
- 默认软链（锚在 pnpm 稳定入口，升级不失效）；链接创建失败自动降级为副本并打印 ⚠️（如无权限建链）；`--copy` 强制副本、`--dry-run` 预演、`--force` 覆盖同名非本包产物（不改本包已登记副本的形态）、`--prune` 清理未选择且内容一致的旧产物
- 改 `skills/` 须发版才触达用户：技能随包同源分发，调整只有随 `@fxri/toolkit` 发版、使用者升级后才生效（软链自动跟随新包），未发版的改动只存在于本仓库
- 产物记录在状态文件 `~/.agents/.toolkit-skills.json`（`format` + `schemaVersion`（`1.0`）+ `sources` 结构，旧结构首次读取时导入并备份 `.bak`）；卸载 CLI 前先跑 `toolkit skill uninstall`，避免留下悬空链接（清理后目标目录若已空会一并回收）
- **项目面（`--scope project`）**：`--scope` 缺省时按 CLI 安装位置自动判定（项目内装 CLI → 项目面）
  - 真源落 `<仓库根>/.agents/skills/`（完整副本），其余**已存在**的候选目录各放每个技能一份入口薄壳指向真源
  - 产物记录在 `<仓库根>/.toolkit/state.json`（与真源、薄壳一并入库）
  - `toolkit task init` 会写入 `prepare` 刷新钩子（只刷新归属账已存在的产物，不新增技能；非 TTY / CI 只打印漂移），队友 clone 即用
  - `--copy` 仅全局面生效，项目面恒为副本

<!-- toolkit:skill-dirs:start -->
**项目面候选目录**（20 个，仅在目录已存在时落壳）：

- `.agents/skills/`（真源）
- `.augment/skills/`
- `.claude/skills/`
- `.codebuddy/skills/`
- `.continue/skills/`
- `.crush/skills/`
- `.devin/skills/`
- `.goose/skills/`
- `.grok/skills/`
- `.hermes/skills/`
- `.iflow/skills/`
- `.junie/skills/`
- `.kiro/skills/`
- `.openhands/skills/`
- `.qwen/skills/`
- `.roo/skills/`
- `.trae/skills/`
- `.windsurf/skills/`
- `.workbuddy/skills/`
- `agent/skills/`（Eve）
<!-- toolkit:skill-dirs:end -->

- 发布型包误打包检查：`toolkit task init` 在未标 `private` 且无 `files` 白名单的项目里会提示技能产物（`.agents/skills/`）与内置任务区（默认 `.toolkit/task/`）可能被打进 npm 包——只提示、不代改

### 方式二：上游安装器 `npx skills`（需锁定文件或覆盖表外 agent 时）

本仓库遵循 Agent Skills 开放标准，兼容 [vercel-labs/skills](https://github.com/vercel-labs/skills) 安装器（自动识别本机 agent、写锁定文件；技能从 GitHub 拉取）：

```bash
pnpm dlx skills add fxri-net/toolkit                         # pnpm 用户（官方命令为 npx skills）
pnpm dlx skills add fxri-net/toolkit --skill fxri-plan-task  # 只装单个技能
pnpm dlx skills list / update / remove                       # 查看 / 升级 / 卸载
# npm 用户把上述 pnpm dlx 换成 npx 即可
```

- 项目级安装默认写 `.agents/skills/` 并对各 agent 目录建立符号链接；需要锁定时把生成的 `skills-lock.json` 提交进仓库；单人多项目加 `-g` 全局安装（官方推荐）
- 内置命令已覆盖的场景优先用方式一：方式二的技能走 GitHub、CLI 走 npm，两条供应链易出现版本漂移
- 部分技能依赖包级资源（概念目录、模板、schema、命名登记表）；用方式二只装单个技能时，先确认这些资源可见，否则该技能的关键步骤不可用
- ⚠️ 两条路径不要混用：上游安装器把技能落成**实体副本**，且不在本包状态文件 `~/.agents/.toolkit-skills.json` 的登记内，内置命令会把它判为「同名非本包产物」——混用后 `toolkit skill status` 报「同名冲突」，且再跑一次 `pnpm dlx skills update -g` 会把 `~/.agents/skills/` 重写回实体副本，冲突复发
- 已用方式二装过、想换回方式一：`toolkit skill install --force` 一键接管同名旧副本；在线常见问题为可选补充：[常见问题](https://fxri-net.github.io/toolkit/faq/)

#### GitHub 拉取受限时（国内网络 / 内网）

`npx skills` 只认 GitHub 源与本地路径；GitHub 不稳时（网络可用时可选）改从 [Gitee 镜像](https://gitee.com/fxri/toolkit)（同源同步）克隆后走本地路径源：

```bash
git clone https://gitee.com/fxri/toolkit fxri-toolkit
pnpm dlx skills add fxri-toolkit --global       # npm 用户把 pnpm dlx 换成 npx
```

完全离线场景（无需外网与在线文档）：

1. 联网机器执行 `pnpm pack @fxri/toolkit` 打出 tgz，拷入内网；
2. 内网机器执行 `pnpm add -g <tgz>` 装 CLI；
3. 执行 `toolkit skill install` 分发随包技能，全程不碰 GitHub。

在线 FAQ 为可选补充：[内网或离线环境怎么装](https://fxri-net.github.io/toolkit/faq/)。

### 方式三：手工复制 / 软链

- 已安装 `@fxri/toolkit` 的项目可直接使用包内自带的技能目录：`node_modules/@fxri/toolkit/skills/`，复制或软链到 agent 的 skills 目录即可
- 复制或软链技能目录到 agent 的 skills 目录（如 Claude Code 的 `.claude/skills/`）
- 支持自定义 rules 的工具（如 Trae）：**不要把 SKILL.md 链接为规则**——规则会常驻上下文，等于绕过按需加载；应放入技能目录（`toolkit skill install` 已覆盖 Trae 技能目录）。仅当确需该技能每轮常驻时，才考虑链接为规则。
- 通用兜底：在项目根 `AGENTS.md` 中引用本目录路径

复制副本以 frontmatter `metadata.version` 判断是否需要同步上游（`metadata.source` 指向本仓库）。

## 版本声明与一致性

每个 SKILL.md 的版本写两处，须保持一致：

- frontmatter `metadata.version`：机器读取位，`toolkit skill status` / `skill install` 打印的真源版本取自这里
- **正文首部**的 `> 本技能版本 x.y.z（随 @fxri/toolkit 同批分发）`：进上下文的自证位——agent 加载技能正文即见到它，被问版本时报这个值（不读磁盘、不跑 CLI），与 `toolkit skill status --session` 列出的版本一比对，落后即重读该技能正文（技能源目录见 `toolkit skill status`），不必开新会话

两处不一致会误导版本比对，故内容变更时同步递增、发布前逐项核对（见下方核对清单）。

## 与其他 skills 共存

每个技能是独立目录、独立激活单元：兼容 agent 会把各技能的 `description` 常驻上下文用于匹配触发，正文仅在触发时加载、`references/` 按需读取——不触发的技能只占 `description` 这一层，不占正文体积。唯一约束是目录名（即 `name`）不重复；`description` 以域准入为主，最多一条相邻域排除，与常见通用技能重叠概率低。

- **触发按自身判据**：每个技能独立激活，`description` 必须单装自足——只装这一个技能时也能判断该不该加载。按技能自己的边界选主判据式（意图 / 范围 / 产物 / 阶段 / 症状 / 通道），写清判据与边界；不引用其它技能名，不依赖兜底索引或路由卡，也不套统一模板。`metadata.triggers` 保留 6–10 个短触发词，只服务本技能的口语检索。个人口头禅不进通用触发词（示例非穷举）；判据优先取上下文中可观测的事实（动作、产物类型、写入通道、症状），临时 / 一次性 / 不入库不构成豁免。

## 命名约定

- 技能名为 `fxri-<族>-<主题>`：`fxri-` 为组织级命名空间（对应 npm scope `@fxri/`），族与归属登记在 [namespaces.json](./namespaces.json)，新技能先定族再命名
- 族名短、语义单一；name 全小写 kebab-case、与目录名一致、≤64 字符；主题非空且不与族重名，单族不超过 5 个技能
- 形态、作用域与触发词不进名字，分别写 frontmatter `metadata.type` / `metadata.scope` / `metadata.triggers`
- 规则归属判据：把一条规则写进技能前先问该技能的定位是否就是这类规则的归属域——是则条文只留技能一处、其余载体只留指针，不是则留在原载体
