// 工作区 agent 取值：从统一注册表 workspace 适配器派生，保留旧别名映射
import { agentLabel, listTargets, type WorkspaceAdapter } from "../agent/registry"

export type WorkspaceAgent = "trae" | "claude-code" | "codex" | "github-copilot" | "gemini-cli" | "generic"

// 显式 --agent 允许的取值：旧别名归一到规范名
export const WORKSPACE_AGENT_ALIASES: Record<string, WorkspaceAgent> = {
  trae: "trae",
  "trae-cn": "trae",
  claude: "claude-code",
  "claude-code": "claude-code",
  codex: "codex",
  copilot: "github-copilot",
  "github-copilot": "github-copilot",
  gemini: "gemini-cli",
  "gemini-cli": "gemini-cli",
  generic: "generic",
}

// 显式取值帮助文案与配置枚举共用：规范名 + 旧别名
export const WORKSPACE_AGENT_VALUES = [
  "trae",
  "trae-cn",
  "claude",
  "claude-code",
  "codex",
  "copilot",
  "github-copilot",
  "gemini",
  "gemini-cli",
  "generic",
]

// 工作区薄指针目标：从统一注册表 workspace 适配器派生；AGENTS.md 为根路由壳本身，不写薄指针
export function workspacePointerTarget(agent: string): { file: string | null; label: string } {
  const normalized = WORKSPACE_AGENT_ALIASES[agent] ?? agent
  const target = listTargets<WorkspaceAdapter>("workspace").find((item) => item.agents.includes(normalized))
  const label = agentLabel(normalized)
  if (!target) return { file: null, label }
  return { file: target.path === "AGENTS.md" ? null : target.path, label }
}
