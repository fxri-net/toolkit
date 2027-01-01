// 单任务文件校验：frontmatter、完成时间、命名与正文卫生，自 validate.ts 拆分
import { existsSync, readFileSync } from "node:fs"
import { join, basename } from "node:path"
import { readTextFile, stripBom } from "../read-text"
import { parseFrontmatterRaw, titleOf, FRONTMATTER_RE } from "./parse"
import { briefMatchesTitle, briefNameIssues, ownerNameIssues, parseTaskName, taskBrief } from "./name"
import { getConfigSection } from "../config"
import { isBeyondTzFuture, MAX_UTC_OFFSET_HOURS, todayDash } from "../date"
import { CHARTER_DIR, ENDPOINT_ANCHOR_HEADER, INDEX_FILE, findTable } from "../charter/format"
import { ALL_STATUSES, DONE_STATUSES, FRONTMATTER_KEYS, IN_FLIGHT_STATUSES } from "./types"
import type { TaskFrontmatter, TaskStatus } from "./types"
import type { CheckIssue } from "./validate"
import { startProofHint, hasValidStartProof, hasExecutionStartProof, userMessageLines, intentLines, intentNoteLines, readStartProof, INTENTS } from "./auth"
import { normalizeMetadataBlockquote } from "./archive-block"
import { parseRegisteredPaths, normalizePathToken, registeredPathIssues } from "./registered-paths"
import { validateGateWaivers } from "./waivers"


// 词标记：仅认行首子项形态（列表项或「标记词：」开头），句中引用与标题不算
const PENDING_WORDS_SRC = "待办|待实施|待核对|待确认|待开始|待评估|待排期|待做|TODO"
const PENDING_LINE_RE = new RegExp(`^\\s*(?:(?:[-*+]|\\d+\\.)\\s+(${PENDING_WORDS_SRC})|(${PENDING_WORDS_SRC})\\s*[：:])`)

