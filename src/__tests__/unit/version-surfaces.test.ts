// 版本面分类护栏：两段式兼容标记按批次净增，技能三段式内容版本逐次递增
import { describe, expect, it } from "vitest"
import { collectSkillSurfaces, STATIC_VERSION_SURFACES } from "../../../scripts/version-surfaces.mjs"

interface Surface {
  id: string
  kind: string
  width: number
}

describe("版本面分类", () => {
  it("技能三段式版本面保持逐次递增语义", () => {
    const surfaces = collectSkillSurfaces(process.cwd()) as Surface[]
    expect(surfaces.length).toBeGreaterThan(0)
    for (const surface of surfaces) {
      expect(surface.kind, `${surface.id} 应为 per-change`).toBe("per-change")
      expect(surface.width, `${surface.id} 应为三段式`).toBe(3)
    }
  })

  it("两段式兼容标记保持批次语义", () => {
    const surfaces = (STATIC_VERSION_SURFACES as Surface[]).filter((surface) => surface.width === 2)
    expect(surfaces.length).toBeGreaterThan(0)
    for (const surface of surfaces) expect(surface.kind, `${surface.id} 应为 batch`).toBe("batch")
  })
})
