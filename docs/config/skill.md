---
title: 技能分发偏好（skill）
---

# 技能分发偏好（skill）

> 软链自愈、全局与项目面安装偏好；分发命令与现场体检见 [技能分发](../cli/skill)。

⚠️ **段名与键名已统一到 `skill` 单数能力域**。旧段名仍可读取，按新路径生效且不逐命令告警，迁移提示见 `toolkit config status`。`toolkit task init` 就地重写项目层与本地层，全局层用 `toolkit upgrade --layers global`。新旧并存且内容不同时加 `--prune-legacy` 删除已失效旧写法。

⚠️ **改名的键不做兼容读取**：`skills.autoLink`、`skillInstall.mode` 等旧键写在配置里时**不生效**，命令直接报迁移错误，跑 `toolkit upgrade` 即改写。

## 技能分发（skill）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `autoLink` | boolean | `true` | 链接自愈开关：仅在 `setup`、`upgrade` 与技能管理命令（`skill install` / `uninstall` / `reconcile` / `mount`）启动时修链；只读命令不触发 |
| `autoLinkReplaceForeign` | boolean | `false` | 自愈遇到同名实体目录 / 普通文件时是否先清理再重建为软链：`false` 一律不动（状态记录保留，需处置用 `skill install --force`），`true` 清理重建 |

`autoLink` 读取状态文件 `~/.agents/.toolkit-skills.json` 记载的软链：内容一致的异地软链不视为错误、不重指；两者都不影响显式 `install`。

**作用边界**（护栏）：

- **仅作用于全局面软链**：`autoLink` / `autoLinkReplaceForeign` 只做全局技能目录的软链自愈；项目面不受这两个开关影响，其刷新由 `toolkit task init` 写入的 `package.json` `prepare` 钩子（`toolkit skill install --scope project --refresh`）承担，产物归属账另存 `<仓库根>/.toolkit/state.json`
- **只补链与修链**：不含首次安装（未安装过、无状态文件时不动作），不含副本刷新（副本形式的技能不自动升级，需重跑 `toolkit skill install`）
- **只对状态文件记载的链接生效**：现场被替换成实体目录 / 普通文件时默认一律不动，并在命令结束时于 stderr 提示「检测到 N 个非本包技能条目，未替换」；显式把 `autoLinkReplaceForeign` 设为 `true` 才清理后重建为软链。该开关**只豁免实体产物**，悬空与指向其他版本（内容与真源不一致）的链接仍照常修复
- **`CI` 环境自动跳过**：`CI` 为非空且不等于 `0` / `false` / `off` / `no` 时不执行，避免污染流水线；与升级提示共用同一判定
- **任何失败静默**：修链失败不影响命令本身，条目留在状态文件里下次再试
- 修复发生时向 **stderr** 输出一行 `已自动修复 N 个技能链接`；不需要自愈可把 `autoLink` 设为 `false` 关闭

```json
{
  "skill": { "autoLink": true, "autoLinkReplaceForeign": false }
}
```

## 全局技能安装偏好（skill.install）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `selection` | object | 无 | 来源 → 技能名数组，内置源键为 `toolkit`；`skill install` 成功后写回，重装 / `status` 按此回显；未保存时按 `mode` 默认 |
| `targets` | string[] | 无 | 长期目标选择：`canonical`、注册表 agent 的 `name`、自动发现目录派生出的名称；安装 / 交互后写回，未保存时首次写全部可用目标 |
| `sources` | object | 无 | 永久外部来源登记：本地写 `root`，远程写 `url` 与可选 `ref`；由 `skill install --source --save` 写入 |
| `mode` | string | `skills` | 安装模式：`skills`（core 必装）/ `package`（全部可选、允许零选）；非法值告警后按 `skills` |
| `gate` | boolean | object | `false` | 旧键（建议迁移到 `skill.delivery`，2.1.0 起移除兼容）：布尔或 `{ include, exclude }` 裁剪范围；只影响全局面 |

