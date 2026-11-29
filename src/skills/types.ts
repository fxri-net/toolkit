// 技能分发的公共类型与常量：模块间共享的契约集中在此，避免各处重复声明导致口径漂移
import { FALLBACK_SKILL_DIR } from "../conventions/entry"
import type { ContractVersion } from "../contract-version"

// 本包名：从模块位置向上定位包根，npm / pnpm / yarn / bun 装的都通用，不依赖 pnpm root -g 之类猜路径
export const PKG_NAME = "@fxri/toolkit"
// 技能标识文件：目录内含该文件才计为一个技能
export const SKILL_ENTRY = "SKILL.md"
// 主目标：上游 canonical 目录（多家 agent 共读），与下方表中 .agents/skills 条目同路径，靠去重合并
export const CANONICAL_DIR = ".agents/skills"
// 主目标显示名：解析与反查共用一份，避免两处字面量漂移
export const CANONICAL_LABEL = "canonical（多家 agent 共读）"
// 主目标稳定名：写入 skillInstall.targets 时代表 canonical 目录
export const CANONICAL_TARGET_NAME = "canonical"
// 历史落点：Codex / Pi 改为 canonical 共读前的全局分发目录；升级前的产物与状态登记可能仍留在用户机器上
export const LEGACY_SKILL_DIRS: Array<{ dir: string; label: string }> = [
  { dir: ".codex/skills", label: "Codex（历史落点）" },
  { dir: ".pi/agent/skills", label: "Pi（历史落点）" },
]
// 状态文件名：与上游 .skill-lock.json 分开命名，避免互相覆盖
export const SKILLS_STATE_FILE = ".toolkit-skills.json"
// 状态文件格式标识与当前 schema 版本：单文件新结构，不做旧版兼容（旧结构读取时一次性导入）
export const STATE_FORMAT = "fxri.toolkit.skills-state"
// 技能状态文件契约版本：独立升版，与清单格式等契约互不联动
export const STATE_SCHEMA_VERSION: ContractVersion = "1.0"
// 内置技能来源名：本任务只支持包内源，外部来源由后续能力扩展
export const BUILTIN_SOURCE = "toolkit"
// 项目侧真源目录（仓库根相对、posix 分隔）：完整副本只此一份，其余候选目录放薄壳指向它
export const PROJECT_SOURCE_DIR = FALLBACK_SKILL_DIR
// 项目态归属账目录与文件名（仓库根相对、posix 分隔）
export const PROJECT_STATE_DIR = ".toolkit"
export const PROJECT_STATE_FILE = "state.json"

// 目标类型：primary 主目标 / agent 快照表内 agent 目录 / custom 用户 --dir 指定
export type TargetKind = "primary" | "agent" | "custom"
// 产物类型：link 软链（指向真源）/ copy 副本 / shell 项目面入口薄壳 / gate 内容闸门入口壳
export type ArtifactMode = "link" | "copy"
// 状态文件里的产物模式：项目面薄壳单列 shell，内容闸门入口壳单列 gate
export type StateMode = ArtifactMode | "shell" | "gate"
// 技能分层枚举：core 必装、不可取消；optional 可选，缺省按 optional 处理
export const SKILL_TIERS = ["core", "optional"] as const
export type SkillTier = (typeof SKILL_TIERS)[number]

// 技能形态枚举：写 frontmatter metadata.type，lint 与文档共用同一份取值
export const SKILL_TYPE_VALUES = ["profile", "practice", "template"] as const
export type SkillType = (typeof SKILL_TYPE_VALUES)[number]

// 内容闸门接管规则：include / exclude 为技能名模式（glob 或 re:），排除优先
export interface GateRules {
  include: string[]
  exclude: string[]
}

// 内置 agent 全局技能目录快照：改编自 vercel-labs/skills 的 src/agents.ts
// （MIT，Copyright (c) 2026 Vercel, Inc.，https://github.com/vercel-labs/skills）；另补本地核实的 DeepSeek Harness
// dir 相对用户 home；dirEnv 指定改写 dir 首段的环境变量（如 CLAUDE_CONFIG_DIR）；detect 为额外存在性判据（相对 home 或绝对路径）
// detectEnv 为仅用于探测的环境变量：键为变量名、值为相对变量值的路径后缀（空串表示变量值本身）
// viaCanonical 标记该 agent 全局读取的就是 canonical 目录：共享主目标、无需单独写入，status 需单列呈现
export interface AgentEntry {
  name: string
  label: string
  dir: string
  dirEnv?: string
  detect?: string[]
  detectEnv?: Record<string, string>
  viaCanonical?: boolean
}

