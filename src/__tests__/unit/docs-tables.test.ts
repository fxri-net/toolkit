// 表格构建期增强：静态表格在首帧即输出移动端终态，避免挂载后再改写
import { beforeAll, describe, expect, it } from "vitest"
import { createMarkdownRenderer } from "vitepress"
import { classifyTable, fxriMarkdownTables } from "../../../docs/.vitepress/theme/markdown-tables"

// VitePress 的 markdown 渲染器是进程级单例：只注册一次插件，避免重复包装
let md: Awaited<ReturnType<typeof createMarkdownRenderer>>

beforeAll(async () => {
  md = await createMarkdownRenderer(process.cwd())
  md.use(fxriMarkdownTables)
})

// 用真实的 VitePress markdown 渲染器验证插件输出，不复刻插件内的判定逻辑
function render(markdown: string): string {
  return md.render(markdown)
}

// 生成指定列数的表格（表头与一行数据）
function table(columns: number): string {
  const headers = Array.from({ length: columns }, (_, index) => `列${index + 1}`)
  return `| ${headers.join(" | ")} |\n| ${headers.map(() => "---").join(" | ")} |\n| ${headers.map(() => "值").join(" | ")} |`
}

describe("表格构建期增强", () => {
  it("列数分档与运行时口径一致", () => {
    expect(classifyTable(1)).toBe("kv")
    expect(classifyTable(2)).toBe("kv")
    expect(classifyTable(3)).toBe("cards")
    expect(classifyTable(6)).toBe("cards")
    expect(classifyTable(7)).toBe("scroll")
  })

  it("2 列输出定义行外壳与字段标签", async () => {
    const html = render(table(2))
    expect(html).toContain('<div class="fx-table">')
    expect(html).toContain("fx-table-kv")
    expect(html).toContain('data-fx-responsive="done"')
    expect(html).toContain('data-label="列1"')
  })

  it("3–6 列输出记录卡语义，5 列以上带宽表外壳", async () => {
    const cards = render(table(4))
    expect(cards).toContain("fx-table-cards")
    expect(cards).toContain('role="table"')
    expect(cards).toContain('role="row"')
    expect(cards).toContain('role="cell"')
    expect(cards).not.toContain("fx-table-wide")

    const wide = render(table(6))
    expect(wide).toContain("fx-table fx-table-wide")
  })

  it("超过 6 列输出横滑外壳与常显提示", async () => {
    const html = render(table(7))
    expect(html).toContain("fx-table fx-table-scroll")
    expect(html).toContain("fx-table-scroll-hint")
    expect(html).toContain("左右滑动查看")
    // 横滑表不加记录卡类，移动端保持可横滑的完整表格
    expect(html).not.toContain("fx-table-cards")
  })

  it("无表头表格保持原样，不做结构改写", async () => {
    const html = render("<table><tr><td>值</td></tr></table>")
    expect(html).not.toContain("fx-table")
    expect(html).not.toContain("data-fx-responsive")
  })
})
