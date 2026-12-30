// 本地多版本矩阵冒烟：对 engines 承诺支持的每个已装 Node 大版本，用打包制品 + 生产依赖跑 CLI 冒烟
// 只读取本机已安装版本（依次尝试 fnm / nvm / volta / asdf，再回退常见安装目录），绝不调用安装命令下载 Node
// 轻量模式只跑当前运行版本与 engines 下限，全量模式跑清单内全部已装版本
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { runChild } from "./child-process.mjs"
import { compareVersions, discoverNodeVersions, findNodeBinary, NO_MANAGER_MESSAGE, versionParts } from "./version-discovery.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const isWindows = process.platform === "win32"

// 矩阵大版本：14 / 16 低于 engines 下限，20 由默认开发环境与 CI 基线覆盖，均不纳入本地矩阵
export const MATRIX_MAJORS = [18, 19, 21, 22, 23, 24, 25, 26]

export const MODES = ["light", "full"]
export const DEFAULT_MODE = "light"

// 统一失败出口：打印实际执行的命令与退出码，便于定位
function fail(label, detail) {
  console.error(`⚠️ ${label}${detail ? `：${detail}` : ""}`)
  process.exit(1)
}

// 运行命令并收集输出：冒烟默认安静，长命令可传 mode=live 与心跳；失败时才把首条错误带进结果
// 本地构建 / 安装 / 冒烟不设默认墙钟超时，慢机器正常跑完，用户可随时 Ctrl+C 中断
async function run(command, args, options = {}) {
  const result = await runChild({
    command,
    args,
    shell: options.shell ?? false,
    cwd: options.cwd ?? root,
    env: options.env ?? process.env,
    mode: options.mode ?? "capture",
    heartbeat: options.heartbeat,
  })
  return {
    ok: result.code === 0,
    code: result.code,
    output: `${result.stdout}\n${result.stderr}`.trim(),
    command: [command, ...args].join(" "),
  }
}

function errorSummary(result) {
  const line = result.output.split(/\r?\n/).map((item) => item.trim()).find(Boolean) ?? "无输出"
  return `${result.command}（退出码 ${result.code}）：${line}`
}

/**
 * 解析命令行参数：--mode light|full 与 --list，默认轻量模式。
 * @param {string[]} argv 不含 node 与脚本路径的参数
 * @return {{mode: string, list: boolean, errors: string[]}} 解析结果与参数错误
 */
export function parseArgs(argv) {
  const options = { mode: DEFAULT_MODE, list: false, errors: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--list") {
      options.list = true
      continue
    }
    const inline = /^--mode=(.*)$/.exec(arg)
    const value = inline ? inline[1] : arg === "--mode" ? argv[++index] : null
    if (value === null) {
      options.errors.push(`未知参数：${arg}`)
      continue
    }
    if (!MODES.includes(value)) {
      options.errors.push(`--mode 仅支持 ${MODES.join(" / ")}，收到：${value || "空"}`)
      continue
    }
    options.mode = value
  }
  return options
}

/**
 * 从 engines.node 取精确下限版本：优先三段号，缺补丁号时补 .0。
 * @param {string} enginesNode engines.node 声明，如 ">=18.17.0"
 * @return {string} 下限版本，无声明时为空串
 */
export function parseEngineFloor(enginesNode) {
  const text = String(enginesNode ?? "")
  const patch = /(\d+)\.(\d+)\.(\d+)/.exec(text)
  if (patch) return `${patch[1]}.${patch[2]}.${patch[3]}`
  const minor = /(\d+)\.(\d+)/.exec(text)
  return minor ? `${minor[1]}.${minor[2]}.0` : ""
}

// 矩阵大版本按 engines 下限裁剪：下限上调时更低的版本自动退出矩阵
export function matrixMajorsFor(floor) {
  const major = /^(\d+)/.exec(floor ?? "")?.[1]
  const minimum = major ? Number(major) : 0
  return MATRIX_MAJORS.filter((value) => value >= minimum)
}

/**
 * 选择本次模式要跑的版本：只从已装版本里取，不安装、不下载。
 * light 取当前运行版本 + engines 下限；full 取矩阵大版本内的全部已装版本。
 * @param {object} options
 * @param {string} options.mode light 或 full
 * @param {string[]} options.installed 本机已装版本（升序）
 * @param {string} options.floor engines 精确下限版本
 * @param {string} options.current 当前运行的 Node 版本
 * @param {number[]} [options.majors] 全量模式的矩阵大版本
 */
