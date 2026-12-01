// 技能触发语料：本仓技能强校验，外部技能与真实场景做结构校验并保证全覆盖
import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// 单条探针：negative 不加载技能；neighbor 允许指向相邻技能或 null；其余落在所属技能上
interface Probe {
  id: string
  category: string
  text: string
  expect: string | null
}

interface Group {
  skill: string
  source?: string
  probes: Probe[]
}

// 场景变体：同一需求的改法说法与只读说法分别给期望
interface ScenarioVariant {
  text: string
  expect: string[]
}

interface Scenario {
  id: string
  kind: string
  variants: ScenarioVariant[]
}

interface Corpus {
  version: number
  categories: string[]
  skills: Group[]
  external: Group[]
  scenarios: Scenario[]
}

const root = process.cwd()
const corpus = JSON.parse(readFileSync(join(root, "src/__tests__/fixtures/skill-triggers.json"), "utf8")) as Corpus

// 技能目录名即技能名，用于校验本仓语料覆盖
const installed = readdirSync(join(root, "skills"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()

const allGroups = [...corpus.skills, ...corpus.external]
const knownSkills = new Set(allGroups.map((group) => group.skill))

describe("技能触发语料", () => {
  it("覆盖本仓全部技能且无未知技能", () => {
    expect(corpus.skills.map((group) => group.skill).sort()).toEqual(installed)
  })

  it("每条技能至少 4 条探针并覆盖全部探针分类", () => {
    for (const group of corpus.skills) {
      expect(group.probes.length, group.skill).toBeGreaterThanOrEqual(4)
      const categories = new Set(group.probes.map((probe) => probe.category))
      for (const category of corpus.categories) expect(categories.has(category), `${group.skill} 缺 ${category}`).toBe(true)
    }
  })

  it("探针分类合法且期望与分类一致", () => {
    for (const group of corpus.skills) {
      for (const probe of group.probes) {
        expect(corpus.categories, probe.id).toContain(probe.category)
        if (probe.category === "negative") expect(probe.expect, probe.id).toBeNull()
        else if (probe.category === "neighbor") expect(probe.expect === null || typeof probe.expect === "string", probe.id).toBe(true)
        else expect(probe.expect, probe.id).toBe(group.skill)
      }
    }
  })

  it("外部技能分组结构合法", () => {
    for (const group of corpus.external) {
      expect(group.probes.length, group.skill).toBeGreaterThanOrEqual(2)
      for (const probe of group.probes) {
        expect(corpus.categories, probe.id).toContain(probe.category)
        expect(probe.expect === null || typeof probe.expect === "string", probe.id).toBe(true)
      }
    }
  })

  it("真实场景覆盖全部技能且变体期望可解析", () => {
    for (const scenario of corpus.scenarios) {
      expect(scenario.variants.length, scenario.id).toBeGreaterThanOrEqual(2)
      for (const variant of scenario.variants) {
        expect(variant.text.trim().length, scenario.id).toBeGreaterThan(0)
        for (const skill of variant.expect) expect(knownSkills.has(skill), `${scenario.id} 未知技能 ${skill}`).toBe(true)
        if (scenario.kind === "negative") expect(variant.expect, scenario.id).toHaveLength(0)
      }
    }
    const covered = new Set(corpus.scenarios.flatMap((scenario) => scenario.variants.flatMap((variant) => variant.expect)))
    for (const skill of knownSkills) expect(covered.has(skill), `${skill} 缺少真实场景`).toBe(true)
  })

  it("探针与场景 id 全局唯一且文本非空", () => {
    const ids = [...allGroups.flatMap((group) => group.probes.map((probe) => probe.id)), ...corpus.scenarios.map((scenario) => scenario.id)]
    expect(new Set(ids).size).toBe(ids.length)
    for (const group of allGroups) {
      for (const probe of group.probes) expect(probe.text.trim().length, probe.id).toBeGreaterThan(0)
    }
  })
})
