// 任务档写实校验：常规档须有背景 / 实施方案 / 影响范围 / 验证方式，
// 轻量档须有对象 / 改动 / 时间 / 撤销 / 产物位置；含占位标记即视为未落档。
const REQUIRED_SECTIONS = ["## 背景", "## 实施方案", "## 影响范围", "## 验证方式", "## 回滚"]
const LIGHT_FIELDS = ["- 对象：", "- 改动：", "- 时间：", "- 撤销 / 回滚：", "- 产物位置："]

export interface CompletenessResult {
  complete: boolean
  missing: string[]
}

// 判定任务档是否已写实；frontmatter 与 HTML 注释不参与检查（模板注释不算占位）
export function inspectTaskCompleteness(content: string): CompletenessResult {
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").replace(/<!--[\s\S]*?-->/g, "")
  const lines = body.split(/\r?\n/).map((line) => line.trim())
  const missing: string[] = []
  // 轻量档：行首字段（正文里引用字段名不算）
  const isLight = lines.some((line) => line.startsWith("- 对象："))
  const required = isLight ? LIGHT_FIELDS : REQUIRED_SECTIONS
  for (const item of required) {
    const hit = item.startsWith("## ")
      ? lines.some((line) => line === item)
      : lines.some((line) => line.startsWith(item))
    if (!hit) missing.push(item)
  }
  // 占位标记：只认整行占位（去列表编号后等于 / 以占位词开头或结尾），正文引用不算
  for (const raw of lines) {
    const line = raw.replace(/^[-*+]\s+/, "").replace(/^\d+\.\s+/, "").trim()
    if (!line) continue
    if (line === "（待补）" || line.endsWith("（待补）") || line.startsWith("（补充") || line.startsWith("（方案正文")) {
      missing.push(`占位标记「${line}」`)
    }
  }
  return { complete: missing.length === 0, missing }
}
