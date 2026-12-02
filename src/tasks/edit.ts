// 任务文件写入：按模板建档与改字段，保持 frontmatter 键序与正文原样
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { userInfo } from "node:os"
import { basename, join } from "node:path"
import { normalizeIfEnabled, reportNormalizedPaths } from "../privacy/paths"
import { startProofHint, hasValidStartProof, hasExecutionStartProof, setStartProofInBody, setExecutionIntentInBody, readStartProof, classifyStartProof } from "./auth"
import { assertPlanStart } from "./plan-gate"
import { isSingleSegmentName } from "../safe-remove"
import { normalizeCompleted } from "./archive-block"
import { inspectTaskCompleteness } from "./completeness"
import { stripTemplateComments } from "./template-residue"
import { normalizeMetadataBlockquote } from "./archive-block"
import { assertGateWaivers, renderGateWaiver } from "./waivers"

// 完成时间必须精确到秒：分钟精度或自由文本一律报错，由调用方改为实际时间后重试
function assertCompletedSeconds(value: string): string {
  const trimmed = value.trim()
  if (!/^\d{4}-\d{1,2}-\d{1,2}[T\s]\d{1,2}:\d{2}:\d{2}$/.test(trimmed)) {
    throw new Error(`完成时间须精确到秒：YYYY-MM-DD HH:mm:ss（收到「${value}」）`)
  }
  return normalizeCompleted(trimmed)
}
import { skillsPackageDir } from "../skills/source/package"
import { ALL_STATUSES, DONE_STATUSES, type TaskStatus } from "./types"

