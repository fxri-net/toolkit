// 本地多版本矩阵冒烟：对 engines 承诺支持的每个已装 Node 大版本，用打包制品 + 生产依赖跑 CLI 冒烟
// 只读取本机已安装版本（依次尝试 fnm / nvm / volta / asdf，再回退常见安装目录），绝不调用安装命令下载 Node
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { discoverNodeVersions, findNodeBinary, NO_MANAGER_MESSAGE, versionParts } from "./version-discovery.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const isWindows = process.platform === "win32"

// 矩阵大版本：14 / 16 低于 engines 下限，20 由默认开发环境与 CI 基线覆盖，均不纳入本地矩阵
const MATRIX_MAJORS = [18, 19, 21, 22, 23, 24, 25, 26]

// 统一失败出口：打印实际执行的命令与退出码，便于定位
function fail(label, detail) {
  console.error(`⚠️ ${label}${detail ? `：${detail}` : ""}`)
  process.exit(1)
}

// 运行命令并收集输出：冒烟默认安静，失败时才把首条错误带进结果
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    shell: options.shell ?? false,
    cwd: options.cwd ?? root,
    env: options.env ?? process.env,
    input: "",
    timeout: options.timeout ?? 120000,
  })
  return {
    ok: result.status === 0,
    code: result.status,
    output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim(),
    command: [command, ...args].join(" "),
  }
}

function errorSummary(result) {
  const line = result.output.split(/\r?\n/).map((item) => item.trim()).find(Boolean) ?? "无输出"
  return `${result.command}（退出码 ${result.code}）：${line}`
}

// 构建一次：后续所有版本复用同一份构建产物
function build() {
  const result = spawnSync("pnpm", ["build"], { cwd: root, stdio: "inherit", shell: isWindows })
  if (result.status !== 0) fail("pnpm build 失败", `退出码 ${result.status}`)
}

// 打包一次：矩阵结果全部对应同一份发布形态制品
function pack(work) {
  const result = run("npm", ["pack", "--json", "--pack-destination", work], { shell: isWindows, timeout: 300000 })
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
function smoke(version, tarball) {
  const node = findNodeBinary(version)
  if (!node) return { ok: false, error: `未找到 Node ${version} 可执行文件（检查各版本管理器安装目录）` }
  const dir = mkdtempSync(join(tmpdir(), `fxts-matrix-${version}-`))
  try {
    // 每版本独立临时 HOME：不读用户 .toolkitrc.json 与用户级技能缓存，并行运行也不争用同一份缓存
    // 关闭更新检查：后台 worker 会在 CLI 退出后写缓存，与临时目录清理竞争导致删除失败
    const home = join(dir, "home")
    mkdirSync(home)
    const env = { ...process.env, HOME: home, USERPROFILE: home, FX_TOOLKIT_NO_UPDATE_CHECK: "1" }
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "smoke-matrix", version: "1.0.0" }, null, 2))
    const install = run("npm", ["install", tarball, "--omit=dev", "--no-audit", "--no-fund"], {
      cwd: dir,
      shell: isWindows,
      timeout: 300000,
    })
    if (!install.ok) return { ok: false, error: `生产依赖安装失败：${errorSummary(install)}` }

    const cli = join(dir, "node_modules", "@fxri", "toolkit", "dist", "cli.js")
    if (!existsSync(cli)) return { ok: false, error: `打包制品缺少 ${cli}` }

    // 交互组件加载：历史故障形态就是加载期抛 ESM 导出错误
    const probe = run(node, ["--input-type=module", "-e", "await import('@inquirer/prompts')"], { cwd: dir, env })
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
      const result = run(node, [cli, ...args], { cwd: work, env })
      if (!result.ok) return { ok: false, error: `CLI ${args.join(" ")} 失败：${errorSummary(result)}` }
    }
    return { ok: true }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
const floor = /(\d+)\.(\d+)/.exec(pkg.engines?.node ?? "")
// 只测 engines 承诺支持的大版本：下限上调时更低的版本自动退出矩阵
const matrixMajors = MATRIX_MAJORS.filter((major) => major >= (floor ? Number(floor[1]) : 0))

const { versions, source } = discoverNodeVersions()
console.log(`本地多版本矩阵：Node ${matrixMajors.join("、")}（版本来源：${source || "无"}）`)
if (!source) {
  console.log(`${NO_MANAGER_MESSAGE}，无可测版本（不下载）`)
  process.exit(0)
}

const installed = versions.map((version) => ({ version, ...versionParts(version) }))
const targets = installed.filter((item) => matrixMajors.includes(item.major))
const outside = installed.filter((item) => !matrixMajors.includes(item.major))
const missing = matrixMajors.filter((major) => !targets.some((item) => item.major === major))

for (const item of outside) console.log(`不在矩阵，不测：Node ${item.version}`)
for (const major of missing) console.log(`未安装，仅提示（不下载）：Node ${major}`)
if (targets.length === 0) {
  console.log("矩阵内没有已安装版本，无可测对象")
  process.exit(0)
}

console.log("构建中…")
build()
const packDir = mkdtempSync(join(tmpdir(), "fxts-matrix-pack-"))
const failures = []
try {
  const tarball = pack(packDir)
  console.log(`制品：${tarball}`)
  for (const item of targets) {
    const result = smoke(item.version, tarball)
    console.log(result.ok ? `Node ${item.version} 通过` : `Node ${item.version} 失败：${result.error}`)
    if (!result.ok) failures.push(item.version)
  }
} finally {
  rmSync(packDir, { recursive: true, force: true })
}

if (failures.length > 0) {
  console.error(`矩阵结果：${targets.length} 个已安装版本中 ${failures.length} 个失败（${failures.join("、")}）`)
  process.exit(1)
}
console.log(`矩阵结果：${targets.length} 个已安装版本全部通过`)
