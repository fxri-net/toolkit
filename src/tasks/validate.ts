// active 任务校验：frontmatter 合法性、完成时间格式、重名、方案正文子项未闭合
// 供 tasks check 使用，输出问题清单；error 为硬性错误，warn 为软告警（默认开启可关）
import { readFileSync } from "node:fs"
import { join, basename, dirname } from "node:path"
import { listLinkedMonthDirs, listTaskFiles } from "./scan"
import { parseFrontmatter, stripFrontmatter, titleOf } from "./parse"
import { parseBatch } from "./query"
import { DIRTY_OWNER_STATUSES, IN_FLIGHT_STATUSES } from "./types"
import { parseRegisteredPaths } from "./commit"
import { latestPlanHash, parsePlanHash, parsePlanPositionLine, parsePlanTable, readPlanTable } from "./plan"
import { checkPlanPrefiling, isExternalTasksDir } from "./plan-gate"
import { scanPrivacy } from "../privacy/scan"
import { checkArchive } from "./normalize"
import { readDeclaredEndpoints, validateTaskFile } from "./validate-file"
import { parseGateWaivers } from "./waivers"
import { startStateIssue } from "./start-state"
// 单文件校验是公开 API 的一部分，从本文件统一出口转发
export { validateTaskFile }
import { validateConventions, validateHistoryIdColumn, validateTableForm } from "./validate-conventions"
import { strayTaskFiles, validateDependencies } from "./validate-deps"


// 问题级别：error 硬性错误 / warn 软告警
export type IssueLevel = "error" | "warn"

// 单条校验问题；line 为文件内 1 基行号（文件级问题如重名、游离文件无对应行，故可选）
export interface CheckIssue {
  level: IssueLevel
  file: string
  line?: number
  message: string
  // 可豁免检查项标识：任务档登记同名豁免后，error 降为 warn
  check?: string
}

// 校验结果
export interface CheckResult {
  issues: CheckIssue[]
  errorCount: number
  warnCount: number
}


// 拥有未提交改动的任务登记同一路径：进行中 / 阻塞 / 已完成尚未提交，提交时无法按文件切分；
// 待办 / 搁置尚未动文件，共写同一文档属正常规划，不计入
function findInFlightOverlaps(tasksDir: string): Array<{ path: string; message: string }> {
  const owners = new Map<string, string[]>()
  for (const file of listTaskFiles(join(tasksDir, "active"))) {
    const content = readFileSync(file, "utf8")
    const status = (parseFrontmatter(content).status ?? "").trim()
    if (!(DIRTY_OWNER_STATUSES as readonly string[]).includes(status)) continue
    for (const path of parseRegisteredPaths(content)) {
      owners.set(path, [...(owners.get(path) ?? []), basename(file, ".md")])
    }
  }
  return [...owners.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([path, names]) => ({ path, message: `同一路径被多个在途任务登记，提交时无法按文件切分：${path}（${names.join("、")}）` }))
}

// 计划哈希：正文 `> 计划：<YYYYMMDD>-<hash>`；同日同负责人同批次的任务须共享同一哈希，搁置任务不参与
function findPlanHashIssues(files: string[]): CheckIssue[] {
  const groups = new Map<string, Array<{ file: string; hash: string | null }>>()
  const issues: CheckIssue[] = []
  for (const file of files) {
    const content = readFileSync(file, "utf8")
    const fm = parseFrontmatter(content)
    const created = (fm.created ?? "").trim()
    const owner = (fm.owner ?? "").trim()
    const status = (fm.status ?? "").trim()
    if (!created || !owner) continue
    const hash = parsePlanHash(content) || null
    if (!hash) {
      // 每个任务都应先出计划表；存量缺失只告警，新建任务由 task add 阻断
      issues.push({
        level: "warn",
        file: basename(file),
        message: "任务缺少「> 计划：<YYYYMMDD>-<hash>」：新任务请先运行 toolkit task plan 并用 --plan-hash 登记",
      })
    }
    // 搁置任务不参与同日共享计划校验：它保留自己的计划，不并入当前批次
    if (status === "搁置") continue
    const batch = parseBatch(stripFrontmatter(content)) || "未分批"
    const key = `${created}\u0000${owner}\u0000${batch}`
    groups.set(key, [...(groups.get(key) ?? []), { file: basename(file), hash }])
  }
  for (const members of groups.values()) {
    const hashes = [...new Set(members.map((member) => member.hash).filter((hash): hash is string => Boolean(hash)))]
    if (hashes.length <= 1) continue
    issues.push({
      level: "error",
      file: members[0]?.file ?? "",
      check: "plan-hash-consistency",
      message: `同日同负责人同批次的任务计划哈希不一致：${hashes.join(" / ")}（仅搁置任务不参与；不同批次可各自出表）`,
    })
  }
  return issues
}