export const AGENT_SKILL_DIRS: AgentEntry[] = [
  { name: "aider-desk", label: "AiderDesk", dir: ".aider-desk/skills" },
  { name: "amp", label: "Amp", dir: ".config/agents/skills", dirEnv: "XDG_CONFIG_HOME", detect: [".config/amp"] },
  { name: "antigravity", label: "Antigravity", dir: ".gemini/antigravity/skills" },
  { name: "antigravity-cli", label: "Antigravity CLI", dir: ".gemini/antigravity-cli/skills" },
  { name: "astrbot", label: "AstrBot", dir: ".astrbot/data/skills", detect: [".astrbot"] },
  { name: "autohand-code", label: "Autohand Code CLI", dir: ".autohand/skills", dirEnv: "AUTOHAND_HOME" },
  { name: "augment", label: "Augment", dir: ".augment/skills" },
  { name: "bob", label: "IBM Bob", dir: ".bob/skills" },
  { name: "claude-code", label: "Claude Code", dir: ".claude/skills", dirEnv: "CLAUDE_CONFIG_DIR" },
  { name: "openclaw", label: "OpenClaw", dir: ".openclaw/skills", detect: [".openclaw", ".clawdbot", ".moltbot"] },
  { name: "cline", label: "Cline", dir: CANONICAL_DIR, viaCanonical: true, detect: [".cline"] },
  { name: "codearts-agent", label: "CodeArts Agent", dir: ".codeartsdoer/skills" },
  { name: "codebuddy", label: "CodeBuddy", dir: ".codebuddy/skills" },
  { name: "codemaker", label: "Codemaker", dir: ".codemaker/skills" },
  { name: "codestudio", label: "Code Studio", dir: ".codestudio/skills" },
  { name: "codex", label: "Codex", dir: CANONICAL_DIR, viaCanonical: true, detect: [".codex", "/etc/codex"], detectEnv: { CODEX_HOME: "" } },
  { name: "command-code", label: "Command Code", dir: ".commandcode/skills" },
  { name: "continue", label: "Continue", dir: ".continue/skills" },
  { name: "cortex", label: "Cortex Code", dir: ".snowflake/cortex/skills" },
  { name: "crush", label: "Crush", dir: ".config/crush/skills" },
  { name: "cursor", label: "Cursor", dir: ".cursor/skills" },
  { name: "deepagents", label: "Deep Agents", dir: ".deepagents/agent/skills", detect: [".deepagents"] },
  { name: "deepseek-harness", label: "DeepSeek Harness", dir: CANONICAL_DIR, viaCanonical: true, detect: [".dsh"] },
  { name: "devin", label: "Devin for Terminal", dir: ".config/devin/skills", dirEnv: "XDG_CONFIG_HOME" },
  { name: "dexto", label: "Dexto", dir: CANONICAL_DIR, viaCanonical: true, detect: [".dexto"] },
  { name: "droid", label: "Droid", dir: ".factory/skills" },
  { name: "firebender", label: "Firebender", dir: ".firebender/skills" },
  { name: "forgecode", label: "ForgeCode", dir: ".forge/skills" },
  // fx 例外：上游虽读 canonical，但其自身仍保留 .fx/skills 根，落点照本地实现，勿按漂移处理
  { name: "fx", label: "fx", dir: ".fx/skills" },
  { name: "gemini-cli", label: "Gemini CLI", dir: ".gemini/skills" },
  { name: "github-copilot", label: "GitHub Copilot", dir: ".copilot/skills" },
  { name: "goose", label: "Goose", dir: ".config/goose/skills", dirEnv: "XDG_CONFIG_HOME" },
  { name: "grok", label: "Grok Build", dir: ".grok/skills", dirEnv: "GROK_HOME" },
  { name: "hermes-agent", label: "Hermes Agent", dir: ".hermes/skills", dirEnv: "HERMES_HOME" },
  { name: "inference-sh", label: "inference.sh", dir: ".inferencesh/skills" },
  { name: "jazz", label: "Jazz", dir: ".jazz/skills" },
  { name: "junie", label: "Junie", dir: ".junie/skills" },
  { name: "iflow-cli", label: "iFlow CLI", dir: ".iflow/skills" },
  { name: "kilo", label: "Kilo Code", dir: ".kilo/skills", detect: [".kilo", ".kilocode"] },
  { name: "kimchi", label: "Kimchi", dir: ".config/kimchi/harness/skills", detect: [".config/kimchi"] },
  { name: "kimi-code-cli", label: "Kimi Code CLI", dir: CANONICAL_DIR, viaCanonical: true, detect: [".kimi-code", ".kimi"] },
  { name: "kiro-cli", label: "Kiro CLI", dir: ".kiro/skills" },
  { name: "kode", label: "Kode", dir: ".kode/skills" },
  { name: "lingma", label: "Lingma", dir: ".lingma/skills" },
  { name: "loaf", label: "Loaf", dir: CANONICAL_DIR, viaCanonical: true, detect: [".loaf"] },
  { name: "mcpjam", label: "MCPJam", dir: ".mcpjam/skills" },
  { name: "minimax-code", label: "MiniMax Code", dir: ".minimax/skills", detect: [".minimax", "/Applications/MiniMax Code.app"] },
  { name: "mistral-vibe", label: "Mistral Vibe", dir: ".vibe/skills", dirEnv: "VIBE_HOME" },
  { name: "moxby", label: "Moxby", dir: ".moxby/skills" },
  { name: "mux", label: "Mux", dir: ".mux/skills" },
  { name: "opencode", label: "OpenCode", dir: ".config/opencode/skills", dirEnv: "XDG_CONFIG_HOME" },
  { name: "openhands", label: "OpenHands", dir: ".openhands/skills" },
  { name: "ona", label: "Ona", dir: ".ona/skills" },
  { name: "pi", label: "Pi", dir: CANONICAL_DIR, viaCanonical: true, detect: [".pi/agent"] },
  { name: "posit-assistant", label: "Posit Assistant", dir: ".posit/assistant/skills", detect: [".posit/assistant", ".positai"] },
  { name: "qoder", label: "Qoder", dir: ".qoder/skills" },
  { name: "qoder-cn", label: "Qoder CN", dir: ".qoder-cn/skills" },
  { name: "qwen-code", label: "Qwen Code", dir: ".qwen/skills" },
  { name: "replit", label: "Replit", dir: ".config/agents/skills", dirEnv: "XDG_CONFIG_HOME" },
  { name: "reasonix", label: "Reasonix", dir: ".reasonix/skills" },
  { name: "rovodev", label: "Rovo Dev", dir: ".rovodev/skills" },
  { name: "roo", label: "Roo Code", dir: ".roo/skills" },
  { name: "sarvam-code", label: "Sarvam Code", dir: CANONICAL_DIR, viaCanonical: true, detect: [".sarvam"], detectEnv: { SARVAM_HOME: "" } },
  { name: "tabnine-cli", label: "Tabnine CLI", dir: ".tabnine/agent/skills", detect: [".tabnine"] },
  { name: "terramind", label: "Terramind", dir: ".terramind/skills" },
  { name: "tinycloud", label: "Tinycloud", dir: ".tinycloud/skills" },
  { name: "trae", label: "Trae", dir: ".trae/skills" },
  { name: "trae-cn", label: "Trae CN", dir: ".trae-cn/skills" },
  { name: "warp", label: "Warp", dir: CANONICAL_DIR, viaCanonical: true, detect: [".warp"] },
  { name: "windsurf", label: "Windsurf", dir: ".codeium/windsurf/skills" },
  {
    name: "zed",
    label: "Zed",
    dir: CANONICAL_DIR,
    viaCanonical: true,
    detect: [".config/zed"],
    detectEnv: { XDG_CONFIG_HOME: "zed", APPDATA: "Zed", FLATPAK_XDG_CONFIG_HOME: "zed" },
  },
  { name: "zcode", label: "ZCode", dir: ".zcode/skills", detect: [".zcode", "/Applications/ZCode.app"] },
  { name: "zencoder", label: "Zencoder", dir: ".zencoder/skills" },
  { name: "zenflow", label: "Zenflow", dir: ".zencoder/skills" },
  { name: "neovate", label: "Neovate", dir: ".neovate/skills" },
  { name: "pochi", label: "Pochi", dir: ".pochi/skills" },
  { name: "adal", label: "AdaL", dir: ".adal/skills" },
  { name: "universal", label: "Universal", dir: ".config/agents/skills", dirEnv: "XDG_CONFIG_HOME" },
]

