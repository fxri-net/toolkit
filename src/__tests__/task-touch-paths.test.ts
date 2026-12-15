// 文档触达路径存在性：归档前就要能报，避免 active 已并入归档后只能改历史
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"
import { parseRegisteredPaths, parseTouchPaths } from "../tasks/registered-paths"
import { touchRegistrationIssues } from "../tasks/validate-file"

const root = mkdtempSync(join(tmpdir(), "toolkit-touch-"))
mkdirSync(join(root, "docs"), { recursive: true })
writeFileSync(join(root, "docs", "exists.md"), "x", "utf8")
afterAll(() => rmSync(root, { recursive: true, force: true }))

function taskWith(line: string): string {
  return ["---", "owner: 测试", "status: 待办", "---", "", "# 标题", "", "## 影响范围", "", line, ""].join("\n")
}

describe("文档触达路径存在性", () => {
  it("路径存在时不报", () => {
    expect(touchRegistrationIssues("a.md", taskWith("- 文档触达：docs/exists.md"), root)).toEqual([])
  })

  it("路径缺失时报出具体路径", () => {
    const issues = touchRegistrationIssues("a.md", taskWith("- 文档触达：docs/exists.md、docs/missing.md"), root)
    expect(issues).toHaveLength(1)
    expect(issues[0]?.message).toContain("docs/missing.md")
    expect(issues[0]?.level).toBe("error")
  })

  it("行尾括注不参与路径判定", () => {
    expect(touchRegistrationIssues("a.md", taskWith("- 文档触达：docs/exists.md（生成）"), root)).toEqual([])
  })

  it("括注内的逗号不切项，也不误判成路径", () => {
    expect(touchRegistrationIssues("a.md", taskWith("- 文档触达：无（docs/ 与技能正文未改，CLI 文案沿用既有）"), root)).toEqual([])
  })
})

describe("触达行解析", () => {
  it("只取文档触达，不混入文件行", () => {
    const text = "- 文件：src/a.ts\n- 文档触达：docs/exists.md"
    expect(parseTouchPaths(text)).toEqual(["docs/exists.md"])
    expect(parseRegisteredPaths(text)).toEqual(["src/a.ts", "docs/exists.md"])
  })
})