// 词标记命中：跳过 H1、fenced code block 与引用行，只在行首子项形态里找；一次返回全部命中
function findPendingHits(lines: string[], fmEnd: number): Array<{ line: number; word: string }> {
  const hits: Array<{ line: number; word: string }> = []
  let fence: string | null = null
  let skippedTitle = false
  for (let i = fmEnd; i < lines.length; i += 1) {
    const line = lines[i] ?? ""
    const fenceHit = /^\s*(```+|~~~+)/.exec(line)
    if (fenceHit) {
      const marker = (fenceHit[1] ?? "").startsWith("`") ? "`" : "~"
      fence = fence === null ? marker : fence === marker ? null : fence
      continue
    }
    if (fence !== null) continue
    if (!skippedTitle && /^# /.test(line)) {
      skippedTitle = true
      continue
    }
    if (/^\s*>/.test(line)) continue
    const hit = PENDING_LINE_RE.exec(line)
    if (hit) hits.push({ line: i + 1, word: hit[1] ?? hit[2] ?? "" })
  }
  return hits
}

// 未勾选的 Markdown 任务复选框：逐行定位，便于一次列出全部命中行
const CHECKBOX_LINE_RE = /^[-*]\s*\[ \]/

// completed 合法格式：YYYY-M-D HH:mm:ss（必须精确到秒；只有时分属旧形态，直接提示修正）
const COMPLETED_RE = /^\d{4}-\d{1,2}-\d{1,2}[T\s]\d{1,2}:\d{2}:\d{2}$/
// active 文件名规范：{YYYYMMDD}-{负责人}-{简述}.md
const ACTIVE_NAME_RE = /^\d{8}-[^-]+-.+\.md$/

// 校验 YYYY-MM-DD / YYYYMMDD（允许非补零月日）是否为真实存在日期
function isRealDate(ymd: string): boolean {
  const m = ymd.match(/^(\d{4})-?(\d{1,2})-?(\d{1,2})/)
  if (!m) return false
  const [, y, mo, d] = m
  if (!y || !mo || !d) return false
  const yy = +y
  const mm = +mo
  const dd = +d
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return false
  const dt = new Date(Date.UTC(yy, mm - 1, dd))
  return dt.getUTCFullYear() === yy && dt.getUTCMonth() === mm - 1 && dt.getUTCDate() === dd
}

// frontmatter 键所在行号（1 基）；键缺失时回落到起始行，保证问题总能指向文件头
function fmKeyLine(lines: string[], fmEnd: number, key: string): number {
  for (let i = 0; i < fmEnd; i++) {
    if ((lines[i] ?? "").trimStart().startsWith(`${key}:`)) return i + 1
  }
  return 1
}

// 正文中全部命中行的行号（1 基）；跳过首个 H1 标题行（与 PENDING_MARKERS 扫描口径一致，避免标题含关键词被误报）
function bodyLines(lines: string[], fmEnd: number, re: RegExp): number[] {
  const hits: number[] = []
  let skippedTitle = false
  for (let i = fmEnd; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (!skippedTitle && /^# /.test(line)) {
      skippedTitle = true
      continue
    }
    if (re.test(line)) hits.push(i + 1)
  }
  return hits
}

// 文件卫生软告警：BOM / 行尾空白 / 换行符混用（统一软告警，不阻断）
// 说明：readTextFile 已剥 BOM，故卫生检查须在原始文本上判定；换行混用指同文件同时含 CRLF 与 LF——
// 统一 CRLF 是 Windows（core.autocrlf=true）检出常态、且各处按 /\r?\n/ 容错读取，故不告警以免跨平台误报
function hygieneIssues(name: string, raw: string): CheckIssue[] {
  const issues: CheckIssue[] = []
  if (raw.startsWith("\uFEFF")) {
    issues.push({ level: "warn", file: name, line: 1, message: "文件含 UTF-8 BOM，建议去除（部分解析工具会异常）；可用 `toolkit task normalize --fix` 修复" })
  }
  const rawLines = raw.split(/\r?\n/)
  // 逐行列出全部行尾空白：只报首行会让用户每修一处就要重跑一次
  rawLines.forEach((line, index) => {
    if (!/[ \t]+$/.test(line)) return
    issues.push({ level: "warn", file: name, line: index + 1, message: "行尾有多余空白（空格或制表符），删除该行行尾空白" })
  })
  // 定位首个孤立 LF（其前一字符非 CR）：存在即有混用
  let loneAt = -1
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "\n" && (i === 0 || raw[i - 1] !== "\r")) {
      loneAt = i
      break
    }
  }
  if (loneAt >= 0 && raw.includes("\r\n")) {
    issues.push({ level: "warn", file: name, line: raw.slice(0, loneAt).split("\n").length, message: "换行符混用（同文件同时含 CRLF 与 LF），把该文件的 CRLF 统一改为 LF" })
  }
  return issues
}

// 端清单：只读项目公约 index.md 的「端名」列；公约或表格缺失返回 null（跳过校验，避免误报）
export function readDeclaredEndpoints(root: string): Set<string> | null {
  const file = join(root, CHARTER_DIR, INDEX_FILE)
  if (!existsSync(file)) return null
  const table = findTable(readTextFile(file).split(/\r?\n/), ENDPOINT_ANCHOR_HEADER)
  const idx = table ? table.header.indexOf(ENDPOINT_ANCHOR_HEADER) : -1
  if (!table || idx < 0) return null
  const names = new Set<string>()
  for (const row of table.rows) {
    const name = (row[idx] ?? "").trim()
    if (name) names.add(name)
  }
  // 端清单为空表视为未声明端名（单端项目常见），跳过校验而不是把所有 scope 判为非法
  return names.size > 0 ? names : null
}

// 搁置节规范：节标题精确匹配二级标题；四行固定顺序、全角冒号；搁置日期 YYYY-MM-DD
const HELD_LABELS = ["搁置原因", "重启条件", "进度锚点", "搁置日期"] as const
const HELD_HEADING_RE = /^##\s+搁置\s*$/
const HELD_ITEM_RE = /^\s*[-*+]\s*(搁置原因|重启条件|进度锚点|搁置日期)\s*([：:])(.*)$/
const H2_RE = /^##\s+\S/

// HTML 注释覆盖的行：任务模板在注释里保留「## 搁置」占位，结构扫描须跳过，否则新建档即误报残留
function commentLineMask(lines: string[]): boolean[] {
  const mask = new Array<boolean>(lines.length).fill(false)
  let inComment = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (inComment) {
      mask[i] = true
      if (line.includes("-->")) inComment = false
      continue
    }
    const start = line.indexOf("<!--")
    if (start === -1) continue
    mask[i] = true
    if (line.indexOf("-->", start + 4) === -1) inComment = true
  }
  return mask
}

// 搁置节形态校验（软告警）：位置、四行、冒号与日期口径；非搁置档残留节同样提示
function heldSectionIssues(name: string, lines: string[], fmEnd: number, status: string): CheckIssue[] {
  const issues: CheckIssue[] = []
  const masked = commentLineMask(lines)
  // 只认精确标题，避免误命中「## 搁置方案」之类小节
  let head = -1
  for (let i = fmEnd; i < lines.length; i++) {
    if (masked[i]) continue
    if (HELD_HEADING_RE.test(lines[i] ?? "")) {
      head = i
      break
    }
  }

  if (status !== "搁置") {
    // 已放弃允许保留该节——归档块内它就是「为何放弃」的终结理由；其余状态残留说明唤醒时未删节
    if (head >= 0 && status !== "已放弃") {
      issues.push({ level: "warn", file: name, line: head + 1, message: "status 非搁置但正文残留「## 搁置」节（删除该节，或改回 status: 搁置）" })
    }
    return issues
  }

  if (head < 0) {
    issues.push({
      level: "warn",
      file: name,
      message: "status 为搁置但正文缺少「## 搁置」节（四行摘要无处承载）：在正文第一个二级标题处补「## 搁置」，依次写 - 搁置原因：… / - 重启条件：… / - 进度锚点：… / - 搁置日期：YYYY-MM-DD",
    })
    return issues
  }

  // 位置：正文第一个二级标题须是本节（跳过 H1 与计划位置引用行），否则恢复时无法只读开头取摘要
  for (let i = fmEnd; i < lines.length; i++) {
    if (masked[i]) continue
    if (!H2_RE.test(lines[i] ?? "")) continue
    if (i !== head) {
      issues.push({
        level: "warn",
        file: name,
        line: head + 1,
        message: "「## 搁置」应位于正文第一个二级标题位置（标题与计划位置行之后、背景之前）",
      })
    }
    break
  }

  // 节范围：到下一个二级标题或文件尾
  let end = lines.length
  for (let i = head + 1; i < lines.length; i++) {
    if (masked[i]) continue
    if (H2_RE.test(lines[i] ?? "")) {
      end = i
      break
    }
  }
  const found: Array<{ label: string; line: number; colon: string; value: string }> = []
  for (let i = head + 1; i < end; i++) {
    const hit = HELD_ITEM_RE.exec(lines[i] ?? "")
    if (hit) found.push({ label: hit[1] ?? "", line: i + 1, colon: hit[2] ?? "", value: (hit[3] ?? "").trim() })
  }

  for (let k = 0; k < HELD_LABELS.length; k++) {
    const label = HELD_LABELS[k] as string
    const hit = found.find((f) => f.label === label)
    if (!hit) {
      issues.push({ level: "warn", file: name, line: head + 1, message: `搁置节缺少「${label}」一行（在「## 搁置」节内补 - ${label}：…）` })
      continue
    }
    if (hit.colon !== "：") {
      issues.push({ level: "warn", file: name, line: hit.line, message: `「${label}」须用全角冒号「：」（把当前半角冒号改为全角）` })
    }
    const prevLabel = k > 0 ? (HELD_LABELS[k - 1] as string) : ""
    const prev = prevLabel ? found.find((f) => f.label === prevLabel) : undefined
    if (prev && hit.line < prev.line) {
      issues.push({ level: "warn", file: name, line: hit.line, message: `搁置四行顺序应为 ${HELD_LABELS.join(" / ")}（把「${label}」移到上一行之后）` })
    }
  }

  const dateItem = found.find((f) => f.label === "搁置日期")
  if (dateItem) {
    const v = dateItem.value
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      issues.push({ level: "warn", file: name, line: dateItem.line, message: `搁置日期「${v}」格式非法，应为 YYYY-MM-DD` })
    } else if (!isRealDate(v)) {
      issues.push({ level: "warn", file: name, line: dateItem.line, message: `搁置日期「${v}」日期不存在（改为真实存在的 YYYY-MM-DD）` })
    } else {
      // 未来日期检测留 1 天容差：UTC 与东八区运行环境下「今天」可能相差一天
      const expired = new Date(`${v}T00:00:00Z`).getTime() > new Date(`${todayDash()}T00:00:00Z`).getTime() + 86_400_000
      if (expired) {
        issues.push({ level: "warn", file: name, line: dateItem.line, message: `搁置日期「${v}」晚于今天，疑似时间源错误（按实际情况改为今天或更早的日期）` })
      }
    }
  }

  return issues
}

