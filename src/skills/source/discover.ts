// 运行时技能目录发现：注册表只能覆盖「已知 agent」，新 agent 的落点靠扫描 home 下的约定形态补齐
// 只读探测：命中即视为候选目标，不写任何目录；是否实际写入由调用方按显式选择决定
import { existsSync, readdirSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { SKILL_ENTRY } from "../types"
import { pathKey } from "./paths"

// 发现结果：name 为目标稳定名（按目录派生），dir 为绝对路径
export interface DiscoveredDir {
  name: string
  dir: string
  label: string
}

// 一级目录黑名单：系统目录与包管理器 / 编辑器缓存，扫描它们既慢也不会产出 agent 技能目录
const SKIP_TOP = new Set([
  "appdata",
  "library",
  "node_modules",
  ".git",
  ".cache",
  ".local",
  ".npm",
  ".pnpm",
  ".pnpm-store",
  ".vscode",
  ".vscode-server",
  ".m2",
  ".gradle",
  ".nuget",
  ".cargo",
  ".rustup",
  ".docker",
  ".ssh",
  "scoop",
  "desktop",
  "documents",
  "downloads",
  "music",
  "pictures",
  "videos",
])

// 子目录列表：目录不可读（权限 / 已删除）时返回空数组，单次探测失败不打断整体解析
function listSubdirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

// 目录是否像技能目录：自身含 SKILL.md，或任一子目录含 SKILL.md（技能按目录平铺）
function looksLikeSkillsDir(dir: string): boolean {
  if (existsSync(join(dir, SKILL_ENTRY))) return true
  return listSubdirs(dir).some((name) => existsSync(join(dir, name, SKILL_ENTRY)))
}

// 目标名派生：取 skills 的上一级目录名，去前导点、转小写，其余非字母数字归一为连字符
export function deriveDiscoveredName(dir: string): string {
  const parent = basename(dirname(dir))
    .replace(/^\./, "")
    .toLowerCase()
  const clean = parent.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return clean && clean !== "skills" ? clean : "skills"
}

// 发现标签：注册表未收录的目录，显示名按目录名 + 来源标注，避免与内置表混淆
export function discoveredLabel(dir: string): string {
  return `${deriveDiscoveredName(dir)}（自动发现）`
}

// 候选目录收集：home/*/skills、home/.config/*/skills、home/.<点目录>/*/skills 三种形态
// 二级形态只进点目录：agent 配置惯用点目录，普通业务目录按 agent 处理会产出大量误报
function candidateDirs(home: string): string[] {
  const dirs: string[] = []
  for (const name of listSubdirs(home)) {
    const top = join(home, name)
    dirs.push(join(top, "skills"))
    if (name === ".config") {
      for (const child of listSubdirs(top)) dirs.push(join(top, child, "skills"))
      continue
    }
    if (!name.startsWith(".") || SKIP_TOP.has(name.toLowerCase())) continue
    for (const child of listSubdirs(top)) dirs.push(join(top, child, "skills"))
  }
  return dirs
}

// 发现入口：跳过已登记路径与黑名单，重名时按稳定顺序加数字后缀
// takenPaths 为注册表与 canonical 已占用的路径（按 pathKey 比较），takenNames 为其目标名
export function discoverSkillDirs(home: string, takenPaths: Set<string>, takenNames: Set<string>): DiscoveredDir[] {
  const out: DiscoveredDir[] = []
  const seenPaths = new Set(takenPaths)
  const usedNames = new Set(takenNames)
  for (const dir of candidateDirs(home)) {
    const key = pathKey(dir)
    if (seenPaths.has(key) || !looksLikeSkillsDir(dir)) continue
    seenPaths.add(key)
    const base = deriveDiscoveredName(dir)
    let name = base
    for (let index = 2; usedNames.has(name) && index < 50; index += 1) name = `${base}-${index}`
    // 后缀耗尽仍重名：跳过该目录，不覆盖既有目标名
    if (usedNames.has(name)) continue
    usedNames.add(name)
    out.push({ name, dir, label: discoveredLabel(dir) })
  }
  return out
}

// 反查发现标签：只按目录形态与派生名给出显示名，不扫盘，供状态报告标注已写入的发现目录
export function discoveredTargetLabel(dir: string): string | null {
  if (basename(dir) !== "skills" || !existsSync(dir)) return null
  return discoveredLabel(dir)
}
