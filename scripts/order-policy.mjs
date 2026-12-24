// 排序台账：每个清单声明自己的维度、校验方式与依据（C-70 单一事实源）
// auto：由 check-order 机检；manual：按约定或相关度人工维护并在此登记依据；generated：生成器或工具决定
// 新增清单时先在此登记；没有登记的面视为流程缺陷，而不是默认按字母排
export const ORDER_POLICY = [
  { id: "command-domains", surface: "命令域（注册表 / 顶层帮助 / 命令总览 / 能力矩阵）", dimension: "发现序", check: "auto", basis: "用户旅程固定域序，DOMAIN_ORDER 单一声明" },
  { id: "subcommands", surface: "域内子命令（帮助与注册表）", dimension: "参考序", check: "auto", basis: "按名称字典序，参考 Docker / kubectl 帮助" },
  { id: "concept-catalog", surface: "概念目录与概念页", dimension: "参考序", check: "auto", basis: "分类序 + 名称拼音序" },
  { id: "skill-tables", surface: "技能表两处", dimension: "参考序", check: "auto", basis: "按名称升序，两处同序" },
  { id: "charter-index", surface: "公约索引", dimension: "参考序", check: "auto", basis: "C-id 数值升序" },
  { id: "charter-volumes", surface: "公约分册条文", dimension: "参考序", check: "manual", basis: "C-id 数值升序；由 charter status / task check 共用判据机检，check-order 不重复解析" },
  { id: "reference-registry", surface: "参考实现注册表", dimension: "参考序", check: "auto", basis: "按概念 id 升序" },
  { id: "config-keys", surface: "配置键表", dimension: "参考序", check: "auto", basis: "按域分组，组内键升序；默认值表与定义表同序" },
  { id: "env-vars", surface: "环境变量表", dimension: "参考序", check: "auto", basis: "按变量名升序" },
  { id: "agent-registry", surface: "schemas/agents.json 的 agent 注册表", dimension: "参考序", check: "manual", basis: "按 agent name 升序；注册表是唯一事实源，文档与代码不另排" },
  { id: "doc-indexes", surface: "文档索引", dimension: "主题序", check: "manual", basis: "取侧栏遍历顺序的子序列（C-69）；链接形态多样，不机检" },
  { id: "site-nav", surface: "文档站导航与首页卡片", dimension: "主题序", check: "manual", basis: "按读者任务分组，组序在页面声明" },
  { id: "glossary", surface: "词汇表", dimension: "主题序", check: "manual", basis: "纯中文术语无跨平台稳定键，组内追加" },
  { id: "ruleset", surface: "规则模块与预设", dimension: "主题序", check: "manual", basis: "组合顺序影响用户复制的规则快照，保持不变" },
  { id: "package-meta", surface: "package.json 字段 / keywords / files / scripts / exports / bin", dimension: "相关度与格式约定", check: "manual", basis: "按发布相关度与社区约定，不套字母序" },
  { id: "skill-families", surface: "技能族与族内技能", dimension: "相关度序", check: "manual", basis: "按工作流顺序：规划 → 发版 → 写作 → 基座 → 测试" },
  { id: "exports", surface: "src/index.ts 导出", dimension: "主题序", check: "manual", basis: "按域分组，保持公共 API 可读" },
  { id: "changelog", surface: "CHANGELOG 与归档块", dimension: "时间序", check: "generated", basis: "版本倒序 / 完成时间降序，由工具写入" },
  { id: "derived-artifacts", surface: "规则页 / 升级对照 / 候选目录 / 退出码表 / 快照", dimension: "生成序", check: "generated", basis: "生成器决定，禁止手排" },
]