const SCOPE_HEADING_RE = /^##\s+影响范围\s*$/
const SPEC_FACE_RE = /^\s*[-*+]\s*规范面\s*[：:]/
const CARRIER_REGISTER_RE = /^\s*[-*+]\s*(?:文件|文档触达)\s*[：:]/

// 影响范围规范面（硬错误）：已写影响范围时须逐项给出规范面结论，
// 避免「文档 / 技能 / 变更集 / 概念 / 规则锚点」只在被追问后补；
// 提示按项目适用面裁剪：变更集只在项目使用 changesets 时列入，载体只在存在项目公约时列入
export function specFaceIssues(name: string, lines: string[], fmEnd: number, root: string = process.cwd()): CheckIssue[] {
  const issues: CheckIssue[] = []
  let head = -1
  for (let i = fmEnd; i < lines.length; i += 1) {
    if (SCOPE_HEADING_RE.test(lines[i] ?? "")) {
      head = i
      break
    }
  }
  if (head < 0) return issues
  let end = lines.length
  for (let i = head + 1; i < lines.length; i += 1) {
    if (H2_RE.test(lines[i] ?? "")) {
      end = i
      break
    }
  }
  if (lines.slice(head + 1, end).some((line) => SPEC_FACE_RE.test(line))) return issues
  const faces = ["能力自身", "文档", "技能"]
  if (projectUsesChangesets(root)) faces.push("变更集")
  faces.push("规则锚点", "概念")
  if (existsSync(join(root, ".toolkit", "charter"))) faces.push("载体")
  issues.push({
    level: "error",
    file: name,
    line: head + 1,
    message: `影响范围缺少「规范面」结论：补一行 - 规范面：${faces.join(" / ")} 逐项标注 已同步 或 无触达（理由）`,
  })
  return issues
}

// 项目是否使用 changesets：根目录存在 .changeset/ 目录时才启用变更集面约束
export function projectUsesChangesets(root: string): boolean {
  return existsSync(join(root, ".changeset"))
}

// 变更集面结论（硬错误）：项目使用 changesets 时，规范面必须对「变更集」下结论，避免用户可感知的交付默认跳过变更集
// 结论闭集：已同步（须给存在且已登记的 .changeset/*.md）/ 不建（理由）/ 无触达（理由）
// 未使用 changesets 的项目不要求变更集面；变更集是待发布记账条目，主日志由发版合成，不属任务阶段产物，故只认 .changeset 路径
export function changesetFaceIssues(name: string, content: string, root: string): CheckIssue[] {
  if (!projectUsesChangesets(root)) return []
  const lines = stripBom(content).split(/\r?\n/)
  const fmEnd = FRONTMATTER_RE.exec(content)?.[0].split(/\r?\n/).length ?? 0
  const index = lines.slice(fmEnd).findIndex((line) => SPEC_FACE_RE.test(line))
  if (index < 0) return []
  const lineNo = fmEnd + index + 1
  const face = (lines[fmEnd + index] ?? "")
    .replace(/^.*?规范面\s*[：:]/, "")
    .split(/[；;]/)
    .find((part) => part.includes("变更集"))
  const hint = "改法：变更集 已同步：.changeset/<文件>.md（并登记到「- 文件：」）或 变更集 不建（理由）/ 无触达（理由）"
  if (!face) {
    return [{ level: "error", file: name, line: lineNo, check: "changeset-face", message: `规范面缺少「变更集」面结论；${hint}` }]
  }
  if (face.includes("已同步")) {
    const path = /\.changeset\/[^/\\\s]+\.[A-Za-z0-9]+/.exec(face)?.[0] ?? ""
    if (!path) {
      return [{ level: "error", file: name, line: lineNo, check: "changeset-face", message: `变更集面写「已同步」但未给出 .changeset 文件路径；${hint}` }]
    }
    if (!existsSync(join(root, path))) {
      return [{ level: "error", file: name, line: lineNo, check: "changeset-face", message: `变更集面指向的文件不存在：${path}` }]
    }
    if (!parseRegisteredPaths(content).includes(path)) {
      return [{ level: "error", file: name, line: lineNo, check: "changeset-face", message: `变更集「${path}」未登记到「- 文件：」；task commit 只暂存登记路径，漏登记会静默漏提交` }]
    }
    return []
  }
  if (/不建|无触达/.test(face)) {
    if (!/（[^）]+）/.test(face)) {
      return [{ level: "error", file: name, line: lineNo, check: "changeset-face", message: `变更集面写「${face.includes("不建") ? "不建" : "无触达"}」但理由为空：括号内写明为什么不建` }]
    }
    return []
  }
  return [{ level: "error", file: name, line: lineNo, check: "changeset-face", message: `变更集面结论不在闭集内；${hint}` }]
}


