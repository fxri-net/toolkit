import { describe, expect, it } from "vitest"
import { checkAscending, checkConceptOrder, checkRegistryOrder, checkSameOrder, compareNames } from "../../scripts/order-logic.mjs"

// 假现场：用最小数组覆盖合规与违规两类输入，不依赖真实仓库
const ORDER = ["setup", "task", "docs"]

describe("清单顺序：注册表", () => {
  it("域块按声明顺序、域内升序时通过", () => {
    expect(checkRegistryOrder(["setup", "task", "task add", "task archive", "docs check"], ORDER)).toEqual([])
  })

  it("域块顺序错误时报错", () => {
    expect(checkRegistryOrder(["task", "setup"], ORDER).join()).toContain("域块顺序错误")
  })

  it("域内未按名称升序时报错", () => {
    expect(checkRegistryOrder(["task", "task update", "task add"], ORDER).join()).toContain("域内未按名称升序")
  })

  it("旧名分组按名称升序时通过，乱序时报错", () => {
    expect(checkRegistryOrder(["setup", "changelog", "conventions"], ORDER)).toEqual([])
    expect(checkRegistryOrder(["setup", "conventions", "changelog"], ORDER).join()).toContain("旧名分组顺序错误")
  })
})

describe("清单顺序：升序判定", () => {
  it("名称升序通过，乱序报错", () => {
    expect(checkAscending(["a", "b", "c"])).toEqual([])
    expect(checkAscending(["b", "a"]).join()).toContain("未按升序")
  })

  it("编号按数值比较而非字典序", () => {
    expect(checkAscending([1, 2, 10], (a: number, b: number) => a - b)).toEqual([])
    expect(checkAscending([10, 2], (a: number, b: number) => a - b)).toHaveLength(1)
  })
})

describe("清单顺序：两处对齐", () => {
  it("两处键序一致时通过，不一致时报错", () => {
    expect(checkSameOrder(["a", "b"], ["a", "b"])).toEqual([])
    expect(checkSameOrder(["b", "a"], ["a", "b"]).join()).toContain("两处键序不一致")
  })
})

describe("清单顺序：概念目录", () => {
  const collator = { compare: (a: string, b: string) => compareNames(a, b) }
  const concepts = [
    { id: "eng-a", name: "Alpha", category: "engineering" },
    { id: "eng-b", name: "Beta", category: "engineering" },
    { id: "del-a", name: "Gamma", category: "delivery" },
  ]

  it("分类序与分类内名称都正确时通过", () => {
    expect(checkConceptOrder(concepts, collator)).toEqual([])
  })

  it("分类内名称乱序时报错", () => {
    const shuffled = [concepts[1]!, concepts[0]!, concepts[2]!]
    expect(checkConceptOrder(shuffled, collator).join()).toContain("分类内未按名称升序")
  })

  it("分类顺序倒置时报错", () => {
    const reversed = [concepts[2]!, concepts[0]!]
    expect(checkConceptOrder(reversed, collator).join()).toContain("分类顺序错误")
  })

  it("未知分类时报错", () => {
    expect(checkConceptOrder([{ id: "x", name: "X", category: "unknown" }], collator).join()).toContain("未知分类")
  })
})
