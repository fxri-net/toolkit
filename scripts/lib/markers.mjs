// 生成块标记工具：统一 start/end 包裹与区间替换，供各生成器共用
// 约定：start 与 end 各占一行，body 为标记之间的正文（不含标记本身）
// 行尾跟随目标文档现状：CRLF 文档里插入 LF 块会造出混合行尾，且让 --check 永远判定漂移

/**
 * 检测文本既有行尾：含 CRLF 取 CRLF，否则 LF。
 * @param {string} text 原文
 * @return {"\r\n"|"\n"} 行尾
 */
export function detectEol(text) {
  return text.includes("\r\n") ? "\r\n" : "\n"
}

/**
 * 用标记包裹生成内容。
 * @param {string} start 起始标记
 * @param {string} end 结束标记
 * @param {string} body 生成正文
 * @param {"\r\n"|"\n"} [eol] 行尾，默认 LF
 * @return {string} 带标记的生成块
 */
export function renderBlock(start, end, body, eol = "\n") {
  return `${start}${eol}${body}${eol}${end}`
}

/**
 * 用生成内容替换文本中的标记区间；标记缺失或顺序颠倒时返回 null。
 * @param {string} text 原文
 * @param {string} start 起始标记
 * @param {string} end 结束标记
 * @param {string} body 生成正文
 * @return {string|null} 替换后的文本
 */
export function applyBlock(text, start, end, body) {
  const from = text.indexOf(start)
  const to = text.indexOf(end)
  if (from < 0 || to < 0 || to < from) return null
  const eol = detectEol(text)
  // 正文统一归一到目标行尾后再拼装，避免 CRLF 文档里混入 LF 行
  const normalized = body.split(/\r?\n/).join(eol)
  return text.slice(0, from) + renderBlock(start, end, normalized, eol) + text.slice(to + end.length)
}