// 项目公约留痕（硬错误）：项目根存在 .toolkit/charter/ 时，任务档影响范围须记录已读层与命中条目
export function charterTraceIssues(name: string, content: string, root: string): CheckIssue[] {
  if (!existsSync(join(root, ".toolkit", "charter"))) return []
  const lines = stripBom(content).split(/\r?\n/)
  const fmEnd = FRONTMATTER_RE.exec(content)?.[0].split(/\r?\n/).length ?? 0
  const head = lines.slice(fmEnd).findIndex((line) => SCOPE_HEADING_RE.test(line))
  const hint = "先按 fxri-base-charter 路由读取，再在影响范围写一行 `- 项目公约：<已读层与命中条目 / 无命中（理由）>`"
  if (head < 0) {
    return [{ level: "error", file: name, line: fmEnd + 1, check: "charter-trace", message: `缺少影响范围与「项目公约」留痕：${hint}` }]
  }
  const start = fmEnd + head
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    if (H2_RE.test(lines[i] ?? "")) {
      end = i
      break
    }
  }
  const trace = lines
    .slice(start + 1, end)
    .map((line) => /^\s*[-*+]\s*项目公约\s*[：:]\s*(.*)$/.exec(line)?.[1]?.trim() ?? "")
    .find(Boolean)
  if (trace) return []
  return [{ level: "error", file: name, line: start + 1, check: "charter-trace", message: `影响范围缺少「项目公约」留痕：${hint}` }]
}

// 载体登记：规范面声明「载体已同步」时，影响范围须登记 `.toolkit/charter/` 下的公约文件，
// 防止只写结论、漏登记路径而上游提交漏文件；validate 与 commit 共用这一份判断
export function carrierRegistrationIssues(name: string, content: string): CheckIssue[] {
  const lines = stripBom(content).split(/\r?\n/)
  const fmEnd = FRONTMATTER_RE.exec(content)?.[0].split(/\r?\n/).length ?? 0
  const spec = lines.slice(fmEnd).find((line) => SPEC_FACE_RE.test(line))
  if (!spec) return []
  const synced = spec
    .replace(/^.*?规范面\s*[：:]/, "")
    .split(/[；;，,]/)
    .some((part) => part.includes("载体") && part.includes("已同步"))
  if (!synced) return []
  const registered = lines
    .slice(fmEnd)
    .filter((line) => CARRIER_REGISTER_RE.test(line))
    .join("\n")
  // 公约目录固定 `.toolkit/charter/`，与任务区解耦；路径前可为行首、分隔符或空白
  if (/(^|[\\/、,，\s])\.toolkit[\\/]charter[\\/]/.test(registered)) return []
  return [
    {
      level: "error",
      file: name,
      line: fmEnd + 1,
      check: "carrier-registration",
      message: "规范面标注「载体已同步」，但影响范围未登记 `.toolkit/charter/` 下的公约文件；补登记后再提交",
    },
  ]
}

// 变更集登记：影响范围里的 `- 变更集：` 路径须同时写进 `- 文件：` / `- 文档触达：`；
// task commit 只暂存登记路径，漏登记的变更集会静默漏提交。validate 与 commit 共用这一份判断
export function changesetRegistrationIssues(name: string, content: string): CheckIssue[] {
  const lines = stripBom(content).split(/\r?\n/)
  const fmEnd = FRONTMATTER_RE.exec(content)?.[0].split(/\r?\n/).length ?? 0
  const registered = new Set(parseRegisteredPaths(content))
  const issues: CheckIssue[] = []
  lines.forEach((line, index) => {
    if (index < fmEnd) return
    const matched = /^\s*[-*+]\s*变更集\s*[：:]\s*(.*)$/.exec(line)
    if (!matched) return
    for (const raw of (matched[1] ?? "").split(/[、,，]/)) {
      const path = normalizePathToken(raw)
      if (!/^\.changeset\/[^/\\\s]+\.md$/.test(path) || registered.has(path)) continue
      issues.push({
        level: "error",
        file: name,
        line: index + 1,
        check: "changeset-registration",
        message: `变更集「${path}」未登记到「- 文件：」；task commit 只暂存登记路径，漏登记会静默漏提交`,
      })
    }
  })
  return issues
}

// 触达登记：`- 文档触达：` 的路径必须真实存在；归档前即可发现，避免归档后只能改历史
export function touchRegistrationIssues(name: string, content: string, root: string): CheckIssue[] {
  return registeredPathIssues(content, root, { checkExists: true, scope: "touch" }).map((issue) => ({
    level: "error" as const,
    file: name,
    line: issue.line,
    check: "touch-path-missing",
    message: `${issue.message}；修正路径后重跑 task check`,
  }))
}

// 登记行语法：`- 文件：` / `- 文档触达：` 只写纯路径，说明文字混入在归档前报出；不动存在性，避免误伤未创建的新文件
export function registeredPathSyntaxIssues(name: string, content: string): CheckIssue[] {
  return registeredPathIssues(content, process.cwd(), { checkExists: false }).map((issue) => ({
    level: "error" as const,
    file: name,
    line: issue.line,
    check: "registered-path-syntax",
    message: `${issue.message}；修正登记行后重跑 task check`,
  }))
}

// 阻塞节规范：三行固定（阻塞原因 / 解除条件 / 阻塞日期），解除后保留并追加解除记录
const BLOCK_LABELS = ["阻塞原因", "解除条件", "阻塞日期"] as const
const BLOCK_HEADING_RE = /^##\s+阻塞\s*$/
const BLOCK_ITEM_RE = /^\s*[-*+]\s*(阻塞原因|解除条件|阻塞日期)\s*([：:])(.*)$/
const BLOCK_RELEASE_RE = /^\s*[-*+]\s*解除记录\s*[：:]\s*(\d{4}-\d{1,2}-\d{1,2})/