// 技能安装模式：skills 保持 core 必装；package 纯包管理器，允许零选择
export type SkillsMode = "skills" | "package"

// 包内技能（含 SKILL.md 的目录才算）
export interface PackageSkill {
  name: string
  dir: string
  // SKILL.md frontmatter description：供选择列表与 list 展示，缺省为空
  description?: string
  // SKILL.md frontmatter metadata.version；未声明版本时为空串（兼容第三方技能）
  version: string
  // SKILL.md frontmatter metadata.tier；缺省按 optional
  tier: SkillTier
  // SKILL.md frontmatter metadata.requires；缺省为空数组
  requires: string[]
  // 曾用名：SKILL.md frontmatter metadata.previousNames 或清单条目 previousNames，供改名后迁移选择集与状态
  previousNames: string[]
  // 内容闸门退出声明：metadata.gate 为 false 时不接管；缺省随全局规则
  gate?: boolean
  // 技能包默认分发形态：metadata.delivery，仅认 full / gated；缺省随策略与全局默认
  delivery?: "full" | "gated"
}

// 统一技能条目：内置源与外部来源共用同一视图，安装 / 选择 / 状态按此遍历
export interface SkillItem extends PackageSkill {
  // 来源名：内置源固定 toolkit，外部来源取 --save 名或目录派生名
  source: string
  sourceKind: "builtin" | "local"
  sourceRoot: string
  // 远程来源的规范化地址与 ref；本地来源为空
  sourceUrl?: string
  sourceRef?: string
  // 临时来源只写本次安装（副本），不登记配置
  temporary: boolean
  // 软链指向：内置源锚在 pnpm 稳定入口，外部来源指向技能真源目录
  linkTarget: string
}