```json
{
  "skill": {
    "install": {
      "selection": { "toolkit": ["fxri-plan-task", "fxri-plan-recap", "fxri-plan-review", "fxri-base-encoding"] },
      "targets": ["canonical", "claude-code"],
      "sources": {
        "play": { "root": "<本机>/…/playbook" },
        "remote": { "url": "https://github.com/fxri-net/playbook", "ref": "vX.Y.Z" }
      }
    }
  }
}
```

字段补充：

- `selection`：曾用名按 `previousNames` 迁移；某来源整份名单失效时按默认口径重算（内置取 `core`、外部取全部）并告警，本次零装不写空数组。
- `targets`：`--no-save-agents` 不写回；`--dir` 自定义目录不进入本字段。
- `sources`：启动时自动解析并纳入安装 / 状态，远程来源缓存到 `~/.toolkit/cache/skill-sources/`，失效时告警跳过。
- `mode`：交互列表按来源分组（`包内 · 必装` / `包内 · 可选` / 外部来源名），`package` 下包内合并为 `包内` 一组。
- `gate`：`true` 按默认规则全量接管；`{ include, exclude }` 支持技能名 glob 或 `re:`、排除优先；技能可用 `metadata.gate: false` 单点退出，非法取值告警后按未声明处理。读取时映射为 `skill.delivery`，`install --gate` / `--embed` 改写 `skill.delivery.default`。

⚠️ **仅认全局层**：`skill.install` 只从全局层 `~/.toolkitrc.json` 读取；写在项目层或本地层时向 **stderr** 告警并忽略（不静默生效）。写入只合并该段、保留同文件其他配置，原子落盘并失效缓存（不再生成同级 `.bak`）。

## 技能分发形态（skill.delivery）

每个技能只有一种分发形态，由本段单源推导，三态互斥且穷尽：

| 形态 | 含义 | 落盘 |
| --- | --- | --- |
| `full` | 全文安装，到处可用（默认） | 软链 / 副本 |
| `gated` | 只放入口壳，正文由 `toolkit scope guard` 按作用域下发 | 入口壳 |
| `off` | 不安装；已装残留不自动删除，`install --prune` 才清理 | 无产物 |

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `default` | string | `full` | 未命中规则时的默认形态：`full` / `gated` / `off`；非法值告警后按未配置处理 |
| `rules` | array | `[]` | 显式规则：`{ match, delivery }`，任一模式命中即生效（技能名 glob 或 `re:`）；非法项告警后剔除 |

同一技能命中多条规则时按具体度取胜（命中模式数 → 字面量长度 → 书写顺序），具体度相同取最后一条并向 stderr 提示被压规则。

推导优先级（高 → 低）：技能声明 `metadata.gate: false`（旧键，按全文，命令行也不覆盖）→ 命令行显式取值 → `skill.delivery.rules` → 策略推导（矩阵）→ `skill.delivery.default` → 默认全文。

**策略推导**：矩阵对技能的声明直接决定形态，不需要再手动开闸门——

- 带条件的拒绝（`effect: deny` 且带路径 / 标记 / 远端条件，或 `skills.deny` 命中）→ `gated`
- 允许名单收窄（`skills.mode: allowlist` 且名单不是 `*`）且技能不在其中 → `gated`
- 无条件拒绝（无任何条件）→ `off`；无条件 `allow: ["*"]` 不产生限制
- 名单配置的兜底拒绝（`legacy:*:fallback:*` / `legacy:*:skill-fallback:*`）是目录或技能名单的补集，按带条件限制推导为 `gated`，不算无条件拒绝
- 策略显式写 `delivery` 时直接作为该范围形态（`allow` + `full|gated|off` 均可），不再走上面的推导；`deny` 只能配 `gated` / `off`，配 `full` 时加载告警并丢弃该字段
- 多个策略命中时 `source` 列出全部策略 id，`reason` 取最具体一条；显式 `skill.delivery.rules` 仍可覆盖推导
- 产物按技能汇总：所有目录都判全文才装全文；任一目录判入口壳或不安装就装全局入口壳（由 guard 按目录决定是否给正文）；全部目录都不安装才不安装
- `toolkit skill status --explain <技能>` 逐级打印命中 / 未命中与被压规则

