// 表格静态增强：在构建期完成列数判定、外壳与字段标签，首帧即为移动端最终形态
// 运行时组件仅兜底动态插入的表格，避免「先渲染桌面表格再切换」的一次性跳变

// 列数阈值：不超过 2 列用定义行，不超过 6 列用记录卡，其余横滑兜底
export const KV_COLUMN_LIMIT = 2
export const CARD_COLUMN_LIMIT = 6

// 移动端呈现方式：定义行 / 记录卡 / 横滑兜底
export type TableLayout = "kv" | "cards" | "scroll"

// 按列数判定呈现方式（运行时兜底复用同一份口径）
export function classifyTable(columns: number): TableLayout {
  if (columns <= KV_COLUMN_LIMIT) return "kv"
  if (columns <= CARD_COLUMN_LIMIT) return "cards"
  return "scroll"
}

// markdown-it 令牌的最小结构：只声明本插件读写到的字段，避免依赖未安装的类型包
interface MarkdownToken {
  type: string
  content: string
  block: boolean
  level: number
  children: MarkdownToken[] | null
  attrJoin(name: string, value: string): void
  attrSet(name: string, value: string): void
}

interface MarkdownState {
  tokens: MarkdownToken[]
  // nesting 在 markdown-it 内为窄联合类型，这里放宽以便与真实 Token 构造签名兼容
  Token: new (type: string, tag: string, nesting: any) => MarkdownToken
}

// 渲染规则：只声明 table_open 用到的签名，避免引入未安装的 markdown-it 类型包
type RenderRule = (
  tokens: MarkdownToken[],
  index: number,
  options: unknown,
  env: unknown,
  self: { renderToken(tokens: MarkdownToken[], index: number, options: unknown): string },
) => string

interface MarkdownRenderer {
  core: { ruler: { push(name: string, fn: (state: MarkdownState) => void): void } }
  renderer: { rules: Record<string, unknown> }
}

// 取行内令牌的纯文本：兼容普通文本与行内代码，其他行内元素只取其文字
function inlineText(token: MarkdownToken | undefined): string {
  if (!token || !token.children) return ""
  let text = ""
  for (const child of token.children) {
    if (child.type === "text" || child.type === "code_inline") text += child.content
  }
  return text.trim()
}

// 收集表头文本：table_open 之后、thead_close 之前，每个 th_open 的下一个令牌即行内内容
function collectHeaders(table: MarkdownToken[]): string[] {
  const headers: string[] = []
  let inHead = false
  for (let index = 0; index < table.length; index += 1) {
    const token = table[index]
    if (!token) continue
    if (token.type === "thead_open") inHead = true
    else if (token.type === "thead_close") inHead = false
    else if (inHead && token.type === "th_open") headers.push(inlineText(table[index + 1]))
  }
  return headers
}

// 写入表格属性与单元格标签：记录卡补回表格语义（display 改变后 role 不能丢）
function annotateTable(table: MarkdownToken[], headers: string[], layout: TableLayout): void {
  const open = table[0]
  if (!open) return
  open.attrSet("data-fx-responsive", "done")
  if (layout === "kv") open.attrJoin("class", "fx-table-kv")
  if (layout === "cards") {
    open.attrJoin("class", "fx-table-cards")
    open.attrSet("role", "table")
  }
  let column = 0
  for (const token of table) {
    if (token.type === "tr_open") {
      column = 0
      if (layout === "cards") token.attrSet("role", "row")
    } else if (token.type === "th_open" && layout === "cards") {
      token.attrSet("role", "cell")
    } else if (token.type === "td_open") {
      const label = headers[column]
      if (label) token.attrSet("data-label", label)
      if (layout === "cards") token.attrSet("role", "cell")
      column += 1
    }
  }
}

// 外壳开闭标签：与运行时兜底生成的 DOM 完全一致，保证两种来源的样式与焦点行为相同
function wrapperHtml(layout: TableLayout, columns: number): { open: string; close: string } {
  if (layout === "scroll") {
    return {
      open:
        '<div class="fx-table fx-table-scroll">' +
        '<span class="fx-table-scroll-hint">左右滑动查看</span>' +
        '<div class="fx-table-scroll-body" tabindex="0" role="region" aria-label="表格，可左右滑动查看">',
      close: "</div></div>",
    }
  }
  const wide = columns >= 5 ? " fx-table-wide" : ""
  return { open: `<div class="fx-table${wide}">`, close: "</div>" }
}

// 构建期表格插件：静态表格直接输出终态 DOM，客户端无需再改写结构
export function fxriMarkdownTables(md: MarkdownRenderer): void {
  // VitePress 默认把 table_open 渲染成固定标签并丢弃令牌属性；改为按属性输出，同时保留键盘可聚焦
  const rules = md.renderer.rules as Record<string, RenderRule | undefined>
  rules.table_open = (tokens, index, options, _env, self) => {
    tokens[index]?.attrSet("tabindex", "0")
    return self.renderToken(tokens, index, options)
  }
  md.core.ruler.push("fxri_tables", (state) => {
    const tokens = state.tokens
    const output: MarkdownToken[] = []
    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index]
      if (!token) continue
      if (token.type !== "table_open") {
        output.push(token)
        continue
      }
      let end = index + 1
      while (end < tokens.length && tokens[end]?.type !== "table_close") end += 1
      // 结构不完整（缺少 table_close）时不改写，保持原样交给渲染器
      if (end >= tokens.length) {
        output.push(token)
        continue
      }
      const table = tokens.slice(index, end + 1)
      const headers = collectHeaders(table)
      // 无表头的表格不做卡片化（与运行时兜底同一判据）
      if (headers.length === 0) {
        output.push(...table)
        index = end
        continue
      }
      const layout = classifyTable(headers.length)
      annotateTable(table, headers, layout)
      const wrapper = wrapperHtml(layout, headers.length)
      const open = new state.Token("html_block", "", 0)
      open.content = wrapper.open
      open.block = true
      open.level = token.level
      const close = new state.Token("html_block", "", 0)
      close.content = wrapper.close
      close.block = true
      close.level = token.level
      output.push(open, ...table, close)
      index = end
    }
    state.tokens = output
  })
}
