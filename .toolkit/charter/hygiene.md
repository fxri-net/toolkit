# 任务区与协作规范（hygiene）

> 归属：hygiene。写任务区文本、设计人机协作文案时适用。索引见 index.md。

## C-38. 任务区不出现参考仓库名

任务区（默认 `.toolkit/task/`）内文本（任务档正文、归档叙述、frontmatter 字段值）指称外部仓库时，一律用**通用措辞**（如「接入方仓库」「被参考仓库」「外部仓库」），不得写实名。

- **要求**：书写任务区文本前，凡需提及本仓以外的仓库，一律改用通用称谓；做技术验证 / 对照参考时同样只写「被参考仓库」这类泛称，不列被参考对象的实名清单。用词判据取「**是否以具体名称指涉某个外部仓库**」；另有独立的视角判据——任务档只记本仓的改动与动机，依赖包名 / 被调接口名等属本仓事实者照写。
- **反例**：在任务档正文或归档叙述里列举被参考仓库的实名（如「已把 `foo-web`、`bar-service` 的规范升级至最新版」），或把实名当作 frontmatter 字段的示例值——本仓文本随 git 分发后即携带外部仓库的目录命名，而读者只具本仓视角、无从判断该名与本仓的关系。
- **理由**：任务区是仓库自述面，只承载本仓事实；实名指涉外仓既污染本仓文本，又把某次会话偶发的参照对象固化成仓库事实，还随分发外泄无关仓库信息。
- **配套**：视角判据（只记本仓）的归档细则由 `skills/fxri-plan-task` 承载；本条负责用词判据（不写他仓名），两者同属任务区文本治理，互为补充。

## C-75. 本仓技能使用

本仓开发以 `skills/` 为唯一真源、统一装到全局技能目录，不维护项目面副本；本仓内命令用 `node dist/cli.js` 执行。

- **要求**：技能以仓库 `skills/` 为唯一真源，本仓开发统一装到全局技能目录，不维护项目面副本；技能内容或元数据变更后用 `pnpm dev skill install` 同步到全局技能目录，并用 `node dist/cli.js skill status --session` 核对（用户明确要求不装全局或环境不可写时除外，在回报中说明），加载版本低于仓库版本时重读 `skills/<name>/SKILL.md`；本仓内技能正文与全局规则里的 `toolkit <子命令>` 一律替换为 `node dist/cli.js <子命令>`，改 `src/` 后先 `pnpm build`；规则同步生成物勿手改。
- **反例**：在本仓维护项目面技能副本；在技能里直接写 `toolkit task` 当本仓执行示例；改了技能版本不重装就宣称已生效。
- **理由**：本仓是技能源仓，副本会与源漂移；全局安装只服务其他项目；直调 CLI 才验证仓库产物。
- **配套**：`C-71`「分发音源与本仓薄壳」、`C-86`「技能版本变更的触达面」、`C-48`「单一真源」。

## C-80. 工具产物前缀与命名分层

新增由本工具写入、用户或 Agent 可见的产物时，按所在命名空间选择前缀，不把所有前缀叠在同一处。

- **要求**：
  - 用户或 Agent 可见的独立文件与标记用 `toolkit-` 前缀（如规则真源 `toolkit-global-rules.md`、落点文件、`toolkit-skill-shell` 一类标记）。
  - 用户主目录下的隐藏状态、锁与通知用 `.toolkit-` 前缀（如 `.toolkit-rules.json`、`.toolkit-rules.lock`）。
  - `.toolkit/` 目录内的 cache / backup / trash / usage 与项目 state 由目录命名空间承载，**不再重复** `toolkit-` / `.toolkit-` 前缀。
  - 技能名保持 `fxri-` 前缀，不套用工具产物前缀；技能产物按技能名分发。
  - Agent 固定的入口文件名（如 `CLAUDE.md`、`GEMINI.md`、`QWEN.md`、`AGENTS.md`、`global_rules.md`、`copilot-instructions.md`）不改名，只把内容指向带前缀的真源。
  - 新增产物先登记：运行时产物在 `src/runtime-artifacts.ts` 登记 kind，其余固定名走命名常量；路径由构造器统一生成，不在各命令自拼。
  - 新增 kind 或固定名时同批补前缀断言，覆盖「可见 / 隐藏 / 容器内不重复」三类归属。
