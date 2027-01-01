// 任务文件写入：按模板建档与改字段，保持 frontmatter 键序与正文原样
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { userInfo } from "node:os"
import { basename, join } from "node:path"
import { normalizeIfEnabled, reportNormalizedPaths } from "../privacy/paths"
import { startProofHint, hasValidStartProof, hasExecutionStartProof, setStartProofInBody } from "./auth"
import { assertPlanStart } from "./plan-gate"
import { isSingleSegmentName } from "../safe-remove"
import { normalizeCompleted, normalizePlanHash } from "./archive-block"
import { inspectTaskCompleteness } from "./completeness"
import { hasDeliverableRegistration } from "./deliverable"
import { stripTemplateComments } from "./template-residue"
import { normalizeMetadataBlockquote } from "./archive-block"
import { indexArchivedBlocks } from "./archive-index"
import { assertGateWaivers, renderGateWaiver } from "./waivers"
import { legacyTaskConflictHint } from "./paths"
import { cleanTaskTitle, ownerNameIssues, taskBrief } from "./name"

// 完成时间必须精确到秒：分钟精度或自由文本一律报错，由调用方改为实际时间后重试
function assertCompletedSeconds(value: string): string {
  const trimmed = value.trim()
  if (!/^\d{4}-\d{1,2}-\d{1,2}[T\s]\d{1,2}:\d{2}:\d{2}$/.test(trimmed)) {
    throw new Error(`完成时间须精确到秒：YYYY-MM-DD HH:mm:ss（收到「${value}」）`)
  }
  return normalizeCompleted(trimmed)
}
import { skillPackageDir } from "../skill/source/package"
import { ALL_STATUSES, DONE_STATUSES, IN_FLIGHT_STATUSES, type TaskStatus } from "./types"