// 本机默认负责人：优先 git user.name，失败回落系统用户名
export function defaultOwner(): string {
  try {
    const name = execFileSync("git", ["config", "user.name"], { encoding: "utf8" }).trim()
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

// 任务简述：NFC、去跨平台非法字符与控制字符、空白折叠为短横线、截断 24 字符
export function taskSlug(title: string): string {
  return [...title.normalize("NFC").replace(/[\\/:*?"<>|]/g, " ")]
    .filter((char) => (char.codePointAt(0) ?? 0) >= 32)
    .join("")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.\s-]+|[.\s-]+$/g, "")
    .slice(0, 24)
}

// 模板读取：优先包内技能资产，缺失时用内置最小骨架
function readTemplate(): string {
  const file = join(skillsPackageDir(), "skills", "fxri-plan-task", "assets", "active-task-template.md")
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
    "> 开工凭据：（待补）",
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
    "- 待开工后补",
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
export function createTask(input: AddTaskInput): { file: string; content: string } {
  const now = input.now ?? new Date()
  const stamp = todayStamp(now)
  const owner = input.owner?.trim() || defaultOwner()
  // 负责人会拼进任务文件名：必须是单段名，避免 --owner ../x 把文件写到任务目录之外
  if (!isSingleSegmentName(owner)) throw new Error(`负责人名非法：${owner}（不能含路径分隔符或 * ? " < > | 等字符）`)
  const slug = taskSlug(input.title)
  if (!slug) throw new Error("任务标题无法生成合法简述")
  const monthDir = join(input.dir, "active", stamp.slice(0, 6))
  const file = join(monthDir, `${stamp}-${owner}-${slug}.md`)
  if (existsSync(file)) throw new Error(`任务档已存在：${file}`)

  let content = stripTemplateComments(readTemplate())
    .replace("<负责人 git 用户名>", owner)
    .replace("<负责人>", owner)
    .replace("<创建日 YYYYMMDD，随每次修改同步>", stamp)
    .replace("<创建日 YYYYMMDD>", stamp)
    .replace("<创建日>", stamp)
    .replace("<影响范围>", input.scope)
    .replace("# 任务标题", `# ${input.title}`)
  // 计划位置行：显式给出时原样写入，否则标注待排期
  content = content.replace(/> 计划位置：.*$/m, input.plan?.trim() || "> 计划位置：待排期；前置：无；后继：无")
  // 计划标识：只接受 `YYYYMMDD-<hash>`
  const planValue = input.planId?.trim()
  if (planValue) {
    content = content.replace(/(> 计划位置：.*\n)/, `$1> 计划：${planValue}\n`)
  }
  if (input.waivers?.length) content = withGateWaivers(content, input.waivers)
  // 授权行：模板占位统一写待补，由建档人回填用户原句摘要
  content = content.replace("<用户原句摘要>", "（待补）")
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
      "- 待开工后补",
      "",
    ].join("\n"),
  )

  if (!input.dryRun) {
    mkdirSync(monthDir, { recursive: true })
    writeFile(file, content)
  }
  return { file, content }
}

export interface UpdateTaskInput {
  dir: string
  key: string
  status?: string
  owner?: string
  scope?: string
  dependsOn?: string[]
  completed?: string
  // 开工凭据原句：写入或替换正文的「> 开工凭据：」行；无执行动作写「无需执行（仅评估/记录）」
  startProof?: string
  // 执行意图：执行 / 无需执行；与开工凭据并列，缺省按旧词族推断
  executionIntent?: string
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
  if (hits.length === 0) throw new Error(`未找到任务：${key}`)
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

// 从原句推断执行意图：无需执行 → 无需执行；命中执行词族 → 执行；其余留给渲染器按类别拒绝
function inferExecutionIntent(value: string): string | undefined {
  const text = value.trim()
  if (text.startsWith("无需执行")) return "无需执行"
  const inner = text.startsWith("用户原句「") && text.endsWith("」") ? text.slice("用户原句「".length, -1).trim() : text
  return classifyStartProof(`用户原句「${inner}」`).kind === "execution" ? "执行" : undefined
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
    assertPlanStart({ cwd: input.cwd ?? process.cwd(), tasksDir: input.dir, planId: input.planId, content: raw })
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

  // 先应用本次凭据再做写实校验：避免 `--start-proof` 同批更新时仍被「（待补）」误拦
  let previewBody = raw.slice(match[0].length)
  if (input.startProof !== undefined) {
    const intent = input.executionIntent ?? inferExecutionIntent(input.startProof)
    previewBody = setStartProofInBody(previewBody, input.startProof, intent)
  } else if (input.executionIntent !== undefined) {
    previewBody = setExecutionIntentInBody(previewBody, input.executionIntent)
  }

  // 校验状态并处理 completed 与终态约束
  if (input.status !== undefined) {
    if (!ALL_STATUSES.includes(input.status as TaskStatus)) throw new Error(`非法状态：${input.status}`)
    // 硬门禁：转进行中 / 阻塞前必须已写实，防止建空档直接开工
    if (input.status === "进行中" || input.status === "阻塞") {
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
  // 开工凭据：写入或替换正文行；已完成档必须有效，否则拒绝转态
  if (input.startProof !== undefined) {
    const before = body
    const intent = input.executionIntent ?? inferExecutionIntent(input.startProof)
    body = setStartProofInBody(body, input.startProof, intent)
    if (body !== before) changes.push("start-proof")
  } else if (input.executionIntent !== undefined) {
    const before = body
    body = setExecutionIntentInBody(body, input.executionIntent)
    if (body !== before) changes.push("execution-intent")
  }
  if (input.status !== undefined && previousStatus === "搁置" && input.status !== "已放弃") {
    body = stripHeldSection(body)
  }
  if (input.status === "进行中" && !hasExecutionStartProof(body)) {
    // 未命中开工词族但语句像指令：提示先向用户确认，不静默拒绝也不自行开工
    const proof = readStartProof(body)
    if (proof.line !== null && classifyStartProof(proof.value).kind === "needsConfirmation") {
      throw new Error(`未命中开工词族，需向用户确认后再转「进行中」：${startProofHint(input.key)}`)
    }
    throw new Error(`状态改为「进行中」需要明确的执行类开工凭据：${startProofHint(input.key)}`)
  }
  if (input.status === "已完成" && !hasValidStartProof(body)) {
    throw new Error(`状态改为「已完成」需要有效开工凭据：${startProofHint(input.key)}`)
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