**技能包默认**：`SKILL.md` frontmatter 可声明 `metadata.delivery: full | gated`，位于策略推导之后、全局默认之前；第三方技能可自带默认，用户 `rules` 仍可覆盖；非法取值告警后按未声明处理（不认 `off`，不安装只能由用户策略决定）。

**按安装面读取**：全局面读全局层 + 本地层（项目层写法告警并按未配置处理）；项目面读全局层 + 项目层 + 本地层——三层按序深合并，与 `config get` 的取值口径一致。项目面的 `gated` 同样落入口壳：真源副本仍在 `<仓库根>/.agents/skills/`，入口壳调用同一个 `toolkit scope guard`，判定读项目层配置，正文取项目真源副本。

**旧配置迁移（只提示，不自动改写）**：`skill.delivery.rules` 可改用策略的 `delivery` 表达，`activation` 由名单配置编译为策略；新旧并存时按「rules > policies > default」解释，`skill status --matrix` 逐技能显示来源，`toolkit status` 在检测到旧字段时给一次迁移提示。

**旧键兼容**（读时映射、只提示不写盘，2.1.0 起移除）：

- `skill.install.gate: true` → `default: "gated"`；`skill.install.gate: { include, exclude }` → 等价的 `rules` （include → `gated`、exclude → `full`，排除优先）
- `SKILL.md` 的 `metadata.gate: false` → 该技能按全文安装
- 新旧并存时以 `skill.delivery` 为准，旧键被忽略并在 **stderr** 告警

`toolkit config set skill.delivery.default gated|full|off` 只写本段 `default`，不覆盖 `rules`；读取用 `toolkit config get skill.delivery.default`。`toolkit skill install --gate` / `--embed` 是本次安装的显式取值，成功后写 `default`。

```json
{
  "skill": {
    "delivery": {
      "default": "full",
      "rules": [
        { "match": ["fxri-plan-*", "fxri-session-*"], "delivery": "gated" },
        { "match": ["fxri-writing-docs"], "delivery": "off" }
      ]
    }
  }
}
```

`off` 的技能不参与 `skill status` 的缺失统计；既有产物在 `status` 单列为残留，`toolkit skill install --prune` 才按归属清理，`toolkit skill install --dry-run` 中显示为「清理」。

**两类「移除」的差别**：作用域白名单 / 黑名单移除技能属声明式配置，写命令会**自动**把产物收敛成入口壳或不安装；取消安装选择或取消目标则**保留**已装产物（`status` 标「未选择但已安装」，`--prune` 才清理），避免误删本地改动出的副本。手工改配置、队友 pull 项目层配置后，用 `toolkit skill reconcile` 一键对齐形态：只动已装产物，不改选择集、不新增技能。

## 项目面技能安装偏好（skill.install.project）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `selection` | string[] | 无 | 项目面选择集，`skill install --scope project` 成功后写回；未保存时按 `mode` 默认 |
| `targets` | string[] | 无 | 长期薄壳目录选择：仓库根相对的候选目录（如 `.trae/skills`）。安装 / 交互选择后写回；未保存过时首次写全部已存在候选目录；`prepare` 等非交互场景按此刷新，不新增未选择目录 |
| `mode` | string | `skills` | 项目面安装模式：`skills` / `package`；零选择时不生成技能薄壳与 `.toolkit/state.json`；分组口径同全局面 |

```json
{
  "skill": {
    "install": {
      "project": {
        "selection": ["fxri-plan-task", "fxri-plan-recap", "fxri-plan-review"],
        "targets": [".trae/skills", ".claude/skills"]
      }
    }
  }
}
```

