import { readFileSync, mkdirSync, unlinkSync, existsSync, readdirSync, rmdirSync } from "node:fs"
import { join, basename, dirname, resolve, sep, relative } from "node:path"
import { spawnSync } from "node:child_process"
import { parseFrontmatter, stripFrontmatter, titleOf } from "./parse"
import { listTaskFiles, dateFromFileName } from "./scan"
import { briefMatchesTitle, parseTaskName } from "./name"
import { DONE_STATUSES, UNLABELED } from "./types"
import { redactText } from "../privacy/redact"
import { normalizeIfEnabled, reportNormalizedPaths } from "../privacy/paths"
import { isBeyondTzFuture, MAX_UTC_OFFSET_HOURS, todayCompact } from "../date"
import { writeFileAtomic } from "../write-atomic"
import type { ArchiveBlock, ArchiveResult, ArchiveOptions } from "./types"
import { hasCompletedSeconds, normalizeCompleted, isRecognizableCompleted, parseArchiveBlocks, renderBlock, renderArchiveFile, insertArchiveBlocks, removeArchiveBlock } from "./archive-block"
import type { ArchiveBlockInfo } from "./archive-block"
import { archiveIdentityConflict, blockIdentity, blockPlanHash, indexArchivedBlocks } from "./archive-index"
import { parseMetaSegments } from "./meta"
import { acquireArchiveLock, releaseArchiveLock } from "./lock"
import { line } from "../term-style"
import { startProofHint, hasValidStartProof } from "./auth"
import { hasHeldSection } from "./edit"
import { findTemplatePlaceholders, stripTemplateComments } from "./template-residue"
import { hashFiles, readVerifyStamp } from "./verify-stamp"
import { registeredPathIssues } from "./registered-paths"
import { planRowTypeForContent } from "./plan-gate"
import { hasVerifiableDeliverable } from "./deliverable"
import { DEFAULT_TASK_DIR } from "./defaults"

// 删除空目录，并从父目录往上递归清理，直到 stopDir 或遇到非空目录（archive/normalize 共用，供错月迁移后清空目录）
export function removeEmptyDirs(dir: string, stopDir: string) {
  let current = resolve(dir)
  const stop = resolve(stopDir)
  while (current !== stop && current.startsWith(stop + sep)) {
    try {
      if (readdirSync(current).length > 0) break
      rmdirSync(current)
    } catch {
      break
    }
    current = dirname(current)
  }
}

// 归档正文的计划位置：未排期任务统一写「已归档」，保留前置 / 后继；已排期的保持原值
function normalizeArchivedPlan(body: string): string {
  return body.replace(/^> 计划位置：待排期(?=；|$)/m, "> 计划位置：已归档")
}

// 解析归档文件里的任务块，返回 { block, completed } 数组（统一解析 + 渲染，块集合与 normalize 一致）
export function parseArchiveTasks(file: string): ArchiveBlock[] {
  const content = readFileSync(file, "utf8")
  const { blocks } = parseArchiveBlocks(content)
  return blocks.map((b) => ({ block: renderBlock(b), completed: b.completed }))
}

// 归档前置校验：不重跑检查，只认「当前交付物的验收戳」——归档前必须先过验收且验收后未再改文件；
// 另做登记路径存在性校验：归档后无法修正，说明混入或路径缺失在此拦下
export function precheckArchiveTask(file: string, taskDir: string, cwd = process.cwd()): string[] {
  const key = basename(file, ".md")
  const content = readFileSync(file, "utf8")
  const issues = registeredPathIssues(content, cwd, { checkExists: true }).map((issue) => issue.message)
  const rowType = planRowTypeForContent({ cwd, taskDir, content })
  if (rowType === "任务" && !hasVerifiableDeliverable(content, taskDir, cwd)) {
    issues.push("任务行无可核验交付物：补 - 文件：任务区外路径或 - 外部交付物：<平台> / <对象> / <回滚>；若本来无可核验交付物，请把计划行改为「过程」或「分析」")
  }
  const stamp = readVerifyStamp(cwd, key)
  if (!stamp) return [...issues, `尚未验收：先运行 toolkit task verify ${key}`]
  if (hashFiles(stamp.files, cwd) !== stamp.hash) return [...issues, `验收后又改了交付文件：重跑 toolkit task verify ${key} 再归档`]
  return issues
}