// 计划表结构与落档一致性：列结构、最新哈希、当前行唯一、计划位置与整表预建档
function findPlanStructureIssues(files: string[], tasksDir: string, cwd: string): CheckIssue[] {
  const issues: CheckIssue[] = []
  if (isExternalTasksDir(tasksDir, cwd)) return issues
  const latest = latestPlanHash(cwd)
  const prefiled = new Set<string>()
  for (const file of files) {
    const content = readFileSync(file, "utf8")
    const hash = parsePlanHash(content)
    if (!hash) continue
    // 计划结构只约束执行态：搁置 / 待办任务尚未开工，旧计划缓存不阻断任务区体检
    const status = (parseFrontmatter(content).status ?? "").trim()
    if (!(IN_FLIGHT_STATUSES as readonly string[]).includes(status)) continue
    const name = basename(file)
    if (latest && latest !== hash) {
      issues.push({
        level: "error",
        file: name,
        check: "plan-latest",
        message: `计划表已被新表取代：任务登记 ${hash}，最新 ${latest}；先重算计划表并回写任务档`,
      })
    }
    const table = readPlanTable(cwd, hash)
    if (!table) {
      issues.push({
        level: "warn",
        file: name,
        check: "plan-lease",
        message: `计划表缓存缺失或已过期：${hash}；运行 toolkit task plan --show ${hash} 重印并续租`,
      })
      continue
    }
    const parsed = parsePlanTable(table)
    if (parsed.error) {
      issues.push({ level: "error", file: name, check: "plan-schema", message: parsed.error })
      continue
    }
    const title = titleOf(content)
    if (title) {
      const matched = parsed.rows.filter((row) => row.task === title)
      if (matched.length !== 1) {
        issues.push({
          level: "error",
          file: name,
          check: "plan-consistency",
          message: `计划表中未唯一定位到任务「${title}」；先重出计划表并核对标题`,
        })
      } else {
        const row = matched[0]!
        const position = parsePlanPositionLine(content)
        if (!position) {
          issues.push({ level: "error", file: name, check: "plan-consistency", message: "任务档缺少「> 计划位置：第 N 个（共 M 个）」；按最新计划表补齐" })
        } else if (position.current !== row.order || position.total !== parsed.rows.length) {
          issues.push({
            level: "error",
            file: name,
            check: "plan-consistency",
            message: `计划位置与最新表不一致：任务档第 ${position.current} 个共 ${position.total} 个，表为第 ${row.order} 个共 ${parsed.rows.length} 个`,
          })
        }
      }
    }
    if (!prefiled.has(hash)) {
      prefiled.add(hash)
      const result = checkPlanPrefiling(parsed.rows, hash, tasksDir)
      if (!result.ok) {
        issues.push({ level: "error", file: name, check: "plan-prefiling", message: result.detail ?? "整表预建档未完成" })
      }
    }
  }
  return issues
}

