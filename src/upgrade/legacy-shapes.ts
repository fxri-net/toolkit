// 旧形态登记：提示与清理入口共用一份，避免提示指向不存在或已改名的命令
export interface LegacyShape {
  id: "activation" | "skill-delivery-rules"
  label: string
  // 清理方式：auto 表示 upgrade 可自动处理；manual 表示只列人工项
  cleanup: "auto" | "manual"
  hint: string
}

export const LEGACY_SHAPES: readonly LegacyShape[] = [
  {
    id: "activation",
    label: "旧 activation 段",
    cleanup: "auto",
    hint: "旧 activation 段：运行 toolkit upgrade --check 查看；空名单可直接清理，含名单 / 标记会转人工",
  },
  {
    id: "skill-delivery-rules",
    label: "skill.delivery.rules",
    cleanup: "manual",
    hint: "skill.delivery.rules：优先于策略，运行 toolkit upgrade --check 查看人工迁移指引",
  },
]

// 按形态 id 取提示：未登记返回空串，由调用方决定是否展示
export function legacyShapeHint(id: LegacyShape["id"]): string {
  return LEGACY_SHAPES.find((shape) => shape.id === id)?.hint ?? ""
}