// 技能版本双写位不一致条目：frontmatter 声明值与正文声明值（正文未声明时为空串）
export interface SkillVersionMismatch {
  name: string
  frontmatter: string
  body: string
}

// 解析后的目标目录
export interface SkillTarget {
  // 目标稳定名：主目标 canonical，agent 目录取快照表 name，--dir 自定义目录为空串（不参与长期选择）
  name: string
  dir: string
  label: string
  kind: TargetKind
  // 是否可作为写入目标：主目标与 --dir 恒真；agent 目录要求其配置目录已存在，避免凭空造目录
  available: boolean
  dirExists: boolean
}

// 待收敛项：现场与目标形态不一致、可由 install 自动修复的条目
export interface PendingConvergence {
  name: string
  dir: string
  target: "full" | "gated" | "off"
  action: "full" | "shell" | "clean"
}

// 单个技能的现场状态：not-selected 不进报告，installed-unselected 单列提示、不计入 problems
export type SkillItemState =
  | "link"
  | "dangling"
  | "wrong"
  | "copy"
  | "copy-drift"
  | "gate"
  | "gate-drift"
  // 现场产物形态与目标分发形态不一致（如目标入口壳但现场是全文）
  | "form-drift"
  // 目标形态为 off，现场仍有本包残留（不参与缺失统计，用 install --prune 清理）
  | "residue"
  | "missing"
  | "conflict"
  | "not-selected"
  | "installed-unselected"

export interface SkillStatusItem {
  name: string
  state: SkillItemState
  // 真源声明版本（与现场状态无关），供与旧会话上下文中已加载的技能内容比对
  version: string
  // 所属来源名（内置源为 toolkit）
  source: string
}

// 来源清单：status 按来源分组呈现
export interface SkillSourceStatus {
  name: string
  kind: "builtin" | "local"
  root: string
  url?: string
  ref?: string
  version: string
  temporary: boolean
  skills: string[]
}

export interface TargetStatus {
  dir: string
  label: string
  kind: TargetKind
  available: boolean
  dirExists: boolean
  recorded: boolean
  // 是否在本次目标选择集内；未选择的既有产物单列 installed-unselected
  selected: boolean
  items: SkillStatusItem[]
}

// 经 canonical 共读的 agent：本机已安装、全局读取的就是主目标目录，共享同一份产物、无需单独写入
export interface CanonicalReader {
  name: string
  label: string
}

