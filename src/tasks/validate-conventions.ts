// 规范载体校验：形态、表格、历史列与本地配置忽略体检，自 validate.ts 拆分
import { existsSync } from "node:fs"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { readTextFile } from "../read-text"
import { resolveLocalConfigPath } from "../config"
import { CARRIER_VERSION, CONVENTIONS_DIR, HISTORY_ANCHOR_HEADER, HISTORY_FILE, ID_HEADER, INDEX_ANCHOR_HEADER, INDEX_FILE, LEGACY_FILE, canonicalId, findTable, isIdCell, isPaddedIdCell, readCarrier, type CarrierState } from "../conventions/format"
import { detectShapeDefects } from "../conventions/shape"
import { findEntryShells, ignoredShellAlert, isCurrentEntryVersion, mismatchedShellAlert, staleShellAlert } from "../conventions/entry"
import { SEMANTIC_MAX_CHARS, collectIndexFindings, findSemanticOverLimit, resolveCarrierRoot } from "../conventions/status"
import { filledTableLines, listMarkdownFiles } from "../conventions/compact"
import { canonicalPath, gitIgnoredSet, inspectLocalConfigIgnore, lastIgnoreRule, normalizePathForCompare, probeRepo, trackedSet } from "../git-ignore"
import { findChildRepos, resolveProject } from "../scope/project-root"
import { IGNORE_GROUPS, ignoreGroupProbes } from "./init"
import { displayRel, resolveTasksPath } from "./paths"
import type { CheckIssue } from "./validate"


// 本地配置文件忽略体检：存在但未被忽略时软告警（warn 级，不改 error 阈值）
// 定位与判定同源：路径取自 resolveLocalConfigPath(cwd)，与 config status 共用同一来源，避免两处各查一套导致漂移
// 展示用相对 cwd 的路径（文件可能命中上层目录，故不能只取 basename），与 config status 的绝对路径形成互补
// 非 git 仓库 / 位于仓库工作树之外均属「忽略判定不适用」，不发告警（无从处置的告警等于噪声）；已跟踪态单列（疑似历史 git add -f）
function localConfigIssues(cwd: string): CheckIssue[] {
  const file = resolveLocalConfigPath(cwd)
  if (!file) return []
  const rel = displayRel(cwd, file)
  const ignore = inspectLocalConfigIgnore(file, cwd)
  if (ignore.state === "not-a-repo" || ignore.state === "outside-repo") return []
  if (ignore.state === "unavailable") {
    return [{ level: "warn", file: rel, message: `本地配置文件忽略判定不可用（${ignore.detail ?? "未知原因"}），请核实 git 环境` }]
  }
  if (ignore.state === "tracked") {
    return [
      {
        level: "warn",
        file: rel,
        message: `本地配置文件已被忽略规则覆盖但仍被 git 跟踪（疑似历史 git add -f）：执行 git rm --cached ${rel} 后才会真正不入库`,
      },
    ]
  }
  if (ignore.state === "ignored") return []
  return [{ level: "warn", file: rel, message: "本地配置文件未被 gitignore 覆盖，可能随 git 提交泄露个人配置：重跑 toolkit task init 可自动补写忽略行" }]
}

