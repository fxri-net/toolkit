// JSON 数据排版：短数组与纯标量对象写一行，嵌套结构多行
// 配置写入与数据文件共用，避免 JSON.stringify(..., null, 2) 把短数组整文件展开

const INDENT = "  "

// 原始值判定：字符串、数字、布尔与 null
function isPrimitive(value: unknown): boolean {
  return value === null || typeof value !== "object"
}

// 原始值数组：所有元素都是原始值，可整体压成一行
function isPrimitiveArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.every(isPrimitive)
}

// 纯标量对象：字段值都是原始值或原始值数组，可整体压成一行
function isFlatObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => isPrimitive(item) || isPrimitiveArray(item))
  )
}

// 单行序列化：对象保留键值间空格，数组只保留元素间逗号
function compact(value: unknown): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]"
    return `[${value.map(compact).join(", ")}]`
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
    if (entries.length === 0) return "{}"
    return `{ ${entries.map(([key, item]) => `${JSON.stringify(key)}: ${compact(item)}`).join(", ")} }`
  }
  return JSON.stringify(value) ?? "null"
}

// 多行排版：短结构保持一行，嵌套对象与数组按两空格缩进展开
function formatValue(value: unknown, depth: number): string {
  const pad = INDENT.repeat(depth)
  if (isPrimitive(value) || isPrimitiveArray(value) || isFlatObject(value)) return `${pad}${compact(value)}`
  if (Array.isArray(value)) {
    // 单元素对象数组沿用原文件的紧凑写法，不为一项内容拆成三行
    if (value.length === 1 && (isPrimitive(value[0]) || isFlatObject(value[0]))) return `${pad}${compact(value)}`
    const inner = value.map((item) => formatValue(item, depth + 1)).join(",\n")
    return `${pad}[\n${inner}\n${pad}]`
  }
  const inner = Object.entries(value as Record<string, unknown>)
    .map(([key, item]) => `${pad}${INDENT}${JSON.stringify(key)}: ${formatValue(item, depth + 1).trimStart()}`)
    .join(",\n")
  return `${pad}{\n${inner}\n${pad}}`
}

// 格式化整篇 JSON：统一 LF 并在末尾补换行
export function formatJsonText(value: unknown): string {
  return `${formatValue(value, 0)}\n`
}

// 判断文本是否已是紧凑格式：忽略 CRLF 与 LF 差异
export function isCompactJsonText(text: string, value: unknown): boolean {
  return text.replace(/\r\n?/g, "\n") === formatJsonText(value)
}
