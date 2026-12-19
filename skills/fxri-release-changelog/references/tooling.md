# 可选加速（不构成依赖）

> 由 `../SKILL.md` 按需加载。

> 核心流程不依赖工具：可用时加速，不可用时按各步手工继续，不安装、不阻塞。

⚠️ 工具入口：先看项目根（或工作区根）是否存在 `node_modules/.bin/toolkit`（Windows 含 `.cmd` / `.ps1`）：
- 存在 → 按项目包管理器用项目内入口：pnpm 用 `pnpm exec toolkit <命令>`，npm 用 `npx toolkit <命令>`，Yarn 用 `yarn toolkit <命令>`（项目内版本优先）
- 不存在 → 直接用 `toolkit <命令>`（全局安装，官方推荐）；可先 `toolkit --help` 确认工具存在
- 两者都不可用即未安装：按各步手工继续，**不安装、不阻塞**

下列命令中的 `toolkit` 按选定的前缀执行：
- `toolkit release changeset add`：创建变更集（等价 changeset）
- `toolkit release bump`：发版并按项目语言格式化分组标题
- `toolkit release audit`：扫描待发布变更集，列出同对象「新增 + 修改 / 修复 / 优化」候选（只提示，不自动改写）
- `toolkit release synthesize --draft`：按能力主题聚类变更集，输出主题草案、噪声候选与超限提示（只读，不改写）
- `toolkit release check`：检查最新版本块的三段式结构、版本意图与过程性内容，失败设非零退出码（只读）
- `toolkit release changelog`：默认只剥离类型前缀并格式化；`--history` 追溯归组既有版本块
- `toolkit release changelog --history`：连带追溯改写历史版本块（用户主动要求修正历史块时才加，默认不动）
- `toolkit release bump --lang <语言>`：切换输出语言（内置 zh / en，其余可配置扩展）
- `toolkit task check`：扫 `.changeset/` 下待发布变更集并逐文件报出缺前缀条目与未加 `- ` 标记的裸行（流程第 1 步的早期自查入口，归档前的 `task check` 即含此项）
- `toolkit skill install` / `toolkit skill status`：把本包 fxri-*技能分发到目标技能目录（`--scope` 缺省按 CLI 安装位置自动判定全局面 / 项目面；项目面真源落 `<仓库根>/.agents/skills/`、其余候选目录落入口薄壳，随仓库入库后队友 clone 即用）/ 查看链接、副本与项目面现场（技能随包同源分发，与 CLI 同一发布批次；技能内容版本独立编号，`skill status` 会打印各技能真源版本）
- 关键路径用严格开关把工具缺失转为失败；非关键路径降级并提示，不静默。
