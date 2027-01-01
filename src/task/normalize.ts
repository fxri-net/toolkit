// archive 归档归一化：检查历史归档块的元数据完整性、完成时间漂移、排序，并按需修复
// 供 tasks normalize --check（只读）与 --fix（补齐元数据 + 降序重排 + 漂移块迁移）使用
import { readFileSync, unlinkSync, existsSync, mkdirSync, renameSync } from "node:fs"
import { join, basename, dirname } from "node:path"
import { blockIdentity, normalizeCompleted, isRecognizableCompleted, hasCompletedSeconds, parseArchiveBlocks, completeMetaLine, scanOrphanBlocks, renderArchiveFile, normalizeMetadataBlockquote, scanMetadataBlockquoteIssues } from "./archive-block"
import { collectBlockIntroducedAt, resolveCompletedSeconds } from "./archive-seconds"
import { parseMetaSegments } from "./meta"
import { removeEmptyDirs } from "./archive"
import { listLinkedMonthDirs, listTaskFiles } from "./scan"
import { displayRel } from "./paths"
import { isBeyondTzFuture, MAX_UTC_OFFSET_HOURS } from "../date"
import type { ArchiveBlockInfo } from "./archive-block"
import { acquireArchiveLock, releaseArchiveLock } from "./lock"
import { writeFileAtomic } from "../write-atomic"
import { migrateLegacyTaskFields, scanLegacyTaskFields } from "./legacy-fields"
import { hasTemplateComment, stripTemplateComments } from "./template-residue"
import { DEFAULT_TASK_DIR } from "./defaults"

// 归一化问题
export interface NormalizeIssue {
  file: string
  message: string
  fixable: boolean
}

// 归一化结果
export interface NormalizeResult {
  issues: NormalizeIssue[]
  fixed: number
  // 去除 UTF-8 BOM 的文件数（与 fixed 分开计数，避免把「文件卫生」混进归档块修复数）
  bomFixed?: number
  // 旧字段名迁移的行数与文件数（同样单列，避免与归档块修复数混算）
  fieldsMigrated?: number
  fieldsFiles?: number
}

// 元数据四字段
const META_FIELDS = ["负责人", "状态", "范围", "完成时间"]

// git 冲突标记识别（默认 7 字符口径，markerSize 调大时按 7+ 宽松匹配）：
// `<<<<<<<` / `>>>>>>>` / `|||||||` 后接标签，`=======` 无标签
const CONFLICT_OURS_RE = /^<{7,}(\s|$)/
const CONFLICT_BASE_RE = /^\|{7,}(\s|$)/
const CONFLICT_THEIRS_RE = /^>{7,}(\s|$)/
const CONFLICT_SEP_RE = /^={7,}\s*$/

// 判断元数据行是否含全部四字段
function metaComplete(line: string): boolean {
  return META_FIELDS.every((f) => line.includes(f))
}

// 判断归档文本是否含成对的 git 冲突标记：须同时命中 `<<<<<<<` 与 `>>>>>>>`，
// 避免把正文里单独出现的 `=======` 分隔线误判为冲突
function hasConflictMarkers(content: string): boolean {
  const lines = content.split(/\r?\n/)
  return lines.some((l) => CONFLICT_OURS_RE.test(l)) && lines.some((l) => CONFLICT_THEIRS_RE.test(l))
}