// 运行时产物忽略体检：回收站、迁移备份、技能操作锁、配置文件备份与状态旧副本已被本工具写入磁盘却未被 gitignore 覆盖时软告警
// 体检范围按「谁负责」显式排除两组：本地配置本体归本地配置体检（含已跟踪 / 判定不可用等细分状态）；
// `.archive.lock` 位于任务目录内且为瞬时锁，位置随 `--dir` 变化，按 cwd 探存在性会长期失效，故不纳入
// 只查已存在的产物：从未用过回收站 / 备份的项目不该被告警；一旦出现未跟踪产物，才提示重跑 init 补写
// 判定以 git 为准（含 .git/info/exclude 与上层 .gitignore）；已跟踪文件 check-ignore 不返回，须先用 trackedSet 剔除
const NOT_PROBED_HERE = new Set([".toolkitrc.local.json", ".archive.lock"])
function runtimeIgnoreIssues(cwd: string): CheckIssue[] {
  // 产物与忽略行都以项目根为基准：子目录执行时才能看到落在根上的运行时文件（与 init 落点同源）
  const root = resolveProject(cwd).root
  // 非仓库 / 仓库外与本地配置体检同口径不发告警；git 不可用时的诊断也由它承担，避免同一故障报两条
  if (probeRepo(root).kind !== "repo") return []
  const ignoreFile = join(root, ".gitignore")
  const rules = existsSync(ignoreFile) ? readTextFile(ignoreFile).split(/\r?\n/) : []
  const groups = IGNORE_GROUPS.filter((group) => !group.targets.every((target) => NOT_PROBED_HERE.has(target)))
    .map((group) => ({ group, existing: group.targets.filter((target) => runtimeArtifactExists(root, group.line, target)) }))
    .filter((item) => item.existing.length > 0)
    // 用户显式否定（最后命中的规则以 ! 开头）视为明确选择、不告警：git 在父目录被忽略时不认否定，
    // 若按 git 结果判定会反复提示一条用户已经表过态的规则，故此处按规则语义让位
    .filter((item) => !ignoreGroupProbes(item.group).every((probe) => (lastIgnoreRule(rules, probe) ?? "").trimStart().startsWith("!")))
  if (groups.length === 0) return []
  // 探针：目录组用目录路径判自身与目录内是否已入库，文件组用样本文件本体
  const items = groups.flatMap((item) =>
    item.existing.map((target) => {
      const probe = ignoreGroupProbes(item.group)[item.group.targets.indexOf(target)] ?? target
      return { line: item.group.line, dirGroup: item.group.line.endsWith("/"), probe, gitProbe: probe.replace(/\/+$/, "") }
    }),
  )
  const tracked = trackedSet(root, [...new Set(items.map((item) => item.gitProbe))])
  const trackedHit = (item: (typeof items)[number]) =>
    item.dirGroup
      ? [...tracked].some((file) => file === item.gitProbe || file.startsWith(`${item.gitProbe}/`))
      : tracked.has(item.gitProbe)
  const ignored = gitIgnoredSet(root, [...new Set(items.filter((item) => !trackedHit(item)).map((item) => item.gitProbe))])
  const covered = (item: (typeof items)[number]) => trackedHit(item) || ignored.has(item.gitProbe)
  const parts: string[] = []
  const missing = groups.filter((item) =>
    items.some((candidate) => candidate.line === item.group.line && !covered(candidate)),
  ).map((item) => item.group.line)
  if (missing.length > 0) parts.push(`未被 gitignore 覆盖：${missing.join(" / ")}（重跑 toolkit task init 可自动补写）`)
  const trackedLines = [...new Set(items.filter(trackedHit).map((item) => item.line))]
  if (trackedLines.length > 0) parts.push(`已入库但仍留在 git 索引：${trackedLines.join("、")}（执行 git rm --cached 后才会真正不入库）`)
  if (parts.length === 0) return []
  // 锚点优先指向实际被跟踪的文件：修复动作是 git rm --cached 该文件，指到 .gitignore 会让提示落错位置
  const firstTracked = items.find(trackedHit)
  const anchorFile = firstTracked === undefined
    ? undefined
    : firstTracked.dirGroup
      ? [...tracked].find((file) => file === firstTracked.gitProbe || file.startsWith(`${firstTracked.gitProbe}/`))
      : firstTracked.gitProbe
  return [{ level: "warn", file: anchorFile ?? ".gitignore", message: `运行时产物忽略不完整——${parts.join("；")}` }]
}

// 运行时产物是否已存在：目录组看其目录，文件组看文件本体（targets 取目录内文件的组，按目录存在即算）
function runtimeArtifactExists(cwd: string, line: string, target: string): boolean {
  return existsSync(join(cwd, line.endsWith("/") ? dirname(target) : target))
}

// 项目产物卫生：分裂产物（当前目录另有任务区 / 运行态目录，而项目根在别处）与嵌套仓库（项目根内一级子目录各自是仓库）
// 只报不改：合并产物、子模块化或加入忽略都需人工判断；工作区现场由命令层统一提示，这里不重复
function projectHygieneIssues(cwd: string): CheckIssue[] {
  const info = resolveProject(cwd)
  if (info.source === "workspace") return []
  const issues: CheckIssue[] = []
  // 当前目录同样取磁盘真实形态再与项目根比对：短名 / 软链书写形态与 git 返回的根形态不一致时会被误判为「分裂产物」
  const origin = canonicalPath(resolve(cwd))
  if (normalizePathForCompare(origin) !== normalizePathForCompare(canonicalPath(info.root))) {
    // 旧默认位置与当前配置的任务区都算分裂产物：改名后也能发现调用目录里遗留的另一套任务区
    const candidates = [".tasks", ".toolkit"]
    const configured = resolveTasksPath(undefined, origin)
    const relConfigured = relative(origin, configured).split(sep).join("/")
    if (relConfigured && !relConfigured.startsWith("..") && !isAbsolute(relConfigured) && !candidates.includes(relConfigured)) {
      candidates.push(relConfigured)
    }
    const stray = candidates.filter((name) => existsSync(join(origin, name)))
    if (stray.length > 0) {
      const list = stray.map((name) => `${name}/`).join(" / ")
      issues.push({
        level: "warn",
        file: list,
        message: `疑似分裂的项目产物：当前目录另有 ${list}，而项目根是 ${info.root}；建议合并到项目根，或加 --project 指定基准`,
      })
    }
  }
  // 声明了子模块的项目不报嵌套；「项目内含项目」默认合法，只有父仓库真的纳管子仓库文件时才提醒
  if (info.source === "git" && !existsSync(join(info.root, ".gitmodules"))) {
    const nested = findChildRepos(info.root)
    const names = nested.map((repo) => basename(repo.dir))
    const tracked = trackedSet(info.root, names)
    const risky = nested.filter((repo) =>
      [...tracked].some((file) => file === basename(repo.dir) || file.startsWith(`${basename(repo.dir)}/`)),
    )
    if (risky.length > 0) {
      const list = risky.map((repo) => basename(repo.dir)).join("、")
      issues.push({
        level: "warn",
        file: ".",
        message: `嵌套仓库：${list} 已被当前仓库跟踪，同一批文件会被两个仓库纳管；请改为子模块或加入忽略`,
      })
    }
  }
  return issues
}