// 阻塞节校验（软告警）：只约束当前处于阻塞的档；非阻塞档保留该节属历史注记，不校验形态与位置
function blockSectionIssues(name: string, lines: string[], fmEnd: number, status: string): CheckIssue[] {
  const issues: CheckIssue[] = []
  if (status !== "阻塞") return issues

  let head = -1
  for (let i = fmEnd; i < lines.length; i++) {
    if (BLOCK_HEADING_RE.test(lines[i] ?? "")) {
      head = i
      break
    }
  }
  if (head < 0) {
    issues.push({
      level: "warn",
      file: name,
      message: "status 为阻塞但正文缺少「## 阻塞」节（三行摘要无处承载）：在正文第一个二级标题处补「## 阻塞」，依次写 - 阻塞原因：… / - 解除条件：… / - 阻塞日期：YYYY-MM-DD",
    })
    return issues
  }

  // 位置：当前状态的节须是正文第一个二级标题（历史状态节可排在其后）
  for (let i = fmEnd; i < lines.length; i++) {
    if (!H2_RE.test(lines[i] ?? "")) continue
    if (i !== head) {
      issues.push({
        level: "warn",
        file: name,
        line: head + 1,
        message: "「## 阻塞」应位于正文第一个二级标题位置（标题与计划位置行之后、背景之前）",
      })
    }
    break
  }

  let end = lines.length
  for (let i = head + 1; i < lines.length; i++) {
    if (H2_RE.test(lines[i] ?? "")) {
      end = i
      break
    }
  }
  const found: Array<{ label: string; line: number; colon: string; value: string }> = []
  const releases: Array<{ line: number; date: string }> = []
  for (let i = head + 1; i < end; i++) {
    const line = lines[i] ?? ""
    const hit = BLOCK_ITEM_RE.exec(line)
    if (hit) {
      found.push({ label: hit[1] ?? "", line: i + 1, colon: hit[2] ?? "", value: (hit[3] ?? "").trim() })
      continue
    }
    const rel = BLOCK_RELEASE_RE.exec(line)
    if (rel?.[1]) releases.push({ line: i + 1, date: rel[1] })
  }

  for (let k = 0; k < BLOCK_LABELS.length; k++) {
    const label = BLOCK_LABELS[k] as string
    const hit = found.find((f) => f.label === label)
    if (!hit) {
      issues.push({ level: "warn", file: name, line: head + 1, message: `阻塞节缺少「${label}」一行（在「## 阻塞」节内补 - ${label}：…）` })
      continue
    }
    if (hit.colon !== "：") {
      issues.push({ level: "warn", file: name, line: hit.line, message: `「${label}」须用全角冒号「：」（把当前半角冒号改为全角）` })
    }
    const prevLabel = k > 0 ? (BLOCK_LABELS[k - 1] as string) : ""
    const prev = prevLabel ? found.find((f) => f.label === prevLabel) : undefined
    if (prev && hit.line < prev.line) {
      issues.push({ level: "warn", file: name, line: hit.line, message: `阻塞三行顺序应为 ${BLOCK_LABELS.join(" / ")}（把「${label}」移到上一行之后）` })
    }
  }

  const dateItem = found.find((f) => f.label === "阻塞日期")
  let blockDate = ""
  if (dateItem) {
    const v = dateItem.value
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      issues.push({ level: "warn", file: name, line: dateItem.line, message: `阻塞日期「${v}」格式非法，应为 YYYY-MM-DD` })
    } else if (!isRealDate(v)) {
      issues.push({ level: "warn", file: name, line: dateItem.line, message: `阻塞日期「${v}」日期不存在（改为真实存在的 YYYY-MM-DD）` })
    } else {
      blockDate = v
      // 与搁置日期同口径：留 1 天容差，避免跨时区误报
      const expired = new Date(`${v}T00:00:00Z`).getTime() > new Date(`${todayDash()}T00:00:00Z`).getTime() + 86_400_000
      if (expired) {
        issues.push({ level: "warn", file: name, line: dateItem.line, message: `阻塞日期「${v}」晚于今天，疑似时间源错误（按实际情况改为今天或更早的日期）` })
      }
    }
  }

  // 已解除未转态：按日期比较，重复进入阻塞时保留的旧解除记录（早于本次阻塞日期）不误报
  if (blockDate) {
    const released = releases.find((r) => r.date > blockDate)
    if (released) {
      issues.push({
        level: "warn",
        file: name,
        line: released.line,
        message: `已记录解除（日期晚于阻塞日期）但仍为阻塞状态，运行 toolkit task update ${name.replace(/\.md$/, "")} --status 进行中 转回（解除记录保留）`,
      })
    }
  }

  return issues
}

// 放弃理由行：与计划位置同范式的引用行元数据，值为空视为未写
const ABANDON_REASON_RE = /^\s*>\s*放弃原因\s*[：:]\s*(.*)$/