export interface SkillsStatusReport {
  source: string
  skills: string[]
  // 当前生效的安装模式
  mode: SkillsMode
  // 内容闸门是否开启（旧键口径，保留供兼容消费）
  gate: boolean
  // 旧键接管规则（兼容字段；开关关闭时仍给出默认值，新消费方用 delivery）
  gateRules: GateRules
  // 本次选择集按分发形态推导的计数：全文 / 入口壳 / 不安装
  delivery: Record<"full" | "gated" | "off", number>
  // 待收敛项：可由 install 自动修复的现场偏差
  pending: PendingConvergence[]
  // 本次生效的技能选择集（未保存过选择时按模式默认处理）
  selection: string[]
  // 本次生效的目标选择集（canonical / agent name；空数组表示沿用全部可用目标）
  targetSelection: string[]
  // 来源清单（内置源 + 已登记永久来源 + 状态中的临时来源）
  sources: SkillSourceStatus[]
  // 各技能真源版本，作为「会话上下文已过期」判定的磁盘基准值
  skillVersions: Record<string, string>
  // 版本取自状态登记（来源真源不可读）的技能名：消费方需标注，勿当真源版本使用
  skillVersionsFromState: string[]
  // 版本双写位（frontmatter / 正文）不一致的技能，供软告警提示同步递增
  versionMismatches: SkillVersionMismatch[]
  stateFile: string
  stateExists: boolean
  targets: TargetStatus[]
  // 自定义全局目标的回收风险提示：仅提示，不改变安装 / 卸载行为
  targetWarnings: Array<{ dir: string; label: string; message: string }>
  pendingAgents: Array<{ dir: string; label: string }>
  // 本机已安装的 canonical 共读 agent：它们与主目标同路径，写入目标里看不到，需单列呈现
  canonicalReaders: CanonicalReader[]
  // 历史落点残留：状态文件有登记、目录仍在、且已不是当前分发目标，提示可清理（不自动删除）
  legacyTargets: Array<{ dir: string; label: string }>
}

export interface TargetInstallResult {
  dir: string
  label: string
  kind: TargetKind
  created: string[]
  updated: string[]
  skipped: string[]
  conflicts: string[]
  failed: Array<{ name: string; reason: string }>
  // 链接创建失败后降级为副本的记录（含失败原因，不静默）
  degraded: Array<{ name: string; reason: string }>
  // 本次运行后该目标下本包产物的最终形态，用于写入状态文件
  links: string[]
  copies: string[]
  // 内容闸门入口壳（只含 SKILL.md）
  gates: string[]
  // --prune 清理掉的未选择产物
  pruned: string[]
  // 曾用名迁移：旧名 → 新名（改名后旧产物已按归属清理）
  migrated: Array<{ from: string; to: string }>
}

export interface InstallReport {
  source: string
  skills: string[]
  selection: string[]
  mode: SkillsMode
  // 本次写入的目标名（canonical / agent name）；--dir 自定义目录不计入
  targetSelection: string[]
  targets: TargetInstallResult[]
  skippedTargets: Array<{ dir: string; label: string }>
  stateFile: string
  // 本次选择技能的真源版本（含外部来源；未声明版本为空串）
  versions: Record<string, string>
  // 本次重建 / 更新造成的版本变化
  transitions: Array<{ name: string; from: string; to: string }>
  // 未声明 metadata.version 的技能：不参与版本更新提示
  missingVersions: string[]
}

export interface RemoveResult {
  dir: string
  // 目标显示名，与 install / status 报告同口径；表外目标（自定义 --dir）为 null，打印时回落路径
  label: string | null
  removed: string[]
  missing: string[]
  // 指向其他位置或内容与本包不一致，出于安全跳过，交人工确认
  skippedForeign: string[]
  // 清理后目标目录变为空并被一并回收（仅实际执行且目录确已清空时为真）
  dirReclaimed: boolean
}

export interface SkillsRemoveReport {
  stateFile: string
  stateExists: boolean
  targets: RemoveResult[]
  stateRemoved: boolean
}

// 状态文件条目：按目标目录记录本包写入的技能及其形态
export interface SkillStateEntry {
  name: string
  version: string
  mode: StateMode
  // 安装时的简介摘要：来源不可用时 list 仍能展示；旧账缺失按未记录处理
  summary?: string
}

export interface SkillStateTarget {
  // 目标稳定标识：主目标为 primary，其余按「类型 + 路径」派生，供后续 agent 选择能力复用
  id: string
  dir: string
  label: string
  kind: TargetKind | "source" | "shell"
  entries: SkillStateEntry[]
}

// 单个技能来源的登记：内置源固定 toolkit；外部来源记录根目录与临时标记
export interface SkillStateSource {
  kind: string
  version: string
  temporary: boolean
  // 来源根目录：内置源为包根，本地外部来源为其绝对路径；远程来源项目面为空串
  root: string
  // 远程来源地址与 ref；本地来源为空
  url?: string
  ref?: string
  targets: SkillStateTarget[]
}

export interface SkillsState {
  format: typeof STATE_FORMAT
  schemaVersion: typeof STATE_SCHEMA_VERSION
  updatedAt: string
  sources: Record<string, SkillStateSource>
}

