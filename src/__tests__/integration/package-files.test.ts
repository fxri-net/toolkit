// 发布包内容：规则模块必须随 templates 分发，否则 rules compose（含 --module usage）会失效
import { describe, expect, it } from "vitest"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

describe("发布包内容", () => {
  it("package.json 的 files 含 templates 与第三方声明，且规则模块文件齐全", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { files?: string[] }
    expect(pkg.files, "package.json files 缺少 templates").toContain("templates")
    expect(pkg.files, "package.json files 缺少 THIRD-PARTY-NOTICES.md").toContain("THIRD-PARTY-NOTICES.md")
    expect(pkg.files, "package.json files 缺少 concepts").toContain("concepts")
    expect(existsSync(join(process.cwd(), "concepts", "catalog.json")), "concepts/catalog.json 缺失").toBe(true)
    expect(existsSync(join(process.cwd(), "THIRD-PARTY-NOTICES.md")), "THIRD-PARTY-NOTICES.md 缺失").toBe(true)
    for (const file of ["ruleset.json", "role.md", "core.md", "output.md", "workflow.md", "commit.md", "usage.md"]) {
      expect(existsSync(join(process.cwd(), "templates", "rules", file)), `templates/rules/${file} 缺失`).toBe(true)
    }
  })

  it("项目层 changelog.surface 覆盖 package.json files 的可感知内容，防止发布面声明漂移", () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { files?: string[] }
    const config = JSON.parse(readFileSync(join(process.cwd(), ".toolkitrc.json"), "utf8")) as { changelog?: { surface?: unknown } }
    const surface = config.changelog?.surface
    expect(Array.isArray(surface), ".toolkitrc.json 缺少 changelog.surface 声明").toBe(true)
    const entries = (surface as string[]).map((item) => item.replace(/\/+$/, ""))
    // 法务文本、更新日志与包清单元数据不要求进入发布面声明
    const nonCapability = new Set(["package.json", "CHANGELOG.md", "LICENSE", "TRADEMARK.md", "NOTICE", "THIRD-PARTY-NOTICES.md"])
    for (const file of pkg.files ?? []) {
      if (nonCapability.has(file)) continue
      const covered = entries.some((entry) => file === entry || file.startsWith(`${entry}/`))
      expect(covered, `changelog.surface 未覆盖随包内容 ${file}`).toBe(true)
    }
  })
})