// 校验 active 目录全部任务（含跨文件重名检测）
export function validateTasks(tasksDir = ".tasks", cwd = process.cwd()): CheckResult {
  const activeDir = join(tasksDir, "active")
  const files = listTaskFiles(activeDir)
  const issues: CheckIssue[] = []
  const endpoints = readDeclaredEndpoints(tasksDir)
  for (const f of files) {
    issues.push(...validateTaskFile(f, endpoints))
    // 开工状态：登记文件已有改动却仍是待办 / 搁置，说明改动先于开工登记
    const content = readFileSync(f, "utf8")
    const startIssue = startStateIssue({
      cwd,
      tasksDir,
      key: basename(f, ".md"),
      status: parseFrontmatter(content).status ?? "",
      paths: parseRegisteredPaths(content),
    })
    if (startIssue) issues.push({ level: "error", file: basename(f), message: startIssue })
    // 按规范 active 任务应放在 {YYYYMM}/ 月份子目录，直放 active 根目录给出软告警
    if (dirname(f) === activeDir) {
      const stem = basename(f, ".md")
      const month = /^\d{8}-/.test(stem) ? stem.slice(0, 6) : "{YYYYMM}"
      issues.push({
        level: "warn",
        file: basename(f),
        message: `active 任务应放入 {YYYYMM} 月份子目录（当前直放 active 根目录）：移到 active/${month}/ 下`,
      })
    }
  }

  // 月份目录是链接时已跳过扫描：显式提示，避免任务从看板上静默消失
  for (const month of listLinkedMonthDirs(activeDir)) {
    issues.push({
      level: "warn",
      file: `active/${month}`,
      message: "active 月份目录为链接，已跳过扫描（移到真实目录后再归档）",
    })
  }

  // 游离于 active/ 之外的任务文件对 check/archive 均不可见，单独提示其修正位置
  const root = tasksDir.replace(/\\/g, "/").replace(/\/$/, "")
  for (const s of strayTaskFiles(tasksDir)) {
    const month = /^(\d{8})-/.exec(basename(s))?.[1]?.slice(0, 6) ?? "{YYYYMM}"
    issues.push({
      level: "warn",
      file: s,
      message: `任务文件游离于 active/ 之外，tasks/check/archive 均不会读取（当前路径 ${s}）：移到 ${root}/active/${month}/ 下`,
    })
  }

  // 规范载体形态：仅查形态不读内容，故不影响任务校验的语义判断
  issues.push(...validateConventions(tasksDir, cwd))

  // 表格形态：检出被格式化器填充的表格行，指向 conventions format 归一
  issues.push(...validateTableForm(tasksDir))

  // 演进记录首列 ID 形态：v3 载体下历史行首列应为稳定 ID
  issues.push(...validateHistoryIdColumn(tasksDir))

  // 归档块检查：复用 normalize 的单一实现（月份目录归属、元数据完整性、完成时间漂移/异常、排序、疑似任务块），
  // 避免 validate 与 normalize 各写一套导致判据漂移；归档问题一律 warn 级（明细与修复走 tasks normalize / normalize --fix）
  for (const i of checkArchive(tasksDir)) {
    // 逐条标注能否自动修复，避免用户反复试 --fix
    issues.push({ level: "warn", file: i.file, message: `${i.message}（${i.fixable ? "运行 toolkit task normalize --fix 修复" : "需手改"}）` })
  }

  // 隐私扫描：档位开启时把任务区（含归档与规范载体）里的本机路径并入校验结果
  // 只扫任务区，文档与技能由 privacy scan 单独覆盖；任务区可外置或改名，直接传解析后的绝对路径
  const privacy = scanPrivacy(cwd, { roots: [tasksDir] })
  for (const hit of privacy.hits) {
    issues.push({ level: hit.level, file: hit.file, line: hit.line, message: `本机路径（privacy.localPaths）：${hit.text}（改为仓库相对路径，或按隐私规范占位）` })
  }

  // 跨文件重名检测：同名任务文件疑似重复建档
  const seen = new Map<string, string[]>()
  for (const f of files) {
    const name = basename(f, ".md")
    const list = seen.get(name)
    if (list) list.push(f)
    else seen.set(name, [f])
  }
  for (const [name, list] of seen) {
    if (list.length > 1) {
      issues.push({ level: "warn", file: name, message: `存在 ${list.length} 个同名任务文件，疑似重复建档（保留一个，其余重命名或归档）` })
    }
  }

  // 在途任务登记同一路径：前移到体检阶段，避免提交时才被迫收窄登记
  for (const item of findInFlightOverlaps(tasksDir)) {
    issues.push({ level: "warn", file: item.path, message: item.message })
  }

  // 同日同负责人多任务须共享计划哈希：防止跳过计划表直接批量建档
  issues.push(...findPlanHashIssues(files))
  issues.push(...findPlanStructureIssues(files, tasksDir, cwd))

  // depends_on 依赖闭环校验
  issues.push(...validateDependencies(files, tasksDir))

  // 授权豁免：任务档登记的合法豁免把对应可豁免项的 error 降为 warn，保留「已按授权豁免」提示
  downgradeWaivedIssues(issues, files)

  const errorCount = issues.filter((i) => i.level === "error").length
  const warnCount = issues.length - errorCount
  return { issues, errorCount, warnCount }
}

// 按任务档登记的豁免降级问题：只作用于标了 check 标识的 error，且豁免必须写在同一个任务档内
function downgradeWaivedIssues(issues: CheckIssue[], files: string[]): void {
  const waived = new Map<string, Set<string>>()
  for (const file of files) {
    try {
      waived.set(basename(file), new Set(parseGateWaivers(readFileSync(file, "utf8")).map((item) => item.id)))
    } catch {
      // 读不到的任务档不参与豁免
    }
  }
  for (const issue of issues) {
    if (issue.level !== "error" || !issue.check) continue
    if (!waived.get(issue.file)?.has(issue.check)) continue
    issue.level = "warn"
    issue.message = `${issue.message}（已按授权豁免：${issue.check}）`
  }
}
