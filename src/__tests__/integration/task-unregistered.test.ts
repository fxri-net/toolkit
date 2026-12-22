// 未登记业务改动：git 状态路径解析与业务面过滤
import { describe, expect, it } from "vitest"
import { filterUnregistered, isBusinessPath, parseStatusZ } from "../../task/unregistered"

describe("未登记业务改动", () => {
  it("解析 git status --porcelain -z：普通改动、新增、重命名与中文路径", () => {
    const paths = parseStatusZ([" M src/a.ts", "?? docs/中文.md", "R  src/new.ts", "src/old.ts", ""].join("\0"))
    expect(paths).toEqual(["src/a.ts", "docs/中文.md", "src/new.ts", "src/old.ts"])
  })

  it("只认业务面路径，排除任务区、变更集与已登记文件", () => {
    const changed = ["src/a.ts", "docs/b.md", "scripts/c.mjs", ".tasks/active/202612/x.md", ".changeset/x.md", "package.json"]
    expect(filterUnregistered(changed, ["src/a.ts"], ".tasks")).toEqual(["docs/b.md", "scripts/c.mjs"])
  })

  it("归档任务登记过的路径不计入本次未登记", () => {
    const changed = ["docs/b.md", "src/a.ts"]
    expect(filterUnregistered(changed, [], ".tasks", ["docs/b.md"])).toEqual(["src/a.ts"])
  })

  it("根文件业务面判定", () => {
    for (const path of ["AGENTS.md", "README.md", "SPEC.md"]) expect(isBusinessPath(path)).toBe(true)
    expect(isBusinessPath("package.json")).toBe(false)
  })
})
