// init 命令实现：生成任务区骨架、规范载体与技能入口壳，补齐 .gitignore 片段
// 重复执行幂等：业务文件已存在一律保持不覆盖；仅入口壳按标记版本分流（落后或无标记就地更新为当前版本）
import { existsSync, mkdirSync, statSync } from "node:fs"
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path"
import { writeFileAtomic } from "../write-atomic"
import { readTextFile } from "../read-text"
import {
  CARRIER_MARKER,
  CONVENTIONS_DIR,
  ENDPOINT_ANCHOR_HEADER,
  ENTRY_VERSION,
  HISTORY_FILE,
  HISTORY_SKELETON,
  INDEX_FILE,
  INDEX_TABLE_LINES,
  INDEX_TITLE,
  LEGACY_FILE,
  compareEntryVersion,
  entryVersionText,
  readCarrier,
  readEntryVersion,
} from "../conventions/format"
import {
  AGENTS_POINTER_START,
  ENTRY_SHELL_NAME,
  SKILL_ENTRY,
  buildAgentsPointer,
  buildEntryShell,
  isToolkitSourceRepo,
  resolveProjectSkillDirs,
} from "../conventions/entry"
import { checkIgnore, gitIgnoredSet, isIgnoredByRules, lastIgnoreRule, probeRepo } from "../git-ignore"
import { resolveLocalConfigPath, resolveProjectConfigPath, rewriteLegacySections } from "../config"
import { todayCompact } from "../date"
import { hasGlobalSkillsInstalled, PKG_NAME } from "../skills"
import { normalizeRemote, readGitRemote } from "../scope/paths"

// .gitignore 片段稳定标识：认领本工具写入的注释行，重跑 init 时据此改写旧文案、不留双注释
const GITIGNORE_MARKER = "# @fxri/toolkit"
// 片段标题：概括该片段守护的忽略项（运行时文件与个人本地配置均不入库）
const GITIGNORE_COMMENT = `${GITIGNORE_MARKER} 忽略片段（运行时文件与个人本地配置，不入库）`
// 片段出口指引：另起一行注释（不以 marker 开头，避免被误认领为第二条认领行），告知不想改团队 .gitignore 者的退路
const GITIGNORE_EXIT_HINT = "# 不想改团队 .gitignore 者，可把这些忽略行写进 .git/info/exclude（本地排除、不进版本控制）"
// 忽略组：写入片段的最小单元；line 为写入形式，targets 为该行守护的实际文件
// 导出供任务区体检复用同一份清单（src/tasks/validate-conventions.ts），避免两处各维护一套忽略项
// 写入形式的通用程度受限于「命中集合 ⊆ 本工具产物」：*.lock 会牵连 Cargo.lock 等业务锁文件、*.local.json 会牵连用户的本地覆盖文件，
// 故这两条保持全名；两份配置备份合并为 .toolkitrc.*.bak（命中集合只有配置备份，不含团队配置本体）。
// .bak 通配只用在 .toolkit/ 目录内：该目录除 state.json 外均为本工具运行态，全局 *.bak 会牵连业务侧有意入库的备份与夹具。
// 回收站、迁移备份、技能操作锁与状态备份只忽略 .toolkit/ 运行时产物，不整目录忽略——其下的 state.json 是技能归属账，必须入库。
export const IGNORE_GROUPS: ReadonlyArray<{ line: string; targets: string[] }> = [
  { line: ".archive.lock", targets: [".archive.lock"] },
  { line: ".toolkit/trash/", targets: [".toolkit/trash/manifest.json"] },
  { line: ".toolkit/backup/", targets: [".toolkit/backup/manifest.json"] },
  { line: ".toolkit/cache/", targets: [".toolkit/cache/tsconfig.tsbuildinfo"] },
  { line: ".toolkit/skills.lock", targets: [".toolkit/skills.lock"] },
  { line: ".toolkit/*.bak", targets: [".toolkit/state.json.bak"] },
  { line: ".toolkitrc.local.json", targets: [".toolkitrc.local.json"] },
  { line: ".toolkitrc.*.bak", targets: [".toolkitrc.json.bak", ".toolkitrc.local.json.bak"] },
]

// 任务区项目登记文件：记录哪些项目把 task.dir 指向本任务区，供同目录冲突诊断
export const PROJECT_REGISTRY_FILE = ".toolkit-projects.json"
const PROJECT_REGISTRY_VERSION = "1.0"

// 登记条目：id 为稳定标识（origin 远端归一值优先），path 为任务目录到项目根的相对路径；均不含本机绝对路径
export interface ProjectRegistryEntry {
  id: string
  name: string
  path: string
}

// 登记读取结果：invalid 表示文件存在但无法解析，由体检给出提示
export interface ProjectRegistryRead {
  entries: ProjectRegistryEntry[]
  invalid: boolean
}

// 单条登记形态校验
function isRegistryEntry(item: unknown): item is ProjectRegistryEntry {
  if (typeof item !== "object" || item === null) return false
  const entry = item as ProjectRegistryEntry
  return typeof entry.id === "string" && typeof entry.name === "string" && typeof entry.path === "string"
}

// 读取登记：文件缺失按空登记处理；文件损坏返回 invalid，由调用方决定提示
export function readProjectRegistry(tasksDir: string): ProjectRegistryRead {
  const file = join(tasksDir, PROJECT_REGISTRY_FILE)
  if (!existsSync(file)) return { entries: [], invalid: false }
  try {
    const data = JSON.parse(readTextFile(file)) as { projects?: unknown }
    if (!Array.isArray(data.projects)) return { entries: [], invalid: true }
    return { entries: data.projects.filter(isRegistryEntry), invalid: false }
  } catch {
    return { entries: [], invalid: true }
  }
}

