// 任务级提交隔离：只把任务登记的文件写入临时索引并提交，工作区其余改动不参与
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { basename, join, relative, resolve, sep } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { findActiveTask } from "./edit"
import { checkPlanConsistency, checkPlanDisplayed, checkPlanLease, collectReferencedPlanHashes, isExternalTaskDir, planRowTypeForContent } from "./plan-gate"
import { hasExternalDeliverable, hasVerifiableDeliverable } from "./deliverable"
import { carrierRegistrationIssues, changesetRegistrationIssues } from "./validate-file"
import { listTaskFiles } from "./scan"
import { parseFrontmatter } from "./parse"
import { DIRTY_OWNER_STATUSES } from "./types"
import { artifactDir, artifactMeta, entityNameFromKey, tempPath } from "../runtime-artifacts"
import { isInteractive } from "../prompts"
import { findGitRoot, findProjectRoot } from "../scope/paths"
import { isInside } from "../skill/source/paths"
import { clearVerifyStamp, deliverableFiles, hashFiles, readVerifyStamp } from "./verify-stamp"
import { findUnregistered } from "./unregistered"
import { validateGateWaivers, waivedGateIds } from "./waivers"
import { startStateIssue } from "./start-state"
import { parseRegisteredPaths, registeredPathIssues } from "./registered-paths"
import { clearPlanCache, hasUnresolvedNonTaskRows, parsePlanHash, readPlanTable } from "./plan"
import { cacheKeyFor } from "./cache-key"
import { advanceBase, assertParentUnchanged } from "./commit-guard"
import { isRegistrationOnlyEdit, isRevisionOnlyAppend, insertArchiveBlocks, blockIdentity, parseArchiveBlocks, renderBlock } from "./archive-block"
import type { ArchiveBlockInfo } from "./archive-block"

export interface TaskCommitInput {
  taskDir: string
  key: string
  message: string
  cwd?: string
}

export interface TaskCommitResult {
  task: string
  paths: string[]
  excluded: number
  commit: string
  // 不阻断提交的提醒（如计划表漏出）
  warnings: string[]
  // 任务区在仓库外：归档不随提交，调用方据此提示而不阻断
  external: boolean
}

// 登记路径解析的单一实现已拆到 registered-paths；此处保留出口供既有调用方继续从 commit 导入
export { parseRegisteredPaths } from "./registered-paths"

// 多条 -m 按出现顺序拼接：首条作标题，其余作正文，空行分隔；空串忽略
export function joinMessages(messages: string[]): string {
  return messages
    .map((item) => item.trim())
    .filter(Boolean)
    .join("\n\n")
}

// 待交付汇报：提交产生简报 / 总结后落盘，下一条写命令前必须经 task report 打印并标记已展示
export interface PendingReport {
  task: string
  reportText: string[]
  createdAt: string
  // 已打印时间：区分「打印过」与「已贴入回复正文并标记展示」
  printedAt?: string
}

export interface PendingReportRecord extends PendingReport {
  file: string
}

// 归档成功后的汇报提示：只给下一步命令，不输出正文；走 stderr，避免混入可贴正文
export function archiveReportHint(task: string): string {
  return `【提示】先把上方正文贴入回复，再运行 toolkit task report ${task} --shown --pasted "<正文>"（正文只贴一次；未贴不得执行）`
}

function pendingReportDir(cwd: string): string {
  return artifactDir(findProjectRoot(cwd), "report")
}

// 读取全部待交付；损坏文件直接报错并给出恢复路径，不静默忽略
export function readPendingReports(cwd: string): PendingReportRecord[] {
  const dir = pendingReportDir(cwd)
  if (!existsSync(dir)) return []
  const items: PendingReportRecord[] = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue
    const file = join(dir, name)
    let data: unknown
    try {
      data = JSON.parse(readFileSync(file, "utf8"))
    } catch (error) {
      throw new Error(`待交付汇报文件损坏：${file}（${(error as Error).message}）；修复该 JSON 或删除后重试`, {
        cause: error,
      })
    }
    if (!data || typeof data !== "object") throw new Error(`待交付汇报文件格式非法：${file}；删除该文件后重试`)
    const record = data as Partial<PendingReport>
    const validText = Array.isArray(record.reportText) && record.reportText.every((line) => typeof line === "string")
    if (!record.task || typeof record.task !== "string" || !validText) {
      throw new Error(`待交付汇报文件缺少必填字段：${file}；删除该文件后重试`)
    }
    items.push({
      task: record.task,
      reportText: record.reportText as string[],
      createdAt: typeof record.createdAt === "string" ? record.createdAt : "",
      printedAt: typeof record.printedAt === "string" ? record.printedAt : undefined,
      file,
    })
  }
  // tie-break 显式指定中文 locale：不带 locale 会随运行环境默认 locale 变化，本地与 CI 排序相反
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.task.localeCompare(b.task, "zh"))
}

