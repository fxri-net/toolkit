// 概念路由覆盖门禁：每个概念至少一条探针，探针由真实路由实现命中，负例不返回候选
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { readConceptCatalog, routeConcepts } from "../../commands/concept"

interface RoutingProbe {
  text: string
  expect: string
}

const fixture = JSON.parse(readFileSync(new URL("../fixtures/concept-routing.json", import.meta.url), "utf8")) as {
  probes: RoutingProbe[]
  paraphrases: RoutingProbe[]
  negatives: string[]
}

// 语料与真实实现共用同一入口，不在测试内复刻匹配逻辑
const catalog = readConceptCatalog()

describe("概念路由：覆盖与命中", () => {
  it("每个概念至少有一条探针", () => {
    const covered = new Set([...fixture.probes, ...fixture.paraphrases].map((item) => item.expect))
    const missing = catalog.concepts.filter((item) => !covered.has(item.id)).map((item) => item.id)
    expect(missing, "以下概念缺少路由探针").toEqual([])
  })

  it("每条探针都命中期望概念", () => {
    for (const probe of [...fixture.probes, ...fixture.paraphrases]) {
      const top = routeConcepts(catalog, probe.text, 1)[0]
      expect(top?.id, `「${probe.text}」应命中 ${probe.expect}`).toBe(probe.expect)
    }
  })

  it("负例不返回候选", () => {
    for (const text of fixture.negatives) {
      expect(routeConcepts(catalog, text, 3), `「${text}」不应命中概念`).toEqual([])
    }
  })
})
