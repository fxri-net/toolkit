// 配置改写计划：段名与键路径迁移、旧闸门键映射与误放层键清理，供检测、预览与落盘共用同一份转换
import { CONFIG_LEGACY_KEYS, CONFIG_LEGACY_SECTIONS, deleteConfigPath, getConfigPath, hasUsablePath, isPlainObject, setConfigPath } from "../config"
import { readTextFile } from "../read-text"
import { SKILL_SECTION_LAYERS } from "../skill/config"
import type { UpgradeLayer } from "./types"

// 配置改写选项：pruneLegacy 删除已被忽略的旧段 / 误放键；layer 用于判定键归属与提示命令
export interface ConfigPlanOptions {
  pruneLegacy?: boolean
  layer?: UpgradeLayer
}

// 读 JSON 对象：解析失败或顶层非对象返回 null，由调用方按人工项处理
function readObject(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readTextFile(file))
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// 对象深比较：只用于新旧路径「是否等价」的判定，不做语义推断
function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

// 层中文名：提示文案用，与全局层 / 项目层 / 本地层三词一致
export function layerLabel(layer: UpgradeLayer): string {
  return layer === "global" ? "全局层" : layer === "project" ? "项目层" : "本地层"
}

// 旧闸门键转新段：布尔值转 default，include / exclude 转 rules 并保留排除优先
function gateToDelivery(gate: unknown): Record<string, unknown> | null {
  if (typeof gate === "boolean") return { default: gate ? "gated" : "full" }
  if (!gate || typeof gate !== "object" || Array.isArray(gate)) return null
  const raw = gate as Record<string, unknown>
  const include = Array.isArray(raw.include) && raw.include.length > 0 ? raw.include.filter((item): item is string => typeof item === "string") : ["*"]
  const exclude = Array.isArray(raw.exclude) ? raw.exclude.filter((item): item is string => typeof item === "string") : []
  return {
    rules: [
      ...include.map((pattern) => ({ match: [pattern], delivery: "gated" })),
      ...exclude.map((pattern) => ({ match: [pattern], delivery: "full" })),
    ],
  }
}

// 旧 activation 是否等价默认：无名单、无标记、无远端、无技能规则且模式为 all；
// 只有这种形态能安全删除，含任何限制项时迁移会改变与 policies 的优先级，交人工确认
export function isInertActivation(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const raw = value as Record<string, unknown>
  if (raw.mode !== undefined && raw.mode !== "all") return false
  const empty = (item: unknown): boolean => item === undefined || (Array.isArray(item) && item.length === 0)
  if (!empty(raw.include) || !empty(raw.exclude) || !empty(raw.gitRemotes)) return false
  if (raw.markers !== undefined) {
    if (!raw.markers || typeof raw.markers !== "object" || Array.isArray(raw.markers)) return false
    const markers = raw.markers as Record<string, unknown>
    if (!empty(markers.include) || !empty(markers.exclude)) return false
  }
  if (raw.skills !== undefined) {
    if (!raw.skills || typeof raw.skills !== "object" || Array.isArray(raw.skills)) return false
    if (Object.keys(raw.skills as Record<string, unknown>).length > 0) return false
  }
  const known = new Set(["mode", "include", "exclude", "markers", "gitRemotes", "skills"])
  return Object.keys(raw).every((key) => known.has(key))
}

// 单段提示后缀：给出可执行的清理命令，避免用户只能手改 JSON
function cleanupCommand(layer: UpgradeLayer | undefined): string {
  return layer ? `toolkit upgrade --only config:${layer} --prune-legacy` : "toolkit upgrade --prune-legacy"
}

// 空对象回收：删键后留下的空段一并删除，避免产出 skill: {} 这类残壳
function pruneIfEmpty(data: Record<string, unknown>, path: string): void {
  const value = getConfigPath(data, path)
  if (isPlainObject(value) && Object.keys(value).length === 0) deleteConfigPath(data, path)
}