- **反例**：
  - 在 `~/.agents/rules/` 写 `global-rules.md` 这类无前缀可见文件，与用户或其他工具的同名文件混在同一命名空间。
  - 在 `~/.toolkit/cache/` 下写 `toolkit-foo.json`，目录已表达归属，再加前缀形成双重命名。
  - 把 `CLAUDE.md` 改名为 `toolkit-claude.md`，Agent 不再读取该入口。
  - 新增状态文件不登记 kind，路径在各命令内手拼，导致清理、备份与体检扫描不到。
- **理由**：用户主目录与 Agent 配置目录是共享命名空间，无前缀产物既难识别归属，也容易被同名文件覆盖；分层前缀让「可见 / 隐藏 / 容器内 / 技能名 / Agent 固定入口」各有唯一判据，同时不破坏 Agent 的硬编码入口。
- **配套**：运行时产物 kind 与路径以 `src/runtime-artifacts.ts` 为单源；规则真源、状态、锁与落点见 `docs/cli/rule`；规则落点的前缀断言在 `src/__tests__/e2e/rules.test.ts`；技能命名规范见 `skills/fxri-writing-skill`。

## C-83. 维护者发布前核对

发布 `@fxri/toolkit` 前逐项核对；使用技能的项目不适用。20261213 由 `AGENTS.md` 同名清单迁入，description 口径按 `fxri-writing-skill` 修正。

- **要求**：
  - name 为 `fxri-<族>-<主题>`、与目录名一致、不超过 64 字符，族已在 `skills/namespaces.json` 登记。
  - metadata.type / scope / triggers 已声明（type 取 profile / practice / template；triggers 为 6–10 个短触发词）。
  - description 单装自足：写清判据、边界与自足，第三人称，不超过 400 字，不设下限、不要求标签式分段；写法见技能 `fxri-writing-skill`「描述怎么写」。
  - metadata.version 内容变更即递增，且与正文首部版本声明一致；入口在篇幅告警线内，references 与 assets 相对路径有效。
  - 技能用途已同步 `docs/guide/skills.md` 技能表与 `skills/README.md` 技能列表（含版本标注）。
  - 涉项目公约改动时，同步 `fxri-plan-recap` 的 R3 压缩要点、`src/task/validate.ts` 的形态告警与 `src/charter/` 的解析、形态与归一链路。
  - 新增机检须同步命令帮助描述与 CLI 快照，同一批落盘，避免能力与可见文案脱节。
  - 发布前跑 `node dist/cli.js skill lint` 与 `node dist/cli.js release audit`；变更已跑 `pnpm verify` 全绿，并按 `AGENTS.md` 的 8 面逐面复核。
- **理由**：维护者流程属本包特有、不随包分发；留在 `AGENTS.md` 会与技能规范重复并漂移（description 三段式条目曾与 `fxri-writing-skill` 冲突）。
- **配套**：`AGENTS.md`「维护者发布前核对」只留指针；技能写法以 `fxri-writing-skill` 为准。

## C-86. 技能版本变更的触达面

改技能内容或递增技能版本后，影响范围须登记两张技能表。

- **要求**：`toolkit skill bump` 会同步 `skills/README.md` 与 `docs/guide/skills.md`；任何技能内容变更都要把这两个文件写进任务档「文档触达」，否则 `pnpm check:derived` 报未登记触达面。
- **反例**：只登记 `SKILL.md` 与 references，漏掉两张技能表，归档前才发现派生自检告警。
- **理由**：版本双写位与技能表同源生成，漏登记会让提交缺文件、派生自检长期告警。

## C-87. 交付资产命名与体量治理

任务文件名与技能入口的命名、体量遵循可机检的单一判据，不靠人工记忆压缩。

- **要求**：
  - 任务文件名简述由标题单源派生：保留 24 字符上限、按码点截断不拆代理对、截断时建档告警；owner 含连字符时按 owner 精确解析文件名段；历史归档不改。
  - 随包技能入口须在 8000 字符告警线与 12000 字符硬上限内；超限时整节下沉 references、入口只留指针，不压缩词句，并递增技能版本同步技能表。
  - 同类规则以可加载载体为真源（任务规范与技能编写技能），本公约只留路由与通用要求，不写一次性会话流水账。
- **反例**：按 UTF-16 长度截断文件名；技能入口超限后压缩词句；把新判据只写在会话回复或任务档中。
- **理由**：任务名归档后固化，技能入口影响加载预算；判据单一可机检，避免同类问题反复。
- **配套**：细则见 `SPEC.md`、`skills/fxri-plan-task/SKILL.md` 与 `skills/fxri-writing-skill/SKILL.md`。