`skill.install.project.selection` 的曾用名按 `previousNames` 迁移，外部来源技能默认选中；整份名单失效时按默认口径重算。

⚠️ **仅认项目层**：`skill.install.project` 只从项目层 `.toolkitrc.json` 读取；写在全局层或本地层时告警并忽略。项目面与全局面的选择集相互独立，`--scope all` 时两面共用本次交互结果。**用户主目录不作为项目根**：在 `~` 下不写入 `skill.install.project`；项目面安装请进入仓库。**未启用不等于异常**：无 `.toolkit/state.json` 且未保存 `selection` 时，status 与 `install --check` 按未启用处理，默认 `core` 仅作预览，不报缺失与待收敛。

## 安装目标选择

技能选择之后是**目标选择**：全局面选 agent 目录，项目面选已存在的候选薄壳目录；结果写入 `skill.install.targets` / `skill.install.project.targets`。

- **优先级**（从高到低）：`--all-agents` / `--agent <names>` 显式指定 → TTY 方向键多选 → 已保存的 targets → 首次全部可用目标
- **交互**：用分组标题展示——`主目标` / `agent` / `自定义（一次性）`；项目面为 `项目目录` / `已保存（目录不存在）` / `自定义（一次性）`
  - 选项行单行展示：禁用行由组件整体置灰、原因跟在名称后；路径类名称超宽时按中段省略（保留末段），不再换行
- 本机未检测到的已保存 agent 置灰保留，不凭空创建目录；只有一个可用目标时跳过选择
- 选择完成后打印技能 + 目标汇总并二次确认，确认前 `Ctrl+C` 不写任何文件
- **长期选择**：交互或 `--agent` / `--all-agents` 的结果写回配置；`--no-save-agents` 只影响本次；`--dir` 始终一次性，不写回长期选择
- **取消目标**：已安装产物默认保留，`status` 将这些目标标为「未选择」并把其产物单列「未选择但已安装」、不计入问题；加 `--prune` 重跑 `install` 才清理本包登记且内容一致的产物，第三方 / 本地改动过的产物永不自动删除
- **项目面**：`prepare` 钩子只刷新归属账已存在的本包产物，不新增技能；非 TTY 与 `CI` 下只打印漂移不写盘，避免 `pnpm install` 产生意外 diff。保存的目录已不存在时告警跳过，补齐目录后重跑即可

## 分发目标与环境变量

各 agent 的全局技能目录以 `~` 为基准，可被 home 类环境变量改写：

| 变量 | 作用 |
| --- | --- |
| `XDG_CONFIG_HOME` | 改写 amp / devin / goose / opencode / replit / universal 的基准 |
| `AUTOHAND_HOME` / `CLAUDE_CONFIG_DIR` / `GROK_HOME` / `HERMES_HOME` / `VIBE_HOME` | 各自命中时生效；空值或非绝对路径回落默认 |
| `SARVAM_HOME` / `CODEX_HOME` / `APPDATA` / `FLATPAK_XDG_CONFIG_HOME` | 仅参与探测，不改变写入落点 |

Codex / Pi 的全局目录就是主目标（`~/.agents/skills/`），`CODEX_HOME` 只用于判断是否安装，不改变写入落点。

### 分发落点

**全局面四层目标**（按顺序去重）：

1. 主目标 `~/.agents/skills/`：上游 canonical 目录，多家 agent 共读
2. 注册表中「已安装」的各 agent 全局技能目录（判据：agent 配置目录存在或探测路径命中）
3. 运行时发现的技能目录：注册表未收录，但本机存在 `*/skills`、`.config/*/skills`、`.<点目录>/*/skills` 形态且含 `SKILL.md` 的目录
4. `--dir <path>` 显式指定的一次性目录

注册表数据见 `schemas/agents.json`（随包分发，按 `name` 升序）。它只负责「已知 agent 的显示名与落点」，不再是准入条件——新 agent 未补录也会被第 3 层覆盖，因此 `skill status` 在不同版本的覆盖范围不会因漏收录而缩小。

