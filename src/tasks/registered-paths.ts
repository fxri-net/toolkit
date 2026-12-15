// 从任务档「影响范围」解析登记路径：- 文件：… / - 文档触达：…，顿号或逗号分隔；
// 去掉反引号、引号、行尾括注（如「（生成）」），只收含路径分隔符或点号的项
export function normalizePathToken(raw: string): string {
  return raw
    .replace(/`/g, "")
    .replace(/[（(][^）)]*[）)]\s*$/g, "")
    .replace(/^["']|["']$/g, "")
    .trim()
    .replace(/[。；;]+$/g, "")
    .replace(/\\/g, "/")
}

// 是否按路径处理：占位与说明性取值不算路径
export function isPathToken(token: string): boolean {
  if (!token) return false
  if (/^(无|不涉及|—|-)$/.test(token)) return false
  return /[./]/.test(token)
}

// 按分隔符切项，但括号内的分隔符不切：括注里常写「a，b」这类说明
function splitTokens(value: string): string[] {
  const tokens: string[] = []
  let buffer = ""
  let depth = 0
  for (const char of value) {
    if (char === "（" || char === "(") depth += 1
    else if (char === "）" || char === ")") depth = Math.max(0, depth - 1)
    if (depth === 0 && /[、,，]/.test(char)) {
      tokens.push(buffer)
      buffer = ""
      continue
    }
    buffer += char
  }
  tokens.push(buffer)
  return tokens
}

// 按行收集登记路径；pattern 决定收哪些行（文件 / 文档触达 / 只看触达）
function collectPaths(content: string, pattern: RegExp): string[] {
  const paths = new Set<string>()
  for (const line of content.replace(/\r\n?/g, "\n").split("\n")) {
    const matched = pattern.exec(line)
    if (!matched) continue
    for (const raw of splitTokens(matched[1] ?? "")) {
      const path = normalizePathToken(raw)
      if (isPathToken(path)) paths.add(path)
    }
  }
  return [...paths]
}

export function parseRegisteredPaths(content: string): string[] {
  return collectPaths(content, /^\s*-\s*(?:文件|文档触达)：(.*)$/)
}

// 只取「文档触达」：该行指向的路径必须真实存在，文件行允许登记已删除对象
export function parseTouchPaths(content: string): string[] {
  return collectPaths(content, /^\s*-\s*文档触达：(.*)$/)
}
