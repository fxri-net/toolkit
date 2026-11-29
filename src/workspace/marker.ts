// 工作区容器标记：显式声明“此目录是容器不是项目”，用于根目录带 .git 但仍要发现下级项目的场景
// 只按起点目录精确命中读取；不参与配置继承，也不加入项目标志列表
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { contractVersionState, type ContractVersion } from "../contract-version"

export const WORKSPACE_MARKER_FILE = ".toolkit-workspace.json"
export const WORKSPACE_MARKER_SCHEMA_VERSION: ContractVersion = "1.0"

export interface WorkspaceMarkerState {
  present: boolean
  valid: boolean
  schemaVersion: string | null
  reason?: string
}

// 标记文件是否存在：项目根判定与工作区发现共用同一入口
export function isWorkspaceContainer(dir: string): boolean {
  return existsSync(join(dir, WORKSPACE_MARKER_FILE))
}

// 读取并校验标记：非法 JSON、非对象、版本过高或无法识别都返回 valid=false，不静默当普通容器
export function readWorkspaceMarker(dir: string): WorkspaceMarkerState {
  const file = join(dir, WORKSPACE_MARKER_FILE)
  if (!existsSync(file)) return { present: false, valid: false, schemaVersion: null }
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { present: true, valid: false, schemaVersion: null, reason: "容器标记顶层须为对象" }
    }
    const raw = (parsed as Record<string, unknown>).schemaVersion
    const state = contractVersionState(raw, WORKSPACE_MARKER_SCHEMA_VERSION)
    if (state === "newer") {
      return { present: true, valid: false, schemaVersion: typeof raw === "string" ? raw : null, reason: "容器标记版本高于当前 toolkit" }
    }
    if (state === "unknown") return { present: true, valid: false, schemaVersion: null, reason: "容器标记版本无法识别" }
    return { present: true, valid: true, schemaVersion: state === "current" ? WORKSPACE_MARKER_SCHEMA_VERSION : null }
  } catch {
    return { present: true, valid: false, schemaVersion: null, reason: "容器标记 JSON 解析失败" }
  }
}

// 标记内容：只含契约版本，保持零规范
export function renderWorkspaceMarker(): string {
  return `${JSON.stringify({ schemaVersion: WORKSPACE_MARKER_SCHEMA_VERSION }, null, 2)}\n`
}