发现层默认只报告、不写入：`skill status` 单列「自动发现 N 个未收录的技能目录」，需要覆盖时用 `--agent <名称>` 或 `--all-agents` 显式纳入，避免把第三方技能目录当成安装目标。

扫描结果缓存在 `~/.toolkit/cache/skills-discovered.json`，有效期 24 小时：TTL 内复用、不重复扫盘；`home` 变化或文件损坏时自动重扫，写缓存失败静默降级为现扫。`skill status` 会标注「扫描于 X 前」或「本次扫描」，`--format json` 的 `scannedAt` 同源。缓存属派生数据，`toolkit clean --scope cache --target global` 可清理。安装交互的目标选择里，「自动发现」组默认不勾选；显式 `--agent <未知名>` 会强制重扫一次再判。

`skill status` 同时单列「已检测到但未纳入的 agent」，并直接给出含实际名字的 `install --agent` 命令，升级后「装了却收不到技能」可直接定位。

共读主目标的 agent：Cline、Codex、Dexto、Kimi Code CLI、Loaf、Pi、PromptScript、Sarvam Code、Warp、Zed、DeepSeek Harness。它们读取的就是主目标本身，写入一次即全部覆盖；`status` 单列「经 canonical 共读的 agent」。 DeepSeek Harness 的项目级技能目录与项目面真源同路径（`<仓库根>/.agents/skills/`），无需向 `~/.dsh/skills/` 额外写入。

⚠️ **`--dir` 自定义目录**：只在当次安装时写入并登记，技能增删后不同步；变化后需带相同 `--dir` 重跑 `toolkit skill install`。已存在的技能目录会被第 3 层自动识别，通常不需要再用 `--dir`。

<!-- toolkit:skill-dirs:start -->
**项目面候选目录**（20 个，仅在目录已存在时落壳）：

- `.agents/skills/`（真源）
- `.augment/skills/`
- `.claude/skills/`
- `.codebuddy/skills/`
- `.continue/skills/`
- `.crush/skills/`
- `.devin/skills/`
- `agent/skills/`（Eve）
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
<!-- toolkit:skill-dirs:end -->

`.cursor/skills/`、`.trae-cn/skills/` 是这两家 agent 的**全局**目录，不在项目级候选内。

## 作用域与安装面

`install` / `status` / `uninstall` 三子命令均支持 `--scope <project|global|all>`，缺省按**现场自动判定**：