// 开工凭据一致性（硬错误）：进行中 / 阻塞必须是意图判定「执行」，已完成需完整记录
function authorizationIssues(name: string, content: string, status: string): CheckIssue[] {
  const issues: CheckIssue[] = []
  const messages = userMessageLines(content)
  if (messages.length > 1) {
    issues.push({ level: "error", file: name, line: messages[1]?.line, message: "存在多条用户原话，只采纳第一条；请删除多余行" })
  }
  // 意图判定：闭集、只采纳第一条；进行中 / 阻塞不能用「讨论」或「无需执行」
  const intents = intentLines(content)
  if (intents.length > 1) {
    issues.push({ level: "error", file: name, line: intents[1]?.line, message: "存在多条意图判定，只采纳第一条；请删除多余行" })
  }
  const notes = intentNoteLines(content)
  if (notes.length > 1) {
    issues.push({ level: "error", file: name, line: notes[1]?.line, message: "存在多条判定说明，只采纳第一条；请删除多余行" })
  }
  const intent = intents[0]
  if (intent && !(INTENTS as readonly string[]).includes(intent.value)) {
    issues.push({
      level: "error",
      file: name,
      line: intent.line,
      message: `意图判定非法：${intent.value}（仅支持 ${INTENTS.join(" / ")}）`,
    })
  }
  const state = readStartProof(content)
  if ((IN_FLIGHT_STATUSES as readonly string[]).includes(status)) {
    if (state.valid && state.intent !== "执行") {
      issues.push({ level: "error", file: name, line: state.intentLine ?? undefined, message: `status ${status} 不能用意图判定：${state.intent}（须为「执行」）` })
    } else if (!hasExecutionStartProof(content)) {
      const stem = name.replace(/\.md$/, "")
      issues.push({
        level: "error",
        file: name,
        message: `status ${status} 但缺少有效的「用户原话 + 意图判定：执行」：${startProofHint(stem)}`,
      })
    }
    return issues
  }
  if (status === "已完成" && !hasValidStartProof(content)) {
    const stem = name.replace(/\.md$/, "")
    issues.push({ level: "error", file: name, message: `status 已完成但缺少完整的用户原话与意图判定：${startProofHint(stem)}` })
  }
  return issues
}

