// 开工凭据：记录用户原话与 AI 意图判定；工具只做结构校验与状态约束
// 语义判断由 AI 负责；这里不维护关键词白名单，也不推断意图
export const USER_MESSAGE_LABEL = "用户原话"
export const INTENT_LABEL = "意图判定"
export const INTENT_NOTE_LABEL = "判定说明"

export const USER_MESSAGE_PREFIX = `> ${USER_MESSAGE_LABEL}：`
export const INTENT_PREFIX = `> ${INTENT_LABEL}：`
export const INTENT_NOTE_PREFIX = `> ${INTENT_NOTE_LABEL}：`

// 意图闭集：执行（可开工）/ 讨论（先讨论，不执行）/ 无需执行（仅评估 / 记录）
export const INTENTS = ["执行", "讨论", "无需执行"] as const
export type Intent = (typeof INTENTS)[number]

// 仅评估 / 记录时的固定原话形态
export const NO_EXECUTION_TEXT = "无需执行（仅评估/记录）"

// 单行引用：line 为 1 基行号
export interface QuotedLine {
  line: number
  value: string
}

// 开工凭据状态：三条记录行各自位置与取值；valid 表示结构上可采纳
export interface StartProofState {
  messageLine: number | null
  message: string
  intentLine: number | null
  intent: string
  noteLine: number | null
  note: string
  valid: boolean
}

// 是否含有效内容：允许任意语言与长度，只拒绝空白、占位与纯标点
function hasContent(value: string): boolean {
  const text = value.trim()
  if (!text || text === "（待补）") return false
  return /[\p{L}\p{N}]/u.test(text)
}

// 用户原话合法性：非空、非占位即可；不做语义判断
export function isValidUserMessage(value: string): boolean {
  return hasContent(value)
}

// 意图判定合法性：只认闭集
export function isValidIntent(value: string): boolean {
  return (INTENTS as readonly string[]).includes(value)
}

// 扫描正文中的指定引用行：跳过 fenced code block，避免示例文本被误认
function collectLines(content: string, label: string): QuotedLine[] {
  const found: QuotedLine[] = []
  const lines = content.split(/\r?\n/)
  const re = new RegExp(`^\\s*>\\s*${label}\\s*[：:]\\s*(.*)$`)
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
    const hit = re.exec(text)
    if (hit) found.push({ line: i + 1, value: (hit[1] ?? "").trim() })
  }
  return found
}

// 用户原话行：供检查重复行与诊断使用
export function userMessageLines(content: string): QuotedLine[] {
  return collectLines(content, USER_MESSAGE_LABEL)
}

// 意图判定行
export function intentLines(content: string): QuotedLine[] {
  return collectLines(content, INTENT_LABEL)
}

// 判定说明行
export function intentNoteLines(content: string): QuotedLine[] {
  return collectLines(content, INTENT_NOTE_LABEL)
}

// 读取首条用户原话、意图判定与判定说明；缺任一必要行或取值非法即不可采纳
export function readStartProof(content: string): StartProofState {
  const message = userMessageLines(content)[0]
  const intent = intentLines(content)[0]
  const note = intentNoteLines(content)[0]
  const valid = Boolean(message && isValidUserMessage(message.value) && intent && isValidIntent(intent.value))
  return {
    messageLine: message?.line ?? null,
    message: message?.value ?? "",
    intentLine: intent?.line ?? null,
    intent: intent?.value ?? "",
    noteLine: note?.line ?? null,
    note: note?.value ?? "",
    valid,
  }
}

// 是否存在有效开工凭据：结构完整即有效
export function hasValidStartProof(content: string): boolean {
  return readStartProof(content).valid
}

// 是否存在执行类开工凭据：意图判定必须为「执行」
export function hasExecutionStartProof(content: string): boolean {
  const state = readStartProof(content)
  return state.valid && state.intent === "执行"
}

// 渲染用户原话行：逐字保留，拒绝空值、占位与多行
export function renderUserMessage(value: string): string {
  const text = value.trim()
  if (!text || text === "（待补）") throw new Error("用户原话不能为空或模板占位「（待补）」")
  if (/[\r\n]/.test(text)) throw new Error("用户原话不能包含换行；请传入单行原文")
  return `${USER_MESSAGE_PREFIX}${text}`
}

// 渲染意图判定行：非法取值直接拒绝
export function renderIntent(value: string): string {
  if (!isValidIntent(value)) throw new Error(`非法意图判定：${value}（仅支持 ${INTENTS.join(" / ")}）`)
  return `${INTENT_PREFIX}${value}`
}

// 渲染判定说明行：空值返回空串，表示不写该行
export function renderIntentNote(value: string): string {
  const text = value.trim()
  return text ? `${INTENT_NOTE_PREFIX}${text}` : ""
}

// 旧字段行：写入新凭据时一并移除，避免同一档里新旧字段并存
const LEGACY_LINE_RE = /^\s*>\s*(开工凭据|执行意图)\s*[：:]/

// 替换或插入一行：已有同名行就地替换，否则插到指定锚点之后
function setLine(lines: string[], label: string, rendered: string, anchor: number): number {
  const re = new RegExp(`^\\s*>\\s*${label}\\s*[：:]`)
  const at = lines.findIndex((line) => re.test(line))
  if (at >= 0) {
    lines[at] = rendered
    return at
  }
  const pos = anchor + 1
  lines.splice(pos, 0, rendered)
  return pos
}

// 写入 / 替换开工凭据：用户原话 → 意图判定 → 判定说明；同时清掉旧字段行
export function setStartProofInBody(body: string, message: string, intent: string, note?: string): string {
  const renderedMessage = renderUserMessage(message)
  const renderedIntent = renderIntent(intent)
  const renderedNote = note === undefined ? "" : renderIntentNote(note)
  const lines = body.split(/\r?\n/).filter((line) => !LEGACY_LINE_RE.test(line))

  const originAt = lines.findIndex((line) => /^\s*>\s*需求来源\s*[：:]/.test(line))
  const planAt = lines.findIndex((line) => /^\s*>\s*计划位置\s*[：:]/.test(line))
  const titleAt = lines.findIndex((line) => /^#\s+/.test(line))
  const anchor = originAt >= 0 ? originAt : planAt >= 0 ? planAt : titleAt
  const messageAt = setLine(lines, USER_MESSAGE_LABEL, renderedMessage, anchor)
  const intentAt = setLine(lines, INTENT_LABEL, renderedIntent, messageAt)
  if (renderedNote) {
    setLine(lines, INTENT_NOTE_LABEL, renderedNote, intentAt)
  } else {
    const noteAt = lines.findIndex((line) => /^\s*>\s*判定说明\s*[：:]/.test(line))
    if (noteAt >= 0) lines.splice(noteAt, 1)
  }
  return lines.join("\n")
}

// 缺标记提示：给出可直接复制的补齐命令，不诱导改写原话
export function startProofHint(key: string): string {
  return `运行 toolkit task update ${key} --user-message "<逐字用户原话>" --intent <执行|讨论|无需执行> 补齐`
}
