// 开工凭据标记：已完成任务必须给出有效的开工凭据，check / archive / update / import 共用本校验
// 有效值只有两类：用户原句「…」或 无需执行（仅评估/记录）；空值与待补占位均视为无效

export const START_PROOF_PREFIX = "> 开工凭据："

// 单条开工凭据：line 为 1 基行号；valid 表示取值是否可采纳
export interface StartProofState {
  line: number | null
  value: string
  valid: boolean
}

// 取值合法性：必须明确表达「已开工」或「无需执行」，拒绝空值与模板占位
export function isValidStartProofValue(value: string): boolean {
  const text = value.trim()
  if (text === "" || text === "（待补）") return false
  if (text.startsWith("用户原句「") && text.endsWith("」")) {
    const inner = text.slice("用户原句「".length, -1).trim()
    return inner !== "" && inner !== "…"
  }
  return text.startsWith("无需执行")
}

// 扫描正文中的所有开工凭据行：跳过 fenced code block，避免示例文本被误认
function collectStartProofs(content: string): Array<{ line: number; value: string }> {
  const found: Array<{ line: number; value: string }> = []
  const lines = content.split(/\r?\n/)
  let fence: string | null = null
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? ""
    const fenceHit = /^\s*(`{3,}|~{3,})/.exec(text)
    if (fenceHit) {
      const marker = (fenceHit[1] ?? "").startsWith("`") ? "`" : "~"
      fence = fence === null ? marker : fence === marker ? null : fence
      continue
    }
    if (fence !== null) continue
    const hit = /^\s*>\s*开工凭据\s*[：:]\s*(.*)$/.exec(text)
    if (hit) found.push({ line: i + 1, value: (hit[1] ?? "").trim() })
  }
  return found
}

// 读取首个开工凭据行；没有则 line=null、valid=false
export function readStartProof(content: string): StartProofState {
  const first = collectStartProofs(content)[0]
  if (!first) return { line: null, value: "", valid: false }
  return { line: first.line, value: first.value, valid: isValidStartProofValue(first.value) }
}

// 是否存在任意一条有效开工凭据：允许多行时以任一有效为准
export function hasValidStartProof(content: string): boolean {
  return collectStartProofs(content).some((item) => isValidStartProofValue(item.value))
}

// 渲染写入行：裸原句自动包成 用户原句「…」；已带前缀的原样保留
export function renderStartProof(value: string): string {
  const text = value.trim()
  if (!text) throw new Error("开工凭据不能为空")
  if (text === "（待补）") throw new Error("开工凭据不能是模板占位「（待补）」")
  const rendered = /^(用户原句|无需执行)/.test(text) ? text : `用户原句「${text}」`
  if (!isValidStartProofValue(rendered)) {
    throw new Error(`开工凭据格式无效：${rendered}；应写 用户原句「…」或 无需执行（仅评估/记录）`)
  }
  return `${START_PROOF_PREFIX}${rendered}`
}

// 在正文中写入或替换开工凭据行：优先替换已有行，否则插到需求来源行 / 计划位置 / H1 之后
export function setStartProofInBody(body: string, value: string): string {
  const rendered = renderStartProof(value)
  const lines = body.split(/\r?\n/)
  let fence: string | null = null
  let originAt = -1
  let planAt = -1
  let titleAt = -1
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i] ?? ""
    const fenceHit = /^\s*(`{3,}|~{3,})/.exec(text)
    if (fenceHit) {
      const marker = (fenceHit[1] ?? "").startsWith("`") ? "`" : "~"
      fence = fence === null ? marker : fence === marker ? null : fence
      continue
    }
    if (fence !== null) continue
    if (/^\s*>\s*开工凭据\s*[：:]/.test(text)) {
      lines[i] = rendered
      return lines.join("\n")
    }
    if (originAt < 0 && /^\s*>\s*需求来源\s*[：:]/.test(text)) originAt = i
    if (planAt < 0 && /^\s*>\s*计划位置\s*[：:]/.test(text)) planAt = i
    if (titleAt < 0 && /^#\s+/.test(text)) titleAt = i
  }
  const at = originAt >= 0 ? originAt : planAt >= 0 ? planAt : titleAt
  if (at >= 0) {
    lines.splice(at + 1, 0, rendered)
  } else {
    lines.unshift(rendered)
  }
  return lines.join("\n")
}

// 缺标记提示：给出可直接复制的补齐命令
export function startProofHint(key: string): string {
  return `运行 toolkit task update ${key} --start-proof "全部开始，按计划执行" 补齐；无执行动作写 --start-proof "无需执行（仅评估/记录）"`
}