// 冲突区并集解析：保留 ours 与 theirs 两侧内容、丢弃 base 段与全部标记行，两侧之间补块间 `---` 分隔；
// 输出交回既有解析链路，由 renderArchiveFile 去重 + 降序重排，得到无标记的规范归档文件。
// 无成对标记时原样返回，避免对残缺标记做静默改动；保留原文件换行风格
function resolveConflictMarkers(content: string): { resolved: string; hadConflict: boolean } {
  if (!hasConflictMarkers(content)) return { resolved: content, hadConflict: false }
  const eol = content.includes("\r\n") ? "\r\n" : "\n"
  const out: string[] = []
  let ours: string[] = []
  let theirs: string[] = []
  let state: "normal" | "ours" | "base" | "theirs" = "normal"

  // 冲突区两侧并入输出：两侧都非空时才补块间 `---`；
  // git 常把分隔符一并纳入冲突区（ours 已以 `---` 收尾）时不再另补，避免产生冗余分隔符
  const flushConflict = () => {
    const o = trimEdgeBlankLines(ours)
    const t = trimEdgeBlankLines(theirs)
    if (o.length > 0) out.push(...o)
    if (o.length > 0 && t.length > 0) {
      if (!/^-{3,}$/.test((o[o.length - 1] ?? "").trim())) out.push("", "---")
      out.push("")
    }
    if (t.length > 0) out.push(...t)
    ours = []
    theirs = []
  }

  for (const line of content.split(/\r?\n/)) {
    if (state === "normal" && CONFLICT_OURS_RE.test(line)) {
      state = "ours"
    } else if (state === "ours" && CONFLICT_BASE_RE.test(line)) {
      state = "base"
    } else if ((state === "ours" || state === "base") && CONFLICT_SEP_RE.test(line)) {
      state = "theirs"
    } else if (state === "theirs" && CONFLICT_THEIRS_RE.test(line)) {
      flushConflict()
      state = "normal"
    } else if (state === "ours") {
      ours.push(line)
    } else if (state === "theirs") {
      theirs.push(line)
    } else if (state === "base") {
      // 丢弃 base 段（diff3 风格）
    } else {
      out.push(line)
    }
  }
  // 标记残缺（缺收尾 `>>>>>>>`）时也落盘已收集内容，避免丢失
  if (state !== "normal") flushConflict()
  return { resolved: out.join(eol), hadConflict: true }
}

// 去除行段首尾的空行（段内空行保留，用于冲突两侧内容拼接）
function trimEdgeBlankLines(lines: string[]): string[] {
  let start = 0
  let end = lines.length
  while (start < end && (lines[start] ?? "").trim() === "") start++
  while (end > start && (lines[end - 1] ?? "").trim() === "") end--
  return lines.slice(start, end)
}

// 范围字段多值分隔符归一：顿号/全半角逗号列表归一为半角加号（与 scope 存储口径一致，格式归一不改语义）；
// 不含需归一分隔符时返回 null
function normalizeScopeSeparator(scope: string): string | null {
  if (!/[、，,]/.test(scope)) return null
  const parts = scope.split(/[、，,]/).map((s) => s.trim()).filter(Boolean)
  return parts.length > 0 ? parts.join("+") : null
}

// 仅替换元数据行中的「范围」段值，其余段落原样保留（避免整行重建丢失未识别段）
function replaceScopeValue(metaLine: string, scope: string): string {
  return metaLine.replace(/(范围[：:])[^　]*/, `$1${scope}`)
}

