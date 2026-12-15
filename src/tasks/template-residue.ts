// 任务模板说明注释与占位残留：建档、归档、导入与归一共用同一清理与判定口径

// 模板说明注释的固定标记：只匹配行首的整段注释，正文里引用同名词句不受影响
export const TEMPLATE_COMMENT_MARKER = "status 为搁置时"

// 删除模板说明注释并收敛删除处的空行；只认行首的固定注释块，正文引用不受影响
export function stripTemplateComments(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n")
  const kept: string[] = []
  let inComment = false
  for (const line of lines) {
    if (!inComment && /^\s*<!--\s*status 为搁置时/.test(line)) {
      inComment = true
      continue
    }
    if (inComment) {
      if (line.includes("-->")) inComment = false
      continue
    }
    kept.push(line)
  }
  const joined = kept.join("\n")
  return kept.length === lines.length ? joined : joined.replace(/\n{3,}/g, "\n\n")
}

// 是否仍含模板说明注释：用于归档检查与回归断言
export function hasTemplateComment(text: string): boolean {
  return /(^|\n)[ \t]*<!--\s*status 为搁置时/.test(text)
}

// 模板占位行：整行精确匹配，避免把正文里讨论占位的句子误判为残留
const PLACEHOLDER_LINES: readonly RegExp[] = [
  /^（补充需求来源与现状）$/,
  /^（方案正文：.*$/,
  /^（待补）$/,
  /^\d+\.\s*（待补）$/,
  /^[-*+]\s*（待补）$/,
  /^[-*+]\s*代码：（待补）$/,
  /^[-*+]\s*归档前补完成情况$/,
  /^[-*+]\s*待开工后补$/,
  /^>\s*用户原话[：:]\s*（待补）$/,
  /^>\s*意图判定[：:]\s*（待补）$/,
]

// 返回仍存在的模板占位行；空数组表示干净
export function findTemplatePlaceholders(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((line) => line.trim())
  return lines.filter((line) => PLACEHOLDER_LINES.some((pattern) => pattern.test(line)))
}
