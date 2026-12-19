// 项目公约只读兜底指针：按显式指定的 agent 写入最小指针，供未安装技能的协作者读取
import { existsSync, mkdirSync, realpathSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { readTextFile } from "../read-text"
import { writeFileAtomic } from "../write-atomic"
import { upsertBlock } from "../workspace/shell"
import { AGENT_SKILL_DIRS } from "../skill/types"
import targets from "../../schemas/charter-pointer-targets.json"

export const CHARTER_POINTER_START = "<!-- toolkit-charter-pointer:start -->"
export const CHARTER_POINTER_END = "<!-- toolkit-charter-pointer:end -->"
export const CHARTER_POINTER_SCHEMA_VERSION = "1.0"

export type CharterPointerTargetType = "block" | "file" | "render" | "manual"

export interface CharterPointerTargetDef {
  agent: string
  type: CharterPointerTargetType
  path: string
  header?: string
  detect?: string[]
  note?: string
}

export interface CharterPointerTarget extends CharterPointerTargetDef {
  label: string
  absolutePath: string
}

export interface CharterPointerSyncItem {
  agent: string
  agents: string[]
  path: string
  action: "create" | "update" | "unchanged" | "manual" | "conflict" | "error"
  message?: string
}

export interface CharterPointerSyncReport {
  mode: "sync"
  target: string
  charterRoot: string
  dryRun: boolean
  items: CharterPointerSyncItem[]
  written: number
  skipped: number
  failed: number
}

export interface CharterPointerInspectItem {
  agent: string
  agents: string[]
  path: string
  status: "synced" | "drift" | "missing" | "manual" | "conflict" | "error"
  message?: string
}

export interface CharterPointerInspectReport {
  mode: "check"
  target: string
  charterRoot: string | null
  enabled: boolean
  agents: CharterPointerInspectItem[]
  drift: CharterPointerInspectItem[]
}

export interface CharterPointerSyncOptions {
  agents: string[]
  dryRun?: boolean
}

export interface CharterPointerInspectOptions {
  agents?: string[]
}

export class CharterPointerError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

// 渲染最小指针：触发式文案（触发条件 + 读取顺序 + 不适用于），点名技能与兜底读法，不复制技能正文、不写 toolkit 版本
export function renderCharterPointer(eol = "\n"): string {
  return [
    CHARTER_POINTER_START,
    `schemaVersion: ${CHARTER_POINTER_SCHEMA_VERSION}`,
    "",
    "> 项目公约读取（兜底）：在本项目内进行任何阅读、搜索、查询、执行命令、评估、出方案或改动文件之前，先读取项目公约。",
    "> 读取顺序：先检测 `fxri-base-charter` 技能是否存在；存在则按该技能路由读取；不存在时才直接读 `.toolkit/charter/index.md`（纯 Markdown，无需安装工具即可阅读），命中哪条读对应分册，无命中即止；祖先目录有同名索引时外层到内层叠加，冲突取最内层。",
    "> 不适用于：不属于任何项目的一次性问答与纯闲聊。",
    "> （由 toolkit 生成，勿手改区块内内容）",
    CHARTER_POINTER_END,
  ].join(eol)
}

// 统计标记出现次数：标记成对校验用
function countOccurrences(text: string, marker: string): number {
  let count = 0
  let from = 0
  for (;;) {
    const at = text.indexOf(marker, from)
    if (at === -1) return count
    count += 1
    from = at + marker.length
  }
}

// 共享入口前置合并：无区块时置于文件顶部，已有区块原位更新；保留区块外用户内容与行尾
function mergeSharedBlock(
  text: string,
  block: string,
  startMarker: string,
  endMarker: string,
): { content: string; action: "created" | "prepended" | "updated" | "unchanged" } {
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const normalized = block.replace(/\r?\n/g, eol)
  if (text.trim() === "") return { content: `${normalized}${eol}`, action: "created" }
  const starts = countOccurrences(text, startMarker)
  const ends = countOccurrences(text, endMarker)
  if (starts === 0 && ends === 0) return { content: `${normalized}${eol}${eol}${text}`, action: "prepended" }
  if (starts !== 1 || ends !== 1) throw new CharterPointerError("区块标记不成对，请先手工清理后再运行")
  const start = text.indexOf(startMarker)
  const end = text.indexOf(endMarker)
  if (end < start) throw new CharterPointerError("区块标记顺序异常，请先手工清理后再运行")
  const before = text.slice(0, start)
  const after = text.slice(end + endMarker.length)
  if (before.trim() !== "") {
    // 区块不在文件顶部：移到顶部，保留其余用户内容
    const rest = `${before}${after}`.replace(/^(?:\r?\n)+/, "")
    return { content: `${normalized}${eol}${eol}${rest}`, action: "updated" }
  }
  const content = `${normalized}${after}`
  return { content, action: content === text ? "unchanged" : "updated" }
}

// 读取并校验项目级 agent 入口目录：只作目录，不默认全写
export function loadCharterPointerTargets(): CharterPointerTargetDef[] {
  const parsed = targets as unknown
  if (!isRecord(parsed) || parsed.schemaVersion !== CHARTER_POINTER_SCHEMA_VERSION || !Array.isArray(parsed.targets)) {
    throw new CharterPointerError(`项目公约指针目标表格式不合法（schemaVersion 须为 ${CHARTER_POINTER_SCHEMA_VERSION}）`)
  }
  const knownAgents = new Set(AGENT_SKILL_DIRS.map((agent) => agent.name))
  const seenAgents = new Set<string>()
  const defs: CharterPointerTargetDef[] = []
  for (const [index, item] of parsed.targets.entries()) {
    if (!isRecord(item)) throw new CharterPointerError(`项目公约指针目标表第 ${index + 1} 条不是对象`)
    const agent = typeof item.agent === "string" ? item.agent.trim() : ""
    const type = item.type
    const path = typeof item.path === "string" ? item.path.trim() : ""
    if (!agent) throw new CharterPointerError(`项目公约指针目标表第 ${index + 1} 条缺少 agent`)
    if (!knownAgents.has(agent)) throw new CharterPointerError(`项目公约指针目标表引用了未登记的 agent「${agent}」`)
    if (seenAgents.has(agent)) throw new CharterPointerError(`项目公约指针目标表 agent「${agent}」重复登记`)
    if (type !== "block" && type !== "file" && type !== "render" && type !== "manual") {
      throw new CharterPointerError(`项目公约指针目标表 agent「${agent}」的 type 须为 block / file / render / manual`)
    }
    if (type !== "manual") {
      if (!path) throw new CharterPointerError(`项目公约指针目标表 agent「${agent}」缺少 path`)
      if (isAbsolute(path) || path.startsWith("..")) {
        throw new CharterPointerError(`项目公约指针目标表 agent「${agent}」的 path 须为仓库根相对路径`)
      }
    }
    const header = typeof item.header === "string" && item.header.trim() !== "" ? item.header : undefined
    const detect = Array.isArray(item.detect)
      ? item.detect.filter((value): value is string => typeof value === "string" && value.trim() !== "")
      : undefined
    const note = typeof item.note === "string" && item.note.trim() !== "" ? item.note : undefined
    seenAgents.add(agent)
    defs.push({ agent, type, path, header, detect, note })
  }
  return defs
}

// 起点目录：目标是目录取自身，是文件取父目录；不存在时取父目录
function resolveStartDir(target: string): string {
  const abs = resolve(target)
  try {
    if (existsSync(abs)) {
      const real = realpathSync(abs)
      return statSync(real).isDirectory() ? real : dirname(real)
    }
  } catch {
    // 无法归一按父目录继续
  }
  const parent = dirname(abs)
  try {
    return existsSync(parent) ? realpathSync(parent) : parent
  } catch {
    return parent
  }
}

// 查找目标路径最近的当前形态公约根：向上直到用户主目录或文件系统根
export function findCharterRoot(target = process.cwd()): string | null {
  let cur = resolveStartDir(target)
  const home = resolve(homedir())
  for (;;) {
    if (existsSync(join(cur, ".toolkit", "charter", "index.md"))) return cur
    if (cur === home) break
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return null
}

// 旧载体探测：仅用于提示先迁移，不写死指针
function hasLegacyCharter(target: string): boolean {
  let cur = resolveStartDir(target)
  const home = resolve(homedir())
  for (;;) {
    for (const base of [join(cur, ".tasks"), join(cur, ".toolkit", "task")]) {
      if (existsSync(join(base, "conventions", "index.md")) || existsSync(join(base, "conventions.md"))) return true
    }
    if (cur === home) break
    const parent = dirname(cur)
    if (parent === cur) break
    cur = parent
  }
  return false
}

// 列出全部目标：label 取 agent 登记表，absolutePath 按公约根解析
export function listCharterPointerTargets(charterRoot: string): CharterPointerTarget[] {
  return loadCharterPointerTargets().map((def) => ({
    ...def,
    label: AGENT_SKILL_DIRS.find((agent) => agent.name === def.agent)?.label ?? def.agent,
    absolutePath: def.type === "manual" ? "" : join(charterRoot, ...def.path.split("/")),
  }))
}

// 解析显式指定的 agent：未知 agent 一次列全可用项
function resolveRequestedTargets(charterRoot: string, agents: string[]): CharterPointerTarget[] {
  const all = listCharterPointerTargets(charterRoot)
  const byAgent = new Map(all.map((target) => [target.agent, target]))
  const selected: CharterPointerTarget[] = []
  const unknown: string[] = []
  for (const name of [...new Set(agents)]) {
    const target = byAgent.get(name)
    if (!target) unknown.push(name)
    else selected.push(target)
  }
  if (unknown.length > 0) {
    throw new CharterPointerError(`未知 agent：${unknown.join("、")}；可用：${all.map((target) => target.agent).join("、")}`)
  }
  return selected
}

// 同路径多 agent 去重：只写一次，保留全部 agent 名
function groupByPath(targets: CharterPointerTarget[]): Array<{ path: string; agents: string[]; target: CharterPointerTarget }> {
  const groups = new Map<string, { path: string; agents: string[]; target: CharterPointerTarget }>()
  for (const target of targets) {
    const key = target.type === "manual" ? `manual:${target.agent}` : target.path
    const existing = groups.get(key)
    if (existing) existing.agents.push(target.agent)
    else groups.set(key, { path: target.path, agents: [target.agent], target })
  }
  return [...groups.values()]
}

// 按显式指定的 agent 写入兜底指针；不自动创建、不默认全写
export function syncCharterPointers(target: string, options: CharterPointerSyncOptions): CharterPointerSyncReport {
  const charterRoot = findCharterRoot(target)
  if (!charterRoot) {
    if (hasLegacyCharter(target)) {
      throw new CharterPointerError("发现旧版公约载体，请先运行 toolkit charter upgrade 迁移，再写入兜底指针")
    }
    throw new CharterPointerError("未找到项目公约（.toolkit/charter/index.md）；请先运行 toolkit charter init --dir <目录>")
  }
  if (options.agents.length === 0) throw new CharterPointerError("未指定 agent；请用 --agent <name> 或 --agents <names>")
  const selected = resolveRequestedTargets(charterRoot, options.agents)
  const groups = groupByPath(selected)
  const items: CharterPointerSyncItem[] = []
  let written = 0
  let skipped = 0
  let failed = 0
  for (const group of groups) {
    const { target: def, agents } = group
    if (def.type === "manual") {
      items.push({
        agent: def.agent,
        agents,
        path: "",
        action: "manual",
        message: def.note ?? "无文件入口，手动读取 .toolkit/charter/index.md",
      })
      skipped += 1
      continue
    }
    const file = def.absolutePath
    const exists = existsSync(file)
    const current = exists ? readTextFile(file) : ""
    const hasMarker = current.includes(CHARTER_POINTER_START)
    try {
      if ((def.type === "file" || def.type === "render") && exists && !hasMarker) {
        items.push({
          agent: def.agent,
          agents,
          path: def.path,
          action: "conflict",
          message: "文件已存在且非本工具生成，未覆盖",
        })
        failed += 1
        continue
      }
      const eol = current.includes("\r\n") ? "\r\n" : "\n"
      const header = def.header ? def.header.replace(/\n/g, eol) : undefined
      const block = renderCharterPointer(eol)
      let next: string
      let action: "create" | "update" | "unchanged"
      if (!exists) {
        next = def.type === "render" && header ? `${header}${eol}${eol}${block}${eol}` : `${block}${eol}`
        action = "create"
      } else {
        const merged = def.type === "block"
          ? mergeSharedBlock(current, block, CHARTER_POINTER_START, CHARTER_POINTER_END)
          : upsertBlock(current, block, CHARTER_POINTER_START, CHARTER_POINTER_END)
        next = merged.content
        if (def.type === "render" && header && !next.startsWith(header)) {
          next = `${header}${eol}${eol}${next}`
        }
        action = merged.action === "unchanged" ? "unchanged" : "update"
      }
      if (action === "unchanged") {
        items.push({ agent: def.agent, agents, path: def.path, action })
        skipped += 1
        continue
      }
      if (!options.dryRun) {
        mkdirSync(dirname(file), { recursive: true })
        writeFileAtomic(file, next)
        written += 1
      }
      items.push({ agent: def.agent, agents, path: def.path, action })
    } catch (error) {
      items.push({ agent: def.agent, agents, path: def.path, action: "error", message: (error as Error).message })
      failed += 1
    }
  }
  return {
    mode: "sync",
    target: resolve(target),
    charterRoot,
    dryRun: Boolean(options.dryRun),
    items,
    written,
    skipped,
    failed,
  }
}

// 只读检测：未指定 agent 时只检查已启用（存在标记）的指针；指定时逐项检查缺失与漂移
export function inspectCharterPointers(target: string, options: CharterPointerInspectOptions = {}): CharterPointerInspectReport {
  const charterRoot = findCharterRoot(target)
  if (!charterRoot) {
    return { mode: "check", target: resolve(target), charterRoot: null, enabled: false, agents: [], drift: [] }
  }
  const all = listCharterPointerTargets(charterRoot)
  const requested = options.agents && options.agents.length > 0 ? resolveRequestedTargets(charterRoot, options.agents) : all
  const groups = groupByPath(requested)
  const agents: CharterPointerInspectItem[] = []
  const drift: CharterPointerInspectItem[] = []
  let enabled = false
  for (const group of groups) {
    const { target: def, agents: agentNames } = group
    if (def.type === "manual") {
      if (options.agents && options.agents.length > 0) {
        agents.push({
          agent: def.agent,
          agents: agentNames,
          path: "",
          status: "manual",
          message: def.note ?? "无文件入口，手动读取 .toolkit/charter/index.md",
        })
      }
      continue
    }
    const file = def.absolutePath
    const exists = existsSync(file)
    const current = exists ? readTextFile(file) : ""
    const hasMarker = current.includes(CHARTER_POINTER_START)
    if (!hasMarker) {
      if (options.agents && options.agents.length > 0) {
        const item: CharterPointerInspectItem = {
          agent: def.agent,
          agents: agentNames,
          path: def.path,
          status: "missing",
          message: "缺少 toolkit-charter-pointer 区块",
        }
        agents.push(item)
        drift.push(item)
      }
      continue
    }
    enabled = true
    try {
      const eol = current.includes("\r\n") ? "\r\n" : "\n"
      const header = def.header ? def.header.replace(/\n/g, eol) : undefined
      const merged = def.type === "block"
        ? mergeSharedBlock(current, renderCharterPointer(eol), CHARTER_POINTER_START, CHARTER_POINTER_END)
        : upsertBlock(current, renderCharterPointer(eol), CHARTER_POINTER_START, CHARTER_POINTER_END)
      const headerMissing = Boolean(def.type === "render" && header && !current.startsWith(header))
      const synced = merged.action === "unchanged" && !headerMissing
      const item: CharterPointerInspectItem = {
        agent: def.agent,
        agents: agentNames,
        path: def.path,
        status: synced ? "synced" : "drift",
        message: synced ? undefined : headerMissing ? "缺少渲染头" : "区块内容与当前版本不一致",
      }
      agents.push(item)
      if (!synced) drift.push(item)
    } catch (error) {
      const item: CharterPointerInspectItem = {
        agent: def.agent,
        agents: agentNames,
        path: def.path,
        status: "error",
        message: (error as Error).message,
      }
      agents.push(item)
      drift.push(item)
    }
  }
  return { mode: "check", target: resolve(target), charterRoot, enabled, agents, drift }
}
