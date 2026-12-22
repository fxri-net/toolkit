// 旧形态登记：提示必须指向已登记命令，避免再出现 config unset 段键这类不可执行指引
import { describe, expect, it } from "vitest"
import { findCommandEntry } from "../../command-registry"
import { LEGACY_SHAPES, legacyShapeHint } from "../../upgrade/legacy-shapes"

describe("旧形态提示登记", () => {
  it("每条提示都指向已登记的 upgrade 命令", () => {
    expect(findCommandEntry("upgrade")).toBeDefined()
    for (const shape of LEGACY_SHAPES) {
      expect(shape.hint, `${shape.id} 未指向 upgrade --check`).toContain("toolkit upgrade --check")
    }
  })

  it("不再给出未登记段键的清理命令", () => {
    for (const shape of LEGACY_SHAPES) expect(shape.hint).not.toContain("config unset activation")
  })

  it("登记 id 可稳定取回提示", () => {
    for (const shape of LEGACY_SHAPES) expect(legacyShapeHint(shape.id)).toBe(shape.hint)
  })
})