// 规范载体形态检查（软告警，不读内容）：只读首行标记与文件存在性，形态判据走 format.ts 的单一实现
// 三态：v1（有 index.md、无 history.md、无标记）为合法存量不告警；形态异常（标记 / history.md / 首列 ID 三者不一致）告警
// 入口层：壳标记与当前 toolkit 不一致、壳被 gitignore 覆盖各合并为一条（多落点内联路径，不按壳重复）；无壳时不探测（避免无壳项目的进程开销）
// 载体细则见 skills/fxri-plan-task/references/conventions-spec.md
export function validateConventions(tasksDir: string, cwd: string): CheckIssue[] {
  const issues: CheckIssue[] = []
  const state = readCarrier(tasksDir)
  if (state.hasLegacy) {
    issues.push({
      level: "warn",
      file: LEGACY_FILE,
      message: state.hasDir
        ? "旧单文件规范载体已被 conventions/ 目录形态取代，建议清理（两者并存时以目录形态为准）"
        : "旧单文件规范载体，建议迁移为 conventions/ 目录形态（index.md 作唯一入口 + common.md / 端分册按需创建）",
    })
  }
  if (state.hasDir && !state.hasIndex) {
    issues.push({ level: "warn", file: `conventions/${INDEX_FILE}`, message: "规范载体缺 index.md（唯一入口与唯一权威），请补齐" })
  }
  if (state.form === "abnormal") {
    issues.push({
      level: "warn",
      file: `conventions/${INDEX_FILE}`,
      message:
        state.markerVersion === CARRIER_VERSION
          ? `规范载体标为 v${CARRIER_VERSION} 但缺 ${HISTORY_FILE} 或索引表首列非 ${ID_HEADER}，请补齐或执行 toolkit convention upgrade`
          : `规范载体存在 ${HISTORY_FILE} 但索引表首列仍非 ${ID_HEADER}（形态异常），请人工确认`,
    })
  }
  issues.push(...validateTableShape(tasksDir, state))
  issues.push(...validateIndexSemantics(tasksDir))
  issues.push(...validateIndexIntegrity(tasksDir))
  // 入口壳按任务目录所属仓库查找，跨仓 --dir 体检与仓内执行结论一致；本地配置仍按调用方 cwd 判定
  const carrierRoot = resolveCarrierRoot(tasksDir, cwd)
  const shells = findEntryShells(carrierRoot)
  // 一次批量判定全部落点的 gitignore 状态，避免逐壳各起一个 git 子进程
  const ignored = gitIgnoredSet(carrierRoot, shells.map((s) => s.file))
  const alerts = [
    mismatchedShellAlert(shells.filter((s) => !isCurrentEntryVersion(s))),
    staleShellAlert(shells.filter((s) => isCurrentEntryVersion(s) && s.textStale)),
    ignoredShellAlert(shells.filter((s) => ignored.has(s.file))),
  ]
  for (const alert of alerts) {
    if (alert) issues.push({ level: "warn", file: alert.file, message: alert.message })
  }
  issues.push(...localConfigIssues(cwd))
  issues.push(...runtimeIgnoreIssues(cwd))
  issues.push(...projectHygieneIssues(cwd))
  return issues
}

