// 文档站忽略片段：写入、幂等、自定义文档目录与越界跳过
import { describe, expect, it } from "vitest"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ensureDocsIgnore } from "../../docs/ignore"
import { tempDir } from "../helpers"

describe("文档站忽略片段", () => {
  it("首次写入并在重跑时保持幂等", () => {
    const dir = tempDir("fxts-tk-docs-ignore-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    mkdirSync(join(dir, "docs"), { recursive: true })
    const first = ensureDocsIgnore(join(dir, "docs"), dir)
    expect(first.added).toEqual(["docs/.vitepress/cache", "docs/.vitepress/dist", "docs/.vitepress/.temp"])
    const content = readFileSync(join(dir, ".gitignore"), "utf8")
    for (const line of first.added) expect(content).toContain(line)
    const second = ensureDocsIgnore(join(dir, "docs"), dir)
    expect(second.added).toEqual([])
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe(content)
    rmSync(dir, { recursive: true, force: true })
  })

  it("自定义文档目录按相对路径写入", () => {
    const dir = tempDir("fxts-tk-docs-ignore-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    mkdirSync(join(dir, "site"), { recursive: true })
    const result = ensureDocsIgnore(join(dir, "site"), dir)
    expect(result.added).toContain("site/.vitepress/cache")
    rmSync(dir, { recursive: true, force: true })
  })

  it("文档目录在项目根外时跳过", () => {
    const dir = tempDir("fxts-tk-docs-ignore-")
    writeFileSync(join(dir, "package.json"), "{}\n")
    const outside = tempDir("fxts-tk-docs-outside-")
    const result = ensureDocsIgnore(outside, dir)
    expect(result.skipped).toContain("不在项目根内")
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  })
})
