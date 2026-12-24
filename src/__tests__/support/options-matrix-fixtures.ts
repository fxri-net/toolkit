// 选项矩阵测试共享夹具：沙箱、子进程 / 提示 mock、CLI 运行器与生命周期，供拆分后的测试文件共用同一套现场
import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest"

// 选项矩阵 CLI 单次运行结果：退出码与各输出通道
export interface MatrixCliRun {
  code: number
  log: string[]
  warn: string[]
  err: string[]
  out: string[]
}

// 沙箱根目录：按进程与临时目录派生，测试结束整体清理
export function matrixSandboxDir(): string {
  const base = (process.env.TEMP || process.env.TMP || "/tmp").replace(/[\\/]+$/, "")
  return `${base}/fxts-tk-matrix-sandbox-${process.pid.toString(36)}`
}

// 子进程状态：用例可改写 spawnSync 返回值验证透传退出码
export const matrixChildState = { spawnSync: { status: 0 as number | null, signal: null as string | null } }

// 子进程 mock 工厂：spawn 不真拉起升级检查 worker，spawnSync 不真调用 changesets
export function matrixChildProcessMock<T extends Record<string, unknown>>(actual: T): T & Record<string, unknown> {
  return { ...actual, spawn: vi.fn(), spawnSync: vi.fn(() => matrixChildState.spawnSync) }
}

// 交互提示 mock 工厂：确认直接返回 true、多选默认空选，补齐 inquirer 同形 Separator
export function matrixPromptsMock(): Record<string, unknown> {
  return {
    confirm: vi.fn(async () => true),
    checkbox: vi.fn(async () => [] as string[]),
    Separator: class Separator {
      type = "separator"
      constructor(public separator: string) {}
      static isSeparator(item: unknown): boolean {
        return Boolean(item && (item as { type?: string }).type === "separator")
      }
    },
  }
}

// 交互确认只在 stdin / stdout 同时为 TTY 时触发：用例内按需临时标记，结束后删除自有属性
export function setTty(value: boolean): void {
  for (const stream of [process.stdin, process.stdout]) Object.defineProperty(stream, "isTTY", { value, configurable: true })
}

export function restoreTty(): void {
  for (const stream of [process.stdin, process.stdout]) Reflect.deleteProperty(stream, "isTTY")
}

export interface MatrixHarness {
  sandbox: string
  homeDir: string
  missingTaskDir: string
  cfgDir: string
  cacheFile: string
  originalArgv: string[]
  originalCwd: string
  childState: typeof matrixChildState
  runCli: (args: string[]) => Promise<MatrixCliRun>
}

// 构造共享现场：返回常量与 runCli；调用方用 registerMatrixLifecycle 注册钩子
export function createMatrixHarness(): MatrixHarness {
  const sandbox = matrixSandboxDir()
  const homeDir = join(sandbox, "home")
  const missingTaskDir = join(sandbox, "missing-tasks")
  const cfgDir = join(sandbox, "cfg-cwd")
  const cacheFile = join(homeDir, ".toolkit", "cache", "update-check.json")
  const originalArgv = process.argv
  const originalCwd = process.cwd()

  async function runCli(args: string[]): Promise<MatrixCliRun> {
    vi.resetModules()
    // 与 cli 内部共享同一模块实例：resetModules 后先导入 config，cli 的 import 会复用该实例
    const config = await import("../../config")
    config.setHomeDirForTest(homeDir)
    config.resetToolkitConfigCache()
    const log: string[] = []
    const warn: string[] = []
    const err: string[] = []
    const out: string[] = []
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => {
      log.push(a.join(" "))
    })
    vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => {
      warn.push(a.join(" "))
    })
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => {
      err.push(a.join(" "))
    })
    vi.spyOn(process.stdout, "write").mockImplementation(((chunk: unknown) => {
      out.push(typeof chunk === "string" ? chunk : String(chunk))
      return true
    }) as unknown as typeof process.stdout.write)
    process.argv = ["node", "toolkit", ...args]
    process.exitCode = 0
    // 先记录工作目录再导入：cli 模块顶层即执行命令，全局 --cwd 会在此期间切换 cwd
    const cwd = process.cwd()
    const cli = await import("../../cli")
    try {
      await cli.cliReady
    } finally {
      // 全局 --cwd 会切换进程工作目录：用例结束后复位，避免污染后续用例
      process.chdir(cwd)
    }
    return { code: Number(process.exitCode ?? 0), log, warn, err, out }
  }

  return { sandbox, homeDir, missingTaskDir, cfgDir, cacheFile, originalArgv, originalCwd, childState: matrixChildState, runCli }
}

// 注册共享生命周期：沙箱创建 / 清理、cwd 复位、环境变量与 mock 还原
export function registerMatrixLifecycle(harness: MatrixHarness): void {
  beforeAll(() => {
    mkdirSync(harness.sandbox, { recursive: true })
    mkdirSync(harness.homeDir, { recursive: true })
    mkdirSync(harness.cfgDir, { recursive: true })
  })

  // 工作目录护栏：全局 --cwd 与矩阵用例会临时切换 cwd，覆盖率插桩改变调度顺序时须在每例前复位
  beforeEach(() => {
    process.chdir(harness.originalCwd)
  })

  afterAll(() => {
    process.chdir(harness.originalCwd)
    rmSync(harness.sandbox, { recursive: true, force: true })
  })

  beforeEach(() => {
    // CI 标记跳过技能链接自愈（skills.ts 的 autoLinkSkills），避免用例写盘到沙箱外
    process.env.CI = "1"
    // 默认关闭升级检查；用例内需要时单独删除该变量
    process.env.FX_TOOLKIT_NO_UPDATE_CHECK = "1"
  })

  afterEach(() => {
    delete process.env.CI
    delete process.env.FX_TOOLKIT_NO_UPDATE_CHECK
    process.argv = harness.originalArgv
    process.exitCode = 0
    harness.childState.spawnSync = { status: 0, signal: null }
    vi.restoreAllMocks()
    rmSync(harness.cacheFile, { force: true })
  })
}
