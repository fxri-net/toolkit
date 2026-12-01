// 任务级改动面验收：只跑任务登记文件相关的 lint、映射测试、文档校验与任务档体检
import { existsSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { spawnSync } from "node:child_process"
import { findActiveTask } from "./edit"
import { parseRegisteredPaths } from "./commit"

export interface AffectedPlan {
  sources: string[]
  tests: string[]
  docs: boolean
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

// 测试映射候选：同名测试优先，其次任务模块的「task-」前缀命名（含 `x-task.ts → task-x.test.ts`）
function testCandidates(source: string): string[] {
  const name = basename(source).replace(/\.(ts|tsx)$/, "")
  const candidates = [`src/__tests__/${name}.test.ts`, `src/__tests__/task-${name}.test.ts`]
  if (name.endsWith("-task")) candidates.push(`src/__tests__/task-${name.slice(0, -"-task".length)}.test.ts`)
  return candidates
}

// 改动面映射：源码按测试命名候选推导测试；文档触达触发 docs check；推导不到测试的源码列入 unmatched 供提示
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
  return { sources, tests: [...tests], docs, unmatched }
}

// 默认执行器：直调仓库产物时 PATH 不含 node_modules/.bin，裸命令优先取本地 bin；
// Windows 下的 eslint / vitest 是 .cmd 包装，不经 shell 无法启动，故只对批处理命令开启 shell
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

// 按计划执行检查；命令不可用时记为失败并输出原因，不静默跳过
export function runAffected(plan: AffectedPlan, cwd: string, runner: Runner = defaultRunner): CheckStep[] {
  const steps: CheckStep[] = []
  if (plan.sources.length > 0) {
    const result = runner(bin("eslint"), plan.sources, cwd)
    steps.push({ name: "改动文件 lint", ok: result.status === 0, detail: result.status === 0 ? `${plan.sources.length} 个文件` : result.stderr.trim() })
  }
  if (plan.tests.length > 0) {
    const result = runner(bin("vitest"), ["run", ...plan.tests], cwd)
    steps.push({ name: "映射测试", ok: result.status === 0, detail: result.status === 0 ? plan.tests.join("、") : result.stderr.trim() })
  }
  if (plan.docs) {
    const result = runner(process.execPath, [process.argv[1] ?? "dist/cli.js", "docs", "check"], cwd)
    steps.push({ name: "文档校验", ok: result.status === 0, detail: result.status === 0 ? "四项通过" : result.stderr.trim() })
  }
  const check = runner(process.execPath, [process.argv[1] ?? "dist/cli.js", "task", "check"], cwd)
  steps.push({ name: "任务档体检", ok: check.status === 0, detail: check.status === 0 ? "无问题" : check.stderr.trim() })
  return steps
}

export interface TaskVerifyInput {
  tasksDir: string
  key: string
  cwd?: string
  runner?: Runner
}

export function verifyTask(input: TaskVerifyInput): { plan: AffectedPlan; steps: CheckStep[]; ok: boolean } {
  const cwd = input.cwd ?? process.cwd()
  const file = findActiveTask(input.tasksDir, input.key)
  const plan = planAffected(parseRegisteredPaths(readFileSync(file, "utf8")), cwd)
  const steps = runAffected(plan, cwd, input.runner)
  return { plan, steps, ok: steps.every((step) => step.ok) }
}