export function selectTargets({ mode, installed, floor, current, majors = MATRIX_MAJORS }) {
  const installedParts = installed.map((version) => ({ version, ...versionParts(version) }))
  if (mode === "full") {
    const inMatrix = installedParts.filter((item) => majors.includes(item.major))
    return {
      mode,
      majors,
      floor,
      current,
      targets: inMatrix.map((item) => item.version),
      missingMajors: majors.filter((major) => !inMatrix.some((item) => item.major === major)).map(String),
      missingVersions: [],
      outside: installedParts.filter((item) => !majors.includes(item.major)).map((item) => item.version),
      notes: [],
    }
  }

  // 轻量模式：当前运行版本与下限都只按精确版本号取，低于下限的版本不测
  const wanted = [...new Set([current, floor].filter(Boolean))]
  const floored = floor ? wanted.filter((version) => compareVersions(version, floor) >= 0) : wanted
  const targets = []
  const missingVersions = []
  const notes = wanted
    .filter((version) => !floored.includes(version))
    .map((version) => `低于 engines 下限，不测：Node ${version}`)
  for (const version of floored) {
    if (installed.includes(version)) {
      targets.push(version)
      continue
    }
    if (version === current) notes.push(`当前版本未在版本管理器中发现，跳过：Node ${version}`)
    else missingVersions.push(version)
  }
  return { mode, majors, floor, current, targets, missingMajors: [], missingVersions, outside: [], notes }
}

/**
 * 把本次计划格式化为可打印文本：首行说明模式与范围，随后列未安装提示与将跑版本。
 * @param {object} plan selectTargets 的返回值
 * @param {string} source 版本来源标签
 * @return {string[]} 逐行输出
 */
export function formatPlan(plan, source) {
  const scope =
    plan.mode === "light"
      ? `当前 Node ${plan.current || "未知"}${plan.floor ? ` + engines 下限 ${plan.floor}` : ""}`
      : `Node ${plan.majors.join("、") || "无"}`
  const lines = [`本地多版本矩阵：${plan.mode} 模式；${scope}（版本来源：${source || "无"}）`]
  const seen = new Set()
  const push = (line) => {
    if (seen.has(line)) return
    seen.add(line)
    lines.push(line)
  }
  for (const version of plan.outside) push(`不在矩阵，不测：Node ${version}`)
  for (const major of plan.missingMajors) push(`未安装，仅提示（不下载）：Node ${major}`)
  for (const version of plan.missingVersions) push(`未安装，仅提示（不下载）：Node ${version}`)
  for (const note of plan.notes) push(note)
  push(plan.targets.length > 0 ? `本次将跑：Node ${plan.targets.join("、")}` : "本次没有可跑版本")
  return lines
}

// 构建一次：后续所有版本复用同一份构建产物
async function build() {
  const result = await runChild({
    command: "pnpm",
    args: ["build"],
    cwd: root,
    shell: isWindows,
    mode: "inherit",
  })
  if (result.code !== 0) fail("pnpm build 失败", result.error ?? `退出码 ${result.code}`)
}

