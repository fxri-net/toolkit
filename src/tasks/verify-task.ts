// 任务级改动面验收：一次覆盖改动面全部检查（lint、映射测试、文档、技能、规范一致性与任务档体检），
// 全部通过后写验收戳；task commit 据此拒绝「验收后又改文件」的提交。
import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { spawnSync } from "node:child_process"
import { findActiveTask } from "./edit"
import { parseRegisteredPaths } from "./commit"
import { stampVerified, clearVerifyStamp } from "./verify-stamp"
import { findUnregistered } from "./unregistered"
import { inspectTaskCompleteness } from "./completeness"

export interface AffectedPlan {
  sources: string[]
  tests: string[]
  docs: boolean
  skills: boolean
  templates: boolean
  unmatched: string[]
}

export interface CheckStep {
  name: string
  ok: boolean
  detail: string
}

export interface Runner {
  (command: string, args: string[], cwd: string): { status: number | null; stdout: string; stderr: string }
}

export interface RunAffectedOptions {
  // 未登记业务改动是否阻断；默认仅提示（工作区多任务共用时无法可靠判断归属）
  strict?: boolean
  unregistered?: string[]
}

// 显式测试别名：源码文件名与实际覆盖测试不同名时登记，先于同名候选
const TEST_ALIASES: Record<string, string[]> = {
  "src/config-edit.ts": ["src/__tests__/config-entry.test.ts"],
  "src/scope/config-file.ts": ["src/__tests__/scope-edit.test.ts"],
}

// 测试映射候选：显式别名优先，其次同名测试，再次任务模块的「task-」前缀命名（含 `x-task.ts → task-x.test.ts`）
function testCandidates(source: string): string[] {
  const key = source.replace(/\\/g, "/")
  const name = basename(key).replace(/\.(ts|tsx)$/, "")
  const candidates = [`src/__tests__/${name}.test.ts`, `src/__tests__/task-${name}.test.ts`]
  if (name.endsWith("-task")) candidates.push(`src/__tests__/task-${name.slice(0, -"-task".length)}.test.ts`)
  return [...(TEST_ALIASES[key] ?? []), ...candidates]
}

// 改动面映射：源码按测试命名候选推导测试；技能 / 文档 / 模板触达各自置位；
// 推导不到测试的源码列入 unmatched 供提示
export function planAffected(paths: string[], cwd: string): AffectedPlan {
  const sources = paths.filter((p) => /^src\/.+\.(ts|tsx)$/.test(p) && !/\.test\./.test(p))
  const tests = new Set<string>()
  const unmatched: string[] = []
  for (const source of sources) {
    const test = testCandidates(source).find((candidate) => existsSync(`${cwd}/${candidate}`))
    if (test) tests.add(test)
    else unmatched.push(source)
  }
  const docs = paths.some((p) => p.startsWith("docs/") || p === "README.md")
  const skills = paths.some((p) => p.startsWith("skills/") || p.startsWith("src/skills/"))
  const templates = paths.some((p) => p.startsWith("templates/"))
  return { sources, tests: [...tests], docs, skills, templates, unmatched }
}

export const defaultRunner: Runner = (command, args, cwd) => {
  const bare = !/[/\\]/.test(command)
  const name = command.replace(/\.(cmd|bat)$/i, "")
  const local = process.platform === "win32" ? join(cwd, "node_modules", ".bin", `${name}.cmd`) : join(cwd, "node_modules", ".bin", name)
  const finalCommand = bare && existsSync(local) ? local : command
  const needsShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(finalCommand)
  const result = spawnSync(finalCommand, args, { cwd, encoding: "utf8", shell: needsShell })
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" }
}

const bin = (name: string) => (process.platform === "win32" ? `${name}.cmd` : name)