// 提交前的机械门禁：存在待交付汇报时阻断，避免连续提交把上一条简报压掉。
// 显式 --dir 指向独立任务目录时按该目录判定，仓库根的报告不阻断其它项目 / 测试沙箱。
export function assertNoPendingReports(cwd: string, dir?: string): void {
  const scope = typeof dir === "string" && dir.trim() ? resolve(cwd, dir) : cwd
  const items = readPendingReports(scope)
  if (items.length === 0) return
  const tasks = items.map((item) => item.task).join("、")
  throw new Error(`存在待交付简报：${tasks}；运行 toolkit task report <任务键> --shown --pasted "<正文>" 确认后再继续`)
}

// 标记已打印：只写 printedAt，不删除记录；展示与正文是否贴入由下一命令确认
export function markPendingReportPrinted(record: PendingReportRecord): void {
  const payload = {
    ...artifactMeta("report", "task report"),
    task: record.task,
    reportText: record.reportText,
    createdAt: record.createdAt,
    printedAt: new Date().toISOString(),
  }
  writeFileSync(record.file, `${JSON.stringify(payload, null, 2)}\n`, "utf8")
}

// 原子写待交付：同任务稳定落同一个键，重复写覆盖而不是堆多份
export function writePendingReport(cwd: string, payload: PendingReport): string {
  const dir = pendingReportDir(cwd)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, entityNameFromKey(cacheKeyFor(payload.task), "json"))
  const temp = tempPath(dir, "report")
  writeFileSync(temp, `${JSON.stringify({ ...artifactMeta("report", "task commit"), ...payload }, null, 2)}\n`, "utf8")
  renameSync(temp, file)
  return file
}

const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env, input?: string) =>
  spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    ...(input === undefined ? {} : { input }),
  })

// 拥有未提交改动的任务：进行中 / 阻塞 / 已完成尚未提交；待办 / 搁置尚未动文件，不算冲突
// 同一路径被两个及以上这类任务登记时冲突：临时索引按文件取内容，无法切分同一文件内的两方改动；
// 返回全部冲突，由调用方与其它预检问题一起抛出
function findOverlap(taskDir: string, selfFile: string, paths: string[]): string[] {
  const activeDir = join(taskDir, "active")
  if (!existsSync(activeDir)) return []
  const owner = new Map<string, string[]>()
  for (const file of listTaskFiles(activeDir)) {
    if (file === selfFile) continue
    const content = readFileSync(file, "utf8")
    if (!(DIRTY_OWNER_STATUSES as readonly string[]).includes((parseFrontmatter(content).status ?? "").trim())) continue
    for (const path of parseRegisteredPaths(content)) {
      owner.set(path, [...(owner.get(path) ?? []), basename(file)])
    }
  }
  return paths.filter((path) => owner.has(path)).map((path) => `${path}（${(owner.get(path) ?? []).join("、")}）`)
}

// 归档文件与 HEAD 对比的块级变化：本任务块是否实际变更，其它任务块分为新增 / 修订记录 / 改写删除
interface ArchiveChangeAnalysis {
  ownChanged: boolean
  foreignAdded: string[]
  foreignRevision: string[]
  foreignChanged: string[]
}

