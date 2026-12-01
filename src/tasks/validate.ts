// active 任务校验：frontmatter 合法性、完成时间格式、重名、方案正文子项未闭合
// 供 tasks check 使用，输出问题清单；error 为硬性错误，warn 为软告警（默认开启可关）
import { readFileSync } from "node:fs"
import { join, basename, dirname } from "node:path"
import { listLinkedMonthDirs, listTaskFiles } from "./scan"
import { parseFrontmatter } from "./parse"
import { parseRegisteredPaths } from "./commit"
import { scanPrivacy } from "../privacy/scan"
import { checkArchive } from "./normalize"
import { readDeclaredEndpoints, validateTaskFile } from "./validate-file"
// 单文件校验是公开 API 的一部分，从本文件统一出口转发
export { validateTaskFile }
import { validateConventions, validateHistoryIdColumn, validateTableForm } from "./validate-conventions"
import { strayTaskFiles, validateDependencies } from "./validate-deps"
import { projectRegistryConflict } from "./init"


// 问题级别：error 硬性错误 / warn 软告警
export type IssueLevel = "error" | "warn"

// 单条校验问题；line 为文件内 1 基行号（文件级问题如重名、游离文件无对应行，故可选）
export interface CheckIssue {
  level: IssueLevel
  file: string
  line?: number
  message: string
}

// 校验结果
export interface CheckResult {
  issues: CheckIssue[]
  errorCount: number
  warnCount: number
}


// 在途任务登记同一路径：已开工（进行中 / 阻塞）才可能已有未提交改动、提交时无法按文件切分；
// 待办 / 搁置尚未动文件，共写同一文档属正常规划，不计入
function findInFlightOverlaps(tasksDir: string): Array<{ path: string; message: string }> {
  const owners = new Map<string, string[]>()
  for (const file of listTaskFiles(join(tasksDir, "active"))) {
    const content = readFileSync(file, "utf8")
    const status = parseFrontmatter(content).status ?? ""
    if (status !== "进行中" && status !== "阻塞") continue
    for (const path of parseRegisteredPaths(content)) {
      owners.set(path, [...(owners.get(path) ?? []), basename(file, ".md")])
    }
  }
  return [...owners.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([path, names]) => ({ path, message: `同一路径被多个在途任务登记，提交时无法按文件切分：${path}（${names.join("、")}）` }))
}

// 计划哈希：正文 `> 计划：<hash>`；同日同负责人多任务须共享同一哈希，缺失或不一致报 error
function findPlanHashIssues(files: string[]): CheckIssue[] {
  const groups = new Map<string, Array<{ file: string; hash: string | null }>>()
  for (const file of files) {
    const content = readFileSync(file, "utf8")
    const fm = parseFrontmatter(content)
    const created = (fm.created ?? "").trim()
    const owner = (fm.owner ?? "").trim()
    if (!created || !owner) continue
    const hash = /^\s*>\s*计划\s*[：:]\s*([0-9a-fA-F]{6,})\s*$/m.exec(content)?.[1] ?? null
    const key = `${created}\u0000${owner}`
    groups.set(key, [...(groups.get(key) ?? []), { file: basename(file), hash }])
  }
  const issues: CheckIssue[] = []
  for (const members of groups.values()) {
    if (members.length < 2) continue
    const hashes = new Set(members.map((member) => member.hash))
    if (hashes.size === 1 && !hashes.has(null)) continue
    const missing = members.filter((member) => !member.hash).map((member) => member.file)
    // 存量任务没有计划哈希时只告警：规则升级不能把历史任务判成硬错误
    const allMissing = missing.length === members.length
    issues.push({
      level: allMissing ? "warn" : "error",
      file: members[0]?.file ?? "",
      message: allMissing
        ? `同日同负责人存在 ${members.length} 个任务但未登记计划哈希：新任务请先运行 toolkit task plan 并用 --plan-hash 登记（存量任务可忽略）`
        : missing.length > 0
          ? `同日同负责人存在 ${members.length} 个任务但部分缺少「> 计划：<hash>」：${missing.join("、")}`
          : `同日同负责人的任务计划哈希不一致：${[...hashes].join(" / ")}（同批任务应共享同一计划表）`,
    })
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

  // 同目录共用登记：两个以上项目把 task.dir 指向本任务区时提示，只诊断不阻断写命令
  const registryConflict = projectRegistryConflict(tasksDir)
  if (registryConflict) {
    issues.push({ level: "warn", file: registryConflict.file, message: registryConflict.message })
  }

  // 同日同负责人多任务须共享计划哈希：防止跳过计划表直接批量建档
  issues.push(...findPlanHashIssues(files))

  // depends_on 依赖闭环校验
  issues.push(...validateDependencies(files, tasksDir))

  const errorCount = issues.filter((i) => i.level === "error").length
  const warnCount = issues.length - errorCount
  return { issues, errorCount, warnCount }
}