// 本机默认负责人：优先 git user.name，失败回落系统用户名
export function defaultOwner(): string {
  try {
    const name = execFileSync("git", ["config", "user.name"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
    if (name) return name
  } catch {
    // 非 git 仓库或未配置时回落系统用户名
  }
  return userInfo().username
}

// 当天日期：本地时区的 YYYYMMDD
export function todayStamp(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
}

// 任务简述：统一委托 taskBrief，保留导出供内部调用与测试兼容
export function taskSlug(title: string): string {
  return taskBrief(title).brief
}

// 计划位置行：纯文案自动补「> 计划位置：」前缀，已带前缀的原样保留，空值回落待排期
function formatPlanPosition(raw?: string): string {
  const text = (raw ?? "").trim()
  if (!text) return "> 计划位置：待排期；前置：无；后继：无"
  if (text.startsWith("> 计划位置：")) return text
  if (text.startsWith("计划位置：")) return `> ${text}`
  return `> 计划位置：${text}`
}

// 模板读取：优先包内技能资产，缺失时用内置最小骨架
function readTemplate(): string {
  const file = join(skillPackageDir(), "skills", "fxri-plan-task", "assets", "active-task-template.md")
  if (existsSync(file)) return readFileSync(file, "utf8")
  return [
    "---",
    "owner: <负责人>",
    "status: 待办",
    "created: <创建日>",
    "updated: <创建日>",
    "completed: ''",
    "depends_on: []",
    "scope: <影响范围>",
    "---",
    "",
    "# 任务标题",
    "",
    "> 计划位置：待排期；前置：无；后继：无",
    "> 需求来源：（待补）",
    "> 用户原话：（待补）",
    "> 意图判定：（待补）",
    "",
    "## 背景",
    "",
    "## 实施方案",
    "",
    "## 影响范围",
    "",
    "## 验证方式",
    "",
    "## 回滚",
    "",
    "## 完成情况",
    "",
    "- 归档前补完成情况",
    "",
  ].join("\n")
}

// 选项值渲染：字符串加引号（含特殊字符时），数组写 JSON
function renderValue(key: string, value: string | string[]): string {
  if (Array.isArray(value)) return JSON.stringify(value)
  if (value === "") return "''"
  return /^[\w.\-\u4e00-\u9fa5]+$/.test(value) ? value : JSON.stringify(value)
}

// 写入 / 替换门禁豁免行：统一放在 `> 计划：` 之后，缺计划标识时放在 `> 计划位置：` 之后
function withGateWaivers(content: string, waivers: Array<{ id: string; proof: string }>): string {
  assertGateWaivers(waivers)
  const lines = content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => !/^\s*>\s*门禁豁免\s*[：:]/.test(line))
  if (waivers.length === 0) return lines.join("\n")
  const planAt = lines.findIndex((line) => /^\s*>\s*计划\s*[：:]/.test(line))
  const positionAt = lines.findIndex((line) => /^\s*>\s*计划位置\s*[：:]/.test(line))
  const at = planAt >= 0 ? planAt : positionAt
  if (at < 0) throw new Error("任务档缺少「> 计划位置：」行，无法写入门禁豁免")
  lines.splice(at + 1, 0, ...waivers.map((waiver) => renderGateWaiver(waiver.id, waiver.proof)))
  return lines.join("\n")
}

// 写入文件：统一 UTF-8 无 BOM + LF；档位开启时归一正文里的本机路径
function writeFile(file: string, content: string): void {
  const normalized = normalizeIfEnabled(content.replace(/\r\n/g, "\n"))
  reportNormalizedPaths(normalized.count)
  writeFileSync(file, normalized.text, { encoding: "utf8" })
}

export interface AddTaskInput {
  dir: string
  title: string
  owner?: string
  scope: string
  dependsOn?: string[]
  plan?: string
  // 计划标识：`YYYYMMDD-<hash>`，写入正文 `> 计划：` 供门禁核对
  planId?: string
  // 门禁豁免：用户授权后把可豁免项降为提醒，写入正文 `> 门禁豁免：`
  waivers?: Array<{ id: string; proof: string }>
  dryRun?: boolean
  now?: Date
}

// 新建任务档：返回目标路径与内容；同名已存在时抛错
export function createTask(input: AddTaskInput): { file: string; content: string; warning?: string } {
  const now = input.now ?? new Date()
  const stamp = todayStamp(now)
  const owner = input.owner?.trim() || defaultOwner()
  // 负责人会拼进任务文件名：必须是单段名并满足跨平台文件名段约束，避免越界路径或不可移植名称
  const ownerIssues = ownerNameIssues(owner)
  if (!isSingleSegmentName(owner) || ownerIssues.length > 0) {
    const detail = ownerIssues.length > 0 ? ownerIssues.join("；") : "不能含路径分隔符或 * ? \" < > | 等字符"
    throw new Error(`负责人名非法：${owner}（${detail}）`)
  }
  if (!cleanTaskTitle(input.title)) throw new Error("任务标题无法生成合法简述")
  const { brief: slug, truncated } = taskBrief(input.title)
  const monthDir = join(input.dir, "active", stamp.slice(0, 6))
  const key = `${stamp}-${owner}-${slug}`
  const file = join(monthDir, `${key}.md`)
  if (existsSync(file)) throw new Error(`任务档已存在：${file}`)
  // 归档块身份是「标题 + 计划标识」：同名不同计划可共存；同名且同计划、或本次无计划标识（身份不明）才拒绝建档
  const planIdentity = input.planId?.trim() ? normalizePlanHash(input.planId) : ""
  const blocking = (indexArchivedBlocks(join(input.dir, "archive")).get(key) ?? []).filter(
    (ref) => !planIdentity || !ref.planHash || ref.planHash === planIdentity,
  )
  if (blocking.length > 0) {
    throw new Error(
      `任务键与已归档块同名：${key}（已归档于 ${blocking.map((ref) => `${ref.file}${ref.planHash ? `（计划 ${ref.planHash}）` : ""}`).join("、")}）；` +
        (planIdentity
          ? "同名且计划标识相同或旧块缺计划标识会在归档时覆盖历史块，请改任务标题后再建档"
          : "本次未给计划标识，无法与同名历史块区分；补 --plan-hash 或改任务标题后再建档"),
    )
  }

  let content = stripTemplateComments(readTemplate())
    .replace("<负责人 git 用户名>", owner)
    .replace("<负责人>", owner)
    .replace("<创建日 YYYYMMDD，随每次修改同步>", stamp)
    .replace("<创建日 YYYYMMDD>", stamp)
    .replace("<创建日>", stamp)
    .replace("<影响范围>", input.scope)
    .replace("# 任务标题", `# ${input.title}`)
  // 计划位置行：显式给出时原样写入，否则标注待排期
  content = content.replace(/> 计划位置：.*$/m, formatPlanPosition(input.plan))
  // 计划标识：只接受 `YYYYMMDD-<hash>`
  const planValue = input.planId?.trim()
  if (planValue) {
    content = content.replace(/(> 计划位置：.*\n)/, `$1> 计划：${planValue}\n`)
  }
  if (input.waivers?.length) content = withGateWaivers(content, input.waivers)
  // 需求来源：模板占位统一写待补，由建档人回填需求概括
  content = content.replace("<需求概括>", "（待补）")
  // 依赖：替换空数组或模板占位
  content = content.replace(/^depends_on:.*$/m, `depends_on: ${JSON.stringify(input.dependsOn ?? [])}`)
  // 正文占位：换成自包含骨架
  content = content.replace(
    /（方案正文：[\s\S]*?）\n?/,
    [
      "## 背景",
      "",
      "（补充需求来源与现状）",
      "",
      "## 实施方案",
      "",
      "1. （待补）",
      "",
      "## 影响范围",
      "",
      "- 代码：（待补）",
      "",
      "## 验证方式",
      "",
      "- （待补）",
      "",
      "## 回滚",
      "",
      "单提交回退。",
      "",
      "## 完成情况",
      "",
      "- 归档前补完成情况",
      "",
    ].join("\n"),
  )

  if (!input.dryRun) {
    mkdirSync(monthDir, { recursive: true })
    writeFile(file, content)
  }
  const warning = truncated ? `任务「${input.title}」标题过长，文件名已截断为「${slug}」` : undefined
  return { file, content, ...(warning ? { warning } : {}) }
}

export interface UpdateTaskInput {
  dir: string
  key: string
  status?: string
  owner?: string
  scope?: string
  dependsOn?: string[]
  completed?: string
  // 用户原话：逐字记录用户消息；转进行中 / 阻塞 / 已完成时必填
  userMessage?: string
  // 意图判定：执行 / 讨论 / 无需执行；由 AI 判定，必填
  intent?: string
  // 判定说明：混合需求时写清执行项与讨论项的分拆；可选
  intentNote?: string
  // 计划标识：`YYYYMMDD-<hash>`；转「进行中」时须与任务档一致且缓存未过期
  planId?: string
  // 门禁豁免：整体替换正文「> 门禁豁免：」行；传空数组即清空
  waivers?: Array<{ id: string; proof: string }>
  // 计划缓存定位起点（默认 process.cwd）；任务目录在当前项目外时只校验哈希一致
  cwd?: string
  dryRun?: boolean
  now?: Date
}

// 在 active 下按文件名或唯一键查找任务档：命中不唯一时抛错
export function findActiveTask(dir: string, key: string): string {
  const root = join(dir, "active")
  const hits: string[] = []
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!entry.name.endsWith(".md")) continue
      if (entry.name === `${key}.md` || entry.name.includes(key)) hits.push(full)
    }
  }
  if (existsSync(root)) walk(root)
  if (hits.length === 0) {
    const legacyHint = legacyTaskConflictHint(dir, key)
    throw new Error(legacyHint ?? `未找到任务：${key}`)
  }
  if (hits.length > 1) throw new Error(`任务关键字命中多个文件，请写完整文件名：${hits.map((file) => basename(file)).join("、")}`)
  return hits[0]!
}