function analyzeArchiveChange(cwd: string, archiveRel: string, ownIdentity: string): ArchiveChangeAnalysis {
  const abs = join(cwd, archiveRel)
  if (!existsSync(abs)) return { ownChanged: false, foreignAdded: [], foreignRevision: [], foreignChanged: [] }
  const currentBlocks = parseArchiveBlocks(readFileSync(abs, "utf8")).blocks
  const head = git(cwd, ["show", `HEAD:${archiveRel}`])
  const beforeBlocks = head.status === 0 ? parseArchiveBlocks(head.stdout ?? "").blocks : []
  // 块按身份键（标题 + 计划标识）配对：同名不同计划的块互不干扰，本任务块不会被同名历史块误认
  const beforeByIdentity = new Map(beforeBlocks.map((block) => [blockIdentity(block), block]))
  const currentByIdentity = new Map(currentBlocks.map((block) => [blockIdentity(block), block]))
  let ownChanged = false
  const foreignAdded: string[] = []
  const foreignRevision: string[] = []
  const foreignChanged: string[] = []
  for (const [identity, block] of currentByIdentity) {
    const prev = beforeByIdentity.get(identity)
    if (!prev) {
      if (identity === ownIdentity) ownChanged = true
      else foreignAdded.push(block.title)
      continue
    }
    if (renderBlock(prev) === renderBlock(block)) continue
    if (identity !== ownIdentity && (isRevisionOnlyAppend(prev, block) || isRegistrationOnlyEdit(prev, block))) {
      // 修订记录与登记行更正按身份键保留，同名块不被连带提交
      foreignRevision.push(identity)
      continue
    }
    if (identity === ownIdentity) ownChanged = true
    else foreignChanged.push(block.title)
  }
  for (const [identity, block] of beforeByIdentity) {
    if (currentByIdentity.has(identity)) continue
    if (identity === ownIdentity) ownChanged = true
    else foreignChanged.push(block.title)
  }
  return { ownChanged, foreignAdded, foreignRevision, foreignChanged }
}

// 提交归档内容隔离：以 HEAD 为基线插入本任务块与允许保留的其它块修订记录，其它新增未提交块留在工作区
function isolateArchiveContent(cwd: string, archiveRel: string, ownIdentity: string, revisionIdentities: string[]): string {
  const working = readFileSync(join(cwd, archiveRel), "utf8")
  const parsed = parseArchiveBlocks(working)
  const own = parsed.blocks.find((block) => blockIdentity(block) === ownIdentity)
  if (!own) throw new Error(`隔离提交失败：归档文件缺少本任务块（${ownIdentity.split("\u0000")[0] ?? ""}）`)
  const head = git(cwd, ["show", `HEAD:${archiveRel}`])
  const base = head.status === 0 ? head.stdout ?? "" : `${parsed.header}\n`
  const extras: ArchiveBlockInfo[] = parsed.blocks.filter((block) => revisionIdentities.includes(blockIdentity(block)))
  const eol = working.includes("\r\n") ? "\r\n" : "\n"
  return insertArchiveBlocks(base, [own, ...extras], eol).text
}

// 任务可能在归档后提交：active 找不到时从归档块按标题取登记内容；同名多块时取尚未进入 HEAD 的那块（本次刚归档）
export function findTaskContent(taskDir: string, key: string, cwd = process.cwd()): { file: string; content: string; active: boolean } {
  try {
    const file = findActiveTask(taskDir, key)
    return { file, content: readFileSync(file, "utf8"), active: true }
  } catch {
    const hits: Array<{ file: string; content: string; identity: string }> = []
    for (const file of listTaskFiles(join(taskDir, "archive"))) {
      for (const block of parseArchiveBlocks(readFileSync(file, "utf8")).blocks) {
        // 键可只写简述：按标题包含匹配，与 active 的关键字查找口径一致
        if (!block.title.includes(key)) continue
        hits.push({ file, content: `## ${block.title}\n\n${block.metaLine ?? ""}\n\n${block.body}`, identity: blockIdentity(block) })
      }
    }
    if (hits.length === 0) throw new Error(`未找到任务：${key}（active 与归档均无）`)
    if (hits.length === 1) return { file: hits[0]!.file, content: hits[0]!.content, active: false }
    // 同名多块：优先尚未入库的那块；仍不唯一时明确报错，避免提交到别的历史块
    const pending = hits.filter((hit) => !archiveIdentityInHead(cwd, hit.file, hit.identity))
    const picked = pending.length === 1 ? pending[0]! : undefined
    if (!picked) throw new Error(`归档中存在 ${hits.length} 个同名块「${key}」且无法唯一定位本次任务块：先区分标题或用 task archive merge 合并`)
    return { file: picked.file, content: picked.content, active: false }
  }
}