// 只读检查 archive 目录，返回问题清单
export function checkArchive(taskDir = DEFAULT_TASK_DIR): NormalizeIssue[] {
  const archiveDir = join(taskDir, "archive")
  const files = listTaskFiles(archiveDir)
  const issues: NormalizeIssue[] = []
  // 旧字段名（> 授权：/ > 执行授权：/ > 开工凭据：/ > 执行意图：）属可自动改名项：只报可修，不在此处写盘
  for (const file of scanLegacyTaskFields(taskDir).files) {
    issues.push({
      file: displayRel(taskDir, file),
      message: "旧字段名（> 授权：/ > 执行授权：/ > 开工凭据：/ > 执行意图：）需改为 需求来源 / 用户原话 / 意图判定",
      fixable: true,
    })
  }
  // 月份目录是链接时已跳过扫描：显式提示，避免归档文件静默不被检查
  for (const month of listLinkedMonthDirs(archiveDir)) {
    issues.push({
      file: displayRel(taskDir, join(archiveDir, month)),
      message: "归档月份目录为链接，已跳过扫描（移到真实目录后再归一化）",
      fixable: false,
    })
  }
  for (const file of files) {
    // 展示路径取相对任务目录（如 archive/202609/20260903.md），便于 validate 复用后直接指明文件位置
    const display = displayRel(taskDir, file)
    const fileDate = basename(file).replace(/\.md$/, "")
    const content = readFileSync(file, "utf8")

    // 模板说明注释：建档时由旧模板带出，归档时未清理；--fix 可确定性删除
    if (hasTemplateComment(content)) {
      issues.push({
        file: display,
        message: "含任务模板说明注释，归档时应清除（可用 --fix 删除）",
        fixable: true,
      })
    }

    // 文件卫生：BOM 不影响解析（parseArchiveBlocks 已剥），但对其它工具不友好；独立报告，不与冲突标记互斥
    if (content.startsWith("\uFEFF")) {
      issues.push({
        file: display,
        message: "归档文件含 UTF-8 BOM",
        fixable: true,
      })
    }

    // 冲突标记优先检出：命中即可 --fix 按并集去重 + 降序重排解决；
    // 跳过该文件其余检查项，避免在未解析的冲突内容上产生噪声问题
    if (hasConflictMarkers(content)) {
      issues.push({
        file: display,
        message: "归档文件含 git 冲突标记（pull 产生的同天归档冲突）：修复按并集去重 + 降序重排",
        fixable: true,
      })
      continue
    }

    const { header, blocks } = parseArchiveBlocks(content)

    // 重复任务块：同一归档文件内同一任务身份（标题 + 计划标识）出现多次（重复归档或手工合并残留），只报不自动删；
    // 同名不同计划属不同任务，各自保留，不算重复
    const identityGroups = new Map<string, string[]>()
    for (const block of blocks) {
      const id = blockIdentity(block)
      identityGroups.set(id, [...(identityGroups.get(id) ?? []), block.title])
    }
    let hasDuplicate = false
    for (const [id, titles] of identityGroups) {
      if (titles.length <= 1) continue
      hasDuplicate = true
      const title = titles[0] ?? ""
      const plan = id.split("\u0000")[1] ?? ""
      issues.push({
        file: display,
        message: `块「${title}」重复 ${titles.length} 次${plan ? `（计划标识 ${plan}）` : ""}（同一任务只应保留一份归档块，确认后手工删除其余块）`,
        fixable: false,
      })
    }

    // 归档文件所在月份目录与文件名日期前缀不一致（如 archive/202608/20260903.md）
    const dirMonth = basename(dirname(file))
    if (dirMonth && fileDate && dirMonth !== fileDate.slice(0, 6)) {
      issues.push({
        file: display,
        message: `归档文件位于 ${dirMonth} 月份目录，与文件名日期 ${fileDate.slice(0, 6)} 不一致（修复会移到 archive/${fileDate.slice(0, 6)}/；目标已有同名文件时需人工合并）`,
        fixable: true,
      })
    }

    // 疑似任务块（缺块间 `---` 分隔符，被归入前一块正文），提示人工确认
    for (const title of scanOrphanBlocks(blocks)) {
      issues.push({
        file: display,
        message: `疑似任务块「${title}」缺少块间 \`---\` 分隔符，已被归入前一块正文：在该块标题前补一行 \`---\``,
        fixable: false,
      })
    }

    // 元数据引用块：空引用行、旧来源链写法与裸计划标识（纯格式，--fix 归一）
    for (const block of blocks) {
      if (scanMetadataBlockquoteIssues(block.body, block.title)) {
        issues.push({
          file: display,
          message: `块「${block.title}」元数据引用块含空引用行、旧来源链写法或裸计划标识（--fix 归一）`,
          fixable: true,
        })
      }
    }

    // 排序检查：仅对完成时间可识别的块两两比较（自由文本块无法定序，不参与），completed 定宽后是否降序
    let precisionCount = 0
    const ordered = blocks.filter((b) => isRecognizableCompleted(b.completed))
    let outOfOrder = false
    for (let i = 1; i < ordered.length; i++) {
      const prevBlock = ordered[i - 1]
      const curBlock = ordered[i]
      if (!prevBlock || !curBlock) continue
      const prev = normalizeCompleted(prevBlock.completed)
      const cur = normalizeCompleted(curBlock.completed)
      if (prev < cur) {
        outOfOrder = true
        issues.push({ file: display, message: "任务块未按完成时间降序排列", fixable: true })
        break
      }
    }

    // 格式规范化：解析后按规范渲染应与原文一致；重复块与乱序已单独报告，这里只在两者都无时比对，
    // 避免把「只报不删」的重复块问题混进来（多余空行与分隔符会在这里暴露）
    if (!hasDuplicate && !outOfOrder && precisionCount === 0) {
      const eol = content.includes("\r\n") ? "\r\n" : "\n"
      if (renderArchiveFile(header, blocks, eol) !== content.replace(/^\uFEFF/, "")) {
        issues.push({
          file: display,
          message: "归档文件格式非规范（存在多余空行、分隔符或标题后缺空行）：运行 --fix 按规范重写",
          fixable: true,
        })
      }
    }

    for (const b of blocks) {
      if (!b.metaLine) {
        issues.push({
          file: display,
          message: `块「${b.title}」缺少元数据行（负责人/状态/范围/完成时间）：用「> 负责人：…　状态：…　范围：…　完成时间：…」补齐`,
          fixable: isRecognizableCompleted(b.completed),
        })
      } else if (!metaComplete(b.metaLine)) {
        issues.push({
          file: display,
          message: `块「${b.title}」元数据行不完整（缺负责人/状态/范围之一）：补全该行的负责人 / 状态 / 范围段`,
          fixable: isRecognizableCompleted(b.completed),
        })
      }
      // 范围字段形态检测：顿号/逗号分隔可 `--fix` 自动归一半角加号；括号疑似注释无法自动决定去留，需人工
      if (b.metaLine) {
        const seg = parseMetaSegments(b.metaLine)
        if (seg.scope && /[、，,]/.test(seg.scope)) {
          issues.push({
            file: display,
            message: `块「${b.title}」范围「${seg.scope}」含顿号/逗号疑似多值分隔（多值改用半角加号连接），修复会归一为半角加号`,
            fixable: true,
          })
        }
        if (seg.scope && /[()（）]/.test(seg.scope)) {
          issues.push({
            file: display,
            message: `块「${b.title}」范围「${seg.scope}」含括号疑似注释（确认后删去括号内容或移入正文）`,
            fixable: false,
          })
        }
      }
      // 完成时间可识别性：自由文本（既非日期也非日期+时间）无法参与排序与漂移比对，需人工确认
      const recognizable = isRecognizableCompleted(b.completed)
      if (b.completed && !recognizable) {
        issues.push({
          file: display,
          message: `块「${b.title}」完成时间「${b.completed}」无法识别为日期或日期+时间（改为 YYYY-MM-DD、YYYY-MM-DD HH:mm 或 YYYY-MM-DD HH:mm:ss）`,
          fixable: false,
        })
      }
      // 完成时间精度：分钟精度无法区分同分钟多块的先后，修复时优先恢复引入提交的真实秒，取不到补 :00
      if (recognizable && !hasCompletedSeconds(b.completed)) {
        precisionCount++
        issues.push({
          file: display,
          message: `块「${b.title}」完成时间「${b.completed.trim()}」只有分钟精度（修复补秒：可查引入提交时用真实秒，否则补 :00）`,
          fixable: true,
        })
      }
      // 完成时间漂移：completed 日期与归档文件日期不一致（仅可识别时间参与比对，避免垃圾串误报漂移）
      const norm = normalizeCompleted(b.completed)
      const blockDate = recognizable ? norm.replace(/-/g, "").slice(0, 8) : ""
      if (blockDate && fileDate && blockDate !== fileDate) {
        issues.push({
          file: display,
          message: `块「${b.title}」完成时间 ${norm} 与归档文件日期 ${fileDate} 不一致（修复会迁移到 ${blockDate}.md）`,
          fixable: true,
        })
      }
      // 未来时间检测：完成时间晚于系统时间说明写入时时间源有误；定宽格式校验通过才可比对，留跨时区容差（详见 src/date.ts）避免 UTC 运行环境误报，无法自动修复需人工核实
      if (recognizable && isBeyondTzFuture(norm)) {
        issues.push({
          file: display,
          message: `块「${b.title}」完成时间 ${norm} 晚于当前系统时间 ${MAX_UTC_OFFSET_HOURS} 小时以上，疑似时间源错误（按实际完成时间改正）`,
          fixable: false,
        })
      } else if (recognizable && norm.endsWith(" 00:00:00")) {
        // 零点整检测：恰为 00:00 通常是只填日期被自动补零的特征（真实午夜收工属少量误报），无法自动修复需人工核实
        issues.push({
          file: display,
          message: `块「${b.title}」完成时间 ${norm} 恰为零点整，疑似只填了日期被补零（核实后改成实际完成时间）`,
          fixable: false,
        })
      }
    }
  }
  return issues
}

