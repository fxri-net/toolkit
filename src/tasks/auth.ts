// 开工凭据判定：默认拒绝；先判句子类型，再要求命中执行 / 动作 / 交付词族
// 词族可在 task.startProofMarkers 追加；未命中时按 task.startProofFallback（ask / deny）处置
import { getConfigSection } from "../config"

export const START_PROOF_PREFIX = "> 开工凭据："
// 执行意图：闭集，与开工凭据并列；任意外语原句由 AI 判定后写这里，工具只认闭集
export const EXECUTION_INTENT_PREFIX = "> 执行意图："
export const EXECUTION_INTENTS = ["执行", "无需执行"] as const
export type ExecutionIntent = (typeof EXECUTION_INTENTS)[number]

export type StartProofKind = "execution" | "nonAuthorization" | "needsConfirmation"

// 判定结果：category 用于错误提示，指出命中类别（疑问 / 请求方案 / 评价 / 否定 / 未命中词族等）
export interface StartProofClassification {
  kind: StartProofKind
  category: string
}

// 单条开工凭据：line 为 1 基行号；valid 表示取值是否可采纳
export interface StartProofState {
  line: number | null
  value: string
  valid: boolean
}

// 执行 / 动作 / 交付词族（中英）：命中任一即视为执行信号
// 近义词与类似组词直接并入族内，不再要求用户按固定词表说话
const ACTION_MARKERS = [
  // 开工 / 执行
  "开始", "开工", "执行", "动手", "干吧", "开干", "开整", "上手", "干起来", "走起", "启动", "落地", "实施", "落实", "运行",
  // 按方案执行
  "按计划", "照计划", "照这个", "按这个", "按方案", "按你推荐", "就按",
  // 继续 / 恢复
  "继续", "接着", "往下", "恢复", "来吧",
  // 动作 / 改动
  "修复", "修改", "调整", "优化", "更新", "替换", "补上", "补全", "补齐", "加上", "新增", "删掉", "删除", "移除",
  "新建", "重做", "做掉", "处理", "解决", "撤掉", "撤回", "回归", "实现", "增加", "建立", "立一条", "固化", "修正",
  "改成", "改掉", "搞定", "弄完", "修掉", "对齐", "统一", "拆分", "迁移", "回填", "改名", "重命名",
  // 交付 / 收尾
  "提交", "合并", "发版", "发布", "推送", "收尾", "完成", "归档",
  // 委托 / 裁量
  "你看着办", "随你", "都行", "按你的建议",
]

const ACTION_MARKERS_EN = [
  "start", "go", "proceed", "continue", "resume", "execute", "run", "do", "implement", "apply", "fix", "change",
  "update", "add", "remove", "create", "write", "ship", "release", "push", "merge", "finish", "solve", "handle",
]

// 否定 / 暂停：只认指向授权本身的短语，避免把「停止生成 X」「取消某功能」这类对象指令误判为否定
const NEGATIVE_MARKERS = [
  "先别", "暂不", "暂缓", "不要执行", "不要开始", "不要开工", "不要做", "不执行", "不开始", "不开工", "先不", "先等", "等我说",
  "取消授权", "取消执行", "取消开工", "停止执行", "停止开工", "别执行", "别开始", "别做", "别提交", "别发版", "别推送",
  "hold on", "cancel authorization", "stop execution",
]

// 句子类型线索：疑问 / 请求方案或只读 / 陈述愿望 / 假设
const QUESTION_RE = /[?？]|吗|呢|是否|是不是|能不能|可不可以|合适吗|要不要|怎么样|怎么|如何|为什么|\b(what|how|why|whether)\b/i
const PLAN_RE = /出个方案|给个方案|先方案|方案呢|列个计划|列计划|说下步骤|说下方案|整理成方案|评估|复核|分析|讨论|看看|看一下|落档|梳理|\b(plan|review|analyze)\b/i
const DESIRE_RE = /我想要|我想|我觉得|我认为|需要|应该|最好|希望|\b(i want|i think|we should|it would be better)\b/i
const HYPOTHETICAL_RE = /如果|假如|要是|万一|到时候|\bif\b/i

