// 旧环境变量名提示：旧名不再读取，命中时只在 stderr 提示一次，避免升级后取值被静默丢弃（C-26 / C-45）
import {
  ENV_CHECK_WARN,
  ENV_DEBUG_UPDATE_CHECK,
  ENV_NO_UPDATE_CHECK,
  ENV_REDACT,
  ENV_USAGE_AGENT,
  ENV_USAGE_DIR,
  ENV_USAGE_NO_WORKER,
  ENV_USAGE_SESSION,
} from "./env"

export interface LegacyEnvName {
  // 已废弃的旧名
  legacy: string
  // 当前使用的 FX_TOOLKIT_ 新名
  current: string
}

// 旧名 → 新名对照：名称统一前发布过的两代产品前缀
export const LEGACY_ENV_NAMES: readonly LegacyEnvName[] = [
  { legacy: "FX_REDACT", current: ENV_REDACT },
  { legacy: "FX_CHECK_WARN", current: ENV_CHECK_WARN },
  { legacy: "FX_NO_UPDATE_CHECK", current: ENV_NO_UPDATE_CHECK },
  { legacy: "FX_DEBUG_UPDATE_CHECK", current: ENV_DEBUG_UPDATE_CHECK },
  { legacy: "TOOLKIT_TELEMETRY_DIR", current: ENV_USAGE_DIR },
  { legacy: "TOOLKIT_USAGE_DIR", current: ENV_USAGE_DIR },
  { legacy: "TOOLKIT_USAGE_AGENT", current: ENV_USAGE_AGENT },
  { legacy: "TOOLKIT_USAGE_NO_WORKER", current: ENV_USAGE_NO_WORKER },
  { legacy: "TOOLKIT_USAGE_SESSION", current: ENV_USAGE_SESSION },
]

// 旧名命中检测：仅在旧名有值且新名为空时算命中——两者同时设置说明用户已迁移
// 返回本次命中的旧名供 config status 展示；加载期不再逐命令告警，不读取旧值、不影响任何生效逻辑
export function warnLegacyEnvOnce(env: NodeJS.ProcessEnv = process.env): string[] {
  const hits: string[] = []
  for (const { legacy, current } of LEGACY_ENV_NAMES) {
    const legacyValue = env[legacy]
    if (legacyValue === undefined || legacyValue === "") continue
    const currentValue = env[current]
    if (currentValue !== undefined && currentValue !== "") continue
    hits.push(legacy)
  }
  return hits
}

// 测试用：保留入口，提示已收敛到 config status，无进程内状态需要清理
export function resetLegacyEnvWarnings(): void {}