// 重写单个配置文件：旧段名 / 旧键路径搬移，旧闸门键映射，误放层键按归属清理
// 返回结果不写盘，供 upgrade --diff 预览与真正写入共用同一份转换
export function planConfigContent(file: string, options: ConfigPlanOptions = {}): { changed: boolean; content?: string; manual: string[] } {
  const data = readObject(file)
  if (!data) return { changed: false, manual: [`配置文件解析失败，未改写：${file}`] }
  const layer = options.layer
  const originalKeys = Object.keys(data)
  const manual: string[] = []
  let changed = false
  // 改写前记录分发规则：闸门映射会新生成 skill.delivery.rules，这类产物不算待人工迁移的旧规则
  const originalRules = (() => {
    const canonical = getConfigPath(data, "skill.delivery")
    const section = isPlainObject(canonical) ? canonical : data.skillDelivery
    return isPlainObject(section) ? section.rules : undefined
  })()

  // 旧路径迁移：新路径未写有效值时搬值，新旧并存时按内容是否等价决定删除或交人工
  const migrate = (legacy: string, canonical: string): void => {
    if (!hasUsablePath(data, legacy)) return
    const legacyValue = getConfigPath(data, legacy)
    if (hasUsablePath(data, canonical)) {
      if (sameValue(getConfigPath(data, canonical), legacyValue)) {
        deleteConfigPath(data, legacy)
        changed = true
      } else if (options.pruneLegacy) {
        deleteConfigPath(data, legacy)
        changed = true
      } else {
        manual.push(
          `「${legacy}」与「${canonical}」内容不同（旧写法已被忽略）：旧 ${JSON.stringify(legacyValue)} / 新 ${JSON.stringify(getConfigPath(data, canonical))}；保留新写法可执行 ${cleanupCommand(layer)}，保留旧内容请先手工合并`,
        )
      }
      return
    }
    setConfigPath(data, canonical, legacyValue)
    deleteConfigPath(data, legacy)
    changed = true
  }
  for (const [legacy, canonical] of Object.entries(CONFIG_LEGACY_SECTIONS)) migrate(legacy, canonical)
  for (const [legacy, canonical] of Object.entries(CONFIG_LEGACY_KEYS)) migrate(legacy, canonical)
  pruneIfEmpty(data, "usage.skills")

  // 旧闸门键：映射为 skill.delivery；新段已接管时直接删旧键
  const install = getConfigPath(data, "skill.install")
  if (isPlainObject(install) && "gate" in install) {
    const delivery = getConfigPath(data, "skill.delivery")
    const deliveryExists = delivery !== undefined && delivery !== null
    if (deliveryExists) {
      delete install.gate
      changed = true
      pruneIfEmpty(data, "skill.install")
    } else {
      const mapped = gateToDelivery(install.gate)
      if (mapped) {
        setConfigPath(data, "skill.delivery", mapped)
        delete install.gate
        changed = true
        pruneIfEmpty(data, "skill.install")
      } else {
        manual.push("skill.install.gate 形态无法识别，保留原键并交人工确认")
      }
    }
  }

  // 旧 activation：空名单与默认等价，可直接删除；含名单 / 标记时迁移会改变与 policies 的优先级，交人工
  if ("activation" in data) {
    if (isInertActivation(data.activation)) {
      delete data.activation
      changed = true
    } else {
      manual.push(
        `旧 activation 段含名单或标记：自动迁移会改变与 policies 的优先级，确认后用 toolkit scope allow / deny 改写并删除该段`,
      )
    }
  }
  // skill.delivery.rules 优先于策略：自动迁移会改变优先级，只提示人工改写
  if (Array.isArray(originalRules) && originalRules.length > 0) {
    manual.push(
      `skill.delivery.rules 优先于策略：自动迁移会改变优先级，确认后用 toolkit scope allow / deny 改写并删除 rules`,
    )
  }
  // 误放层的键：本层不读取的键按归属清理（全局面字段只读全局层、项目面子段只读项目层）
  // 放在闸门映射之后：映射后已空的 skill.install 不应再报「写错层」
  if (layer) {
    for (const [path, owners] of Object.entries(SKILL_SECTION_LAYERS)) {
      if (owners.includes(layer) || !hasUsablePath(data, path)) continue
      if (options.pruneLegacy) {
        deleteConfigPath(data, path)
        changed = true
      } else {
        manual.push(`键「${path}」写错层（${layerLabel(layer)}不读取，已忽略）；确认不需要时执行 ${cleanupCommand(layer)} 删除`)
      }
    }
  }
  if (!changed) return { changed, manual }
  // 按键序重建：保留原有顶层顺序，旧顶层段改名后的新段落在原位置，其余新键追加
  const ordered: Record<string, unknown> = {}
  const placed = new Set<string>()
  for (const key of originalKeys) {
    if (key in data) {
      if (placed.has(key)) continue
      ordered[key] = data[key]
      placed.add(key)
      continue
    }
    const canonical = CONFIG_LEGACY_SECTIONS[key]
    const top = canonical?.split(".")[0]
    if (top && top in data && !placed.has(top)) {
      ordered[top] = data[top]
      placed.add(top)
    }
  }
  for (const [key, value] of Object.entries(data)) {
    if (!placed.has(key)) {
      ordered[key] = value
      placed.add(key)
    }
  }
  return { changed, content: `${JSON.stringify(ordered, null, 2)}\n`, manual }
}
