// 工作区 agent 取值：配置键、命令 help 与检测共用同一份清单
export type WorkspaceAgent = "trae" | "claude" | "codex" | "copilot" | "gemini" | "generic"

// 显式 --agent 允许的取值：trae-cn 与 claude-code 归一到同族
export const WORKSPACE_AGENT_ALIASES: Record<string, WorkspaceAgent> = {
  trae: "trae",
  "trae-cn": "trae",
  claude: "claude",
  "claude-code": "claude",
  codex: "codex",
  copilot: "copilot",
  gemini: "gemini",
  generic: "generic",
}

// 显式取值帮助文案与配置枚举共用
export const WORKSPACE_AGENT_VALUES = ["trae", "trae-cn", "claude", "codex", "copilot", "gemini", "generic"]
