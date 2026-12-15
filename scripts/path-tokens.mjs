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

// 从任务档正文取出「- 文档触达：」登记的路径；与提交侧同一口径
export function parseTouchPaths(markdown) {
  const paths = []
  for (const line of String(markdown).replace(/\r\n/g, "\n").split("\n")) {
    const matched = /^\s*-\s*文档触达：(.+)$/.exec(line)
    if (!matched) continue
    for (const item of matched[1].split(/[、,，]/)) {
      const rel = normalizePathToken(item)
      if (isPathToken(rel)) paths.push(rel)
    }
  }
  return paths
}
