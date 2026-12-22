// 自建模式复杂度防护：长度、量词上限、嵌套量词与重叠选择分支统一在此判定，
// 供 compilePattern 与 matchGlob 共用，避免同一判据在多处漂移（对齐 C-48）
export const MAX_PATTERN_CHARS = 200
export const MAX_QUANTIFIERS = 20

// 量词计数：只数正则主体里的 + * ? 与 {m,n} 形态
const REGEX_QUANTIFIERS = /[+*?]|\{\d+(?:,\d*)?\}/g
// 嵌套量词（如 (a+)+）是回溯爆炸的典型形态
const NESTED_QUANTIFIER = /\([^()]*[+*][^()]*\)[+*{]/

export interface PatternGuardResult {
  ok: boolean
  reason?: string
}

export function patternTooLong(source: string): string | null {
  return source.length > MAX_PATTERN_CHARS ? `超过 ${MAX_PATTERN_CHARS} 字符上限` : null
}

export function countRegexQuantifiers(body: string): number {
  return body.match(REGEX_QUANTIFIERS)?.length ?? 0
}

export function hasNestedQuantifier(body: string): boolean {
  return NESTED_QUANTIFIER.test(body)
}

// 把组内顶层选择分支按 `|` 切开（忽略转义、字符类与嵌套组内的 `|`）
function splitTopLevelAlternatives(content: string): string[] {
  const alternatives: string[] = []
  let depth = 0
  let inClass = false
  let current = ""
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index] as string
    if (char === "\\") {
      current += char + (content[index + 1] ?? "")
      index += 1
      continue
    }
    if (char === "[" && !inClass) {
      inClass = true
      current += char
      continue
    }
    if (char === "]" && inClass) {
      inClass = false
      current += char
      continue
    }
    if (inClass) {
      current += char
      continue
    }
    if (char === "(") {
      depth += 1
      current += char
      continue
    }
    if (char === ")") {
      depth -= 1
      current += char
      continue
    }
    if (char === "|" && depth === 0) {
      alternatives.push(current)
      current = ""
      continue
    }
    current += char
  }
  alternatives.push(current)
  return alternatives
}

// 分支是否为纯字面量：含字符类、量词等结构时返回 null，避免对复杂形态误判
function literalAlternative(alt: string): string | null {
  let out = ""
  for (let index = 0; index < alt.length; index += 1) {
    const char = alt[index] as string
    if (char === "\\") {
      const escaped = alt[index + 1]
      if (escaped === undefined) return null
      if (/[dDsSwWbBAzZpPkKxuc]/.test(escaped)) return null
      out += escaped
      index += 1
      continue
    }
    if ("[](){}.*+?^$|".includes(char)) return null
    out += char
  }
  return out
}

// 是否存在重叠选择分支：如 (a|aa)+、(?:http|https)+ 的分支互为前缀/子串，配合外层量词会引发回溯爆炸
export function hasOverlappingAlternation(body: string): boolean {
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index]
    if (char === "\\") {
      index += 1
      continue
    }
    if (char !== "(") continue
    let depth = 1
    let end = index + 1
    for (; end < body.length; end += 1) {
      const inner = body[end]
      if (inner === "\\") {
        end += 1
        continue
      }
      if (inner === "(") depth += 1
      else if (inner === ")") {
        depth -= 1
        if (depth === 0) break
      }
    }
    if (depth !== 0) return false
    let content = body.slice(index + 1, end)
    const after = body[end + 1] ?? ""
    index = end
    if (!/[+*{]/.test(after)) continue
    if (content.startsWith("?:")) content = content.slice(2)
    else if (content.startsWith("?")) continue
    const alternatives = splitTopLevelAlternatives(content)
    if (alternatives.length < 2) continue
    const literals = alternatives.map(literalAlternative)
    if (literals.some((item) => item === null)) continue
    const values = literals as string[]
    for (let i = 0; i < values.length; i += 1) {
      for (let j = 0; j < values.length; j += 1) {
        if (i === j) continue
        const a = values[i] as string
        const b = values[j] as string
        if (!a || !b) continue
        if (a === b || a.startsWith(b) || b.startsWith(a) || a.includes(b) || b.includes(a)) return true
      }
    }
  }
  return false
}

// 正则主体复杂度校验：嵌套量词与重叠选择分支先拦，再看量词总数
export function validateRegexBody(body: string): PatternGuardResult {
  if (hasNestedQuantifier(body)) return { ok: false, reason: "包含嵌套量词，可能引发回溯爆炸" }
  if (hasOverlappingAlternation(body)) return { ok: false, reason: "包含重叠选择分支，可能引发回溯爆炸" }
  if (countRegexQuantifiers(body) > MAX_QUANTIFIERS) {
    return { ok: false, reason: `量词超过 ${MAX_QUANTIFIERS} 个，可能引发回溯爆炸` }
  }
  return { ok: true }
}

// glob 复杂度校验：长度上限与通配符数量上限（`*` / `?` 各自算一个量词）
export function validateGlobPattern(source: string): PatternGuardResult {
  const tooLong = patternTooLong(source)
  if (tooLong) return { ok: false, reason: tooLong }
  const wildcards = (source.match(/[*?]/g) ?? []).length
  if (wildcards > MAX_QUANTIFIERS) {
    return { ok: false, reason: `量词超过 ${MAX_QUANTIFIERS} 个，可能引发回溯爆炸` }
  }
  return { ok: true }
}