// 有效条目：登记了相对路径且项目根仍存在；项目迁走或删除后视为失效，可自动清理
function isLiveRegistryEntry(tasksDir: string, entry: ProjectRegistryEntry): boolean {
  return existsSync(join(tasksDir, entry.path))
}

// 体检问题：登记文件损坏，或同一任务目录被多个仍有效的项目登记
export function projectRegistryIssues(tasksDir: string): Array<{ file: string; message: string }> {
  const { entries, invalid } = readProjectRegistry(tasksDir)
  const issues: Array<{ file: string; message: string }> = []
  if (invalid) {
    issues.push({
      file: PROJECT_REGISTRY_FILE,
      message: "任务区项目登记文件无法解析：重跑 task init 会重建；也可删除该文件后重跑 task init",
    })
  }
  const live = entries.filter((entry) => isLiveRegistryEntry(tasksDir, entry))
  if (live.length > 1) {
    const names = live.map((entry) => `${entry.name}（${entry.path}）`).join("、")
    issues.push({
      file: PROJECT_REGISTRY_FILE,
      message: `任务目录被 ${live.length} 个项目共用登记（${names}）：多项目写同一 active/archive/conventions 会互相串数据，建议各指向共享根下的独立子目录`,
    })
  }
  return issues
}

// 项目登记条目：远端归一值优先，兜底任务目录到项目根的相对路径；两者都不含本机前缀
function projectRegistryEntry(tasksDir: string, projectRoot: string): ProjectRegistryEntry {
  const name = basename(resolve(projectRoot))
  const path = relative(resolve(tasksDir), resolve(projectRoot)).split(sep).join("/") || "."
  const remote = readGitRemote(projectRoot)
  return { id: remote ? normalizeRemote(remote) || path : path, name, path }
}

// 登记当前项目到任务区：同 id 更新、不同 id 追加；写入前清理失效条目，dry-run 只报告动作
function registerProject(tasksDir: string, display: string, projectRoot: string, dryRun: boolean): InitProduct {
  const target = `${posix(display)}/${PROJECT_REGISTRY_FILE}`
  const { entries, invalid } = readProjectRegistry(tasksDir)
  const entry = projectRegistryEntry(tasksDir, projectRoot)
  const live = entries.filter((item) => isLiveRegistryEntry(tasksDir, item))
  const previous = live.find((item) => item.id === entry.id)
  // 内容一致且没有失效条目时保持不动，避免每日重跑产生无意义 diff
  const unchanged = previous !== undefined && previous.name === entry.name && previous.path === entry.path && live.length === entries.length
  if (!dryRun && !unchanged) {
    const projects = previous ? live.map((item) => (item.id === entry.id ? entry : item)) : [...live, entry]
    writeFileAtomic(join(tasksDir, PROJECT_REGISTRY_FILE), `${JSON.stringify({ schemaVersion: PROJECT_REGISTRY_VERSION, projects }, null, 2)}\n`)
  }
  if (previous === undefined) {
    return {
      target,
      action: entries.length === 0 ? "created" : "appended",
      detail: `已登记项目 ${entry.name}${invalid ? "（原登记文件无法解析，已重建）" : ""}`,
    }
  }
  return unchanged
    ? { target, action: "kept", detail: `项目 ${entry.name} 已登记，保持不变` }
    : { target, action: "updated", detail: `已更新项目 ${entry.name} 登记` }
}

// prepare 钩子脚本：只收敛项目面已存在的产物（不新增技能），幂等；挂在本地依赖 @fxri/toolkit 时才有意义
export const PREPARE_SCRIPT = "toolkit skill install --scope project --refresh"
// prepare 钩子的等价写法白名单：带 --refresh 的显式写法，与不带作用域的裸写法（在仓库内执行时自动判定为项目面）
const PREPARE_EQUIVALENTS = [PREPARE_SCRIPT, "toolkit skill install --refresh"]
// 旧版钩子写法：升级为 --refresh（只刷新已有产物），不再全量安装；旧命令名同样纳入改写
export const LEGACY_PREPARE_SCRIPTS = [
  "toolkit skills install --scope project --refresh",
  "toolkit skills install --refresh",
  "toolkit skills install --scope project",
  "toolkit skills install",
]

// 规范载体索引骨架：三节结构与 skills/fxri-plan-task/references/conventions-spec.md 一致
const CONVENTIONS_INDEX = `${CARRIER_MARKER}
${INDEX_TITLE}

> 唯一入口与唯一权威：端清单在此声明、每条规范在此留一行指针；分册（\`common.md\` / \`<端名>.md\`）按需创建。
> 端名与任务 frontmatter 的 \`scope\` 取值共用同一套词表、逐字一致；保留字 \`index\` / \`common\` 不得作端名。
> 演进记录见 \`history.md\`；超长条目升级见分册。

## 一、端清单

| ${ENDPOINT_ANCHOR_HEADER} | 说明 |
| --- | --- |

## 二、索引

${INDEX_TABLE_LINES}

## 三、用法说明

（在此写明本项目采用溯源索引式还是条文式、读写判定要点、规则层源头变更时的同步纪律）
`

// init 实际动作：新建 / 更新 / 保持 / 追加 / 跳过（跳过必带原因）
export type InitAction = "created" | "updated" | "kept" | "appended" | "skipped"