// 按面执行检查；vitest 相关套件合并为一次调用，避免多个测试进程并发争抢；
// 各步不短路，任一步失败仍继续执行，便于一次列全全部问题
export function runAffected(plan: AffectedPlan, cwd: string, runner: Runner = defaultRunner, options: RunAffectedOptions = {}): CheckStep[] {
  const steps: CheckStep[] = []
  const cli = process.argv[1] ?? "dist/cli.js"
  const push = (name: string, result: { status: number | null; stderr: string; stdout: string }, okDetail: string) => {
    // 两路输出都保留：只取非空的一路会丢掉另一路里的诊断信息
    const detail = [result.stderr, result.stdout].map((text) => text.trim()).filter(Boolean).join("\n")
    steps.push({ name, ok: result.status === 0, detail: result.status === 0 ? okDetail : detail })
  }
  if (plan.sources.length > 0) {
    const result = runner(bin("eslint"), plan.sources, cwd)
    push("改动文件 lint", result, `${plan.sources.length} 个文件`)
  }
  if (plan.skills) {
    const result = runner(process.execPath, [cli, "skill", "lint", "skills"], cwd)
    push("技能规范 lint", result, "通过")
  }
  if (plan.skills || plan.docs || plan.templates) {
    const result = runner(process.execPath, ["scripts/check-consistency.mjs"], cwd)
    push("规范一致性", result, "通过")
  }
  if (plan.docs || plan.templates) {
    const result = runner(process.execPath, [cli, "docs", "check"], cwd)
    push("文档校验", result, "四项通过")
  }
  const suites = new Set(plan.tests)
  if (plan.sources.length > 0) suites.add("src/__tests__/cli-golden.test.ts")
  if (plan.skills || plan.docs || plan.templates) suites.add("src/__tests__/docs-consistency.test.ts")
  if (plan.sources.some((p) => p.startsWith("src/skills/"))) suites.add("src/__tests__/skills.test.ts")
  if (suites.size > 0) {
    const result = runner(bin("vitest"), ["run", ...suites], cwd)
    push("映射测试", result, [...suites].join("、"))
  }
  const check = runner(process.execPath, [cli, "task", "check"], cwd)
  push("任务档体检", check, "无问题")
  const unregistered = options.unregistered ?? []
  steps.push({
    name: "未登记业务改动",
    ok: unregistered.length === 0 || options.strict !== true,
    detail:
      unregistered.length === 0
        ? "无"
        : `${unregistered.length} 个未登记：${unregistered.join("、")}${
            options.strict ? "（--strict 阻断，先补进「影响范围」）" : "（仅提示：确认属本任务请补进「影响范围」，--strict 可阻断）"
          }`,
  })
  return steps
}

export interface TaskVerifyInput {
  tasksDir: string
  key: string
  cwd?: string
  runner?: Runner
  // 未登记业务改动是否阻断；默认仅提示
  strict?: boolean
}

export interface TaskVerifyResult {
  plan: AffectedPlan
  steps: CheckStep[]
  ok: boolean
}

// 验收：全部通过后写戳；失败则清掉旧戳，避免过期验收被提交复用
export function verifyTask(input: TaskVerifyInput): TaskVerifyResult {
  const cwd = input.cwd ?? process.cwd()
  const file = findActiveTask(input.tasksDir, input.key)
  const content = readFileSync(file, "utf8")
  const paths = parseRegisteredPaths(content)
  const plan = planAffected(paths, cwd)
  const completeness = inspectTaskCompleteness(content)
  if (!completeness.complete) {
    clearVerifyStamp(cwd, input.key)
    return { plan, steps: [{ name: "任务档写实", ok: false, detail: `缺少：${completeness.missing.join("、")}` }], ok: false }
  }
  const unregistered = findUnregistered(cwd, paths, input.tasksDir)
  const steps = runAffected(plan, cwd, input.runner, { strict: input.strict, unregistered })
  const ok = steps.every((step) => step.ok)
  if (ok) stampVerified(cwd, input.key, paths, input.tasksDir)
  else clearVerifyStamp(cwd, input.key)
  return { plan, steps, ok }
}
