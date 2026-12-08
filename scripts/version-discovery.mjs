// 本地 Node 版本发现：依次尝试 fnm / nvm / volta / asdf 命令，再回退各管理器的常见安装目录
// 纯函数 + 注入式执行与文件系统，供 smoke-versions.mjs 与单测共用；全程只读，绝不安装或切换 Node
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

// 命令与目录都找不到时的统一提示，避免调用方各自措辞
export const NO_MANAGER_MESSAGE = "未发现可用 Node 版本管理器"

// 管理器命令：按顺序尝试，前一个不可用或没有版本输出时再看下一个
export const MANAGERS = [
  { label: "fnm list", command: "fnm", args: ["list"] },
  { label: "nvm list", command: "nvm", args: ["list"] },
  { label: "volta list node", command: "volta", args: ["list", "node"] },
  { label: "asdf list nodejs", command: "asdf", args: ["list", "nodejs"] },
]

// 各管理器的目录布局：roots 给候选根目录，versions 是版本目录的父目录，binary 返回相对根目录的可执行文件路径
// nvm 分 Windows / POSIX 两种布局（版本目录层级与可执行文件位置不同），其余管理器统一布局
export const LAYOUTS = [
  {
    label: "fnm 版本目录",
    roots: (env, home) => [
      env.FNM_DIR,
      env.APPDATA ? join(env.APPDATA, "fnm") : "",
      join(home, ".fnm"),
      join(home, ".local", "share", "fnm"),
    ],
    versions: "node-versions",
    binary: (version, platform) =>
      join("node-versions", `v${version}`, "installation", platform === "win32" ? "node.exe" : join("bin", "node")),
  },
  {
    label: "nvm 版本目录",
    roots: (env) => [env.NVM_HOME, env.APPDATA ? join(env.APPDATA, "nvm") : ""],
    versions: "",
    binary: (version) => join(`v${version}`, "node.exe"),
  },
  {
    label: "nvm 版本目录",
    roots: (env, home) => [env.NVM_DIR, join(home, ".nvm")],
    versions: join("versions", "node"),
    binary: (version, platform) => join("versions", "node", `v${version}`, platform === "win32" ? "node.exe" : join("bin", "node")),
  },
  {
    label: "volta 版本目录",
    roots: (env, home) => [
      env.VOLTA_HOME,
      env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "Volta") : "",
      join(home, ".volta"),
    ],
    versions: join("tools", "image", "node"),
    binary: (version, platform) =>
      join("tools", "image", "node", version, platform === "win32" ? "node.exe" : join("bin", "node")),
  },
  {
    label: "asdf 版本目录",
    roots: (env, home) => [env.ASDF_DATA_DIR, join(home, ".asdf")],
    versions: join("installs", "nodejs"),
    binary: (version, platform) => join("installs", "nodejs", version, platform === "win32" ? "node.exe" : join("bin", "node")),
  },
]

// 剥掉管理器输出里的 ANSI 颜色，避免版本号带控制字符；ESC 用字符码拼接，规避正则控制字符告警
const ANSI_PATTERN = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g")

// 从任意管理器输出来收集版本号：兼容 `v18.17.0` 与裸 `18.17.0`（nvm / volta / asdf 写法不一），
// 星号、default 标记、空行与提示文本自然跳过，同一版本只保留一次
export function parseNodeVersions(text) {
  const versions = new Set()
  const plain = String(text ?? "").replace(ANSI_PATTERN, "")
  for (const matched of plain.matchAll(/(?<![\d.])v?(\d+)\.(\d+)\.(\d+)(?![\d.])/g)) {
    versions.add(`${matched[1]}.${matched[2]}.${matched[3]}`)
  }
  return [...versions]
}

export function versionParts(version) {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map((part) => Number(part))
  return { major, minor, patch }
}

export function compareVersions(left, right) {
  const [a, b] = [versionParts(left), versionParts(right)]
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch
}

// 默认命令执行：只读列出，命令不存在或非零退出都视为该管理器不可用
function defaultRun(command, args, { shell }) {
  const result = spawnSync(command, args, { encoding: "utf8", shell, stdio: ["ignore", "pipe", "pipe"] })
  return {
    ok: !result.error && result.status === 0,
    output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
  }
}

// 候选根目录去空去重，避免同一位置被环境变量与默认值重复扫描
function rootCandidates(layout, env, home) {
  return [...new Set(layout.roots(env, home).filter(Boolean))]
}

// 扫描目录布局：版本目录名兼容带 v 与裸版本号，读不到的目录直接跳过
function scanLayout(layout, env, home, readDir) {
  const versions = []
  for (const root of rootCandidates(layout, env, home)) {
    let entries = []
    try {
      entries = readDir(join(root, layout.versions))
    } catch {
      continue
    }
    for (const entry of entries) {
      const matched = /^v?(\d+\.\d+\.\d+)$/.exec(String(entry))
      if (matched) versions.push(matched[1])
    }
  }
  return versions
}

/**
 * 发现本机已装 Node 版本：先按顺序尝试管理器命令，全部不可用时回退常见安装目录。
 * @param {object} [options] 注入点，测试用；生产直接使用默认实现
 * @param {Function} [options.run] 命令执行函数，返回 { ok, output }
 * @param {Function} [options.readDir] 目录读取函数
 * @param {object} [options.env] 环境变量
 * @param {string} [options.home] 用户主目录
 * @param {string} [options.platform] 平台标识
 * @return {{versions: string[], source: string}} 已装版本（升序）与来源；都没有时 source 为空串
 */
export function discoverNodeVersions(options = {}) {
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const platform = options.platform ?? process.platform
  const readDir = options.readDir ?? readdirSync
  const run = options.run ?? defaultRun

  for (const manager of MANAGERS) {
    const result = run(manager.command, manager.args, { shell: platform === "win32" })
    if (!result?.ok) continue
    const versions = parseNodeVersions(result.output)
    if (versions.length > 0) return { versions: versions.sort(compareVersions), source: manager.label }
  }

  const versions = new Set()
  const sources = []
  for (const layout of LAYOUTS) {
    const found = scanLayout(layout, env, home, readDir)
    if (found.length === 0) continue
    sources.push(layout.label)
    for (const version of found) versions.add(version)
  }
  return { versions: [...versions].sort(compareVersions), source: [...new Set(sources)].join("、") }
}

/**
 * 定位指定版本的 Node 可执行文件：只按已装目录查找，不触发安装或版本切换。
 * @param {string} version 版本号（不带 v）
 * @param {object} [options] 注入点，测试用
 * @return {string|null} 可执行文件绝对路径；找不到返回 null
 */
export function findNodeBinary(version, options = {}) {
  const env = options.env ?? process.env
  const home = options.home ?? homedir()
  const platform = options.platform ?? process.platform
  const exists = options.exists ?? existsSync

  for (const layout of LAYOUTS) {
    for (const root of rootCandidates(layout, env, home)) {
      const candidate = join(root, layout.binary(version, platform))
      if (exists(candidate)) return candidate
    }
  }
  return null
}
