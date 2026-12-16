// 任务取证：把复核 / 建档时要人工全量读目录的动作收敛为只读结构化输出
// 只聚合既有判定结果（validate / query / plan），不重写任何校验逻辑
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { listActiveTasks, listArchivedTasks } from "./query"
import { validateTasks } from "./validate"
import { parsePlanHash, readPlanTable, parsePlanTable } from "./plan"
import { listTaskFiles } from "./scan"
import { displayRel } from "./paths"
import { asTaskDirs, DEFAULT_TASKS_DIR, type TasksDirInput } from "./defaults"
import type { TaskRow } from "./types"

// 四类取证结果：重复候选 / 校验证据 / 计划一致性 / 触达面命中
export interface ReviewEvidence {
  duplicates: Array<{ a: string; b: string; view: string; reason: string }>
  issues: Array<{ level: string; file: string; line?: number; message: string; check?: string }>
  plans: Array<{ file: string; hash: string | null; status: string; known: boolean; rows: number | null }>
  surfaces: Array<{ keyword: string; files: string[] }>
}

// 归一化标题用于同主题判别：剥离归档块标题的「YYYYMMDD-负责人-」前缀后，NFC、小写、去标点空白
// 只用于候选提示，不参与任何门禁判定
function normalizeTitle(title: string): string {
  const bare = title.replace(/^\d{8}-[^-]+-/, "")
  return bare.normalize("NFC").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "")
}

// 重复候选：active 与 archive 之间标题归一后相等者；只提示，不判重、不写盘
function findDuplicates(active: TaskRow[], archived: TaskRow[]): ReviewEvidence["duplicates"] {
  const indexed = new Map<string, TaskRow[]>()
  for (const row of archived) {
    const key = normalizeTitle(row.title)
    if (!key) continue
    indexed.set(key, [...(indexed.get(key) ?? []), row])
  }
  const out: ReviewEvidence["duplicates"] = []
  for (const row of active) {
    const key = normalizeTitle(row.title)
    for (const hit of indexed.get(key) ?? []) {
      out.push({ a: row.title, b: hit.title, view: "已归档", reason: "标题归一后相同，可能为延续任务，需人工判别" })
    }
  }
  return out.sort((x, y) => x.a.localeCompare(y.a, "zh"))
}

// 计划一致性取证：逐档读计划标识，查缓存是否存在、表结构是否可解析；只报事实，不套用执行态门禁
function collectPlans(tasksDir: string, cwd: string): ReviewEvidence["plans"] {
  const out: ReviewEvidence["plans"] = []
  for (const file of listTaskFiles(join(tasksDir, "active"))) {
    const content = readFileSync(file, "utf8")
    const hash = parsePlanHash(content)
    const status = content.match(/^\s*status\s*:\s*(\S+)/m)?.[1] ?? ""
    const rel = displayRel(tasksDir, file)
    if (!hash) {
      out.push({ file: rel, hash: null, status, known: false, rows: null })
      continue
    }
    const table = readPlanTable(cwd, hash)
    if (!table) {
      out.push({ file: rel, hash, status, known: false, rows: null })
      continue
    }
    const parsed = parsePlanTable(table)
    out.push({ file: rel, hash, status, known: true, rows: parsed.error ? null : parsed.rows.length })
  }
  return out.sort((x, y) => x.file.localeCompare(y.file, "zh"))
}

// 触达面命中清单：在 active 正文里按关键词定位文件，替代逐篇打开；关键词来自调用方，默认空则不查
function collectSurfaces(tasksDir: string, keywords: string[]): ReviewEvidence["surfaces"] {
  const files = listTaskFiles(join(tasksDir, "active"))
  return keywords.map((keyword) => ({
    keyword,
    files: files
      .filter((file) => readFileSync(file, "utf8").includes(keyword))
      .map((file) => displayRel(tasksDir, file))
      .sort((a, b) => a.localeCompare(b, "zh")),
  }))
}

// 主入口：聚合四类证据；validateTasks 是校验单一真源，这里只做结构化转写
// 传入多目录（新旧合并只读视图）时按新目录优先去重，计划与命中清单同样聚合
export function reviewTasks(tasksDir: TasksDirInput = DEFAULT_TASKS_DIR, cwd: string = process.cwd(), keywords: string[] = []): ReviewEvidence {
  const dirs = asTaskDirs(tasksDir)
  const active: TaskRow[] = []
  const archived: TaskRow[] = []
  const seenActive = new Set<string>()
  const seenArchived = new Set<string>()
  for (const dir of dirs) {
    for (const row of listActiveTasks(dir)) {
      if (seenActive.has(row.file)) continue
      seenActive.add(row.file)
      active.push(row)
    }
    for (const row of listArchivedTasks(dir)) {
      const key = `${row.file}:${row.title}`
      if (seenArchived.has(key)) continue
      seenArchived.add(key)
      archived.push(row)
    }
  }
  const result = validateTasks(dirs, cwd)
  const plans = dirs.flatMap((dir) => collectPlans(dir, cwd))
  const seenPlan = new Set<string>()
  const mergedPlans = plans.filter((plan) => {
    if (seenPlan.has(plan.file)) return false
    seenPlan.add(plan.file)
    return true
  })
  const surfaces = keywords.map((keyword) => {
    const files = new Set<string>()
    for (const dir of dirs) {
      for (const file of collectSurfaces(dir, [keyword])[0]?.files ?? []) files.add(file)
    }
    return { keyword, files: [...files].sort((a, b) => a.localeCompare(b, "zh")) }
  })
  return {
    duplicates: findDuplicates(active, archived),
    issues: result.issues.map((i) => ({ level: i.level, file: i.file, line: i.line, message: i.message, check: i.check })),
    plans: mergedPlans.sort((x, y) => x.file.localeCompare(y.file, "zh")),
    surfaces,
  }
}