// 单条初始化产物：target 为展示用路径或区块名，detail 说明做了什么或为何没做，hint 提示后续可选操作
export interface InitProduct {
  target: string
  action: InitAction
  detail?: string
  hint?: string
}

// init 报告：任务目录 + 逐项产物动作 + 全局技能安装态（供「下一步」按需提示 skills install）
export interface InitReport {
  tasksDir: string
  products: InitProduct[]
  skillsInstalled: boolean
  // 发布型包误打包提醒：判据与 prepare 钩子是否写入无关，故独立于 products（风险不是一种产物动作）
  publishRiskHint?: string
}

// 展示用路径归一为 / 分隔，保证报告与测试跨平台一致
function posix(p: string): string {
  return p.replace(/\\/g, "/")
}

// init 选项：hooks 控制是否写入 package.json 的 prepare 刷新钩子（对应 CLI --no-hooks）；dryRun 只输出动作清单
// agentsPointer 控制是否往已存在的 AGENTS.md 追加规范入口指针块（对应 CLI --agents-pointer），默认关闭：AGENTS.md 属团队治理文件，不由工具默认改写
export interface InitOptions {
  hooks?: boolean
  dryRun?: boolean
  agentsPointer?: boolean
}

// 初始化用的 --dir 归一为可写入项目配置的值：相对项目根保存，跨盘时保留绝对路径，统一 / 分隔
export function tasksDirConfigValue(projectRoot: string, raw: string): string {
  const abs = resolve(projectRoot, raw)
  const rel = relative(projectRoot, abs)
  return (rel === "" ? "." : isAbsolute(rel) ? abs : rel).split(sep).join("/")
}

// 工作区批量初始化不接受 --dir：显式目录会按各仓项目根解析到同一位置，破坏共享根隔离
export function assertWorkspaceInitDir(dir?: string): void {
  if (dir !== undefined) {
    throw new Error("工作区批量初始化不接受 --dir：请在各仓配置 task.dir（共享根下用独立子目录）")
  }
}

// 初始化项目任务区：任务区骨架 → 规范载体 → .gitignore 片段 → .prettierignore 托管 → 技能入口层 → prepare 刷新钩子
// dir 为任务目录（默认 .tasks，支持绝对路径或 ../ 相对路径指向项目外），cwd 为仓库根（.gitignore 与 AGENTS.md 所在目录）
export function initWorkspace(dir = ".tasks", cwd = process.cwd(), options: InitOptions = {}): InitReport {
  const dryRun = Boolean(options.dryRun)
  const month = todayCompact().slice(0, 6)
  // resolve：dir 为绝对路径（项目外独立仓库）时直接使用，相对路径时基于 cwd 解析
  const root = resolve(cwd, dir)
  const rootExisted = existsSync(root)
  // 任务区根或其祖先被普通文件占用时先给出归因，避免 mkdirSync 抛裸 ENOENT
  assertCreatable(cwd, root, "任务区")
  if (!dryRun) {
    mkdirSync(join(root, "active", month), { recursive: true })
    mkdirSync(join(root, "archive"), { recursive: true })
  }
  const products: InitProduct[] = [
    {
      target: `${posix(dir)}/active/${month}/、${posix(dir)}/archive/`,
      action: rootExisted ? "kept" : "created",
      detail: rootExisted ? "任务区已存在，保持不变" : "已创建",
    },
    ...scaffoldConventions(cwd, root, dir, dryRun),
    registerProject(root, dir, cwd, dryRun),
    ...appendGitignore(cwd, dryRun),
    ...appendPrettierignore(cwd, root, dryRun),
    ...scaffoldEntryLayer(cwd, dryRun, options.agentsPointer === true),
    ...migrateConfigSections(cwd, dryRun),
    ...(options.hooks === false
      ? [{ target: "package.json", action: "skipped" as const, detail: "--no-hooks：跳过 prepare 刷新钩子写入" }]
      : scaffoldPrepareHook(cwd, dryRun)),
  ]
  const report: InitReport = { tasksDir: dir, products, skillsInstalled: hasGlobalSkillsInstalled() }
  const publishRiskHint = detectPublishRisk(cwd, root)
  if (publishRiskHint) report.publishRiskHint = publishRiskHint
  return report
}

// 生成规范载体骨架（index.md + history.md）；已存在索引、或存在待迁移的旧单文件 conventions.md 时不动
// 旧文件在时不建空骨架：否则空骨架会抢占目录形态的优先地位，旧内容形同被吞
function scaffoldConventions(cwd: string, root: string, display: string, dryRun: boolean): InitProduct[] {
  const dir = join(root, CONVENTIONS_DIR)
  const index = join(dir, INDEX_FILE)
  const target = `${posix(display)}/${CONVENTIONS_DIR}/${INDEX_FILE}`
  if (existsSync(index)) {
    const product: InitProduct = { target, action: "kept", detail: "已存在，保持不变" }
    if (readCarrier(root).form === "v1") product.hint = "当前为 v1 形态，可执行 toolkit convention upgrade 升为 v3"
    return [product]
  }
  if (existsSync(join(root, LEGACY_FILE))) {
    return [
      {
        target,
        action: "skipped",
        detail: `存在待迁移的旧单文件 ${posix(display)}/${LEGACY_FILE}，不建空骨架`,
      },
    ]
  }
  // 规范载体目录被同名文件占用时同样先归因，不让 mkdirSync 抛裸 ENOENT
  assertCreatable(cwd, dir, "规范载体")
  if (!dryRun) {
    mkdirSync(dir, { recursive: true })
    writeFileAtomic(index, CONVENTIONS_INDEX)
    writeFileAtomic(join(dir, HISTORY_FILE), HISTORY_SKELETON)
  }
  return [
    { target, action: "created", detail: "已创建（端清单 / 索引 / 用法说明三节）" },
    { target: `${posix(display)}/${CONVENTIONS_DIR}/${HISTORY_FILE}`, action: "created", detail: "已创建（规范演进记录）" },
  ]
}

