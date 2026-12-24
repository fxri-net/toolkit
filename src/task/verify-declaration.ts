// 项目声明：task verify 的仓库扩展（补充命令与测试映射）统一来自 scripts/task-verify.json；
// 未声明时只保留通用能力探测与命名推导，避免把本仓脚本名、测试名带进外部项目
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

export const VERIFY_DECLARATION_FILE = "scripts/task-verify.json"

// 触发条件三者取其一：按改动面标志（源文件 / 文档 / 技能 / 模板）、按路径前缀、按单文件
export type VerifyTriggerOn = "sources" | "docs" | "skills" | "templates"

export interface VerifyTrigger {
  on?: VerifyTriggerOn
  prefix?: string
  file?: string
  tests: string[]
}

export interface VerifyDeclaration {
  checks: {
    consistency?: string[]
    selfCheck?: string[]
    coverage?: string[]
  }
  // 为真时才向 checks.selfCheck 追加 --exclude / --waive；默认不追加，避免外部自检命令因未知参数失败
  passWaivers: boolean
  // checks.consistency 的触达面：默认技能 / 文档 / 模板，可含 sources
  consistencyOn: VerifyTriggerOn[]
  testAliases: Record<string, string[]>
  testTriggers: VerifyTrigger[]
  // 由仓库契约步骤覆盖的测试文件：不进入映射测试（默认 Vitest 配置可能排除它们）
  repoCheckTests: string[]
}

export interface VerifyDeclarationResult {
  declaration: VerifyDeclaration | null
  error: string | null
}

const TOP_KEYS = ["checks", "passWaivers", "consistencyOn", "testAliases", "testTriggers", "repoCheckTests"]
const CHECK_KEYS = ["consistency", "selfCheck", "coverage"]
const TRIGGER_ON: VerifyTriggerOn[] = ["sources", "docs", "skills", "templates"]
const DEFAULT_CONSISTENCY_ON: VerifyTriggerOn[] = ["skills", "docs", "templates"]

function fail(message: string): VerifyDeclarationResult {
  return { declaration: null, error: `${VERIFY_DECLARATION_FILE} ${message}` }
}

// 非空字符串数组：命令与测试列表共用同一形态判据
function readStringList(value: unknown, field: string): string[] | string {
  if (!Array.isArray(value) || value.length === 0) return `${field} 须为非空字符串数组`
  if (!value.every((item) => typeof item === "string" && item !== "")) return `${field} 须为非空字符串数组`
  return value as string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

// 校验声明结构：未知字段或形态不符即报错，不静默忽略，避免拼写错误让门禁悄悄少跑
export function validateVerifyDeclaration(raw: unknown): VerifyDeclarationResult {
  if (!isRecord(raw)) return fail("须为 JSON 对象")
  const unknownTop = Object.keys(raw).filter((key) => !TOP_KEYS.includes(key))
  if (unknownTop.length > 0) return fail(`含未知字段：${unknownTop.join("、")}`)

  const checksRaw = raw.checks ?? {}
  if (!isRecord(checksRaw)) return fail("checks 须为对象")
  const unknownChecks = Object.keys(checksRaw).filter((key) => !CHECK_KEYS.includes(key))
  if (unknownChecks.length > 0) return fail(`checks 含未知字段：${unknownChecks.join("、")}`)
  const checks: VerifyDeclaration["checks"] = {}
  for (const key of CHECK_KEYS) {
    const value = checksRaw[key]
    if (value === undefined) continue
    const parsed = readStringList(value, `checks.${key}`)
    if (typeof parsed === "string") return fail(parsed)
    checks[key as keyof VerifyDeclaration["checks"]] = parsed
  }

  const aliasesRaw = raw.testAliases ?? {}
  if (!isRecord(aliasesRaw)) return fail("testAliases 须为对象")
  const testAliases: Record<string, string[]> = {}
  for (const [source, value] of Object.entries(aliasesRaw)) {
    const parsed = readStringList(value, `testAliases.${source}`)
    if (typeof parsed === "string") return fail(parsed)
    testAliases[source] = parsed
  }

  const triggersRaw = raw.testTriggers ?? []
  if (!Array.isArray(triggersRaw)) return fail("testTriggers 须为数组")
  const testTriggers: VerifyTrigger[] = []
  for (const [index, item] of triggersRaw.entries()) {
    const field = `testTriggers[${index}]`
    if (!isRecord(item)) return fail(`${field} 须为对象`)
    const picked = ["on", "prefix", "file"].filter((key) => item[key] !== undefined)
    if (picked.length !== 1) return fail(`${field} 须且仅须给出 on / prefix / file 之一`)
    if (item.on !== undefined && !TRIGGER_ON.includes(item.on as VerifyTriggerOn)) {
      return fail(`${field}.on 须为 ${TRIGGER_ON.join(" / ")}`)
    }
    if ((item.prefix !== undefined && typeof item.prefix !== "string") || (item.file !== undefined && typeof item.file !== "string")) {
      return fail(`${field}.prefix / file 须为字符串`)
    }
    const tests = readStringList(item.tests, `${field}.tests`)
    if (typeof tests === "string") return fail(tests)
    const trigger: VerifyTrigger = { tests }
    if (item.on !== undefined) trigger.on = item.on as VerifyTriggerOn
    if (item.prefix !== undefined) trigger.prefix = item.prefix as string
    if (item.file !== undefined) trigger.file = item.file as string
    testTriggers.push(trigger)
  }

  const passWaiversRaw = raw.passWaivers
  if (passWaiversRaw !== undefined && typeof passWaiversRaw !== "boolean") return fail("passWaivers 须为布尔值")
  const passWaivers = passWaiversRaw === true

  const consistencyOnRaw = raw.consistencyOn
  let consistencyOn: VerifyTriggerOn[] = [...DEFAULT_CONSISTENCY_ON]
  if (consistencyOnRaw !== undefined) {
    if (!Array.isArray(consistencyOnRaw) || !consistencyOnRaw.every((item) => TRIGGER_ON.includes(item as VerifyTriggerOn))) {
      return fail(`consistencyOn 须为 ${TRIGGER_ON.join(" / ")} 的子集`)
    }
    consistencyOn = consistencyOnRaw as VerifyTriggerOn[]
  }

  const repoCheckTestsRaw = raw.repoCheckTests
  let repoCheckTests: string[] = []
  if (repoCheckTestsRaw !== undefined) {
    const parsed = readStringList(repoCheckTestsRaw, "repoCheckTests")
    if (typeof parsed === "string") return fail(parsed)
    repoCheckTests = parsed
  }

  return { declaration: { checks, passWaivers, consistencyOn, testAliases, testTriggers, repoCheckTests }, error: null }
}

// 读取项目声明：文件不存在视为「未声明」（各声明步骤跳过），存在则必须可解析且结构合规
export function loadVerifyDeclaration(cwd: string): VerifyDeclarationResult {
  const file = join(cwd, VERIFY_DECLARATION_FILE)
  if (!existsSync(file)) return { declaration: null, error: null }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, "utf8"))
  } catch (error) {
    return fail(`解析失败：${(error as Error).message}`)
  }
  return validateVerifyDeclaration(raw)
}
