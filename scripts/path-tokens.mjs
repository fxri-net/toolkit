// 登记路径条目归一：任务档「影响范围」与规范一致性检查共用同一口径
// 只剥行尾括注，中间括号属于路径本身不动；空项与「无 / 不涉及 / —」不算路径
export function normalizePathToken(raw) {
  return String(raw)
    .replace(/`/g, "")
    .replace(/[（(][^）)]*[）)]\s*$/g, "")
    .replace(/^["']|["']$/g, "")
    .trim()
    .replace(/[。；;]+$/g, "")
    .replace(/\\/g, "/")
}

// 是否按路径处理：去掉占位与说明性取值，只收含路径分隔符或点号的项
export function isPathToken(token) {
  if (!token) return false
  if (/^(无|不涉及|—|-)$/.test(token)) return false
  return /[./]/.test(token)
}

// 按分隔符切项，但括号内的分隔符不切：括注里常写「a，b」这类说明
export function splitTokens(value) {
  const tokens = []
  let buffer = ""
  let depth = 0
  for (const char of String(value)) {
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

// 从任务档正文取出「- 文档触达：」登记的路径；与提交侧同一口径
export function parseTouchPaths(markdown) {
  const paths = []
  for (const line of String(markdown).replace(/\r\n/g, "\n").split("\n")) {
    const matched = /^\s*-\s*文档触达：(.+)$/.exec(line)
    if (!matched) continue
    for (const item of splitTokens(matched[1])) {
      const rel = normalizePathToken(item)
      if (isPathToken(rel)) paths.push(rel)
    }
  }
  return paths
}