// 元数据引用块卫生：空引用行、旧来源写法、裸计划标识与字段乱序（软告警，可用 normalize --fix 归一）
function metadataBlockquoteIssues(name: string, lines: string[], fmEnd: number): CheckIssue[] {
  let seenTitle = false
  let start = -1
  for (let i = fmEnd; i < lines.length; i++) {
    const line = lines[i] ?? ""
    if (!seenTitle) {
      if (/^#\s+/.test(line)) seenTitle = true
      continue
    }
    if (/^\s*>/.test(line)) {
      start = i
      break
    }
    if (/^##\s/.test(line)) break
  }
  if (start < 0) return []
  let end = start
  while (end < lines.length && /^\s*>/.test(lines[end] ?? "")) end++
  const group = lines.slice(start, end).join("\n")
  if (normalizeMetadataBlockquote(group, name) === group) return []
  return [
    {
      level: "warn",
      file: name,
      line: start + 1,
      message: "元数据引用块含空引用行、旧来源写法、裸计划标识或字段乱序，建议用 toolkit task normalize --fix 归一",
    },
  ]
}

// 放弃理由校验（软告警）：已放弃须有非空理由；其它状态残留该行说明状态改回时未清理
function abandonReasonIssues(name: string, lines: string[], fmEnd: number, status: string): CheckIssue[] {
  const issues: CheckIssue[] = []
  let line = -1
  let value = ""
  for (let i = fmEnd; i < lines.length; i++) {
    const hit = ABANDON_REASON_RE.exec(lines[i] ?? "")
    if (hit) {
      line = i + 1
      value = (hit[1] ?? "").trim()
      break
    }
  }
  if (status === "已放弃") {
    if (line < 0) {
      issues.push({ level: "warn", file: name, message: "status 为已放弃但正文缺少「> 放弃原因：」行（在计划位置行后补一行 > 放弃原因：<理由>）" })
    } else if (!value) {
      issues.push({ level: "warn", file: name, line, message: "「> 放弃原因：」值为空（在冒号后补写放弃理由）" })
    }
  } else if (line >= 0) {
    issues.push({ level: "warn", file: name, line, message: "status 非已放弃但正文残留「> 放弃原因：」行（删除该行）" })
  }
  return issues
}

// 校验单个任务文件，返回问题列表
export function validateTaskFile(file: string, endpoints: Set<string> | null = null, root: string = process.cwd()): CheckIssue[] {
  const issues: CheckIssue[] = []
  const name = basename(file)
  // 任务键：告警里直接给出 toolkit task update 可复制的命令
  const stem = name.replace(/\.md$/, "")
  // 卫生检查在原始文本上判定（stripBom 后的文本无从发现 BOM），且须早于 frontmatter 早退：无 frontmatter 也要报
  const raw = readFileSync(file, "utf8")
  issues.push(...hygieneIssues(name, raw))
  const content = stripBom(raw)
  const lines = content.split(/\r?\n/)
  // frontmatter 块占用的行数：正则匹配不含收尾换行，故该值即正文首行的 0 基行号
  const fmEnd = FRONTMATTER_RE.exec(content)?.[0].split(/\r?\n/).length ?? 0
  const hasFrontmatter = FRONTMATTER_RE.test(content)

  if (!hasFrontmatter) {
    issues.push({ level: "error", file: name, line: 1, message: "缺少 frontmatter" })
    return issues
  }

  const fm = parseFrontmatterRaw(content) as Partial<TaskFrontmatter>

  // 自定义扩展字段软告警：本工具只按已知字段读取，归档与归一化不保留其余字段，提示人工自行维护
  for (const key of Object.keys(fm)) {
    if ((FRONTMATTER_KEYS as readonly string[]).includes(key)) continue
    issues.push({
      level: "warn",
      file: name,
      line: fmKeyLine(lines, fmEnd, key),
      message: `frontmatter 含未知字段「${key}」，本工具不读取（归档与归一化不会保留；请从 frontmatter 删除，或改写进正文自行维护）`,
    })
  }

  if (!fm.status) {
    issues.push({ level: "error", file: name, line: fmKeyLine(lines, fmEnd, "status"), message: "frontmatter 缺少 status 字段" })
  } else if (!ALL_STATUSES.includes(fm.status as TaskStatus)) {
    issues.push({ level: "error", file: name, line: fmKeyLine(lines, fmEnd, "status"), message: `status 非法值「${fm.status}」，应为 ${ALL_STATUSES.join(" / ")}` })
  }

  if (DONE_STATUSES.includes(fm.status as TaskStatus) && !fm.completed) {
    issues.push({ level: "error", file: name, line: fmKeyLine(lines, fmEnd, "completed"), message: `status 为「${fm.status}」但缺少 completed 完成时间` })
  }

  if (fm.completed) {
    const c = fm.completed.trim()
    const line = fmKeyLine(lines, fmEnd, "completed")
    if (!COMPLETED_RE.test(c)) {
      issues.push({ level: "warn", file: name, line, message: `completed「${fm.completed}」格式非法，应为 YYYY-MM-DD HH:mm:ss（运行 toolkit task update ${stem} --completed "YYYY-MM-DD HH:mm:ss" 改写）` })
    } else {
      const datePart = c.match(/^\d{4}-\d{1,2}-\d{1,2}/)?.[0] ?? c
      if (!isRealDate(datePart)) {
        issues.push({ level: "warn", file: name, line, message: `completed「${fm.completed}」日期不存在，请核对` })
      } else if (isBeyondTzFuture(c)) {
        // 未来时间检测：写入时刻晚于系统时间说明时间源有误；留跨时区容差（详见 src/date.ts）避免 UTC 运行环境误报
        issues.push({ level: "warn", file: name, line, message: `completed「${fm.completed}」晚于当前系统时间 ${MAX_UTC_OFFSET_HOURS} 小时以上，疑似时间源错误（取系统当前时间，运行 toolkit task update ${stem} --completed "<实际时间>" 改正）` })
      } else if (/(?:[T\s]00:00(?::00)?)$/.test(c)) {
        // 零点整检测：恰为 00:00 通常是只填日期被自动补零的特征（真实午夜收工属少量误报，warn 级可接受）
        issues.push({ level: "warn", file: name, line, message: `completed「${fm.completed}」恰为零点整，疑似只填了日期被补零（核实后用 toolkit task update ${stem} --completed "<实际时间>" 改正）` })
      }
    }
  }

  // 元数据完整性（软告警）：负责人 / 创建日期 / 文件命名规范
  if (!fm.owner) {
    issues.push({ level: "warn", file: name, line: fmKeyLine(lines, fmEnd, "owner"), message: `缺少 owner 负责人字段（运行 toolkit task update ${stem} --owner <负责人> 补填）` })
  }
  if (!fm.created) {
    issues.push({ level: "warn", file: name, line: fmKeyLine(lines, fmEnd, "created"), message: "缺少 created 创建日期字段（在 frontmatter 补一行 created: YYYYMMDD）" })
  } else if (!/^\d{8}$/.test(fm.created.trim())) {
    const digits = fm.created.replace(/\D/g, "")
    issues.push({ level: "warn", file: name, line: fmKeyLine(lines, fmEnd, "created"), message: `created「${fm.created}」格式非法，应为 8 位 YYYYMMDD（如 ${digits.length === 8 ? digits : "20261127"}）` })
  } else if (!isRealDate(fm.created.trim())) {
    issues.push({ level: "warn", file: name, line: fmKeyLine(lines, fmEnd, "created"), message: `created「${fm.created}」日期不存在（改为真实存在的 YYYYMMDD）` })
  }
  // 更新日早于创建日：时间线自相矛盾（两者均为合法 YYYYMMDD 时才可比对），属硬性错误
  if (fm.updated && fm.created && /^\d{8}$/.test(fm.updated.trim()) && /^\d{8}$/.test(fm.created.trim()) && fm.updated.trim() < fm.created.trim()) {
    issues.push({
      level: "error",
      file: name,
      line: fmKeyLine(lines, fmEnd, "updated"),
      message: `updated ${fm.updated.trim()} 早于 created ${fm.created.trim()}，时间线矛盾（核对 created 后把 updated 改为不早于它）`,
    })
  }
  const nameMatch = name.match(/^(\d{8})-/)
  const title = titleOf(content)
  if (!ACTIVE_NAME_RE.test(name)) {
    // 结构不符时尽力拼出可照做的目标名，缺项保留占位
    const datePart = /^\d{8}$/.test(fm.created?.trim() ?? "") ? fm.created!.trim() : (nameMatch?.[1] ?? "YYYYMMDD")
    const ownerPart = fm.owner?.trim() || "负责人"
    const briefPart = title ? taskBrief(title).brief : "简述"
    issues.push({
      level: "warn",
      file: name,
      message: `文件名不符合规范 {YYYYMMDD}-{负责人}-{简述}.md（建议重命名为 ${datePart}-${ownerPart}-${briefPart}.md）`,
    })
  } else if (fm.created && /^\d{8}$/.test(fm.created.trim()) && nameMatch && fm.created.trim() !== nameMatch[1]) {
    issues.push({
      level: "warn",
      file: name,
      message: `文件名日期 ${nameMatch[1]} 与 created ${fm.created.trim()} 不一致（重命名为 ${name.replace(/^\d{8}-/, `${fm.created.trim()}-`)}）`,
    })
  }

  // 文件名三段各对真源负责：日期↔created（上一条）、用户名↔owner、简述↔正文标题；
  // 判据只看是否源出标题，不限制语种——中文项目自然得中文名，英文项目自然得英文名
  const parsedName = parseTaskName(name, fm.owner?.trim())
  if (parsedName) {
    if (title && !briefMatchesTitle(parsedName.brief, title)) {
      const target = `${parsedName.date}-${parsedName.owner}-${taskBrief(title).brief}.md`
      issues.push({
        level: "warn",
        file: name,
        message: `文件名简述「${parsedName.brief}」与正文标题「${title}」不同源，简述应取自标题（不翻译、不音译、不缩写；重命名为 ${target}）`,
      })
    }
    const formIssues = briefNameIssues(parsedName.brief)
    if (formIssues.length > 0) {
      issues.push({ level: "warn", file: name, message: `文件名简述存在跨平台问题：${formIssues.join("；")}（按提示修正文件名简述后重命名）` })
    }
    if (fm.owner) {
      const ownerIssues = ownerNameIssues(fm.owner.trim())
      if (ownerIssues.length > 0) {
        issues.push({ level: "warn", file: name, line: fmKeyLine(lines, fmEnd, "owner"), message: `owner 文件名段存在跨平台问题：${ownerIssues.join("；")}（按提示修正 owner 后重命名）` })
      }
    }
    if (fm.owner && parsedName.owner.trim() !== fm.owner.trim()) {
      issues.push({
        level: "warn",
        file: name,
        message: `文件名用户名「${parsedName.owner}」与 owner「${fm.owner}」不一致（重命名为 ${parsedName.date}-${fm.owner.trim()}-${parsedName.brief}.md，或运行 toolkit task update ${stem} --owner ${parsedName.owner} 改用文件名用户）`,
      })
    }
  }

  // 范围字段形态软告警：scope 为分类短词，多值以半角加号分隔，端名不含路径分隔符；
  // 顿号/逗号疑似多值分隔误写、斜杠疑似分隔符误用、括号疑似注释污染，均按高置信项提示
  if (fm.scope) {
    const s = fm.scope.trim()
    const line = fmKeyLine(lines, fmEnd, "scope")
    if (/[、，,]/.test(s)) {
      issues.push({ level: "warn", file: name, line, message: `scope「${fm.scope}」含顿号/逗号疑似多值分隔，多值请改用半角加号连接（如 scope: web+server）` })
    }
    if (/[/\\]/.test(s)) {
      issues.push({ level: "warn", file: name, line, message: `scope「${fm.scope}」含路径分隔符，多值请改用半角加号连接（如 scope: web+server），端名本身不得含分隔符` })
    }
    if (/[()（）]/.test(s)) {
      issues.push({ level: "warn", file: name, line, message: `scope「${fm.scope}」含括号疑似注释性文字，说明请移入正文` })
    }
    if (/\s/.test(s)) {
      issues.push({ level: "warn", file: name, line, message: `scope「${fm.scope}」含空格，端名与分类标签不得含空格（多值请改用半角加号连接，如 scope: web+server）` })
    }
  }
  // scope 取值须在端清单内或为保留归属 common；载体缺失时跳过校验
  if (endpoints && fm.scope) {
    const invalid = fm.scope
      .split("+")
      .map((v) => v.trim())
      .filter((v) => v !== "" && v !== "common" && !endpoints.has(v))
    if (invalid.length > 0) {
      issues.push({
        level: "warn",
        file: name,
        line: fmKeyLine(lines, fmEnd, "scope"),
        message: `scope「${fm.scope}」含不在端清单内的取值：${invalid.join("、")}（请登记端名或改用 common）`,
      })
    }
  }

  // 方案正文子项未闭合扫描（软告警，不阻断；task.pendingMarkers=false 可关闭词标记扫描）
  // 只认行首子项形态，并跳过 H1 / 代码块 / 引用块；逐条列出全部命中，避免修一条才发现下一条
  const pendingOn = getConfigSection("task")?.pendingMarkers !== false
  if (pendingOn) {
    for (const pending of findPendingHits(lines, fmEnd)) {
      issues.push({
        level: "warn",
        file: name,
        line: pending.line,
        message: `正文含未闭合待办标记「${pending.word}」，改写为已闭环结论，或拆分为独立 active 任务（toolkit task add --title <标题>）`,
      })
    }
  }

  // 未勾选的 Markdown 任务复选框（软告警，默认开；.toolkitrc.json 的 task.includeCheckbox=false 可关）
  const includeCheckbox = getConfigSection("task")?.includeCheckbox !== false
  if (includeCheckbox) {
    for (const line of bodyLines(lines, fmEnd, CHECKBOX_LINE_RE)) {
      issues.push({
        level: "warn",
        file: name,
        line,
        message: "正文含未勾选待办项「- [ ]」，勾选为「- [x]」，或拆分为独立 active 任务（toolkit task add --title <标题>）",
      })
    }
  }

  // 搁置节形态：位置 / 四行 / 冒号 / 日期口径，以及非搁置档的残留节（均软告警）
  issues.push(...heldSectionIssues(name, lines, fmEnd, fm.status ?? ""))

  // 放弃理由：已放弃须有非空理由行，其它状态不得残留
  issues.push(...abandonReasonIssues(name, lines, fmEnd, fm.status ?? ""))

  // 授权一致性：已完成档仍写「未进入执行 / 未授予执行」时提示补记，避免归档固化落档时点状态
  issues.push(...authorizationIssues(name, content, fm.status ?? ""))

  // 元数据引用块：空引用行与旧来源链写法（软告警，可用 task normalize --fix 归一）
  issues.push(...metadataBlockquoteIssues(name, lines, fmEnd))

  // 阻塞节：仅约束当前处于阻塞的档，非阻塞档保留该节不校验
  issues.push(...blockSectionIssues(name, lines, fmEnd, fm.status ?? ""))

  // 影响范围规范面：写了影响范围就须给各规范面的结论，避免只在被追问时补
  issues.push(...specFaceIssues(name, lines, fmEnd, root))

  // 载体登记：规范面说「载体已同步」时，影响范围须登记载体文件
  issues.push(...carrierRegistrationIssues(name, content))
  // 变更集登记：`- 变更集：` 的路径须同时写进 `- 文件：`，避免提交时静默漏文件
  issues.push(...changesetRegistrationIssues(name, content))
  // 门禁豁免行：未知检查项、硬门、空原句与重复登记一次性报出，避免先修一条再发现下一条
  for (const problem of validateGateWaivers(content).problems) {
    issues.push({ level: "error", file: name, line: problem.line, message: problem.message })
  }

  return issues
}