// 把漂移任务块迁移到与完成日期一致的目标归档文件（不存在则新建，已存在则合并降序）
function migrateArchiveBlock(taskDir: string, block: ArchiveBlockInfo, targetDate: string): void {
  const monthDir = join(taskDir, "archive", targetDate.slice(0, 6))
  const targetFile = join(monthDir, `${targetDate}.md`)
  mkdirSync(monthDir, { recursive: true })
  let header = `# ${targetDate} 归档\n\n> 本文件由 toolkit 生成，勿手改（更新请运行 \`toolkit task archive\`）。`
  const target: ArchiveBlockInfo[] = []
  if (existsSync(targetFile)) {
    const parsed = parseArchiveBlocks(readFileSync(targetFile, "utf8"))
    if (parsed.header) header = parsed.header
    target.push(...parsed.blocks)
  }
  // 目标文件已存在同身份块时告警（写盘按身份键去重，本次迁移块会覆盖同身份块，供人工确认）；同名不同计划可共存
  if (target.some((b) => blockIdentity(b) === blockIdentity(block))) {
    console.warn(`⚠️ 目标 ${targetDate}.md 已存在同身份块「${block.title}」，迁移将以本次块覆盖同身份块`)
  }
  target.push(block)
  const eol = existsSync(targetFile) && readFileSync(targetFile, "utf8").includes("\r\n") ? "\r\n" : "\n"
  writeFileAtomic(targetFile, renderArchiveFile(header, target, eol))
  console.log(`  块「${block.title}」迁移 → ${targetDate}.md`)
}

