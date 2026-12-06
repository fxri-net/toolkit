// 语义槽 → 能力主题：发布草案的默认聚类映射；后续可被发布说明载体的显式主题覆盖
import type { SemanticSlot } from "./languages"

export const SLOT_THEMES: Record<SemanticSlot, string> = {
  breaking: "兼容性与迁移",
  added: "新增能力",
  changed: "行为调整",
  improved: "体验与性能",
  fixed: "问题修复",
  docs: "文档更新",
  removed: "清理与移除",
  deps: "依赖更新",
  other: "其他变更",
}

// 中文类型前缀 → 语义槽：草案按类型前缀映射到能力主题
const TYPE_SLOTS: Record<string, SemanticSlot> = {
  重大: "breaking",
  新增: "added",
  修改: "changed",
  优化: "improved",
  修复: "fixed",
  文档: "docs",
  清理: "removed",
  依赖: "deps",
}

// 类型 → 能力主题；未识别的类型返回 null，由调用方回落到显式对象或兜底
export function typeTheme(type: string): string | null {
  const slot = TYPE_SLOTS[type]
  return slot ? SLOT_THEMES[slot] : null
}