// 定位真实的「## 搁置」节：模板注释里也含同名占位，跳过 HTML 注释块
function heldSectionStart(lines: string[]): number {
  let inComment = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (inComment) {
      if (line.includes("-->")) inComment = false
      continue
    }
    if (line.trimStart().startsWith("<!--")) {
      if (!line.includes("-->")) inComment = true
      continue
    }
    if (/^##\s+搁置\s*$/.test(line)) return i
  }
  return -1
}

// 正文是否残留真实的搁置节：忽略模板注释，供归档检查使用
export function hasHeldSection(body: string): boolean {
  return heldSectionStart(body.replace(/\r\n?/g, "\n").split("\n")) !== -1
}

// 删除正文中的「## 搁置」整节：从精确标题到下一个二级标题（或文末），连同紧随空行
export function stripHeldSection(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").split("\n")
  const start = heldSectionStart(lines)
  if (start === -1) return body
  let end = start + 1
  while (end < lines.length && !/^##\s+\S/.test(lines[end] ?? "")) end++
  // 节后紧随的空行一并删除，避免删除后留下连续空行
  while (end < lines.length && lines[end] === "") end++
  const head = lines.slice(0, start)
  // 节前若已有多余空行（如模板占位注释删除后残留），收敛为一个空行
  while (head.length > 1 && head[head.length - 1] === "" && head[head.length - 2] === "") head.pop()
  return [...head, ...lines.slice(end)].join("\n")
}

// 改任务字段：只改 frontmatter 指定键，保留正文与未知字段
export function updateTask(input: UpdateTaskInput): { file: string; content: string; changes: string[] } {
  const file = findActiveTask(input.dir, input.key)
  const raw = readFileSync(file, "utf8")
  const match = /^(---\r?\n)([\s\S]*?)(\r?\n---)/.exec(raw)
  if (!match) throw new Error(`任务档缺少 frontmatter：${file}`)
  const lines = (match[2] ?? "").split(/\r?\n/)
  const stamp = todayStamp(input.now ?? new Date())
  const changes: string[] = []
  // 改前状态：从「搁置」唤醒时据此清理搁置节
  const previousStatus = lines.find((line) => line.startsWith("status:"))?.slice("status:".length).trim().replace(/^['"]|['"]$/g, "")

  // 计划表执行门禁：转入进行中前必须已展示计划表并在档内登记哈希，防止授权后跳过出表直接开工
  if (input.status === "进行中" && previousStatus !== "进行中") {
    const cwd = input.cwd ?? process.cwd()
    const started = assertPlanStart({ cwd, taskDir: input.dir, planId: input.planId, content: raw })
    if (started.rowType && started.rowType !== "任务") {
      throw new Error(`计划行类型为「${started.rowType}」：仅建档行不进入执行；先用 task plan --revise 改为「任务」`)
    }
    if (started.rowType === "任务" && !hasDeliverableRegistration(raw, input.dir, cwd)) {
      throw new Error("任务行未登记可核验交付物：补 - 文件：任务区外路径或 - 外部交付物：<平台> / <对象> / <回滚>；若本来无可核验交付物，请把计划行改为「过程」或「分析」")
    }
  }

  const set = (key: string, value: string): void => {
    const index = lines.findIndex((line) => line.startsWith(`${key}:`))
    if (index === -1) {
      lines.push(`${key}: ${value}`)
      return
    }
    if (lines[index] !== `${key}: ${value}`) {
      lines[index] = `${key}: ${value}`
      changes.push(key)
    }
  }

  // 先应用本次凭据再做写实校验：避免同批更新时仍被模板占位误拦
  let previewBody = raw.slice(match[0].length)
  if (input.userMessage !== undefined || input.intent !== undefined || input.intentNote !== undefined) {
    if (input.userMessage === undefined || input.intent === undefined) {
      throw new Error("写入开工凭据须同时提供 --user-message 与 --intent")
    }
    previewBody = setStartProofInBody(previewBody, input.userMessage, input.intent, input.intentNote)
  }

  // 校验状态并处理 completed 与终态约束
  if (input.status !== undefined) {
    if (!ALL_STATUSES.includes(input.status as TaskStatus)) throw new Error(`非法状态：${input.status}`)
    // 硬门禁：转进行中 / 阻塞前必须已写实，防止建空档直接开工
    if ((IN_FLIGHT_STATUSES as readonly string[]).includes(input.status)) {
      const { complete, missing } = inspectTaskCompleteness(previewBody)
      if (!complete) throw new Error(`任务档未写实，补齐后再转「${input.status}」：${missing.join("、")}`)
    }
    const terminal = DONE_STATUSES.includes(input.status as TaskStatus)
    if (terminal && input.completed === undefined) {
      const existing = lines.find((line) => line.startsWith("completed:"))?.slice("completed:".length).trim().replace(/^['"]|['"]$/g, "")
      if (!existing) throw new Error(`状态改为「${input.status}」时须提供 --completed YYYY-MM-DD HH:mm:ss`)
      assertCompletedSeconds(existing)
    }
    set("status", input.status)
    if (terminal) set("completed", renderValue("completed", assertCompletedSeconds(input.completed ?? "")))
    else set("completed", "''")
  } else if (input.completed !== undefined) {
    set("completed", renderValue("completed", assertCompletedSeconds(input.completed)))
  }
  if (input.owner !== undefined) set("owner", renderValue("owner", input.owner))
  if (input.scope !== undefined) set("scope", renderValue("scope", input.scope))
  if (input.dependsOn !== undefined) set("depends_on", renderValue("depends_on", input.dependsOn))
  set("updated", stamp)

  // 从「搁置」转出时自动删节，避免过期摘要随任务进入归档；转「已放弃」保留该节作终结理由
  let body = raw.slice(match[0].length)
  // 用户原话与意图判定：同批写入或替换；已完成档结构必须完整
  if (input.userMessage !== undefined || input.intent !== undefined || input.intentNote !== undefined) {
    if (input.userMessage === undefined || input.intent === undefined) {
      throw new Error("写入开工凭据须同时提供 --user-message 与 --intent")
    }
    const before = body
    body = setStartProofInBody(body, input.userMessage, input.intent, input.intentNote)
    if (body !== before) changes.push("start-proof")
  }
  if (input.status !== undefined && previousStatus === "搁置" && input.status !== "已放弃") {
    body = stripHeldSection(body)
  }
  if (input.status === "进行中" && !hasExecutionStartProof(body)) {
    throw new Error(`状态改为「进行中」需要意图判定为「执行」且有有效用户原话：${startProofHint(input.key)}`)
  }
  if (input.status === "已完成" && !hasValidStartProof(body)) {
    throw new Error(`状态改为「已完成」需要完整的用户原话与意图判定：${startProofHint(input.key)}`)
  }

  // 门禁豁免：整体替换正文行，传空数组即清空
  if (input.waivers !== undefined) {
    const before = body
    body = withGateWaivers(body, input.waivers)
    if (body !== before) changes.push("gate-waivers")
  }

  // 元数据字段顺序与旧来源写法在每次更新时归一，避免只依赖手工维护
  body = normalizeMetadataBlockquote(body)
  const content = `${match[1]}${lines.join("\n")}${match[3]}${body}`
  if (!input.dryRun) writeFile(file, content)
  return { file, content, changes }
}