// 归档块身份是否已在 HEAD：同名多块时用于挑出本次刚归档、尚未入库的那块
function archiveIdentityInHead(cwd: string, file: string, identity: string): boolean {
  const rel = relative(findGitRoot(cwd) ?? cwd, resolve(file)).split(sep).join("/")
  if (!rel || rel.startsWith("..")) return false
  const shown = git(findGitRoot(cwd) ?? cwd, ["show", `HEAD:${rel}`])
  if (shown.status !== 0) return false
  return parseArchiveBlocks(shown.stdout ?? "").blocks.some((block) => blockIdentity(block) === identity)
}

// 按任务登记文件提交：临时索引只装登记路径，其余改动留在工作区
export function commitTask(input: TaskCommitInput): TaskCommitResult {
  const cwd = input.cwd ?? process.cwd()
  if (!input.message.trim()) throw new Error("缺少提交信息：用 -m \"类型：描述\" 提供")
  assertNoPendingReports(cwd)
  const { file, content, active } = findTaskContent(input.taskDir, input.key, cwd)
  // 任务键：active 取文件名；归档取块首 `## {唯一键}`，避免把归档日期文件名当成任务键
  const taskKey = active ? basename(file, ".md") : /^## (.+)$/m.exec(content)?.[1]?.trim() || basename(file, ".md")
  // 本任务块身份 = 任务键 + 任务档计划标识：同名不同计划的历史块不参与本次提交判定
  const taskIdentity = blockIdentity({ title: taskKey, body: content })
  // 计划租约只作提醒：收尾阶段再阻断没有意义；计划一致性校验对 active 与归档提交同样生效
  const warnings: string[] = []
  const lease = checkPlanLease({ cwd, taskDir: input.taskDir, content })
  if (!lease.ok) warnings.push(lease.detail ?? "计划表租约已过期")
  const planConsistency = checkPlanConsistency({ cwd, taskDir: input.taskDir, content })
  const paths = parseRegisteredPaths(content)
  const gitRoot = findGitRoot(cwd) ?? cwd
  // 从归档块提交时自动带上归档文件本身：作者可能忘记登记，归档必须与代码同提交；
  // 任务区在仓库外时归档留在任务库，不加入本次提交范围
  if (isInside(resolve(file), resolve(input.taskDir, "archive")) && isInside(resolve(file), gitRoot)) {
    const archiveRel = relative(cwd, file).split(sep).join("/")
    if (archiveRel && !paths.includes(archiveRel)) paths.push(archiveRel)
  }
  if (paths.length === 0) throw new Error("任务「影响范围」未登记任何文件路径：先补 - 文件：… 或 - 文档触达：…")

  // 任务区在仓库外：归档留在任务库，本次只提交仓库内文件；跨库路径无法进临时索引
  const external = !isInside(resolve(input.taskDir), gitRoot)
  const scoped = external ? paths.filter((path) => isInside(resolve(cwd, path), gitRoot)) : paths
  if (scoped.length === 0) throw new Error("任务区在仓库外，登记的文件均不在当前仓库内：没有可提交的内容")

  // 登记路径的 git 状态只取一次：归档同交判断与提交前无改动检查共用，非 git 项目在下方统一归因
  const statusResult = git(cwd, ["status", "--porcelain", "--", ...scoped])
  const changedScoped = (statusResult.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.slice(3).trim())
    .filter(Boolean)

  // 预检一次收集全部可并行判定的问题，避免修一项才发现下一项；
  // 验收戳：必须先通过 task verify，且验收后交付文件未再改动，否则提交会绕过「提交前一次验收」；
  // 仅登记任务区文件（如纯补录归档）时没有交付物，跳过验收戳与未登记检查
  const issues: string[] = []
  let archiveAnalyses: Array<{ path: string } & ArchiveChangeAnalysis> = []
  // 计划展示是硬门：未确认展示的计划表不得进入提交，覆盖中断后直接继续的场景
  if (active) {
    const display = checkPlanDisplayed({ cwd, taskDir: input.taskDir, content })
    if (!display.ok) issues.push(`计划表${display.detail ?? "未确认展示"}`)
  }
  if (!planConsistency.ok) issues.push(`计划表与任务档不一致：${planConsistency.detail ?? "先重算计划表并回写任务档"}`)
  // 用户授权豁免：非法豁免行本身是问题；合法豁免只放宽对应可豁免项，硬门不受影响
  const { valid: waivers, problems: waiverProblems } = validateGateWaivers(content)
  if (waiverProblems.length > 0) issues.push(...waiverProblems.map((problem) => problem.message))
  const waived = waivedGateIds(content)
  // 本次提交的归档一致性：按实际改动判定，任务区外的登记交付物有改动时须同提交本任务归档块；
  // 绕过 task commit 的手工提交由 CI 的推送范围校验兜底
  const tasksRel = relative(cwd, input.taskDir).split(sep).join("/")
  const isArchivePath = (path: string) => Boolean(tasksRel) && path.startsWith(`${tasksRel}/archive/`)
  // 非 git 项目交给下方 git 状态读取统一归因，避免用空的 git 改动清单误判缺归档
  if (statusResult.status === 0) {
    if (active) issues.push("任务尚未归档：先运行 toolkit task archive 再提交")
    if (!external) {
      const deliverableChanged = deliverableFiles(changedScoped, input.taskDir, cwd)
      const archiveChanged = changedScoped.filter(isArchivePath)
      archiveAnalyses = archiveChanged.map((path) => ({ path, ...analyzeArchiveChange(cwd, path, taskIdentity) }))
      const hasOwnArchiveChange = archiveAnalyses.some((delta) => delta.ownChanged)
      const foreignAdded = [...new Set(archiveAnalyses.flatMap((delta) => delta.foreignAdded))]
      const foreignChanged = [...new Set(archiveAnalyses.flatMap((delta) => delta.foreignChanged))]
      if (deliverableChanged.length > 0 && !hasOwnArchiveChange) {
        issues.push("本次提交没有归档变更：任务归档块须与交付物放在同一提交")
      }
      if (foreignChanged.length > 0) {
        issues.push(`本次提交的归档文件改写了其它任务块：${foreignChanged.join("、")}；既有归档块不可改写，请撤回归档改动或按事实更正追加修订记录`)
      }
      if (foreignAdded.length > 0) {
        warnings.push(`本次提交未纳入其它未提交归档块：${foreignAdded.join("、")}；它们保留在工作区`)
      }
      // 仅归档提交：多半是把「过程动作」标成了任务；外部交付物登记后可放行
      if (changedScoped.length > 0 && changedScoped.every((path) => isArchivePath(path)) && !hasExternalDeliverable(content)) {
        if (waived.has("archive-only-commit")) warnings.push("已按授权豁免：archive-only-commit")
        else issues.push("本次提交只有归档变更：无可核验交付物的动作请改用计划表的「过程」行（不建档、不提交）；外部交付物请补一行 - 外部交付物：<平台> / <对象> / <回滚>；确属无仓库交付物需豁免时，在任务档写 > 门禁豁免：archive-only-commit（用户原句「…」）")
      }
    }
  }
  // 开工状态：active 任务已有登记文件改动却仍是待办 / 搁置时阻断；从归档块提交（active=false）跳过
  if (active) {
    const startIssue = startStateIssue({
      cwd,
      taskDir: input.taskDir,
      key: input.key,
      status: parseFrontmatter(content).status ?? "",
      paths,
    })
    if (startIssue) issues.push(startIssue)
  }
  // 载体登记与 task check 共用同一判断：规范面说「载体已同步」却漏登记路径时一并拦下
  const carrierIssues = carrierRegistrationIssues(basename(file), content)
  if (carrierIssues.length > 0) {
    if (waived.has("carrier-registration")) warnings.push("已按授权豁免：carrier-registration")
    else issues.push(...carrierIssues.map((issue) => issue.message))
  }
  // 变更集登记：`- 变更集：` 的路径须同时写进 `- 文件：`，只跑 commit 时也拦下
  const changesetIssues = changesetRegistrationIssues(basename(file), content)
  if (changesetIssues.length > 0) issues.push(...changesetIssues.map((issue) => issue.message))
  const missing = registeredPathIssues(content, cwd, { checkExists: true }).filter((issue) => scoped.includes(issue.path) || paths.includes(issue.path))
  if (missing.length > 0) issues.push(...missing.map((issue) => issue.message))
  const rowType = planRowTypeForContent({ cwd, taskDir: input.taskDir, content })
  if (rowType === "任务" && !hasVerifiableDeliverable(content, input.taskDir, cwd)) {
    issues.push("任务行无可核验交付物：补 - 文件：任务区外路径或 - 外部交付物：<平台> / <对象> / <回滚>；若本来无可核验交付物，请把计划行改为「过程」或「分析」")
  }

  const overlap = findOverlap(input.taskDir, file, paths)
  if (overlap.length > 0) {
    issues.push(`以下文件同时被其它在途任务登记，无法按文件切分提交：${overlap.join("；")}；请先协调或改用独立工作树`)
  }

  const deliverable = deliverableFiles(scoped, input.taskDir, cwd)
  if (deliverable.length > 0) {
    const stamp = readVerifyStamp(cwd, input.key)
    if (!stamp) issues.push(`登记文件尚未验收：先运行 task verify ${input.key}`)
    else if (stamp.hash !== hashFiles(deliverable, cwd)) issues.push(`验收后登记文件有改动：先重跑 task verify ${input.key}`)
    const unregistered = findUnregistered(cwd, scoped, input.taskDir)
    if (unregistered.length > 0) {
      if (waived.has("unregistered-changes")) warnings.push("已按授权豁免：unregistered-changes")
      else issues.push(`存在未登记的业务改动：${unregistered.join("、")}；确认属本任务请补进「影响范围」`)
    }
  }
  if (issues.length > 0) throw new Error(issues.join("\n"))

  // 归档提交隔离：本次只写入本任务块与允许的其它块修订记录，其它新增未提交块保留在工作区
  const isolatedArchives = new Map<string, string>()
  for (const analysis of archiveAnalyses) {
    if (analysis.foreignAdded.length === 0) continue
    isolatedArchives.set(analysis.path, isolateArchiveContent(cwd, analysis.path, taskIdentity, analysis.foreignRevision))
  }

  // 提交尾注：任务键用于追溯与归档一致性识别；授权豁免写入后流水线按提交范围读取命中项只提醒
  const trailers = [`Task: ${taskKey}`, ...waivers.map((waiver) => `Gate-Waiver: ${waiver.id}`)]
  const message = `${input.message.trimEnd()}\n\n${trailers.join("\n")}`

  // 非 git 项目无法按登记路径切分提交：由 Git 状态读取直接归因，不额外探测工作树
  if (statusResult.status !== 0) {
    const stderr = statusResult.stderr.trim()
    if (/not a git repository/i.test(stderr)) {
      throw new Error("当前目录不是 git 仓库：task commit 不可用，请改用 git 手工提交，或先初始化仓库")
    }
    throw new Error(stderr || "读取 git 状态失败")
  }
  if (!(statusResult.stdout ?? "").trim()) throw new Error("登记的文件没有改动，无需提交")

  const indexFile = join(tmpdir(), `fxts-tk-index-${process.pid}-${Date.now().toString(36)}`)
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_INDEX_FILE: indexFile }
  try {
    // 并发守卫：临时索引必须基于当前 HEAD。其他会话在准备提交期间推进 HEAD 时，
    // 用旧树提交会把对方已提交的改动静默回退，因此每次基于最新 HEAD 重建索引，最多重试一次。
    // 空仓库没有 HEAD：以空索引为基线（null 表示还没有基线），保证首次提交可用。
    // rev-parse 在未出生分支上会把 "HEAD" 原样写到 stdout，必须用 --verify + 退出码判有效性。
    const headResult = git(cwd, ["rev-parse", "--verify", "HEAD"])
    let headAtStart = headResult.status === 0 ? (headResult.stdout ?? "").trim() : ""
    let base: string | null = headAtStart !== "" ? headAtStart : null
    let headFull = ""
    for (let attempt = 0; ; attempt++) {
      // 还没有基线时用 --empty 建空索引，再由 write-tree 生成真实基线对象（不写死空树哈希）
      const read = git(cwd, ["read-tree", base === null ? "--empty" : base], env)
      if (read.status !== 0) throw new Error(read.stderr.trim() || "读取 HEAD 索引失败")
      if (base === null) {
        const written = git(cwd, ["write-tree"], env)
        if (written.status !== 0) throw new Error(written.stderr.trim() || "生成空树基线失败")
        base = (written.stdout ?? "").trim()
      }
      const add = git(cwd, ["add", "--", ...scoped], env)
      if (add.status !== 0) throw new Error(add.stderr.trim() || "写入临时索引失败")
      // 归档文件含其它新增未提交块时，用隔离后的 blob 覆盖临时索引，工作区保持原样
      for (const [archiveRel, text] of isolatedArchives) {
        const blob = git(cwd, ["hash-object", "-w", "--stdin"], env, text)
        if (blob.status !== 0) throw new Error(blob.stderr.trim() || "写入归档隔离对象失败")
        const sha = (blob.stdout ?? "").trim()
        const update = git(cwd, ["update-index", "--add", "--cacheinfo", `100644,${sha},${archiveRel}`], env)
        if (update.status !== 0) throw new Error(update.stderr.trim() || "更新临时索引归档条目失败")
      }
      const currentResult = git(cwd, ["rev-parse", "--verify", "HEAD"])
      const current = currentResult.status === 0 ? (currentResult.stdout ?? "").trim() : ""
      if (current !== headAtStart) {
        const next = advanceBase(headAtStart, current, attempt)
        headAtStart = current
        base = next
        continue
      }
      // 非交互时禁用 GPG 签名，避免等待口令提示；交互终端保留用户 commit.gpgsign 配置
      const commitArgs = isInteractive() ? ["commit", "-m", message] : ["commit", "--no-gpg-sign", "-m", message]
      const commit = git(cwd, commitArgs, env)
      if (commit.status !== 0) {
        const stderr = commit.stderr.trim()
        if (/nothing to commit|no changes added to commit/i.test(stderr)) {
          throw new Error("登记文件与 HEAD 无差异，无需提交")
        }
        throw new Error(stderr || "提交失败")
      }
      // 提交后复核父提交：git 以提交时刻的 HEAD 为父，若期间又被推进即说明本次提交基于旧树，明确报错不静默
      // 首次提交没有父提交，跳过该复核；一次 rev-parse 同时取新提交与父提交，减少子进程调用
      const headRevs = headAtStart !== "" ? git(cwd, ["rev-parse", "HEAD", "HEAD^"]) : git(cwd, ["rev-parse", "HEAD"])
      const headLines = (headRevs.stdout ?? "").trim().split(/\r?\n/).map((line) => line.trim())
      if (headAtStart !== "") assertParentUnchanged(headAtStart, headLines[1] ?? "")
      headFull = headLines[0] ?? ""
      break
    }
    // 临时索引提交后，真实索引仍停在新提交之前：按登记路径刷到新 HEAD，避免工作区出现假删除 / 假修改；
    // 只动本任务登记路径，其他已暂存内容不受影响
    git(cwd, ["reset", "-q", "HEAD", "--", ...scoped])
    const all = git(cwd, ["status", "--porcelain"])
    const excluded = (all.stdout ?? "")
      .split("\n")
      .map((line) => line.slice(3).trim())
      .filter((path) => path && !scoped.includes(path.replace(/\\/g, "/"))).length
    // 提交成功即删戳，避免旧验收被后续提交复用
    clearVerifyStamp(cwd, input.key)
    const commit = headFull.slice(0, 7)
    const hash = parsePlanHash(content)
    // 计划结束即清理：没有其它 active 任务引用，且过程 / 分析行全部收口时才删缓存；未收口行需要缓存承载状态
    if (hash && !isExternalTaskDir(input.taskDir, cwd)) {
      const table = readPlanTable(cwd, hash)
      const keepForOpenRows = table ? hasUnresolvedNonTaskRows(table) : false
      if (!keepForOpenRows && !collectReferencedPlanHashes(input.taskDir).has(hash)) {
        clearPlanCache(cwd, hash)
      }
    }
    return { task: taskKey, paths: scoped, excluded, commit, warnings, external }
  } finally {
    rmSync(indexFile, { force: true })
  }
}
