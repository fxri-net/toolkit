// 概念参考实现契约：路径引用与结构校验归入仓库自检套件单次执行，不随产品单测每轮重复
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { COMMAND_REGISTRY } from "../../command-registry"
import { CONCEPT_REFERENCE_VERSION } from "../../commands/concept"

const root = process.cwd()

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(join(root, file), "utf8")) as T
}

interface ConceptSupport {
  commands: string[]
  skills: string[]
  templates: string[]
  checks: string[]
}

interface Catalog {
  concepts: Array<{ id: string }>
}

interface ReferenceSchema {
  $defs: { entry: { required: string[] } }
}

interface ReferenceCatalog {
  schemaVersion: string
  note: string
  references: Record<string, ConceptSupport>
}

const referenceSchema = readJson<ReferenceSchema>("schemas/concept-reference.schema.json")
const catalog = readJson<Catalog>("concepts/catalog.json")
const references = readJson<ReferenceCatalog>("concepts/reference.json")

describe("概念参考实现", () => {
  it("契约版本与常量一致，条目不指向不存在的概念", () => {
    expect(references.schemaVersion).toBe(CONCEPT_REFERENCE_VERSION)
    expect(references.note.length).toBeGreaterThan(0)
    const ids = new Set(catalog.concepts.map((concept) => concept.id))
    for (const id of Object.keys(references.references)) {
      expect(ids.has(id), `参考实现指向不存在的概念 ${id}`).toBe(true)
    }
  })

  it("参考实现引用的命令、技能、模板与检查均存在", () => {
    expect(references.references["ci-independence"]?.checks).toContain("scripts/check-ci-independence.mjs")
    expect(references.references["gate-script-hygiene"]?.checks).toContain("scripts/verify-logic.mjs")
    expect(references.references["gate-script-hygiene"]?.checks).toContain("src/__tests__/integration/mapping-coverage.test.ts")
    expect(references.references["root-cause-fix"]?.checks).toContain("src/__tests__/integration/mapping-coverage.test.ts")
    expect(references.references["single-source"]?.checks).toContain("scripts/verify-logic.mjs")
    expect(references.references["release-surface-boundary"]?.skills).toContain("fxri-release-changelog")
    expect(references.references["release-surface-boundary"]?.checks).toContain(
      "skills/fxri-release-changelog/references/release-synthesis.md",
    )
    expect(references.references["release-surface-boundary"]?.checks).toContain("src/changelog/notes.ts")
    expect(references.references["release-surface-boundary"]?.checks).toContain("src/changelog/synthesize.ts")
    const commands = new Set(COMMAND_REGISTRY.map((entry) => `toolkit ${entry.path}`))
    const skills = new Set(
      readdirSync(join(root, "skills"), { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(join(root, "skills", entry.name, "SKILL.md")))
        .map((entry) => entry.name),
    )
    for (const [id, entry] of Object.entries(references.references)) {
      for (const key of referenceSchema.$defs.entry.required) expect(entry, `${id} 缺少 ${key}`).toHaveProperty(key)
      for (const command of entry.commands) {
        expect(commands.has(command), `${id} 引用了不存在的命令 ${command}`).toBe(true)
      }
      for (const skill of entry.skills) {
        expect(skills.has(skill), `${id} 引用了不存在的技能 ${skill}`).toBe(true)
      }
      for (const path of [...entry.templates, ...entry.checks]) {
        expect(existsSync(join(root, path)), `${id} 引用了不存在的路径 ${path}`).toBe(true)
      }
    }
  })
})