// 本工具认领的片段行：认领注释行 + 出口指引行，重跑时就地校正、不留陈迹
function isOwnedLine(line: string): boolean {
  return line.startsWith(GITIGNORE_MARKER) || line === GITIGNORE_EXIT_HINT
}

// 段内首尾空行归一：段与段之间统一用一个空行相接，重复执行不再漂移
function trimBlankLines(list: string[]): string[] {
  let start = 0
  let stop = list.length
  while (start < stop && list[start] === "") start += 1
  while (stop > start && list[stop - 1] === "") stop -= 1
  return list.slice(start, stop)
}

// 判片段内某行是否属于某个忽略组：能覆盖该组全部目标才算，避免只覆盖一半的旧写法被沿用
function lineCoversGroup(line: string, group: (typeof IGNORE_GROUPS)[number]): boolean {
  return group.targets.every((target) => isIgnoredByRules([line], target))
}

// 向 .gitignore 追加忽略片段：逐组判定覆盖情况、只补缺失组，重复执行不改动，用户手写的通用写法原样保留
export function appendGitignore(cwd: string, dryRun = false): InitProduct[] {
  const file = join(cwd, ".gitignore")
  const cover = `覆盖 ${IGNORE_GROUPS.map((group) => group.line).join(" / ")}`
  const head = [GITIGNORE_COMMENT, GITIGNORE_EXIT_HINT]
  if (!existsSync(file)) {
    // 无 .gitignore：直接创建并写入完整片段
    if (!dryRun) writeFileAtomic(file, `${head.join("\n")}\n${IGNORE_GROUPS.map((group) => group.line).join("\n")}\n`)
    return [{ target: ".gitignore", action: "created", detail: `已创建并写入 ${GITIGNORE_MARKER} 忽略片段（${cover}）` }]
  }
  const raw = readTextFile(file)
  // 保留原换行风格；统一为 LF 后逐行判定，任一通用写法命中即视为该目标已覆盖
  const eol = raw.includes("\r\n") ? "\r\n" : "\n"
  const lines = raw.replace(/\r\n/g, "\n").split("\n")
  const markerAt = lines.findIndex((line) => line.startsWith(GITIGNORE_MARKER))
  const inRepo = probeRepo(cwd).kind === "repo"
  // 片段范围：认领行之后连续属于该片段的行（认领行，或命中本工具任一目标的部分覆盖写法），遇空行 / 未知行即止
  // 部分覆盖也要算在内：旧片段把备份拆成两行时，两行都须随片段重写，否则会被当成片段外写法而漏收敛
  const touchesGroup = (line: string) =>
    IGNORE_GROUPS.some((group) => group.targets.some((target) => isIgnoredByRules([line], target)))
  let end = markerAt
  if (markerAt >= 0) {
    while (end + 1 < lines.length) {
      const next = lines[end + 1]!
      if (!isOwnedLine(next) && !touchesGroup(next)) break
      end += 1
    }
  }
  // 片段之外的行：片段内的旧行本轮会被重写，不能算作覆盖来源，否则「片段里两行各覆盖一半」会被误判为已覆盖而丢失规则
  const outside = lines.filter((line, index) => !(index >= markerAt && index <= end) && !isOwnedLine(line))
  // 覆盖判定：先按 gitignore 语义匹配片段之外的写法；无认领片段时再问 git（含 .git/info/exclude 与上层 .gitignore）
  const isCovered = (target: string) =>
    isIgnoredByRules(outside, target) || (markerAt < 0 && inRepo && checkIgnore(join(cwd, target)).state === "ignored")
  const coveredGroup = (group: (typeof IGNORE_GROUPS)[number]) => group.targets.every(isCovered)
  // 用户显式否定（片段之外最后命中的规则以 ! 开头）视为「不要忽略」：既不补写也不在片段内保留
  const isNegated = (target: string) => {
    const hit = lastIgnoreRule(outside, target)
    return hit !== null && hit.trimStart().startsWith("!")
  }
  const negatedGroup = (group: (typeof IGNORE_GROUPS)[number]) => group.targets.every(isNegated)
  // 片段内已有的写法保留原文（如 /.toolkitrc.local.json），但须覆盖整组，覆盖不全则改写成组的标准形式
  const keptBy = new Map<string, string>()
  for (const line of markerAt < 0 ? [] : lines.slice(markerAt + 1, end + 1)) {
    const group = IGNORE_GROUPS.find((item) => !keptBy.has(item.line) && lineCoversGroup(line, item))
    if (group) keptBy.set(group.line, line)
  }
  // 组内任一目标既未被片段之外的写法覆盖、也没有片段内的整组写法承接，才需要写入
  const needWrite = IGNORE_GROUPS.filter((group) => !negatedGroup(group) && !coveredGroup(group) && !keptBy.has(group.line))
  // 片段内残留着已被用户否定的行时同样要重建，把它清掉
  const needDrop = IGNORE_GROUPS.filter((group) => negatedGroup(group) && keptBy.has(group.line))
  if (needWrite.length === 0 && needDrop.length === 0) {
    // 各组均已有覆盖来源：无本工具认领片段则整文件保持不动（尊重用户手写）；片段头陈旧或缺出口指引时就地校正
    if (markerAt === -1 || (lines[markerAt] === GITIGNORE_COMMENT && lines[markerAt + 1] === GITIGNORE_EXIT_HINT)) {
      return [{ target: ".gitignore", action: "kept", detail: `已含 ${GITIGNORE_MARKER} 忽略片段（${cover}）` }]
    }
    const tail = lines.slice(markerAt + 1).filter((line) => !isOwnedLine(line))
    if (!dryRun) writeFileAtomic(file, [...lines.slice(0, markerAt), ...head, ...tail].join(eol))
    return [{ target: ".gitignore", action: "updated", detail: `已就地把 ${GITIGNORE_MARKER} 片段头更新为当前文案（${cover}）` }]
  }
  // 摘除整段片段后按原位置重建：前段留在片段之前、后段留在片段之后，避免把片段后的用户规则
  // （尤其 ! 否定）翻到片段之前被我方忽略行重新覆盖
  const outsideAt = (line: string, index: number) => !(index >= markerAt && index <= end) && !isOwnedLine(line)
  const before = trimBlankLines(lines.filter((line, index) => (markerAt < 0 || index < markerAt) && outsideAt(line, index)))
  const after = trimBlankLines(lines.filter((line, index) => markerAt >= 0 && index > end && outsideAt(line, index)))
  const block = [
    ...head,
    ...IGNORE_GROUPS.flatMap((group) => {
      if (negatedGroup(group)) return []
      const kept = keptBy.get(group.line)
      if (kept !== undefined) return [kept]
      return coveredGroup(group) ? [] : [group.line]
    }),
  ]
  const sections = [...(before.length > 0 ? [before.join(eol)] : []), block.join(eol), ...(after.length > 0 ? [after.join(eol)] : [])]
  const next = `${sections.join(`${eol}${eol}`)}${eol}`
  if (!dryRun) writeFileAtomic(file, next)
  if (markerAt >= 0) {
    return [{ target: ".gitignore", action: "updated", detail: `已就地重建 ${GITIGNORE_MARKER} 忽略片段（${cover}）` }]
  }
  return [{ target: ".gitignore", action: "appended", detail: `已追加 ${GITIGNORE_MARKER} 忽略片段（${cover}）` }]
}