// 打包一次：矩阵结果全部对应同一份发布形态制品
async function pack(work) {
  const result = await run("npm", ["pack", "--json", "--pack-destination", work], {
    shell: isWindows,
    heartbeat: { intervalMs: 60_000, label: "npm pack" },
  })
  if (!result.ok) fail("npm pack 失败", errorSummary(result))
  let filename = ""
  const json = /\[[\s\S]*\]/.exec(result.output)
  if (json) {
    try {
      filename = JSON.parse(json[0])[0]?.filename ?? ""
    } catch {
      filename = ""
    }
  }
  if (!filename) filename = /([^\s"']+\.tgz)\s*$/m.exec(result.output)?.[1] ?? ""
  if (!filename || !existsSync(join(work, filename))) {
    fail("npm pack 未产出 tarball", result.output.split("\n").slice(-3).join(" / "))
  }
  return join(work, filename)
}

// 单版本冒烟：干净临时目录只装生产依赖，用该版本运行打包后的 CLI
async function smoke(version, tarball) {
  const node = findNodeBinary(version)
  if (!node) return { ok: false, error: `未找到 Node ${version} 可执行文件（检查各版本管理器安装目录）` }
  const dir = mkdtempSync(join(tmpdir(), `fxts-matrix-${version}-`))
  try {
    // 每个版本独立临时 HOME：不读用户 .toolkitrc.json 与用户级技能缓存，并行运行也不争用同一份缓存
    // 关闭更新检查：后台 worker 会在 CLI 退出后写缓存，与临时目录清理竞争导致删除失败
    const home = join(dir, "home")
    mkdirSync(home)
    const env = { ...process.env, HOME: home, USERPROFILE: home, FX_TOOLKIT_NO_UPDATE_CHECK: "1" }
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "smoke-matrix", version: "1.0.0" }, null, 2))
    const install = await run("npm", ["install", tarball, "--omit=dev", "--no-audit", "--no-fund"], {
      cwd: dir,
      shell: isWindows,
      mode: "live",
      heartbeat: { intervalMs: 60_000, label: `Node ${version} 安装` },
    })
    if (!install.ok) return { ok: false, error: `生产依赖安装失败：${errorSummary(install)}` }

    const cli = join(dir, "node_modules", "@fxri", "toolkit", "dist", "cli.js")
    if (!existsSync(cli)) return { ok: false, error: `打包制品缺少 ${cli}` }

    // 交互组件加载：历史故障形态就是加载期抛 ESM 导出错误
    const probe = await run(node, ["--input-type=module", "-e", "await import('@inquirer/prompts')"], { cwd: dir, env })
    if (!probe.ok) return { ok: false, error: `交互组件加载失败：${errorSummary(probe)}` }

    // 冒烟工作目录独立于安装目录且在临时 HOME 之内：避免任务区解析误命中 node_modules，
    // 也避免配置查找越过临时 HOME 命中真实 ~/.toolkitrc.json
    const work = join(home, "work")
    mkdirSync(work)
    writeFileSync(join(work, "package.json"), JSON.stringify({ name: "smoke-pkg", version: "1.0.0" }, null, 2))
    const checks = [
      ["--version"],
      ["--help"],
      ["task", "list"],
      // 冒烟不刷新远程来源：用户来源已被临时 HOME 隔离，--no-source-refresh 再确保不联网刷新缓存
      ["skill", "install", "--scope", "global", "--dry-run", "--yes", "--no-source-refresh"],
      // changesets 透传：真正加载 changesets 的是动作子命令，--help 会被 commander 短路
      ["release", "changeset", "init"],
    ]
    for (const args of checks) {
      const result = await run(node, [cli, ...args], { cwd: work, env })
      if (!result.ok) return { ok: false, error: `CLI ${args.join(" ")} 失败：${errorSummary(result)}` }
    }
    return { ok: true }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// 版本生命周期文本：开始行与结束行统一由主流程输出，便于观察长时间矩阵进度
export function formatVersionStart(version) {
  return `▶ Node ${version} 开始`
}

export function formatVersionEnd(version, result, seconds) {
  return result.ok ? `✔ Node ${version} 通过（${seconds.toFixed(1)}s）` : `✖ Node ${version} 失败（${seconds.toFixed(1)}s）：${result.error}`
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.errors.length > 0) {
    for (const error of options.errors) console.error(`⚠️ ${error}`)
    console.error("用法：node scripts/smoke-versions.mjs [--mode light|full] [--list]")
    process.exit(1)
  }

  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  const floor = parseEngineFloor(pkg.engines?.node)
  const majors = matrixMajorsFor(floor)
  const { versions, source } = discoverNodeVersions()
  if (!source) {
    console.log(`本地多版本矩阵：${options.mode} 模式（版本来源：无）`)
    console.log(`${NO_MANAGER_MESSAGE}，无可测版本（不下载）`)
    return
  }

  const plan = selectTargets({
    mode: options.mode,
    installed: versions,
    floor,
    current: process.version.replace(/^v/, ""),
    majors,
  })
  for (const line of formatPlan(plan, source)) console.log(line)
  // 预览只列版本，不构建、不冒烟
  if (options.list) return
  if (plan.targets.length === 0) {
    console.log("没有可测版本")
    return
  }

  console.log("构建中…")
  await build()
  const packDir = mkdtempSync(join(tmpdir(), "fxts-matrix-pack-"))
  const failures = []
  try {
    const tarball = await pack(packDir)
    console.log(`制品：${tarball}`)
    for (const version of plan.targets) {
      console.log(formatVersionStart(version))
      const started = Date.now()
      const result = await smoke(version, tarball)
      console.log(formatVersionEnd(version, result, (Date.now() - started) / 1000))
      if (!result.ok) failures.push(version)
    }
  } finally {
    rmSync(packDir, { recursive: true, force: true })
  }

  if (failures.length > 0) {
    console.error(`矩阵结果：${plan.targets.length} 个已安装版本中 ${failures.length} 个失败（${failures.join("、")}）`)
    process.exit(1)
  }
  console.log(`矩阵结果：${plan.targets.length} 个已安装版本全部通过`)
}

// 仅在直接执行时跑矩阵；被单测导入时只暴露纯函数，不构建、不冒烟
const self = fileURLToPath(import.meta.url)
const entry = process.argv[1] ? resolve(process.argv[1]) : ""
const isMain = isWindows ? entry.toLowerCase() === self.toLowerCase() : entry === self
if (isMain) await main()