// 归档块是否已进入 git HEAD：只在已入库时拒绝还原；非 git / 未跟踪块按未入库处理（按身份键判定，同名块不互相干扰）
function archiveBlockInHead(cwd: string, archiveFile: string, identity: string): boolean {
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  if (top.status !== 0) return false
  const root = resolve((top.stdout ?? "").trim())
  const rel = relative(root, resolve(archiveFile)).split(sep).join("/")
  if (!rel || rel.startsWith("..")) return false
  const shown = spawnSync("git", ["show", `HEAD:${rel}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  if (shown.status !== 0) return false
  return parseArchiveBlocks(shown.stdout ?? "").blocks.some((block) => blockIdentity(block) === identity)
}

// 归档文件是否已在 git HEAD：还原后若块不再存在，已入库文件写回头部，未入库文件删除
function archiveFileInHead(cwd: string, archiveFile: string): boolean {
  const top = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  if (top.status !== 0) return false
  const root = resolve((top.stdout ?? "").trim())
  const rel = relative(root, resolve(archiveFile)).split(sep).join("/")
  if (!rel || rel.startsWith("..")) return false
  return spawnSync("git", ["cat-file", "-e", `HEAD:${rel}`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).status === 0
}

function yamlValue(value: string): string {
  return /^[\w.\-\u4e00-\u9fa5]+$/.test(value) ? value : JSON.stringify(value)
}

export interface RestoreArchivedResult {
  file: string
  archiveFile: string
  dryRun: boolean
}

// 还原未提交归档块：把归档块按元数据重建为 active 任务档，供修正登记后重验重归档。
// 已进入 HEAD 的块拒绝还原；其它块原文逐字保留；目标 active 已存在拒绝覆盖。
export function restoreArchivedTask(
  taskDir: string,
  key: string,
  cwd = process.cwd(),
  options: { dryRun?: boolean } = {},
): RestoreArchivedResult {
  const trimmed = key.trim()
  if (!/^\d{8}-/.test(trimmed)) throw new Error(`任务键格式非法：${trimmed || "空"}；应为 YYYYMMDD-负责人-简述`)
  const archiveDir = join(taskDir, "archive")
  const candidates: Array<{ file: string; content: string; block: ArchiveBlockInfo }> = []
  for (const file of listTaskFiles(archiveDir)) {
    const content = readFileSync(file, "utf8")
    for (const block of parseArchiveBlocks(content).blocks) {
      if (block.title === trimmed) candidates.push({ file, content, block })
    }
  }
  if (candidates.length === 0) throw new Error(`未找到归档块：${trimmed}`)
  if (candidates.length > 1) throw new Error(`归档块不唯一：${trimmed}（${candidates.map((item) => item.file).join("、")}）`)
  const target = candidates[0]!
  if (archiveBlockInHead(cwd, target.file, blockIdentity(target.block))) {
    throw new Error(`已提交的归档块不可还原：${trimmed}；已入库的归档块按事实更正追加修订记录，或新建任务`)
  }
  const activeFile = join(taskDir, "active", trimmed.slice(0, 6), `${trimmed}.md`)
  if (existsSync(activeFile)) throw new Error(`active 任务档已存在：${activeFile}；先核对键或移走原档`)
  const meta = parseMetaSegments(target.block.metaLine)
  const completed = normalizeCompleted(meta.completed ?? "")
  if (!isRecognizableCompleted(completed)) throw new Error(`归档块完成时间无法识别：${trimmed}（${meta.completed ?? "缺失"}）`)
  const status = meta.status === "已放弃" ? "已放弃" : "已完成"
  const body = target.block.body.startsWith("# ") ? target.block.body : `# ${target.block.title}\n\n${target.block.body}`
  const content = [
    "---",
    `owner: ${yamlValue(meta.owner || UNLABELED)}`,
    `status: ${status}`,
    `created: ${trimmed.slice(0, 8)}`,
    `updated: ${todayCompact()}`,
    `completed: ${yamlValue(completed)}`,
    "depends_on: []",
    `scope: ${yamlValue(meta.scope || "-")}`,
    "---",
    "",
    body.trimEnd(),
    "",
  ].join("\n")
  if (!options.dryRun) {
    mkdirSync(dirname(activeFile), { recursive: true })
    writeFileAtomic(activeFile, content)
    const eol = target.content.includes("\r\n") ? "\r\n" : "\n"
    const removed = removeArchiveBlock(target.content, blockIdentity(target.block), eol)
    if (!removed.removed) throw new Error(`归档块移除失败：${trimmed}；归档文件未被修改`)
    if (parseArchiveBlocks(removed.text).blocks.length === 0 && !archiveFileInHead(cwd, target.file)) {
      unlinkSync(target.file)
      removeEmptyDirs(dirname(target.file), taskDir)
    } else {
      writeFileAtomic(target.file, removed.text)
    }
  }
  return { file: activeFile, archiveFile: target.file, dryRun: Boolean(options.dryRun) }
}

interface ArchivableTaskInfo {
  file: string
  name: string
  title: string
  owner: string
  status: string
  scope: string
  completed: string
  body: string
}

// 归档块渲染（正常归档与离线渲染共用）：任务档信息 → 规范化 ArchiveBlockInfo
function buildArchiveBlock(task: ArchivableTaskInfo, redact: boolean): { block: ArchiveBlockInfo; normalizedPaths: number } {
  const normalized = normalizeIfEnabled(redactText(normalizeArchivedPlan(task.body), redact))
  return {
    block: {
      title: task.name,
      metaLine: `> 负责人：${task.owner}　状态：${task.status}　范围：${task.scope}　完成时间：${task.completed}`,
      completed: task.completed,
      body: normalized.text,
    },
    normalizedPaths: normalized.count,
  }
}

// 离线只读渲染：从单个已终结任务档渲染归档块文本；不校验验收戳、不写任务区 / 归档 / 缓存
export function renderArchiveTaskBlock(file: string, redact = true): string {
  const target = resolve(file)
  if (!existsSync(target)) throw new Error(`任务档不存在：${file}`)
  const content = readFileSync(target, "utf8").replace(/\r\n?/g, "\n")
  const fm = parseFrontmatter(content)
  const name = basename(target, ".md")
  if (!DONE_STATUSES.includes(fm.status as never)) throw new Error(`任务未处于已完成 / 已放弃状态：${name}`)
  const raw = (fm.completed || "").trim()
  if (!isRecognizableCompleted(raw)) throw new Error(`completed 无法识别：${name}（${raw || "缺失"}）`)
  if (!hasCompletedSeconds(raw)) throw new Error(`completed 缺少秒：${name}（${raw}）`)
  if (fm.status === "已完成" && !hasValidStartProof(content)) {
    throw new Error(`任务已完成但缺少完整的用户原话与意图判定：${name}。${startProofHint(name)}`)
  }
  const body = stripTemplateComments(stripFrontmatter(content).trim())
  const placeholders = findTemplatePlaceholders(body)
  if (placeholders.length > 0) throw new Error(`任务仍含模板占位：${name}（${placeholders.join("、")}）`)
  const task: ArchivableTaskInfo = {
    file: target,
    name,
    title: titleOf(content),
    owner: fm.owner || UNLABELED,
    status: fm.status || UNLABELED,
    scope: fm.scope || "-",
    completed: normalizeCompleted(raw),
    body,
  }
  return renderBlock(buildArchiveBlock(task, redact).block)
}

// 归档：任务级，将「已完成/已放弃」的任务按完成时间归组排序后写入归档文件
export function archiveTasks(taskDir = DEFAULT_TASK_DIR, redact = true, options: ArchiveOptions = {}): ArchiveResult {
  const { dryRun = false, warn = true } = options
  const activeDir = join(taskDir, "active")
  const archiveDir = join(taskDir, "archive")
  const warnings: string[] = []
  const files = listTaskFiles(activeDir)
  if (files.length === 0) {
    console.log(line.hint("当前无活跃任务，无需归档"))
    return { archived: 0, skipped: [], warnings }
  }

  // 收集本次可归档的任务（状态已终结且带完成时间）
  const doneTasks: ArchivableTaskInfo[] = []
  const skipped: string[] = []
  const blocked: string[] = []
  for (const file of files) {
    // 统一换行为 LF：正文可能携带 CRLF（Windows 编辑器写入），若不归一，写盘时 `\n → eol` 会把已有 `\r\n` 二次转换成 `\r\r\n`
    const content = readFileSync(file, "utf8").replace(/\r\n?/g, "\n")
    const fm = parseFrontmatter(content)
    if (!DONE_STATUSES.includes(fm.status as never)) continue
    const raw = (fm.completed || "").trim()
    // 完成时间缺失或无法识别（自由文本既非日期也非日期+时分）时不归档：避免按垃圾串切片生成非法归档路径
    if (!isRecognizableCompleted(raw)) {
      skipped.push(basename(file, ".md"))
      console.log(
        line.hint(
          raw
            ? `跳过 ${basename(file, ".md")}：completed「${raw}」无法识别为日期或日期+时间`
            : `跳过 ${basename(file, ".md")}：缺少 completed 完成时间`,
        ),
      )
      continue
    }
    // 完成时间必须精确到秒：分钟精度属旧形态，不静默补 00，提示先修正再归档
    if (!hasCompletedSeconds(raw)) {
      skipped.push(basename(file, ".md"))
      console.log(
        line.hint(
          `跳过 ${basename(file, ".md")}：completed「${raw}」缺少秒，先改为 YYYY-MM-DD HH:mm:ss（运行 toolkit task update ${basename(file, ".md")} --completed "<实际时间>"）`,
        ),
      )
      continue
    }

    // 归档前最后一道授权校验：已完成档没有完整用户原话与意图判定时不得固化进归档
    const taskName = basename(file, ".md")
    if (fm.status === "已完成" && !hasValidStartProof(content)) {
      if (options.task === taskName) {
        throw new Error(`任务已完成但缺少完整的用户原话与意图判定：${taskName}。${startProofHint(taskName)}`)
      }
      blocked.push(taskName)
      console.log(line.hint(`跳过 ${taskName}：已完成但缺少完整的用户原话与意图判定；${startProofHint(taskName)}`))
      continue
    }
    const body = stripTemplateComments(stripFrontmatter(content).trim())
    // 模板占位一律不得进入归档：整行匹配，正文引用占位词不算
    const placeholders = findTemplatePlaceholders(body)
    if (placeholders.length > 0) {
      if (options.task === taskName) throw new Error(`任务仍含模板占位：${taskName}（${placeholders.join("、")}）`)
      blocked.push(taskName)
      console.log(line.hint(`跳过 ${taskName}：仍含模板占位 ${placeholders.join("、")}，补齐后再归档`))
      continue
    }
    const precheck = precheckArchiveTask(file, taskDir, options.cwd ?? process.cwd())
    if (precheck.length > 0) {
      if (options.task === taskName) throw new Error(`归档前置校验未通过：${taskName}\n- ${precheck.join("\n- ")}`)
      blocked.push(taskName)
      console.log(line.hint(`跳过 ${taskName}：归档前置校验未通过（${precheck.length} 项），先修复再归档`))
      continue
    }
    doneTasks.push({
      file,
      name: taskName,
      title: titleOf(content),
      owner: fm.owner || UNLABELED,
      status: fm.status || UNLABELED,
      scope: fm.scope || "-",
      completed: normalizeCompleted(raw),
      body,
    })
  }

  // 单任务归档：只处理显式点名的唯一键；键不存在或尚未终结都直接报错，不静默落到全量
  if (options.task) {
    const key = options.task.trim()
    const matched = doneTasks.filter((task) => task.name === key)
    if (matched.length === 0) {
      const exists = files.some((file) => basename(file, ".md") === key)
      throw new Error(exists ? `任务未处于已完成 / 已放弃状态：${key}` : `未找到任务：${key}`)
    }
    doneTasks.splice(0, doneTasks.length, ...matched)
  }

  // 归档块身份校验（写盘前统一判定）：同名块只有「同一计划 + 同一文件」才允许覆盖，
  // 显式 --task 直接报错，批量归档计入 blocked 并跳过该任务，旧块正文保持逐字不变
  const archivedIndex = indexArchivedBlocks(archiveDir)
  const builtBlocks = new Map<string, ArchiveBlockInfo>()
  let normalizedPaths = 0
  for (const t of [...doneTasks]) {
    const built = buildArchiveBlock(t, redact)
    const date = t.completed.replace(/-/g, "").slice(0, 8)
    const targetFile = join(archiveDir, date.slice(0, 6), `${date}.md`)
    const refs = archivedIndex.get(t.name) ?? []
    const conflict = archiveIdentityConflict(built.block, targetFile, refs)
    if (conflict) {
      if (options.task === t.name) throw new Error(conflict)
      blocked.push(t.name)
      console.log(line.hint(`跳过 ${t.name}：${conflict}`))
      doneTasks.splice(doneTasks.indexOf(t), 1)
      continue
    }
    // 同名不同计划按身份键共存：软告警提示两块同时保留，不阻断
    const incomingPlan = blockPlanHash(built.block)
    const peers = refs.filter((ref) => ref.planHash && ref.planHash !== incomingPlan)
    if (peers.length > 0) {
      warnings.push(
        `同名块按身份键共存：${t.name}（本次计划 ${incomingPlan || "无"}）与 ${peers.map((ref) => `${ref.planHash}（${ref.file}）`).join("、")} 标题相同但计划不同，两块同时保留`,
      )
    }
    builtBlocks.set(t.name, built.block)
    normalizedPaths += built.normalizedPaths
  }
  if (builtBlocks.size > 0) reportNormalizedPaths(normalizedPaths)

  if (doneTasks.length === 0) {
    console.log(line.hint("本次无可归档任务"))
    return { archived: 0, skipped, warnings, blocked }
  }

  // 逐任务提交的配套提示：一次归档多个任务容易顺手合成一个提交，只提示不阻断
  if (warn && !options.task && doneTasks.length > 1) {
    warnings.push(`本次同时归档 ${doneTasks.length} 个任务，建议按任务逐个归档（tasks archive --task <唯一键>）以匹配逐任务提交；同日归档块混在一份文件时 task commit 会拒绝跨任务提交`)
  }

  // 软告警：完成时间与创建日不一致（日期漂移）、晚于系统时间（时间源错误）、恰为零点整（疑似只填日期被补零）、
  // 文件名简述与标题不同源（固化后难改）；同类问题合并为一条，避免任务多时逐条刷屏
  if (warn) {
    const drift: string[] = []
    const future: string[] = []
    const midnight: string[] = []
    const mismatched: string[] = []
    for (const t of doneTasks) {
      const completedDate = t.completed.replace(/-/g, "").slice(0, 8)
      const createdDate = dateFromFileName(t.file)
      if (createdDate && completedDate !== createdDate) {
        drift.push(`${t.name}（完成时间 ${t.completed}，创建日 ${createdDate}）`)
      }
      // 固化前提示：归档块标题直接取自文件名，简述与标题不同源的错误一旦归档即成冻结记录
      const parsed = parseTaskName(t.name, t.owner)
      if (parsed && t.title && !briefMatchesTitle(parsed.brief, t.title)) {
        mismatched.push(`${t.name}（简述「${parsed.brief}」≠ 标题「${t.title}」）`)
      }
      // 未来时间检测：写入时刻晚于系统时间说明时间源有误，归档前最后一道关口提醒；留跨时区容差（详见 src/date.ts）避免 UTC 运行环境误报
      if (isBeyondTzFuture(t.completed)) {
        future.push(`${t.name}（完成时间 ${t.completed}）`)
      } else if (t.completed.endsWith(" 00:00:00")) {
        // 零点整检测：恰为 00:00 通常是只填日期被自动补零的特征（真实午夜收工属少量误报），归档前最后一道关口提醒
        midnight.push(`${t.name}（完成时间 ${t.completed}）`)
      }
    }
    if (drift.length > 0) {
      warnings.push(`完成时间与创建日不一致、请确认 completed 是否填错的 ${drift.length} 个任务：${drift.join("；")}`)
    }
    if (future.length > 0) {
      warnings.push(`完成时间晚于当前系统时间 ${MAX_UTC_OFFSET_HOURS} 小时以上、疑似时间源错误的 ${future.length} 个任务：${future.join("；")}`)
    }
    if (midnight.length > 0) {
      warnings.push(`完成时间恰为零点整、疑似只填了日期被补零的 ${midnight.length} 个任务：${midnight.join("；")}`)
    }
    if (mismatched.length > 0) {
      warnings.push(`文件名简述与正文标题不同源、归档块标题将随文件名固化的 ${mismatched.length} 个任务：${mismatched.join("；")}`)
    }
    // 放弃理由：归档后正文即成冻结记录，缺理由则事后无法回答「为何放弃」；只提示不阻断
    const noReason = doneTasks
      .filter((t) => t.status === "已放弃" && !/^\s*>\s*放弃原因\s*[：:]\s*\S/m.test(t.body))
      .map((t) => t.name)
    if (noReason.length > 0) {
      warnings.push(`已放弃但正文缺少「> 放弃原因：」的 ${noReason.length} 个任务：${noReason.join("、")}`)
    }
    // 残留搁置节：已放弃保留该节作终结理由，其余终结态说明唤醒时未删节；归档后即成冻结记录，只提示不阻断
    const staleHeld = doneTasks.filter((t) => t.status !== "已放弃" && hasHeldSection(t.body)).map((t) => t.name)
    if (staleHeld.length > 0) {
      warnings.push(
        `正文仍残留「## 搁置」节、归档后将固化为过期摘要的 ${staleHeld.length} 个任务：${staleHeld.join("、")}（可用 task update 改写状态触发自动删节）`,
      )
    }
  }

  // 按完成时间日期（YYYYMMDD）分组
  const byDate: Record<string, typeof doneTasks> = {}
  for (const t of doneTasks) {
    const date = t.completed.replace(/-/g, "").slice(0, 8)
    ;(byDate[date] ||= []).push(t)
  }

  // 非预演时获取排他锁（陈旧锁自动清理），防止并发归档互相覆盖
  let lockFd: number | null = null
  if (!dryRun) {
    lockFd = acquireArchiveLock(taskDir)
    if (lockFd === null) {
      const msg = "检测到归档锁 .archive.lock，可能有并发归档正在进行，本次已跳过"
      console.warn(`⚠️ ${msg}`)
      return { archived: 0, skipped, warnings: [...warnings, msg] }
    }
  }

  try {
    let archivedOk = 0
    const failures: string[] = []
    // 本次真正写盘成功的任务块：归档命令据此逐任务产出简报
    const archivedTasks: Array<{ key: string; block: string }> = []
    for (const [date, newTasks] of Object.entries(byDate)) {
      const monthDir = join(archiveDir, date.slice(0, 6))
      const archiveFile = join(monthDir, `${date}.md`)

      // 归档只追加：读取既有归档原文与块集合；写入时保留既有块原文，只把新块插到完成时间降序位置
      const raw = existsSync(archiveFile) ? readFileSync(archiveFile, "utf8") : ""

      const newBlocks: ArchiveBlockInfo[] = newTasks.map((t) => builtBlocks.get(t.name)!)
      // 预演模式：只打印将要写入的内容，不落盘、不删除 active
      if (dryRun) {
        console.log(`[预演] 将归档 ${newTasks.length} 个任务 → ${date}.md`)
        for (const t of newTasks) console.log(`[预演]   - ${t.name}`)
        continue
      }

      // 单日归档写盘 + 清理 active；失败时记入 failures 并继续处理其余日期，收尾统一汇总
      try {
        mkdirSync(monthDir, { recursive: true })
        // 保留原文件换行风格（LF/CRLF），避免 Windows 仓库追加新块产生混合换行与 diff 噪音
        const eol = raw.includes("\r\n") ? "\r\n" : "\n"
        // 既有文件只插入新块、不改写既有块；新建文件按规范渲染
        const text = raw
          ? insertArchiveBlocks(raw, newBlocks, eol).text
          : renderArchiveFile(`# ${date} 归档\n\n> 本文件由 toolkit 生成，勿手改（更新请运行 \`toolkit task archive\`）。`, newBlocks, eol)
        writeFileAtomic(archiveFile, text)

        // 删除本次已归档的 active 文件
        for (const t of newTasks) unlinkSync(t.file)
        // 清理空目录（active/年月/ 及其上层 active/）
        const first = newTasks[0]
        if (first) removeEmptyDirs(dirname(first.file), taskDir)
        console.log(line.ok(`已归档 ${newTasks.length} 个任务 → ${date}.md`))
        // 真实执行逐条列出任务键，与 --dry-run 的预演信息对齐
        for (const task of newTasks) console.log(`  - ${task.name}`)
        for (const block of newBlocks) archivedTasks.push({ key: block.title, block: renderBlock(block) })
        // 计数口径为「任务数」（一个日期文件可含多个任务块）
        archivedOk += newTasks.length
      } catch (e) {
        failures.push(`${date}.md：${(e as Error).message}`)
      }
    }

    // 软告警输出（不阻断）
    for (const w of warnings) console.warn(`⚠️ ${w}`)

    if (failures.length > 0) {
      console.error(line.error(`归档失败 ${failures.length} 个日期文件（active 未删除，可重试）：`))
      for (const f of failures) console.error(`  - ${f}`)
    }
    if (dryRun) console.log(`[预演] 共 ${doneTasks.length} 个任务可归档（未落盘）`)
    else if (failures.length > 0) console.log(line.error(`共归档 ${archivedOk} 个任务，失败 ${failures.length} 个`))
    else console.log(line.ok(`共归档 ${archivedOk} 个任务`))
    return { archived: dryRun ? doneTasks.length : archivedOk, skipped, warnings, blocked, archivedTasks }
  } finally {
    // 释放归档锁
    if (lockFd !== null) {
      try {
        releaseArchiveLock(taskDir, lockFd)
      } catch {
        // 锁文件已被清理，忽略
      }
    }
  }
}