// 依赖字段任一声明指定包即算「装在本项目」（prepare 钩子与 prettier 迹象检测共用同一判据）
function hasDependency(pkg: Record<string, unknown>, name: string): boolean {
  return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].some((field) => {
    const deps = pkg[field]
    return typeof deps === "object" && deps !== null && name in (deps as Record<string, unknown>)
  })
}

// prettier 配置文件名清单（存在任一项即视作该项目已启用 prettier）
const PRETTIER_CONFIG_FILES = [
  ".prettierrc",
  ".prettierrc.json",
  ".prettierrc.yml",
  ".prettierrc.yaml",
  ".prettierrc.json5",
  ".prettierrc.js",
  ".prettierrc.cjs",
  ".prettierrc.mjs",
  ".prettierrc.toml",
  "prettier.config.js",
  "prettier.config.cjs",
  "prettier.config.mjs",
]

// prettier 迹象检测：已存在 .prettierignore、有配置文件、package.json 声明 prettier 依赖或含 prettier 键，任一命中即算
// 无迹象时不写 .prettierignore：任务区本就不会被格式化，添文件反成噪音
function hasPrettierSign(cwd: string): boolean {
  if (existsSync(join(cwd, ".prettierignore"))) return true
  if (PRETTIER_CONFIG_FILES.some((name) => existsSync(join(cwd, name)))) return true
  const file = join(cwd, "package.json")
  if (!existsSync(file)) return false
  try {
    const pkg = JSON.parse(readTextFile(file)) as Record<string, unknown>
    return "prettier" in pkg || hasDependency(pkg, "prettier")
  } catch {
    return false
  }
}