- **项目面（project）**：仅在**仓库内**生效。真源固定为仓库根下 `.agents/skills/`（完整副本一份，随 git 入库），其余**已存在**的候选目录各放每个技能一个薄壳；候选目录清单与落点细节见 [分发落点](#分发落点)。
- **全局面（global）**：写到各 agent 的**全局**技能目录，四层目标与共读 agent 见 [分发落点](#分发落点)
- **all**：两面都执行（报告各自成段）

薄壳的 `description` 由真源派生，以保持触发面一致，正文只指向真源路径并带本包标记；未命中的候选目录只报告、不凭空建目录。不写到仓库之外：`--dir` 落在仓库外会告警剔除，不静默丢弃。不支持 `--copy`：真源恒为副本、薄壳非副本，传入时告警忽略。

⚠️ **自动判定判据**：CLI 安装在某个 `node_modules` 下时，取该 `node_modules` 的父目录为安装根。 cwd 位于安装根内 → `project`；cwd 位于包内 → `global`，其余 → `global`。无 `node_modules`（如 Yarn PnP）时改看包根是否位于当前项目根内，在内 → `project`；全局缓存型 PnP 包根在项目外，仍需显式 `--scope project`。

判定只看 CLI 安装位置与项目配置边界，不依赖 `package.json` 或任何语言清单，非 Node 项目同样适用；monorepo 子目录执行亦能命中项目面。**用户主目录视为边界**：home 自身及其以上不作为项目根，在 `~` 下执行一律按全局面（`global`）；显式 `--scope project` 报错，`--scope all` 跳过项目面并告警。

**本包源仓库自身视为 `global`**：源仓库开发时用 `skill install` 无参安装到全局技能目录；普通项目面安装与卸载在源仓库直接报错，不维护项目面技能副本与薄壳，真源仍是 `skills/`；`toolkit-conventions` 入口壳由 `task init` 生成，不属技能副本。

传入非法取值（非 `project` / `global` / `all`）时报错退出（退出码 1），不静默回落默认值。

⚠️ **项目面归属账**：产物登记在 `<仓库根>/.toolkit/state.json`，含真源副本、各薄壳目录与逐技能条目（名称 / 版本 / 形态），路径均仓库根相对、随 git 分发。读取时越界的目标目录或含路径分隔符的条目名会被忽略并告警，不参与删除；`remove` 只清账内条目，不碰账外同名产物；卸载时真源副本内容与包内真源一致才删、薄壳带本包标记才删，其余交人工确认。

⚠️ **项目面逐技能状态**（`status` 口径）：取值与全局面同一套，未选择但已安装单列提示、不计入问题。来源改名的旧副本命中曾用名时，漂移项后标注「已改名为 X，确认后手工删除旧副本」；项目面副本无从校验旧真源，不自动删除。「来源内未选择」汇总与折叠、补齐口径同全局面：漂移与缺失用 `install --scope project` 补齐，同名冲突加 `--force`，未选择产物清理加 `--prune`。

⚠️ **clone 即用**：项目面真源副本与归属账随 git 入库，队友 clone 后无需重跑 `skill install` 即开箱可用。`toolkit task init` 在本地依赖含 `@fxri/toolkit` 时，向 `package.json` 补 `prepare` 钩子 （`toolkit skill install --scope project --refresh`），依赖升级后自动刷新项目面（详见 [任务管理 · init](../cli/task#初始化任务区-init)）。

全局面软链 / 副本形态、pnpm 锚点、写入穿透与状态文件结构见下文 [全局面分发细节](#全局面分发细节)。

## 全局面分发细节

- 产物形态默认**软链**（Windows 用 `junction`，免管理员、免开发者模式）
  - 软链锚在 pnpm 稳定入口（`<node_modules>/@fxri/toolkit`，升级时由 pnpm 重写），不随版本段失效
  - 链接创建失败**自动降级副本**并在报告里标注 ⚠️，不静默跳过
- 卸载链接时**只摘链、不碰真源**
- 软链落点是**写入穿透**形态：在落点目录里编辑文件等于编辑技能真源，且该真源随包升级整体换新
  - `status` 在存在软链落点时于报告末尾提示「写入将穿透至技能真源目录，改内容请改真源」
- `skill.autoLink` / `autoLinkReplaceForeign` 控制软链自愈（默认开；不含首次安装与副本升级，`CI` 自动跳过），边界见「skill.install：全局技能安装偏好」一节
- 状态文件为**用户级**（`~/.agents/.toolkit-skills.json`），与上游安装器的 `skills-lock.json` 相互独立
  - 结构为 `format`（`fxri.toolkit.skills-state`）+ `schemaVersion`（`"1.0"`）+ `sources`（来源 → 目标 → 逐技能条目）
  - 逐技能条目为 `name` / `version` / `mode` / `summary`（简介摘要，来源不可解析时供 `skill list` 兜底；旧账缺字段不报错，下次安装落盘）
  - 升级前的旧结构在首次读取时一次性导入并备份为 `.bak`
  - 旧整数 `schemaVersion`（如 `1`）与更低版本不会因读取自动改写，由 `toolkit upgrade` 重写为当前两位版本并进入备份会话；检测到高于当前 toolkit 的版本时只提示先升级，不降级写入

## 相关页面

- 参考：[配置参考总览](../config) · [技能分发](../cli/skill) · [完整攻略 · AI 技能包](../guide/skills#ai-技能包-skills)