// 技能作用域：project 走项目侧（仓库内唯一真源副本 + 各候选目录薄壳），global 走全局（软链 / 副本到各 agent 全局目录）
export type SkillScope = "project" | "global"

// 项目侧目标：真源恒为 <repo>/.agents/skills；薄壳落在其余已存在的项目级技能目录
export interface ProjectTargets {
  // 项目根绝对路径
  root: string
  // 真源目录（仓库根相对、posix 分隔）
  sourceDir: string
  // 薄壳目录（仓库根相对、posix 分隔）
  shellDirs: string[]
  // 未命中的候选目录（仓库根相对、posix 分隔）：该 agent 目录尚不在库，需要时可按需补齐
  missingDirs: string[]
}

// 项目侧某目录的逐技能写入结果（真源目录与各薄壳目录共用同一结构）
export interface ProjectDirResult {
  dir: string
  created: string[]
  updated: string[]
  skipped: string[]
  conflicts: string[]
  failed: Array<{ name: string; reason: string }>
  // 本次写入的入口壳（gated 形态），供报告区分薄壳与内容闸门壳
  gates: string[]
  // --prune 清理掉的未选择产物
  pruned: string[]
}

export interface ProjectInstallReport {
  root: string
  skills: string[]
  selection: string[]
  mode: SkillsMode
  // 本次写入的薄壳目录（仓库根相对）
  targetSelection: string[]
  source: ProjectDirResult
  shells: ProjectDirResult[]
  // 未命中的候选目录（仓库根相对）：该 agent 目录尚不在库，需要时可按需补齐
  missingDirs: string[]
  // 落在仓库之外被剔除的 --dir 取值（按「降级不静默」告警，不静默丢弃）
  ignoredDirs: string[]
  stateFile: string
}

// 项目侧逐项状态：installed-unselected 表示未选择但已有本包产物，单列提示、不计入 problems
// residue 表示目标形态为 off，现场仍有本包残留（不参与缺失统计，用 install --prune 清理）
export type ProjectItemState = "ready" | "drift" | "conflict" | "missing" | "not-selected" | "installed-unselected" | "residue"

export interface ProjectSkillItem {
  name: string
  state: ProjectItemState
  // 真源声明版本，与全局 status 同口径供「会话上下文已过期」判定
  version: string
  // 所属来源名（内置源为 toolkit）
  source: string
}

// 项目侧单目录状态：kind 区分真源目录（完整副本）与薄壳目录（指向真源）
export interface ProjectDirStatus {
  dir: string
  kind: "source" | "shell"
  // 薄壳目录是否在本次目标选择集内；未选择目录的既有产物单列 installed-unselected
  selected: boolean
  items: ProjectSkillItem[]
}

export interface ProjectStatusReport {
  root: string
  sourceDir: string
  skills: string[]
  mode: SkillsMode
  // 本次选择集按分发形态推导的计数：全文 / 入口壳 / 不安装
  delivery: Record<"full" | "gated" | "off", number>
  // 待收敛项：可由 install --scope project 自动修复的现场偏差
  pending: PendingConvergence[]
  selection: string[]
  // 本次生效的项目薄壳目录选择集（仓库根相对；未保存过选择时为空数组，表示沿用全部已存在候选目录）
  targetSelection: string[]
  sources: SkillSourceStatus[]
  skillVersions: Record<string, string>
  // 版本取自状态登记（真源不可读）的技能名
  skillVersionsFromState: string[]
  versionMismatches: SkillVersionMismatch[]
  stateFile: string
  stateExists: boolean
  // 项目面是否已启用技能副本（有归属账或项目层选择集）；未启用时默认名单只作预览，不计缺失与待收敛
  enabled: boolean
  dirs: ProjectDirStatus[]
  // 未命中的候选目录（仓库根相对）：该 agent 目录尚不在库，需要时可按需补齐
  missingDirs: string[]
}

// 项目侧单目录卸载结果
export interface ProjectRemoveResult {
  dir: string
  kind: "source" | "shell"
  removed: string[]
  missing: string[]
  // 内容与真源不一致或非本包产物（如薄壳标记缺失），出于安全跳过，交人工确认
  skippedForeign: string[]
}

export interface ProjectRemoveReport {
  root: string
  stateFile: string
  stateExists: boolean
  sourceDir: string
  dirs: ProjectRemoveResult[]
  // 清理后变为空并被一并回收的目录（仓库根相对）
  reclaimed: string[]
  stateRemoved: boolean
}