// 向 .prettierignore 追加任务区排除行：任务区里的表格一旦进入格式化范围就会被填充出列对齐空白（预览不显示、阅读受扰）
// 触发条件（缺一不写）：任务区落在仓库内且非仓库根、非本包源仓库、宿主疑似使用 prettier
// prettier 的 --ignore-path 默认同时读 .gitignore 与 .prettierignore，故新建此文件不影响既有忽略语义
export function appendPrettierignore(cwd: string, root: string, dryRun = false): InitProduct[] {
  const target = ".prettierignore"
  if (isToolkitSourceRepo(cwd)) {
    return [{ target, action: "skipped", detail: `本仓库即 ${PKG_NAME} 源仓库，不写入 ${target} 托管` }]
  }
  const rel = relative(cwd, root)
  if (rel === "" || rel === "." || isAbsolute(rel) || rel.startsWith("..")) {
    return [{ target, action: "skipped", detail: "任务区不在仓库内（或即仓库根），无需排除出格式化范围" }]
  }
  if (!hasPrettierSign(cwd)) {
    return [
      {
        target,
        action: "skipped",
        detail: "未见 prettier 使用迹象，跳过任务区排除行写入",
        hint: "项目启用 prettier 后重跑 toolkit task init 会自动补上该排除行",
      },
    ]
  }
  const dir = posix(rel)
  const row = `${dir}/`
  // 等价写法归一（去 / 前缀与尾斜杠）后比对，尊重用户手写的等价排除行
  const norm = (line: string): string => line.trim().replace(/^\//, "").replace(/\/$/, "")
  const head = `${GITIGNORE_MARKER} 任务区不参与格式化（表格保持紧凑形态，避免列对齐填充）`
  const file = join(cwd, target)
  if (!existsSync(file)) {
    if (!dryRun) writeFileAtomic(file, `${head}\n${row}\n`)
    return [{ target, action: "created", detail: `已创建并写入任务区排除行（${row}）` }]
  }
  const raw = readTextFile(file)
  const eol = raw.includes("\r\n") ? "\r\n" : "\n"
  const lines = raw.replace(/\r\n/g, "\n").split("\n")
  if (lines.some((line) => norm(line) === dir)) {
    return [{ target, action: "kept", detail: `已含任务区排除行（${row}）` }]
  }
  // 摘除本工具认领的旧行后重建，避免旧文案残留
  const body = lines.filter((line) => !line.startsWith(GITIGNORE_MARKER))
  while (body.length > 0 && body[body.length - 1] === "") body.pop()
  const block = [head, row]
  const next = body.length > 0 ? `${body.join(eol)}${eol}${eol}${block.join(eol)}${eol}` : `${block.join(eol)}${eol}`
  if (!dryRun) writeFileAtomic(file, next)
  return [{ target, action: "appended", detail: `已追加任务区排除行（${row}）` }]
}

// 配置文件旧段名重写：项目层与本地层各定位一份，命中即把旧段名就地改为单数新段名（写前备份）
// 全局层不在 init 的处置范围（跨项目、非本项目产物），由 config 命令或用户自行迁移
function migrateConfigSections(cwd: string, dryRun: boolean): InitProduct[] {
  const files = [...new Set([resolveProjectConfigPath(cwd), resolveLocalConfigPath(cwd)].filter((file): file is string => file !== null))]
  if (files.length === 0) return []
  return files.map((file) => {
    const target = posix(relative(cwd, file))
    const result = rewriteLegacySections(file, { dryRun })
    if (result.invalid) return { target, action: "skipped" as const, detail: "配置文件 JSON 解析失败，未改写" }
    return result.renamed.length > 0
      ? { target, action: "updated" as const, detail: `已重写旧段名 ${result.renamed.join("、")}（原文件备份为 .bak）` }
      : { target, action: "kept" as const, detail: "配置段名已是当前写法，保持不变" }
  })
}

// 创建前校验路径可落地：目录链上有同名文件时报出占位路径与处置方式
// mkdirSync 遇到该情形只抛 ENOENT，报错无从归因，故统一在创建前显式识别
function assertCreatable(base: string, target: string, label: string): void {
  const blocker = findBlockingFile(base, target)
  if (blocker) throw new Error(`${label}无法创建：${blocker} 是文件而非目录；请先删除该文件或改为目录后重跑 toolkit task init`)
}

// 判定目录链上是否有同名文件占位：返回首个被普通文件占用的仓库相对路径，无占用返回 null
function findBlockingFile(cwd: string, target: string): string | null {
  const parts = relative(cwd, target).split(/[\\/]/).filter(Boolean)
  let current = cwd
  for (const part of parts) {
    current = join(current, part)
    if (!existsSync(current)) return null
    if (!statSync(current).isDirectory()) return relative(cwd, current).replace(/\\/g, "/")
  }
  return null
}

// 技能入口层：生成项目级入口壳 + 按开关在已存在的 AGENTS.md 中幂等追加指针块
// 源仓库靠 fxri-* 技能自举，不生成自己的入口壳（内部判定，不暴露 CLI 参数）
function scaffoldEntryLayer(cwd: string, dryRun: boolean, agentsPointer: boolean): InitProduct[] {
  if (isToolkitSourceRepo(cwd)) {
    return [
      {
        target: "技能入口层",
        action: "skipped",
        detail: "@fxri/toolkit 源仓库靠 fxri-* 技能自举，不生成入口壳与 AGENTS.md 指针块",
      },
    ]
  }
  const skillDirs = resolveProjectSkillDirs(cwd)
  const products: InitProduct[] = []
  // 一次批量判定全部落点的 gitignore 状态，避免逐壳各起一个 git 子进程
  const ignored = gitIgnoredSet(cwd, skillDirs.map((skillDir) => `${skillDir}/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`))
  const gitHint = "该路径被 .gitignore 覆盖，团队无法共享；需要共享时自行补否定规则（如 !.agents/skills/），toolkit 不代改 .gitignore"
  for (const skillDir of skillDirs) {
    const dir = join(cwd, skillDir, ENTRY_SHELL_NAME)
    const file = join(dir, SKILL_ENTRY)
    const rel = `${skillDir}/${ENTRY_SHELL_NAME}/${SKILL_ENTRY}`
    // 路径上有同名文件时直接给出归因与处置方式，不让 mkdirSync 抛裸 ENOENT
    assertCreatable(cwd, dir, "技能入口壳")
    const ignoredHere = ignored.has(rel)
    if (existsSync(file)) {
      const content = readTextFile(file)
      const version = readEntryVersion(content)
      const cmp = version === null ? -1 : compareEntryVersion(version, ENTRY_VERSION)
      // 标记更新说明壳由更新版 toolkit 生成，本版不降级覆盖；同版本但正文与模板不一致（文案改过未抬版本）则就地重写
      if (cmp > 0 || (cmp === 0 && content === buildEntryShell())) {
        const product: InitProduct = {
          target: rel,
          action: "kept",
          detail:
            cmp > 0
              ? `已存在，标记 ${entryVersionText(version!)} 较当前 ${entryVersionText(ENTRY_VERSION)} 更新，保持不变（不降级覆盖）`
              : "已存在，标记与正文均与当前模板一致，保持不变",
        }
        if (ignoredHere) product.hint = gitHint
        products.push(product)
        continue
      }
      // 标记缺失、落后或正文漂移：就地重写为当前版本壳，兑现「重跑 toolkit task init 即可补齐」
      if (!dryRun) {
        mkdirSync(dir, { recursive: true })
        writeFileAtomic(file, buildEntryShell())
      }
      const product: InitProduct = {
        target: rel,
        action: "updated",
        detail:
          version === null
            ? `无标记，已就地更新为 ${entryVersionText(ENTRY_VERSION)}`
            : cmp < 0
              ? `标记 ${entryVersionText(version)} 落后，已就地更新为 ${entryVersionText(ENTRY_VERSION)}`
              : "标记版本一致但正文与模板不一致，已就地重写",
      }
      if (ignoredHere) product.hint = gitHint
      products.push(product)
      continue
    }
    if (!dryRun) {
      mkdirSync(dir, { recursive: true })
      writeFileAtomic(file, buildEntryShell())
    }
    const product: InitProduct = { target: rel, action: "created", detail: "已创建（只作入口，不承载条文）" }
    if (ignoredHere) product.hint = gitHint
    products.push(product)
  }
  // 指针块只指入口壳形态、不写死落点；多候选目录并存时每份壳内容逐字等价
  products.push(...upsertAgentsPointer(cwd, dryRun, agentsPointer))
  return products
}

// AGENTS.md 指针块：仅当文件已存在且显式开启时幂等追加；默认不写、不存在不新建（不替用户决定团队治理文件）
function upsertAgentsPointer(cwd: string, dryRun: boolean, enabled: boolean): InitProduct[] {
  const file = join(cwd, "AGENTS.md")
  if (!existsSync(file)) {
    return [
      {
        target: "AGENTS.md",
        action: "skipped",
        detail: "文件不存在；不新建，需要时手工添加或先建文件再重跑 toolkit task init",
        hint: "无该指针块不影响规范可用：本项目规范仍可经全局技能 fxri-plan-task 触达（其工作流第一步即读 conventions/index.md）",
      },
    ]
  }
  const raw = readTextFile(file)
  if (raw.includes(AGENTS_POINTER_START)) {
    return [{ target: "AGENTS.md", action: "kept", detail: "已含规范入口指针块，保持不动" }]
  }
  // 默认不改写团队治理文件：只提示可用显式开关追加，规范触达仍有两层兜底（全局技能 + 项目入口壳）
  if (!enabled) {
    return [
      {
        target: "AGENTS.md",
        action: "skipped",
        detail: "默认不写入指针块；需要时加 --agents-pointer 显式追加",
        hint: "指针块只是第三层触达：全局技能 fxri-plan-task 与项目入口壳已可覆盖",
      },
    ]
  }
  // 保留原换行风格；块前补空行与正文分隔，块尾补换行避免与后续内容粘连
  const eol = raw.includes("\r\n") ? "\r\n" : "\n"
  const base = raw.endsWith("\n") || raw === "" ? raw : raw + eol
  const sep = /(\r?\n){2}$/.test(base) ? "" : eol
  if (!dryRun) writeFileAtomic(file, `${base}${sep}${buildAgentsPointer().replace(/\n/g, eol)}${eol}`)
  return [{ target: "AGENTS.md", action: "appended", detail: "已追加规范入口指针块（幂等，重复执行不重复追加）" }]
}

// 发布型包误打包判据：未标 private 且无 files 白名单时，npm pack 会把非忽略产物一并打包
// 该风险与 prepare 钩子是否写入无关——项目面真源副本设计上随 git 入库，无钩子同样会被打包
function isPublishRisk(pkg: Record<string, unknown>): boolean {
  return pkg.private !== true && !Array.isArray(pkg.files)
}

// 发布型包的打包面产物清单：技能真源副本恒定落仓库根、项目态归属账恒定，入口薄壳按 init 实际写入的候选目录逐项列出
// 薄壳落到哪些候选目录取决于现场（已存在者各一份，全缺失时回落 .agents/skills），故清单须动态拼接、不能写死
function collectPackArtifacts(cwd: string): string[] {
  const dirs = new Set([".agents/skills", ...resolveProjectSkillDirs(cwd)].map((dir) => `${dir}/`))
  dirs.add(".toolkit/")
  return [...dirs]
}

// 检测发布型包误打包风险：无风险返回 null；产物清单按是否进打包面拼接——任务区落在仓库外时不进打包面
function detectPublishRisk(cwd: string, tasksRoot: string): string | null {
  const file = join(cwd, "package.json")
  if (!existsSync(file)) return null
  let pkg: Record<string, unknown>
  try {
    pkg = JSON.parse(readTextFile(file)) as Record<string, unknown>
  } catch {
    return null
  }
  if (!isPublishRisk(pkg)) return null
  const artifacts = collectPackArtifacts(cwd)
  const rel = relative(cwd, tasksRoot)
  if (rel && rel !== "." && !rel.startsWith("..") && !isAbsolute(rel)) artifacts.push(`${posix(rel)}/`)
  return `⚠️ 本项目未标 private 且无 files 白名单——npm pack 会把下列非忽略产物打进包：${artifacts.join("、")}；发布型包请把它们加入 files 白名单或 .npmignore（已用 .npmignore 排除可忽略）`
}

// 在对象首个条目位插入一段文本：空对象不带尾随逗号（否则 JSON 非法），缩进沿用对象内既有条目的写法
function insertFirstEntry(raw: string, open: number, entry: string): string | null {
  const close = raw.indexOf("}", open)
  if (close === -1) return null
  const empty = raw.slice(open + 1, close).trim() === ""
  const matched = raw.slice(open + 1).match(/^[ \t\r\n]*?\r?\n([ \t]*)"/)
  const indent = matched ? matched[1] : "  "
  const eol = raw.includes("\r\n") ? "\r\n" : "\n"
  return `${raw.slice(0, open + 1)}${eol}${indent}${entry}${empty ? "" : ","}${raw.slice(open + 1)}`
}

// 最小文本插入 prepare：只补 scripts.prepare 一处，不改动其余字段的排版（用户既有格式与缩进原样保留）
// 无 scripts 字段时补建该字段；定位不到插入点时返回 null，由调用方按「跳过 + 提示」处理（不静默）
function insertPrepareScript(raw: string): string | null {
  const eol = raw.includes("\r\n") ? "\r\n" : "\n"
  const entry = `"prepare": ${JSON.stringify(PREPARE_SCRIPT)}`
  const scriptsAt = raw.search(/"scripts"\s*:\s*\{/)
  if (scriptsAt !== -1) return insertFirstEntry(raw, raw.indexOf("{", scriptsAt), entry)
  const rootOpen = raw.indexOf("{")
  if (rootOpen === -1) return null
  return insertFirstEntry(raw, rootOpen, `"scripts": {${eol}    ${entry}${eol}  }`)
}

// prepare 刷新钩子：项目本地依赖含 @fxri/toolkit 时才写入（依赖装在本项目，钩子才跑得起来）
// 已存在等价钩子保持不动；存在非等价 prepare 时告警不改写（降级不静默，不擅自破坏用户既有流水线）
function scaffoldPrepareHook(cwd: string, dryRun: boolean): InitProduct[] {
  const target = "package.json"
  const file = join(cwd, target)
  if (isToolkitSourceRepo(cwd)) {
    return [{ target, action: "skipped", detail: `本仓库即 ${PKG_NAME} 源仓库，不写入 prepare 钩子` }]
  }
  if (!existsSync(file)) {
    return [{ target, action: "skipped", detail: "package.json 不存在，跳过 prepare 钩子写入" }]
  }
  const raw = readTextFile(file)
  let pkg: Record<string, unknown>
  try {
    pkg = JSON.parse(raw) as Record<string, unknown>
  } catch (e) {
    return [{ target, action: "skipped", detail: `package.json 解析失败（${(e as Error).message}），跳过 prepare 钩子写入` }]
  }
  if (!hasDependency(pkg, PKG_NAME)) {
    return [
      {
        target,
        action: "skipped",
        detail: `本地依赖未声明 ${PKG_NAME}，不写入 prepare 钩子`,
        hint: `技能副本随 git 分发即可 clone 即用；依赖装在本项目后需要时手工加 "prepare": "${PREPARE_SCRIPT}" 以在安装依赖后自动刷新`,
      },
    ]
  }
  const scripts = pkg.scripts
  const existing = typeof scripts === "object" && scripts !== null ? (scripts as Record<string, unknown>).prepare : undefined
  if (typeof existing === "string") {
    const normalized = existing.replace(/\s+/g, " ").trim()
    if (PREPARE_EQUIVALENTS.includes(normalized)) {
      const product: InitProduct = { target, action: "kept", detail: `已有等价的 prepare 钩子（${existing}），保持不变` }
      return [product]
    }
    if (LEGACY_PREPARE_SCRIPTS.includes(normalized)) {
      // 旧版钩子会全量安装新增技能；原位替换为 --refresh，保留其余排版
      const next = raw.replace(JSON.stringify(existing), JSON.stringify(PREPARE_SCRIPT))
      try {
        const check = JSON.parse(next) as { scripts?: Record<string, unknown> }
        if (check.scripts?.prepare !== PREPARE_SCRIPT) throw new Error("替换结果校验未通过")
        if (!dryRun) writeFileAtomic(file, next)
        return [{ target, action: "updated", detail: `prepare 钩子升级为 ${PREPARE_SCRIPT}（只刷新已有产物，不新增技能）` }]
      } catch {
        return [
          {
            target,
            action: "skipped",
            detail: `已有旧版 prepare 钩子「${existing}」，自动升级失败，未改写`,
            hint: `可手工改为 "${PREPARE_SCRIPT}"`,
          },
        ]
      }
    }
    return [
      {
        target,
        action: "skipped",
        detail: `已有 prepare 钩子「${existing}」，非本包等价写法，不覆盖`,
        hint: `建议自行并入 ${PREPARE_SCRIPT}，以在安装依赖后自动刷新项目侧技能`,
      },
    ]
  }
  const next = insertPrepareScript(raw)
  if (next === null) {
    return [{ target, action: "skipped", detail: "未能定位 scripts 字段，跳过 prepare 钩子写入", hint: `可手工加 "prepare": "${PREPARE_SCRIPT}"` }]
  }
  // 文本插入后回校一次：结果非法或未落地 prepare 即不写盘，退回「跳过 + 提示」
  try {
    const check = JSON.parse(next) as { scripts?: Record<string, unknown> }
    if (check.scripts?.prepare !== PREPARE_SCRIPT) throw new Error("插入结果校验未通过")
  } catch {
    return [{ target, action: "skipped", detail: "自动插入 prepare 失败（原文件格式特殊），未改写", hint: `可手工加 "prepare": "${PREPARE_SCRIPT}"` }]
  }
  if (!dryRun) writeFileAtomic(file, next)
  const product: InitProduct = { target, action: "updated", detail: `已写入 prepare 钩子（${PREPARE_SCRIPT}），安装依赖后自动刷新项目侧技能` }
  return [product]
}