// 去除任务档 UTF-8 BOM：只对首字节为 BOM 的文件写回，不触碰换行与其余内容；无 BOM 不写盘（避免 mtime 漂移）
function stripBomFiles(files: string[]): number {
  let count = 0
  for (const file of files) {
    let raw: string
    try {
      raw = readFileSync(file, "utf8")
    } catch {
      continue
    }
    if (!raw.startsWith("\uFEFF")) continue
    writeFileAtomic(file, raw.slice(1))
    count++
  }
  return count
}

// active 任务档的元数据引用块归一：只处理 H1 之后的第一段 `>` 组，删除空引用行、归一旧来源链前缀与裸计划标识
function normalizeActiveMetadataFile(file: string): boolean {
  const raw = readFileSync(file, "utf8")
  const lines = raw.split("\n")
  let seenTitle = false
  let start = -1
  for (let i = 0; i < lines.length; i++) {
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
  if (start < 0) return false
  let end = start
  while (end < lines.length && /^\s*>/.test(lines[end] ?? "")) end++
  const group = lines.slice(start, end).join("\n")
  const normalized = normalizeMetadataBlockquote(group, basename(file, ".md"))
  if (normalized === group) return false
  writeFileAtomic(file, [...lines.slice(0, start), ...normalized.split("\n"), ...lines.slice(end)].join("\n"))
  return true
}

// 修复可自动修复的问题（补元数据 + 漂移迁移 + 降序重排 + 去 BOM + 元数据引用块归一），返回修复数
export function fixArchive(taskDir = DEFAULT_TASK_DIR): NormalizeResult {
  const archiveDir = join(taskDir, "archive")
  const files = listTaskFiles(archiveDir)
  const issues: NormalizeIssue[] = []
  let fixed = 0

  // 获取排他锁，防止与归档、并发归一化修复互相覆盖（与 archive.ts 共用 .archive.lock，陈旧锁自动清理）
  let lockFd: number | null = null
  lockFd = acquireArchiveLock(taskDir)
  if (lockFd === null) {
    console.warn("⚠️ 检测到归档锁，可能有并发写操作正在进行，本次已跳过修复")
    return { issues, fixed, bomFixed: 0 }
  }

  try {
    // 文件卫生：active 与 archive 下带 BOM 的任务档一并剥离，补上 check 只报不修的缺口
    const bomFixed = stripBomFiles([...files, ...listTaskFiles(join(taskDir, "active"))])

    // active 档元数据引用块归一：删除空引用行、归一旧来源链前缀
    let activeMetaFixed = 0
    for (const file of listTaskFiles(join(taskDir, "active"))) {
      if (normalizeActiveMetadataFile(file)) activeMetaFixed++
    }
    if (activeMetaFixed > 0) console.log(`  active 元数据引用块归一 ${activeMetaFixed} 个文件`)

    // 旧字段名迁移：与归档归一化同批执行，先探测后改写，未命中的文件不写盘
    const fields = migrateLegacyTaskFields(taskDir)

    // 真实秒来源一次性构建（块标题 → 引入提交时间）；取不到 git 时为空表，统一补 :00
    const introduced = collectBlockIntroducedAt(taskDir)

    for (const file0 of files) {
      try {
        fixed += fixArchiveFile(taskDir, archiveDir, file0, issues, introduced)
      } catch (e) {
        // 单文件异常（文件损坏、权限、写盘失败等）不中断整轮，记入问题清单供人工处理
        issues.push({ file: basename(file0), message: `归一化失败，已跳过该文件（处理后重跑 toolkit task normalize --fix）：${(e as Error).message}`, fixable: false })
      }
    }

    return { issues, fixed: fixed + activeMetaFixed, bomFixed, fieldsMigrated: fields.lines, fieldsFiles: fields.files.length }
  } finally {
    // 释放排他锁
    if (lockFd !== null) {
      try {
        releaseArchiveLock(taskDir, lockFd)
      } catch {
        // 锁文件已被清理，忽略
      }
    }
  }
}

// 归一化单个归档文件（错月移动 + 补元数据 + 范围归一 + 漂移迁移 + 降序重排），返回该文件修复数
function fixArchiveFile(
  taskDir: string,
  archiveDir: string,
  file0: string,
  issues: NormalizeIssue[],
  introduced: Map<string, string>,
): number {
  let fixed = 0
  let file = file0
  const name = basename(file)
  const fileDate = name.replace(/\.md$/, "")
  // K4：文件所在月份目录与文件名日期前缀不一致时，移到正确月份目录（目标已有同名则跳过并告警）
  const dirMonth = basename(dirname(file))
  const correctMonth = /^\d{8}$/.test(fileDate) ? fileDate.slice(0, 6) : ""
  if (correctMonth && dirMonth !== correctMonth) {
    const targetFile = join(archiveDir, correctMonth, name)
    if (existsSync(targetFile)) {
      console.warn(`⚠️ ${name}：目标月份目录 ${correctMonth} 已存在同名文件，未自动移动（需人工处理）`)
    } else {
      mkdirSync(join(archiveDir, correctMonth), { recursive: true })
      renameSync(file, targetFile)
      file = targetFile
      // O2：源错月目录迁空后向上清理，避免遗留空月份目录
      removeEmptyDirs(dirname(file0), archiveDir)
    }
  }
  // 冲突标记并集解析：pull 产生的归档冲突（双方各新增任务块）先按并集去重 + 降序确定性解决，
  // 再走既有「补元数据 / 范围归一 / 漂移迁移 / 重排」链路；无冲突标记时原文透传
  const original = readFileSync(file, "utf8")
  const stripped = stripTemplateComments(original)
  const { resolved: content, hadConflict } = resolveConflictMarkers(stripped)
  const { header, blocks } = parseArchiveBlocks(content)

  const actions: string[] = []
  let changed = file !== file0
  if (stripped !== original) {
    actions.push("清除模板说明注释")
    fixed++
    changed = true
  }
  if (file !== file0) {
    actions.push(`移动至 ${basename(dirname(file))} 月份目录`)
    fixed++
  }
  if (hadConflict) {
    actions.push("解决冲突标记")
    changed = true
    fixed++
  }
  // 完成时间补秒：冲突标记已在上一步解析，此时补秒不会打乱并集顺序；
  // 引入提交可查且日期+分钟吻合时用真实秒，否则补 :00
  let precisionFixed = 0
  for (const b of blocks) {
    if (!isRecognizableCompleted(b.completed) || hasCompletedSeconds(b.completed)) continue
    b.completed = resolveCompletedSeconds(b.completed, introduced.get(b.title))
    b.metaLine = completeMetaLine(b.title, b.completed, b.metaLine)
    precisionFixed++
  }
  if (precisionFixed > 0) {
    actions.push(`完成时间补秒 ${precisionFixed} 块`)
    fixed += precisionFixed
    changed = true
  }

  // 补元数据行（缺行或不完整时，保留原行已有字段，仅补缺失项，避免改错状态）；
  // 完成时间不可识别时跳过，避免为自由文本生成伪造的「完成时间」元数据
  for (const b of blocks) {
    if (isRecognizableCompleted(b.completed) && (!b.metaLine || !metaComplete(b.metaLine))) {
      b.metaLine = completeMetaLine(b.title, b.completed, b.metaLine)
      actions.push(`补元数据「${b.title}」`)
      changed = true
      fixed++
    }
  }

  // 范围分隔符归一：顿号/逗号列表 → 半角加号（格式归一不改语义）；括号疑似注释无法自动删留，仅提示人工
  for (const b of blocks) {
    if (!b.metaLine) continue
    const seg = parseMetaSegments(b.metaLine)
    if (!seg.scope) continue
    const norm = normalizeScopeSeparator(seg.scope)
    if (norm) {
      b.metaLine = replaceScopeValue(b.metaLine, norm)
      actions.push(`范围分隔归一「${b.title}」`)
      changed = true
      fixed++
    }
    if (/[()（）]/.test(seg.scope)) {
      issues.push({ file: name, message: `块「${b.title}」范围「${seg.scope}」含括号疑似注释（确认后删去括号内容或移入正文）`, fixable: false })
    }
  }

  // 完成时间漂移迁移：把块迁到与 completed 日期一致的归档文件（原文件日期不再匹配的块全部迁出）；
  // 完成时间不可识别的块不迁移、不落路径，仅告警并保留原文件，避免生成非法归档路径
  const keep: ArchiveBlockInfo[] = []
  let migrated = 0
  for (const b of blocks) {
    if (b.completed && !isRecognizableCompleted(b.completed)) {
      issues.push({ file: name, message: `块「${b.title}」完成时间「${b.completed}」无法识别，未迁移（改为 YYYY-MM-DD HH:mm:ss 后重跑 --fix）`, fixable: false })
      keep.push(b)
      continue
    }
    const bd = b.completed ? normalizeCompleted(b.completed).replace(/-/g, "").slice(0, 8) : ""
    if (bd && bd !== fileDate) {
      migrateArchiveBlock(taskDir, b, bd)
      migrated++
      changed = true
    } else {
      keep.push(b)
    }
  }
  if (migrated > 0) {
    actions.push(`迁移 ${migrated} 个漂移块`)
    fixed += migrated
  }

  // 降序重排（仅对 completed 可识别的块；不可识别的块保持末尾相对顺序）；顺序确需调整时计一次修复
  const dated = keep.filter((b) => isRecognizableCompleted(b.completed))
  const undated = keep.filter((b) => !isRecognizableCompleted(b.completed))
  const sorted = [...dated].sort((a, b) => normalizeCompleted(b.completed).localeCompare(normalizeCompleted(a.completed)))
  const needSort = JSON.stringify(sorted.map((b) => b.title)) !== JSON.stringify(dated.map((b) => b.title))
  if (needSort) {
    keep.splice(0, keep.length, ...sorted, ...undated)
    actions.push("降序重排")
    fixed++
    changed = true
  }

  // 冗余分隔符（`---` 空行对）检测：存在则随本次重写一并清理，计一次修复
  const hasDupSep = /^---\s*\r?\n\r?\n---/m.test(content)
  if (hasDupSep) {
    actions.push("清理冗余分隔符")
    fixed++
  }

  // 格式规范化：无其他修复且无重复块时，渲染结果与原文不一致（多余空行或分隔符）则按规范重写；
  // 重复块（同身份）只报不删，不能借格式重写顺手去重，故存在重复块时跳过；同名不同计划不算重复
  const seenIdentities = new Set<string>()
  let hasDuplicateBlock = false
  for (const b of keep) {
    const id = blockIdentity(b)
    if (seenIdentities.has(id)) {
      hasDuplicateBlock = true
      break
    }
    seenIdentities.add(id)
  }
  const eol = content.includes("\r\n") ? "\r\n" : "\n"
  if (!changed && !hasDuplicateBlock && renderArchiveFile(header, keep, eol) !== content) {
    actions.push("格式规范化")
    fixed++
    changed = true
  }

  if (blocks.length > 0 && keep.length === 0) {
    // 块全部迁走后删除空归档文件并向上清理空月份目录（当月还有其他日期文件时自动停在非空目录）
    if (existsSync(file)) unlinkSync(file)
    removeEmptyDirs(dirname(file), archiveDir)
    actions.push("删除空归档文件")
    changed = true
  } else if (changed || hasDupSep) {
    // 写盘统一走 renderArchiveFile：库内按块标题去重并降序排列，与归档、导入保持同一块集合不变量
    writeFileAtomic(file, renderArchiveFile(header, keep, eol))
  }
  if (actions.length > 0) console.log(`  ${name}: ${actions.join("、")}`)
  return fixed
}