// 索引「当前语义」超长软告警：与 convention status 共用 findSemanticOverLimit，让日常任务体检也能看见
// 只提示不阻断：改写措辞（何时适用 + 一句话要求）无法机械化，仍需人工按规范核对
export function validateIndexSemantics(tasksDir: string): CheckIssue[] {
  return findSemanticOverLimit(readCarrier(tasksDir)).map((item) => ({
    level: "warn" as const,
    file: `conventions/${INDEX_FILE}`,
    message: `条目 ${item.id} 的「${INDEX_ANCHOR_HEADER}」${item.length} 字符（上限 ${SEMANTIC_MAX_CHARS}）：改写为「何时适用 + 一句话要求」，细节移入归属分册（改写措辞须人工核对）；属语义变更时在 ${HISTORY_FILE} 追加一行`,
  }))
}

// 索引完整性软告警：ID 形态 / 重复、归属悬空、分册孤立、退休台账、单一事实源断链
// 与 convention status 共用 collectIndexFindings 的 integrity 部分；建议性提示（common 提及端名）仍只在 status 输出
export function validateIndexIntegrity(tasksDir: string): CheckIssue[] {
  const state = readCarrier(tasksDir)
  if (!state.hasIndex) return []
  return collectIndexFindings(state).integrity.map((item) => ({
    level: "warn" as const,
    file: `conventions/${INDEX_FILE}`,
    message: item.message,
  }))
}

// 表形态软告警：形态判定只看标记 + history 存在 + 索引表首列，列集合与列数漂移捕获不到，故在此补齐
// 判据与 conventions status 共用 detectShapeDefects，两处口径一致
function validateTableShape(tasksDir: string, state: CarrierState): CheckIssue[] {
  return detectShapeDefects(state).map((defect) => ({
    level: "warn" as const,
    file: displayRel(tasksDir, defect.file),
    ...(defect.line === undefined ? {} : { line: defect.line }),
    message: defect.message,
  }))
}

// 表格形态软告警：检出被格式化器填充（列对齐空白）的表格行，指向 conventions format 归一
// 只报不改：归一由 conventions format 统一负责（--fix 只管归档块，不代改空白层）
const TABLE_FORM_PREVIEW = 6
export function validateTableForm(tasksDir: string): CheckIssue[] {
  const issues: CheckIssue[] = []
  for (const file of listMarkdownFiles(tasksDir)) {
    const lines = filledTableLines(readTextFile(file))
    if (lines.length === 0) continue
    const shown = lines.slice(0, TABLE_FORM_PREVIEW).join("、")
    issues.push({
      level: "warn",
      file: displayRel(tasksDir, file),
      line: lines[0],
      message: `表格存在列对齐填充（偏离紧凑形态）${lines.length} 行（第 ${shown}${lines.length > TABLE_FORM_PREVIEW ? " …" : ""} 行）：执行 toolkit convention format 归一`,
    })
  }
  return issues
}

// 演进记录首列 ID 形态软告警：v3 载体的历史行首列应为行内代码包裹的裸 ID `C-<n>`
// 只报不改：历史行只追加不改旧的元规则下，补齐须人工确认（升级侧另有同类「来源 / ID 补录报告」）
// v1 / v2 属合法存量，其 history.md 首列可由规则名承载、交由 upgrade 处理，故不在此告警
export function validateHistoryIdColumn(tasksDir: string): CheckIssue[] {
  if (readCarrier(tasksDir).form !== "v3") return []
  const file = join(tasksDir, CONVENTIONS_DIR, HISTORY_FILE)
  if (!existsSync(file)) return []
  const table = findTable(readTextFile(file).split(/\r?\n/), HISTORY_ANCHOR_HEADER)
  if (!table) return []
  const cells = table.rows.map((row) => row[0] ?? "")
  const issues: CheckIssue[] = []
  // 补零与「首列写了规则名」分开报：前者给出改法，避免混在同一条含糊告警里
  const padded = table.rowLines.filter((_, i) => isPaddedIdCell(cells[i] ?? ""))
  if (padded.length > 0) {
    const sample = cells.find((cell) => isPaddedIdCell(cell)) ?? ""
    issues.push({
      level: "warn",
      file: displayRel(tasksDir, file),
      line: (padded[0] ?? 0) + 1,
      message: `演进记录有 ${padded.length} 行首列为补零 ID（如 ${sample}，应写作 ${canonicalId(sample)}）：请人工核对（历史行只追加，不自动改写）`,
    })
  }
  const nonId = table.rowLines.filter((_, i) => !isIdCell(cells[i] ?? "") && !isPaddedIdCell(cells[i] ?? ""))
  if (nonId.length > 0) {
    issues.push({
      level: "warn",
      file: displayRel(tasksDir, file),
      line: (nonId[0] ?? 0) + 1,
      message: `演进记录有 ${nonId.length} 行首列不是稳定 ID（应记行内代码包裹的 C-<n>）：请人工核对补录（历史行只追加，不自动改写）`,
    })
  }
  return issues
}

