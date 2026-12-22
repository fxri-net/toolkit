// 文档站探测单测：只有真实站点标记才算站点，普通 docs/ 目录必须跳过
import { describe, expect, it } from "vitest"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { detectDocsSite } from "../../docs/site"
import { tempDir } from "../helpers"

describe("detectDocsSite", () => {
  it("目录不存在返回 no-dir", () => {
    const root = tempDir("fxts-tk-docs-site-")
    expect(detectDocsSite(join(root, "docs"))).toEqual({ present: false, reason: "no-dir" })
  })

  it("普通 docs 目录不算站点", () => {
    const root = tempDir("fxts-tk-docs-site-")
    const docsDir = join(root, "docs")
    mkdirSync(docsDir, { recursive: true })
    expect(detectDocsSite(docsDir)).toEqual({ present: false, reason: "no-site" })
  })

  it("docs/.vitepress 算站点", () => {
    const root = tempDir("fxts-tk-docs-site-")
    const docsDir = join(root, "docs")
    mkdirSync(join(docsDir, ".vitepress"), { recursive: true })
    expect(detectDocsSite(docsDir)).toEqual({ present: true, reason: "site" })
  })

  it("site-nav.json 算站点", () => {
    const root = tempDir("fxts-tk-docs-site-")
    const docsDir = join(root, "docs")
    mkdirSync(docsDir, { recursive: true })
    writeFileSync(join(docsDir, "site-nav.json"), "{}\n", "utf8")
    expect(detectDocsSite(docsDir)).toEqual({ present: true, reason: "site" })
  })

  it("docs/package.json 的 vitepress 依赖算站点", () => {
    const root = tempDir("fxts-tk-docs-site-")
    const docsDir = join(root, "docs")
    mkdirSync(docsDir, { recursive: true })
    writeFileSync(join(docsDir, "package.json"), JSON.stringify({ devDependencies: { vitepress: "^1.0.0" } }), "utf8")
    expect(detectDocsSite(docsDir)).toEqual({ present: true, reason: "site" })
  })

  it("package.json 损坏不误判为站点", () => {
    const root = tempDir("fxts-tk-docs-site-")
    const docsDir = join(root, "docs")
    mkdirSync(docsDir, { recursive: true })
    writeFileSync(join(docsDir, "package.json"), "{ broken", "utf8")
    expect(detectDocsSite(docsDir)).toEqual({ present: false, reason: "no-site" })
  })
})
