// 文档静态守卫：类型检查配置、一图看懂页链接与全景覆盖（由 docs-typecheck-config / docs-diagrams 碎片合并）
import { describe, expect, it } from "vitest"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, normalize, relative } from "node:path"
import { createMarkdownRenderer } from "vitepress"
import { COMMAND_REGISTRY } from "../../command-registry"
import { JOURNEY_LINKS, MODEL_LINKS, PIPELINE_LAYERS } from "../../../docs/components/diagrams/links"

const docsRoot = join(process.cwd(), "docs")

// 递归收集 docs 下的 .vue；跳过依赖与构建产物
function walkVue(dir: string): string[] {
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "cache" || entry.name === "dist") continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walkVue(full))
    else if (entry.name.endsWith(".vue")) files.push(full)
  }
  return files
}

// 图示节点合集：三层结构 + 任务旅程 + 五类资产
const DIAGRAM_LINKS = [...PIPELINE_LAYERS.flatMap((layer) => layer.nodes), ...JOURNEY_LINKS, ...MODEL_LINKS]

// 站内路径转文档文件：/cli/task → docs/cli/task.md；无扩展名时优先 .md，再退目录 index.md
function resolveDocFile(target: string): string | null {
  const base = normalize(join("docs", target.replace(/^\/+/, ""))).replace(/\\/g, "/")
  for (const candidate of [`${base}.md`, `${base}/index.md`]) {
    if (existsSync(join(process.cwd(), candidate))) return candidate
  }
  return null
}

describe("文档类型检查配置", () => {
  it("docs tsconfig 显式包含 RuleComposer.vue", () => {
    const config = JSON.parse(readFileSync(join(docsRoot, "tsconfig.json"), "utf8")) as {
      files?: string[]
    }
    // TS 的 include 不会展开 .vue，必须有 files 显式列出
    expect(config.files).toContain("components/RuleComposer.vue")
  })

  it("docs 下所有 .vue 都显式列入 tsconfig files", () => {
    const config = JSON.parse(readFileSync(join(docsRoot, "tsconfig.json"), "utf8")) as { files?: string[] }
    const files = config.files ?? []
    const missing = walkVue(docsRoot)
      .map((file) => relative(docsRoot, file).replace(/\\/g, "/"))
      .filter((file) => !files.includes(file))
    expect(missing, `以下 .vue 未加入 docs/tsconfig.json 的 files：${missing.join("、")}`).toEqual([])
  })

  it("生成的 RULESET 使用可变类型，不再退回 as const 只读断言", () => {
    const generated = readFileSync(join(docsRoot, "components", "rules.generated.ts"), "utf8")
    expect(generated).toContain("export const RULESET: Ruleset")
    expect(generated).not.toContain("as const")
  })
})

describe("一图看懂页：图示与能力全景", () => {
  it("图内每个跳转都指向存在的文档页，带锚点时锚点存在", async () => {
    const md = await createMarkdownRenderer(join(process.cwd(), "docs"))
    const problems: string[] = []
    for (const link of DIAGRAM_LINKS) {
      const [rawTarget, anchor] = link.to.split("#")
      const file = resolveDocFile(rawTarget as string)
      if (!file) {
        problems.push(`${link.label} 指向的页面 ${rawTarget} 不存在`)
        continue
      }
      if (!anchor) continue
      const html = md.render(readFileSync(join(process.cwd(), file), "utf8"))
      const ids = new Set([...html.matchAll(/<h[1-6][^>]*id="([^"]*)"/g)].map((m) => m[1] as string))
      if (!ids.has(anchor)) problems.push(`${link.label} 的锚点 #${anchor} 在 ${file} 中不存在`)
    }
    expect(problems).toEqual([])
  })

  it("能力全景表覆盖命令注册表的全部顶层域（新增命令漏登记即失败）", () => {
    const page = readFileSync(join(process.cwd(), "docs/overview.md"), "utf8")
    const listed = new Set([...page.matchAll(/^\| `toolkit ([a-z-]+)`/gm)].map((m) => m[1] as string))
    const domains = COMMAND_REGISTRY.filter(
      (entry) => entry.stage === "current" && !entry.deprecatesTo && !entry.path.includes(" ") && entry.path !== "help",
    ).map((entry) => entry.path)
    expect([...listed].sort()).toEqual([...domains].sort())
  })
})