// 纯应答与评价：只在没有执行信号时判非授权
const PURE_RESPONSE_RE = /^(好|好的|行|可以|嗯|哦|OK|ok|sure|LGTM|没问题|同意|认可|全部接受|接受方案)[。.!！?？\s]*$/
const EVALUATION_RE = /方案(可以|不错|挺好|没问题)|定稿|接受方案|全部接受|同意方案|认可方案|looks good|sounds good|approved|LGTM|works for me/i

// 项目可追加的执行词族（字符串列表或逗号分隔字符串）
function extraMarkers(): string[] {
  const raw = getConfigSection("task")?.startProofMarkers
  if (Array.isArray(raw)) return raw.filter((item): item is string => typeof item === "string" && item.trim() !== "")
  if (typeof raw === "string") return raw.split(",").map((item) => item.trim()).filter(Boolean)
  return []
}

// 是否命中执行 / 动作 / 交付词族
function hasAction(inner: string): boolean {
  const markers = [...ACTION_MARKERS, ...extraMarkers()]
  if (markers.some((marker) => inner.includes(marker))) return true
  return ACTION_MARKERS_EN.some((marker) => new RegExp(`\\b${marker}\\b`, "i").test(inner))
}

// 过短且无对象：去掉标点后少于 4 个汉字且少于 2 个词
function isTooShort(inner: string): boolean {
  const text = inner.replace(/[\s，。！？、,.!?;；:：'"“”‘’()（）[\]【】]/g, "")
  const cjk = [...text].filter((ch) => /[\u4e00-\u9fff]/.test(ch)).length
  const words = text.split(/\s+/).filter(Boolean).length
  return cjk < 4 && words < 2
}

// 未命中词族时的兜底：ask 返回需确认，deny 直接判非授权
function fallbackKind(): StartProofKind {
  return getConfigSection("task")?.startProofFallback === "deny" ? "nonAuthorization" : "needsConfirmation"
}

// 句子类型优先：疑问 / 否定 / 愿望 / 假设先拦截；再要求命中执行词族；最后才看评价与只读
export function classifyStartProof(value: string): StartProofClassification {
  const text = value.trim()
  if (!text) return { kind: "nonAuthorization", category: "空" }
  if (text === "（待补）") return { kind: "nonAuthorization", category: "占位" }
  if (text.startsWith("无需执行")) return { kind: "nonAuthorization", category: "无需执行（仅评估/记录）" }
  if (!text.startsWith("用户原句「") || !text.endsWith("」")) return { kind: "nonAuthorization", category: "格式" }
  const inner = text.slice("用户原句「".length, -1).trim()
  if (!inner) return { kind: "nonAuthorization", category: "空" }
  if (NEGATIVE_MARKERS.some((marker) => inner.includes(marker))) return { kind: "nonAuthorization", category: "否定 / 暂停" }
  if (QUESTION_RE.test(inner)) return { kind: "nonAuthorization", category: "疑问 / 征询" }
  if (DESIRE_RE.test(inner)) return { kind: "nonAuthorization", category: "陈述愿望 / 必要性" }
  if (HYPOTHETICAL_RE.test(inner)) return { kind: "nonAuthorization", category: "假设 / 条件" }
  if (hasAction(inner)) return { kind: "execution", category: "执行" }
  if (PURE_RESPONSE_RE.test(inner)) return { kind: "nonAuthorization", category: "评价 / 应答" }
  if (PLAN_RE.test(inner)) return { kind: "nonAuthorization", category: "只读 / 规划" }
  if (EVALUATION_RE.test(inner)) return { kind: "nonAuthorization", category: "评价 / 认可" }
  if (isTooShort(inner)) return { kind: "nonAuthorization", category: "过短 / 无信息" }
  return { kind: fallbackKind(), category: "未命中开工词族" }
}

// 取值合法性：用户原句须命中执行词族；无需执行仅用于无执行动作的任务
export function isValidStartProofValue(value: string): boolean {
  const text = value.trim()
  if (text.startsWith("无需执行")) return true
  return classifyStartProof(text).kind === "execution"
}

// 执行类开工凭据：只认用户原句中的执行信号，不认「无需执行」
export function isExecutionStartProofValue(value: string): boolean {
  return classifyStartProof(value.trim()).kind === "execution"
}

// 扫描正文中的指定引用行：跳过 fenced code block，避免示例文本被误认
function collectQuotedLines(content: string, label: string): Array<{ line: number; value: string }> {
  const found: Array<{ line: number; value: string }> = []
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

function collectStartProofs(content: string): Array<{ line: number; value: string }> {
  return collectQuotedLines(content, "开工凭据")
}

// 执行意图行：闭集「执行 / 无需执行」，与开工凭据并列
export function executionIntentLines(content: string): Array<{ line: number; value: string }> {
  return collectQuotedLines(content, "执行意图")
}

export function readExecutionIntent(content: string): { line: number | null; value: string } {
  const first = executionIntentLines(content)[0]
  return first ?? { line: null, value: "" }
}

// 原句取值：剥掉「用户原句「…」」外壳
function proofInner(value: string): string {
  const text = value.trim()
  return text.startsWith("用户原句「") && text.endsWith("」") ? text.slice("用户原句「".length, -1).trim() : text
}

// 执行类原句：非空、非占位、不是「无需执行」
function isAcceptableExecutionProof(value: string): boolean {
  const inner = proofInner(value)
  return inner !== "" && inner !== "（待补）" && !inner.startsWith("无需执行")
}

// 无需执行凭据：沿用旧形态
function isNoExecutionProof(value: string): boolean {
  return value.trim().startsWith("无需执行")
}

// 读取首个开工凭据行；有「执行意图」时以意图为准，原句只校验非空 / 非占位
export function readStartProof(content: string): StartProofState {
  const first = collectStartProofs(content)[0]
  if (!first) return { line: null, value: "", valid: false }
  const intent = readExecutionIntent(content)
  if (intent.line !== null) {
    const valid =
      intent.value === "执行" ? isAcceptableExecutionProof(first.value) : intent.value === "无需执行" ? isNoExecutionProof(first.value) : false
    return { line: first.line, value: first.value, valid }
  }
  return { line: first.line, value: first.value, valid: isValidStartProofValue(first.value) }
}

// 是否存在有效开工凭据：只采纳首条凭据，避免在末尾追加合法行绕过前面的无效行
export function hasValidStartProof(content: string): boolean {
  return readStartProof(content).valid
}

// 是否存在执行类开工凭据：有执行意图时以意图为准，否则回退旧词族
export function hasExecutionStartProof(content: string): boolean {
  const first = readStartProof(content)
  if (first.line === null) return false
  const intent = readExecutionIntent(content)
  if (intent.line !== null) return intent.value === "执行" && isAcceptableExecutionProof(first.value)
  return isExecutionStartProofValue(first.value)
}

// 全部开工凭据行：供检查重复行与诊断使用
export function startProofLines(content: string): Array<{ line: number; value: string }> {
  return collectStartProofs(content)
}

// 渲染写入行：有执行意图时以意图为准，否则回退旧词族
export function renderStartProof(value: string, intent?: string): string {
  const text = value.trim()
  if (!text) throw new Error("开工凭据不能为空")
  if (text === "（待补）") throw new Error("开工凭据不能是模板占位「（待补）」")
  if (intent !== undefined) {
    if (!(EXECUTION_INTENTS as readonly string[]).includes(intent)) {
      throw new Error(`非法执行意图：${intent}（仅支持 ${EXECUTION_INTENTS.join(" / ")}）`)
    }
    if (intent === "无需执行") return `${START_PROOF_PREFIX}无需执行（仅评估/记录）`
    const inner = proofInner(text)
    if (!inner || inner === "（待补）") throw new Error("开工凭据不能为空")
    if (inner.startsWith("无需执行")) throw new Error("执行意图为「执行」时，原句不能是「无需执行」")
    return `${START_PROOF_PREFIX}用户原句「${inner}」`
  }
  if (text.startsWith("无需执行")) return `${START_PROOF_PREFIX}${text}`
  const inner = proofInner(text)
  const rendered = `用户原句「${inner}」`
  const result = classifyStartProof(rendered)
  if (result.kind === "execution") return `${START_PROOF_PREFIX}${rendered}`
  if (result.kind === "needsConfirmation") {
    throw new Error(
      `未命中开工词族，需确认：${rendered}；请向用户确认后回复「执行」，或用 task.startProofMarkers 补充词族`,
    )
  }
  throw new Error(
    `开工凭据缺少明确执行意图（${result.category}）：${rendered}；方案评价、疑问、请求方案、陈述愿望、只读规划、否定都不算开工凭据`,
  )
}

// 写入 / 替换执行意图行：非法取值直接拒绝
export function setExecutionIntentInBody(body: string, intent: string): string {
  if (!(EXECUTION_INTENTS as readonly string[]).includes(intent)) {
    throw new Error(`非法执行意图：${intent}（仅支持 ${EXECUTION_INTENTS.join(" / ")}）`)
  }
  const line = `${EXECUTION_INTENT_PREFIX}${intent}`
  const lines = body.split(/\r?\n/)
  let fence: string | null = null
  let proofAt = -1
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
    if (/^\s*>\s*执行意图\s*[：:]/.test(text)) {
      lines[i] = line
      return lines.join("\n")
    }
    if (proofAt < 0 && /^\s*>\s*开工凭据\s*[：:]/.test(text)) proofAt = i
    if (originAt < 0 && /^\s*>\s*需求来源\s*[：:]/.test(text)) originAt = i
    if (planAt < 0 && /^\s*>\s*计划位置\s*[：:]/.test(text)) planAt = i
    if (titleAt < 0 && /^#\s+/.test(text)) titleAt = i
  }
  const at = proofAt >= 0 ? proofAt : originAt >= 0 ? originAt : planAt >= 0 ? planAt : titleAt
  if (at >= 0) lines.splice(at + 1, 0, line)
  else lines.unshift(line)
  return lines.join("\n")
}

// 在正文中写入或替换开工凭据行；带意图时同时写入意图行
export function setStartProofInBody(body: string, value: string, intent?: string): string {
  const rendered = renderStartProof(value, intent)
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
      const next = lines.join("\n")
      return intent === undefined ? next : setExecutionIntentInBody(next, intent)
    }
    if (originAt < 0 && /^\s*>\s*需求来源\s*[：:]/.test(text)) originAt = i
    if (planAt < 0 && /^\s*>\s*计划位置\s*[：:]/.test(text)) planAt = i
    if (titleAt < 0 && /^#\s+/.test(text)) titleAt = i
  }
  const at = originAt >= 0 ? originAt : planAt >= 0 ? planAt : titleAt
  if (at >= 0) lines.splice(at + 1, 0, rendered)
  else lines.unshift(rendered)
  const next = lines.join("\n")
  return intent === undefined ? next : setExecutionIntentInBody(next, intent)
}

// 缺标记提示：给出可直接复制的补齐命令
export function startProofHint(key: string): string {
  return `运行 toolkit task update ${key} --start-proof "全部开始，按计划执行" 补齐；无执行动作写 --start-proof "无需执行（仅评估/记录）"`
}
