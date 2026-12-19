// 技能现场状态：全局（软链 / 副本）与项目（真源副本 + 薄壳）两面体检，按来源统一呈现
// missing 只表示「已选择但缺失」；未选择且无产物不展示；未选择但有产物单列 installed-unselected，不计入 problems
import { existsSync, lstatSync, readdirSync, readlinkSync } from "node:fs"
import { dirname, isAbsolute, join } from "node:path"
import { compareContractVersion } from "../contract-version"
import {
  buildSkillGateShell,
  buildSkillShell,
  classifyExisting,
  currentSkillShellVersion,
  isSameDir,
  findSkillVersionMismatches,
  isEmptyDir,
  isSkillGateShell,
  isToolkitArtifactLink,
  legacySkillDirLabel,
  listDirEntries,
  pathKey,
  realPath,
  readSkillDescription,
  readSkillShellVersion,
  resolveBuiltinSource,
  resolveCanonicalReaders,
  resolveLocalSource,
  resolveProjectTargets,
  resolveSkillTargets,
  skillTargetLabel,
  skillSourceDir,
  sourceSkillItems,
  stripTailSep,
  toRepoRel,
  type ExistingKind,
} from "./source"
import { projectStateFile, readProjectState, readSkillsState, skillStateFile } from "./state"
import { readDiscoveredScannedAt } from "./source/discover"
import { getHomeDir } from "../config"
import { listTargets, type SkillProjectAdapter } from "../agent/registry"
import { hasProjectSkillAdoption } from "./install/project"
import { resolveSavedProjectSelection, resolveSavedSelection, type SelectionSkill } from "./selection"
import { readProjectSkillsConfig, readSkillsDeliveryConfig, readSkillsInstallConfig } from "./config"
import { resolveDelivery, type DeliveryDecision, type DeliveryMode } from "./delivery"
import { derivePolicyDelivery, loadPolicyDeliveryContext } from "./policy-delivery"
import { resolveGateSetting } from "./gate"
import { readTextFile } from "../read-text"
import {
  AGENT_SKILL_DIRS,
  SKILL_ENTRY,
  type PackageSkill,
  type PendingConvergence,
  type ProjectDirStatus,
  type ProjectItemState,
  type ProjectSkillItem,
  type ProjectStatusReport,
  type SkillItemState,
  type SkillSourceStatus,
  type SkillStateEntry,
  type SkillStateTarget,
  type SkillsStatusReport,
  type SkillStatusItem,
  type SkillTier,
  type TargetStatus,
} from "./types"

// 状态判定所需的技能真源信息：按技能名索引，跨来源唯一（安装时已保证同名报错）
interface SkillRef {
  source: string
  sourceKind: "builtin" | "local"
  version: string
  dir: string
  linkTarget: string
  tier: SkillTier
  // 曾用名：改名后按别名迁移选择集与状态
  previousNames: string[]
  // 技能包旧声明 metadata.gate：false 时退出内容接管，参与分发形态推导
  gate?: boolean
  // 技能包默认分发形态：metadata.delivery
  delivery?: "full" | "gated"
  // 版本取自状态登记（来源真源不可读）：展示层需标注，避免冒充当期真源版本
  fromState?: boolean
}

// 技能名 → 状态条目：同一目标内按名字取登记
function entryMap(target: SkillStateTarget | undefined): Map<string, SkillStateEntry> {
  return new Map((target?.entries ?? []).map((entry) => [entry.name, entry]))
}

// 状态文件里的条目版本：来源已失效时作为版本兜底
function stateVersions(state: ReturnType<typeof readSkillsState>): Map<string, string> {
  const map = new Map<string, string>()
  for (const source of Object.values(state?.sources ?? {})) {
    for (const target of source.targets) {
      for (const entry of target.entries) map.set(entry.name, entry.version)
    }
  }
  return map
}

// 收集状态呈现所需的来源与技能真源：内置源 + 已登记永久来源 + 状态中的临时来源
function collectStatusSources(state: ReturnType<typeof readSkillsState>): { refs: Map<string, SkillRef>; sources: SkillSourceStatus[] } {
  const refs = new Map<string, SkillRef>()
  const sources: SkillSourceStatus[] = []
  const fallbackVersions = stateVersions(state)
  const addSource = (name: string, kind: "builtin" | "local", root: string, version: string, temporary: boolean, skills: PackageSkill[]) => {
    if (sources.some((source) => source.name === name)) return
    sources.push({ name, kind, root, version, temporary, skills: skills.map((skill) => skill.name) })
    for (const item of skills) {
      if (refs.has(item.name)) continue
      refs.set(item.name, {
        source: name,
        sourceKind: kind,
        version: item.version,
        dir: item.dir,
        linkTarget: kind === "builtin" ? join(root, "skills", item.name) : item.dir,
        tier: item.tier,
        previousNames: item.previousNames,
        gate: item.gate,
        delivery: item.delivery,
      })
    }
  }

  const builtin = resolveBuiltinSource()
  addSource(builtin.name, "builtin", builtin.root, builtin.version, false, builtin.skills)
  // 内置源链接锚在 pnpm 稳定入口，不能用包根拼
  for (const item of sourceSkillItems(builtin)) {
    refs.set(item.name, {
      source: item.source,
      sourceKind: item.sourceKind,
      version: item.version,
      dir: item.dir,
      linkTarget: item.linkTarget,
      tier: item.tier,
      previousNames: item.previousNames,
      gate: item.gate,
      delivery: item.delivery,
    })
  }

  const config = readSkillsInstallConfig()
  for (const [name, entry] of Object.entries(config.sources ?? {})) {
    if (sources.some((source) => source.name === name)) continue
    try {
      // 远程来源只读本机缓存，不在 status 时触发克隆
      const location = entry.url ? state?.sources[name]?.root : entry.root
      if (!location) continue
      const source = resolveLocalSource(location, { name, temporary: false })
      addSource(source.name, "local", source.root, source.version, false, source.skills)
    } catch {
      // 失效来源由安装侧告警；状态侧不阻断其余来源
    }
  }

  for (const [name, source] of Object.entries(state?.sources ?? {})) {
    if (sources.some((item) => item.name === name)) continue
    let skills: PackageSkill[] = []
    if (source.root && existsSync(source.root)) {
      try {
        skills = resolveLocalSource(source.root, { name, temporary: source.temporary }).skills
      } catch {
        skills = []
      }
    }
    // 来源不可解析时按状态条目兜底：仍能呈现现场与版本，缺真源无法比对的条目按冲突/悬空上报
    const names = new Set(skills.map((skill) => skill.name))
    for (const target of source.targets) for (const entry of target.entries) names.add(entry.name)
    const synthetic: PackageSkill[] = [...names].map((skillName) => {
      const resolved = skills.find((skill) => skill.name === skillName)
      if (resolved) return resolved
      const dir = source.root ? join(source.root, skillName) : skillName
      return { name: skillName, dir, version: fallbackVersions.get(skillName) ?? "", tier: "optional", requires: [], previousNames: [] }
    })
    addSource(name, source.kind === "builtin" ? "builtin" : "local", source.root, source.version, source.temporary, synthetic)
    // 合成条目的版本来自状态登记：打标，供展示层标注「登记值」
    for (const skill of synthetic) {
      if (skills.some((item) => item.name === skill.name)) continue
      const current = refs.get(skill.name)
      if (current) refs.set(skill.name, { ...current, fromState: true })
    }
    // 兜底条目的链接指向按来源根拼，来源缺失时表现为悬空
    if (synthetic.length > 0 && source.kind !== "builtin") {
      for (const skill of synthetic) {
        const current = refs.get(skill.name)
        if (current) refs.set(skill.name, { ...current, linkTarget: skill.dir })
      }
    }
  }
  return { refs, sources }
}

// 状态侧技能视图 → 选择解析所需结构：与安装侧共用同一份选择口径
function toSelectionSkills(refs: Map<string, SkillRef>): SelectionSkill[] {
  return [...refs.entries()].map(([name, ref]) => ({
    name,
    source: ref.source,
    sourceKind: ref.sourceKind,
    tier: ref.tier,
    previousNames: ref.previousNames,
  }))
}

// 无真源信息时的现场判型：链接按目标是否存在判悬空，实体按目录 / 文件分类
function classifyOrphan(dest: string): ExistingKind {
  let stat
  try {
    stat = lstatSync(dest)
  } catch {
    return "absent"
  }
  if (!stat.isSymbolicLink()) return stat.isDirectory() ? "dir" : "file"
  try {
    const target = readlinkSync(dest)
    const abs = stripTailSep(isAbsolute(target) ? target : join(dirname(dest), target))
    return existsSync(abs) ? "wrong" : "dangling"
  } catch {
    return "dangling"
  }
}

// 状态判定的技能名集合：已选择技能 ∪ 该目标既有登记 ∪ 目录内实际存在的技能
function statusNames(selected: Set<string>, recorded?: SkillStateTarget, present: string[] = []): string[] {
  const names = new Set([...selected, ...(recorded?.entries.map((entry) => entry.name) ?? []), ...present])
  return [...names].sort()
}

// 目录内实际存在的已知技能名
function presentSkillNames(dir: string, known: Set<string>): string[] {
  return listDirEntries(dir)
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => entry.name)
    .filter((name) => known.has(name))
}

// 逐技能判定现场状态：真源形态、是否已选择、目标是否已选择、既有登记四者共同决定
function statusItems(
  dir: string,
  names: string[],
  selected: Set<string>,
  refs: Map<string, SkillRef>,
  decisionOf: (name: string) => DeliveryDecision,
  recorded?: SkillStateTarget,
  targetSelected = true,
): SkillStatusItem[] {
  const entries = entryMap(recorded)
  const items: SkillStatusItem[] = []
  for (const name of names) {
    const ref = refs.get(name)
    const isSelected = selected.has(name)
    const dest = join(dir, name)
    const kind = ref ? classifyExisting(dest, ref.linkTarget, undefined, ref.dir) : classifyOrphan(dest)
    let state: SkillItemState
    if (!targetSelected) {
      // 目标本身未被选中：既有本包产物单列 installed-unselected，缺失不展示；异常现场仍按问题上报
      if (kind === "absent") state = "not-selected"
      else if (kind === "wrong" || kind === "file") state = kind === "wrong" ? "wrong" : "conflict"
      else state = "installed-unselected"
    } else if (kind === "link-ok") state = isSelected ? "link" : "installed-unselected"
    else if (kind === "dangling") state = "dangling"
    else if (kind === "wrong") state = "wrong"
    else if (kind === "file") state = "conflict"
    else if (kind === "dir") {
      // 实体目录按来源分流：状态登记为本包副本 / 闸门壳才叫漂移，未登记的同名目录属用户/上游产物
      const gateFile = join(dest, SKILL_ENTRY)
      let gateContent: string | null = null
      try {
        if (existsSync(gateFile)) gateContent = readTextFile(gateFile)
      } catch {
        gateContent = null
      }
      if (entries.get(name)?.mode === "gate") {
        // 壳文本与当前期望不一致（CLI 升级、描述变更或手改）即视为过期，由 install 按内容比对刷新
        const expected = ref ? buildSkillGateShell(name, readSkillDescription(ref.dir)) : null
        state = gateContent !== null && isSkillGateShell(gateContent) && (expected === null || gateContent === expected) ? "gate" : "gate-drift"
      } else if (ref && existsSync(ref.dir) && isSameDir(ref.dir, dest)) state = isSelected ? "copy" : "installed-unselected"
      else state = entries.get(name)?.mode === "copy" ? "copy-drift" : "conflict"
    } else state = isSelected ? "missing" : "not-selected"
    // 分发形态对齐：只暴露「实际 ≠ 目标」；off 不把无产物算缺失，残留单列待清理
    const decision = decisionOf(name)
    if (decision.mode === "off") {
      if (state === "missing" || state === "not-selected") state = "not-selected"
      else if (state !== "conflict" && state !== "wrong" && state !== "dangling") state = "residue"
    } else if (decision.mode === "gated") {
      if (state === "link" || state === "copy") state = "form-drift"
    } else if (state === "gate" || state === "gate-drift") {
      state = "form-drift"
    }
    if (state !== "not-selected") items.push({ name, state, version: ref?.version ?? "", source: ref?.source ?? "" })
  }
  return items
}

// 现场状态：目标目录存在或状态文件有记录时逐技能判定，供 status 报告悬空 / 指向其他版本 / 副本漂移 / 未选择却已安装等
export function skillsStatus(): SkillsStatusReport {
  const state = readSkillsState()
  const config = readSkillsInstallConfig()
  const gateSetting = resolveGateSetting(config.gate)
  const { refs, sources } = collectStatusSources(state)
  const allNames = [...refs.keys()].sort()
  const mode = config.mode ?? "skills"
  const savedBySource = config.selection
  const selectionSkills = toSelectionSkills(refs)
  // 键存在即已保存（含显式空数组）；空对象视为未保存
  const hasSaved = savedBySource !== undefined && Object.keys(savedBySource).length > 0
  // 已保存名单按曾用名迁移；整份失效时按默认口径重算，与安装侧同口径
  const savedSelection = hasSaved ? resolveSavedSelection(selectionSkills, savedBySource) : undefined
  const selection = savedSelection
    ? (savedSelection.saved ?? [])
    : mode === "package"
      ? []
      : allNames.filter((name) => refs.get(name)!.tier === "core")
  const baseSelected = new Set(selection)
  // 分发形态：与安装共用同一解析器；按本次选择集统计，供状态头部与收敛提示使用
  const deliveryConfig = readSkillsDeliveryConfig("global")
  const policyContext = loadPolicyDeliveryContext()
  const decisionOf = (name: string): DeliveryDecision =>
    resolveDelivery({
      name,
      config: deliveryConfig,
      gate: refs.get(name)?.gate,
      packageDefault: refs.get(name)?.delivery,
      policy: derivePolicyDelivery(name, policyContext),
    })
  const delivery: Record<"full" | "gated" | "off", number> = { full: 0, gated: 0, off: 0 }
  for (const name of selection) delivery[decisionOf(name).mode] += 1
  const savedTargets = config.targets && config.targets.length > 0 ? config.targets : undefined
  const targetSelectedByName = (name: string): boolean => !savedTargets || savedTargets.includes(name)
  const targets = resolveSkillTargets([])
  const nameByDir = new Map(targets.filter((target) => target.name).map((target) => [pathKey(target.dir), target.name]))
  const stateByDir = new Map<string, SkillStateTarget>()
  for (const source of Object.values(state?.sources ?? {})) {
    for (const target of source.targets) {
      // 同一目录可能被多个来源登记（内置源 + 外部来源）：按目录合并条目，避免后登记来源把前者的产物误判为同名冲突
      const key = pathKey(target.dir)
      const existing = stateByDir.get(key)
      stateByDir.set(key, existing ? { ...existing, entries: [...existing.entries, ...target.entries] } : { ...target, entries: [...target.entries] })
    }
  }
  const knownNames = new Set(allNames)

  // 未保存过选择集时（升级前的旧状态）按既有登记视为已选择，避免把历史安装误报成「未选择但已安装」
  const selectedFor = (recorded?: SkillStateTarget): Set<string> =>
    hasSaved ? baseSelected : new Set([...baseSelected, ...(recorded?.entries.map((entry) => entry.name) ?? [])])

  const out: TargetStatus[] = []
  const pendingAgents: Array<{ dir: string; label: string; dirEnv?: string }> = []
  const unselectedAgents: Array<{ name: string; dir: string; label: string }> = []
  // 注册表里的家目录变量：不可用目标按变量名给出定位提示，不再统一叫「未安装」
  const dirEnvByName = new Map(AGENT_SKILL_DIRS.map((agent) => [agent.name, agent.dirEnv]))
  // 已纳入报告的目录，用于循环后补报「状态文件登记但不在解析结果里」的目标
  const resolved = new Set<string>()
  for (const target of targets) {
    const recorded = stateByDir.get(pathKey(target.dir))
    // 发现层目标未写入过时只在报告末尾单列，避免把第三方技能目录混进写入目标清单
    if (target.discovered && !recorded) continue
    if (!target.available && target.kind === "agent") {
      pendingAgents.push({ dir: target.dir, label: target.label, dirEnv: dirEnvByName.get(target.name) })
      continue
    }
    const targetSelected = target.name ? targetSelectedByName(target.name) : true
    // 本机已检测到、但不在长期选择集内：单列提示，避免「装了却收不到技能」无从判断
    if (target.kind === "agent" && !recorded && !targetSelected) {
      unselectedAgents.push({ name: target.name, dir: target.dir, label: target.label })
      continue
    }
    // 主目标即使未创建也要报告（提示执行 install）；agent / custom 目标仅在目录已有内容或有本包记录时展开
    if (target.kind !== "primary" && !recorded && (!target.dirExists || isEmptyDir(target.dir))) continue
    resolved.add(pathKey(target.dir))
    const selected = selectedFor(recorded)
    const items = statusItems(target.dir, statusNames(selected, recorded, presentSkillNames(target.dir, knownNames)), selected, refs, decisionOf, recorded, targetSelected)
    if (!targetSelected && items.length === 0) continue
    out.push({
      dir: target.dir,
      label: target.label,
      kind: target.kind,
      available: target.available,
      dirExists: target.dirExists,
      recorded: Boolean(recorded),
      selected: targetSelected,
      items,
      agents: target.agents,
      shared: target.shared,
    })
  }
  // 补报状态文件登记但本次未解析到的目标（如 --dir 安装后不再传参、agent 目录已被移除）：如实呈现，避免静默丢弃
  const legacyTargets: Array<{ dir: string; label: string }> = []
  for (const target of stateByDir.values()) {
    if (resolved.has(pathKey(target.dir))) continue
    const legacy = legacySkillDirLabel(target.dir)
    if (legacy && existsSync(target.dir)) legacyTargets.push({ dir: target.dir, label: legacy })
    const selected = selectedFor(target)
    const targetName = nameByDir.get(pathKey(target.dir)) ?? ""
    const targetSelected = targetName ? targetSelectedByName(targetName) : true
    const items = statusItems(target.dir, statusNames(selected, target, presentSkillNames(target.dir, knownNames)), selected, refs, decisionOf, target, targetSelected)
    if (!targetSelected && items.length === 0) continue
    out.push({
      dir: target.dir,
      label: legacy ?? (target.label || skillTargetLabel(target.dir) || "自定义 --dir"),
      kind: target.kind === "primary" || target.kind === "agent" ? target.kind : "custom",
      available: true,
      dirExists: existsSync(target.dir),
      recorded: true,
      selected: targetSelected,
      items,
    })
  }

  const pendingStates: SkillItemState[] = ["dangling", "wrong", "copy-drift", "gate-drift", "form-drift", "missing", "residue"]
  const pending: PendingConvergence[] = out.flatMap((target) =>
    target.items
      .filter((item) => pendingStates.includes(item.state))
      .map((item) => {
        const mode = decisionOf(item.name).mode
        return {
          name: item.name,
          dir: target.dir,
          target: mode,
          action: item.state === "residue" ? "clean" : mode === "gated" ? "shell" : "full",
        }
      }),
  )
  // 自定义全局目标：卸载清空后可能回收目录本身，只提示、不改删除行为
  const targetWarnings = out
    .filter((target) => target.kind === "custom")
    .map((target) => ({
      dir: target.dir,
      label: target.label,
      message: `自定义技能目标「${target.dir}」不是内置 agent 目录：卸载清空后可能回收该目录，建议改用专用技能目录`,
    }))
  const packageSkills = [...refs.entries()].map(([name, ref]) => ({ name, dir: ref.dir, version: ref.version, tier: ref.tier, requires: [], previousNames: ref.previousNames }))
  return {
    source: skillSourceDir(),
    skills: allNames,
    skillVersionsFromState: [...refs.entries()].filter(([, ref]) => ref.fromState).map(([name]) => name),
    mode,
    gate: gateSetting.enabled,
    gateRules: gateSetting.rules,
    delivery,
    pending,
    selection,
    targetSelection: savedTargets ?? [],
    sources,
    skillVersions: Object.fromEntries([...refs.entries()].map(([name, ref]) => [name, ref.version])),
    versionMismatches: findSkillVersionMismatches(packageSkills),
    stateFile: skillStateFile(),
    stateExists: Boolean(state),
    targets: out,
    targetWarnings,
    pendingAgents,
    canonicalReaders: resolveCanonicalReaders(),
    discovered: targets
      .filter((target) => target.discovered && !stateByDir.has(pathKey(target.dir)))
      .map((target) => ({ name: target.name, dir: target.dir, label: target.label })),
    // 发现层扫描时点：只读缓存，不触发扫描；无缓存（本次现扫）为 null
    scannedAt: readDiscoveredScannedAt(getHomeDir()),
    unselectedAgents,
    legacyTargets,
  }
}

// ===== 项目侧体检 =====

// 单薄壳状态判定：按目标形态比对期望内容；缺失 → missing，off → not-selected
// 无本包标记 → conflict（他人同名产物）；标记超前 → ready（不降级）；形态不符同样记为 drift
function shellItemState(file: string, skill: { name: string; dir: string }, sourceDir: string, target: DeliveryMode): ProjectItemState {
  if (!existsSync(file)) return target === "off" ? "not-selected" : "missing"
  let actual: string
  try {
    actual = readTextFile(file)
  } catch {
    return "conflict"
  }
  if (target === "gated") {
    if (!isSkillGateShell(actual)) return "drift"
    return actual === buildSkillGateShell(skill.name, readSkillDescription(skill.dir)) ? "ready" : "drift"
  }
  const version = readSkillShellVersion(actual)
  if (version === null) return isSkillGateShell(actual) ? "drift" : "conflict"
  if (compareContractVersion(version, currentSkillShellVersion()) > 0) return "ready"
  return actual === buildSkillShell(skill.name, sourceDir, readSkillDescription(skill.dir)) ? "ready" : "drift"
}

// 项目侧体检：真源副本与各薄壳目录逐技能判定，供人工决定是否重跑 install / init
export function projectSkillsStatus(cwd = process.cwd()): ProjectStatusReport {
  const targets = resolveProjectTargets(cwd)
  const root = targets.root
  // 与 install --check 同口径：无归属账、无项目层选择集即视为未启用项目面
  const enabled = hasProjectSkillAdoption(root)
  const state = readProjectState(root)
  const config = readProjectSkillsConfig(root)
  const { refs, sources } = collectStatusSources(state)
  const allNames = [...refs.keys()].sort()
  const mode = config.mode ?? "skills"
  // 空数组是显式空选择，与未保存区分
  const saved = config.selection !== undefined ? config.selection : undefined
  // 平铺名单按曾用名迁移，外部来源技能默认选中；整份失效时按默认口径重算
  const savedSelection = saved !== undefined ? resolveSavedProjectSelection(toSelectionSkills(refs), saved) : undefined
  // 显式选择（含空数组）按名单取；未保存过时才按模式默认
  const selection = savedSelection
    ? (savedSelection.saved ?? [])
    : mode === "package"
      ? []
      : allNames.filter((name) => refs.get(name)!.tier === "core")
  // 未启用项目面时，默认 core 名单只作启用预览，不参与缺失判定
  const baseSelected = new Set(enabled ? selection : [])
  // 分发形态：项目面读全局 + 项目 + 本地层，与安装共用同一解析器
  const deliveryConfig = readSkillsDeliveryConfig("project", root)
  const policyContext = loadPolicyDeliveryContext(root)
  const decisionOf = (name: string): DeliveryDecision =>
    resolveDelivery({
      name,
      config: deliveryConfig,
      gate: refs.get(name)?.gate,
      packageDefault: refs.get(name)?.delivery,
      policy: derivePolicyDelivery(name, policyContext),
    })
  const delivery: Record<"full" | "gated" | "off", number> = { full: 0, gated: 0, off: 0 }
  for (const name of selection) delivery[decisionOf(name).mode] += 1
  const savedTargets = config.targets && config.targets.length > 0 ? config.targets : undefined
  const targetSelected = (dir: string): boolean => !savedTargets || savedTargets.includes(dir)
  const stateTargets = Object.values(state?.sources ?? {}).flatMap((source) => source.targets)
  // 同一目录可能被多个来源登记（内置源 + 外部来源）：按目录合并条目，避免只看首个来源把其他来源的产物误判为冲突
  const recordedSourceTargets = stateTargets.filter((target) => target.kind === "source" && target.dir === targets.sourceDir)
  const recordedSourceEntries = recordedSourceTargets.flatMap((target) => target.entries)
  const recordedSource: SkillStateTarget | undefined =
    recordedSourceTargets.length > 0 ? { ...recordedSourceTargets[0]!, entries: recordedSourceEntries } : undefined
  const recordedShells = new Map<string, SkillStateTarget>()
  for (const target of stateTargets.filter((item) => item.kind === "shell")) {
    const existing = recordedShells.get(target.dir)
    if (existing) existing.entries.push(...target.entries)
    else recordedShells.set(target.dir, { ...target, entries: [...target.entries] })
  }
  const sourceRecorded = new Set(recordedSourceEntries.map((entry) => entry.name))
  const knownNames = new Set(allNames)
  // 未保存过选择集时（升级前的旧归属账）按既有登记视为已选择
  const selectedFor = (names: Set<string>): Set<string> => (saved === undefined ? new Set([...baseSelected, ...names]) : baseSelected)

  // 真源目录：缺失 / 内容一致 / 有归属记录但被改动（漂移） / 无记录的同名目录（冲突）
  const sourceSelected = selectedFor(sourceRecorded)
  const sourceNames = statusNames(sourceSelected, recordedSource, presentSkillNames(join(root, targets.sourceDir), knownNames))
  const sourceItems: ProjectSkillItem[] = []
  for (const name of sourceNames) {
    const ref = refs.get(name)
    const dest = join(root, targets.sourceDir, name)
    const targetMode = decisionOf(name).mode
    let stateName: ProjectItemState
    if (targetMode === "off") {
      // off 不要求真源副本：缺失不算问题，已有副本单列残留
      stateName = existsSync(dest) ? "residue" : "not-selected"
    } else if (!existsSync(dest)) stateName = sourceSelected.has(name) ? "missing" : "not-selected"
    else if (ref && isSameDir(ref.dir, dest)) stateName = sourceSelected.has(name) ? "ready" : "installed-unselected"
    else stateName = sourceRecorded.has(name) ? "drift" : "conflict"
    if (stateName !== "not-selected") sourceItems.push({ name, state: stateName, version: ref?.version ?? "", source: ref?.source ?? "" })
  }
  const projectTargetByPath = new Map(listTargets<SkillProjectAdapter>("skillProject").map((target) => [target.path, target]))
  const dirMeta = (dir: string): { agents?: string[]; shared?: boolean } => {
    const target = projectTargetByPath.get(dir)
    return target ? { agents: target.agents, shared: target.shared } : {}
  }
  const dirs: ProjectDirStatus[] = [{ dir: targets.sourceDir, kind: "source", selected: true, items: sourceItems, ...dirMeta(targets.sourceDir) }]

  // 单薄壳目录逐技能判定：目标未选中时既有产物单列 installed-unselected，缺失不展示
  const shellStatus = (dir: string, recorded?: SkillStateTarget): ProjectDirStatus => {
    const dirSelected = targetSelected(dir)
    const recordedNames = new Set(recorded?.entries.map((entry) => entry.name) ?? [])
    const shellSelected = selectedFor(recordedNames)
    const items: ProjectSkillItem[] = []
    for (const name of statusNames(shellSelected, recorded, presentSkillNames(join(root, dir), knownNames))) {
      const ref = refs.get(name)
      let stateName: ProjectItemState
      if (!ref) stateName = "conflict"
      else {
        const file = join(root, dir, name, SKILL_ENTRY)
        const targetMode = decisionOf(name).mode
        stateName = shellItemState(file, { name, dir: ref.dir }, targets.sourceDir, targetMode)
        // 无标记但本包曾登记：视为被外部改动（漂移）而非陌生同名产物
        if (stateName === "conflict" && recordedNames.has(name)) stateName = "drift"
        // off 不要求薄壳：已有本包产物单列残留，交由 install --prune 清理
        if (targetMode === "off" && (stateName === "ready" || stateName === "drift")) stateName = "residue"
        if (!dirSelected) {
          if (stateName === "missing") stateName = "not-selected"
          else if (stateName === "ready" || stateName === "drift") stateName = "installed-unselected"
        } else {
          if (stateName === "ready" && !shellSelected.has(name)) stateName = "installed-unselected"
          if (stateName === "missing" && !shellSelected.has(name)) stateName = "not-selected"
        }
      }
      if (stateName !== "not-selected") items.push({ name, state: stateName, version: ref?.version ?? "", source: ref?.source ?? "" })
    }
    return { dir, kind: "shell", selected: dirSelected, items, ...dirMeta(dir) }
  }

  for (const dir of targets.shellDirs) dirs.push(shellStatus(dir, recordedShells.get(dir)))
  // 已从选择集移除、但归属账仍有登记的薄壳目录：如实补报，避免静默丢弃
  const shellDirSet = new Set(targets.shellDirs)
  for (const [dir, recorded] of recordedShells) {
    if (shellDirSet.has(dir) || !existsSync(join(root, dir))) continue
    const status = shellStatus(dir, recorded)
    if (status.items.length > 0) dirs.push(status)
  }

  const pendingStates: ProjectItemState[] = ["drift", "missing", "residue"]
  const pending: PendingConvergence[] = dirs.flatMap((target) =>
    target.items
      .filter((item) => pendingStates.includes(item.state))
      .map((item) => {
        const mode = decisionOf(item.name).mode
        return {
          name: item.name,
          dir: target.dir,
          target: mode,
          action: item.state === "residue" ? "clean" : target.kind === "source" || mode !== "gated" ? "full" : "shell",
        }
      }),
  )
  const packageSkills = [...refs.entries()].map(([name, ref]) => ({ name, dir: ref.dir, version: ref.version, tier: ref.tier, requires: [], previousNames: ref.previousNames }))
  return {
    root,
    sourceDir: targets.sourceDir,
    skills: allNames,
    skillVersionsFromState: [...refs.entries()].filter(([, ref]) => ref.fromState).map(([name]) => name),
    mode,
    delivery,
    pending,
    selection,
    targetSelection: savedTargets ?? [],
    sources,
    skillVersions: Object.fromEntries([...refs.entries()].map(([name, ref]) => [name, ref.version])),
    versionMismatches: findSkillVersionMismatches(packageSkills),
    stateFile: toRepoRel(root, projectStateFile(root)),
    stateExists: Boolean(state),
    enabled,
    dirs,
    missingDirs: targets.missingDirs,
  }
}

// ===== 文本层补充视图（不进 JSON 报告契约） =====

// 来源内存在但不在选择集的技能：供 status 一行汇总，避免改名 / 新增后静默不可见
// 入参只依赖 sources 与 selection，全局面与项目面报告结构均可直接传入
export function findUnselectedSkills(report: {
  sources: Array<{ name: string; skills: string[] }>
  selection: string[]
}): Array<{ source: string; names: string[] }> {
  const selected = new Set(report.selection)
  const out: Array<{ source: string; names: string[] }> = []
  for (const source of report.sources) {
    const names = source.skills.filter((name) => !selected.has(name)).sort()
    if (names.length > 0) out.push({ source: source.name, names })
  }
  return out
}

// 疑似残留：未在任何来源或登记里的本工具形态链接（指向技能源缓存或本包技能目录）
// 扫描范围含报告未展开的目标（未选择且无已知条目），否则改名残留会因目标被折叠而漏检；只报告不删除
export function findStaleArtifacts(report: SkillsStatusReport): Array<{ name: string; dir: string }> {
  const known = new Set(report.skills)
  for (const target of report.targets) for (const item of target.items) known.add(item.name)
  // 目录按真实路径合并：状态账里的旧写法（尾分隔符 / 大小写）与 junction 别名可能指向同一物理目录，不合并会把同一残留重复列出
  const dirs = new Map<string, string>()
  const remember = (dir: string): void => {
    const key = pathKey(realPath(dir))
    if (!dirs.has(key)) dirs.set(key, dir)
  }
  for (const target of report.targets) remember(target.dir)
  for (const target of resolveSkillTargets()) if (target.dirExists) remember(target.dir)
  const out: Array<{ name: string; dir: string }> = []
  for (const dir of dirs.values()) {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (known.has(entry.name)) continue
      if (!isToolkitArtifactLink(join(dir, entry.name))) continue
      out.push({ name: entry.name, dir })
    }
  }
  return out
}

// 项目面曾用名视图：旧名 → 现用名；只读项目归属账与已登记来源（不触发远程刷新），供文本层给出改名指引
export function findProjectRenamedArtifacts(report: ProjectStatusReport): Record<string, string> {
  const state = readProjectState(report.root)
  const { refs } = collectStatusSources(state)
  const map: Record<string, string> = {}
  for (const [name, ref] of refs) {
    for (const old of ref.previousNames) map[old] = name
  }
  return map
}
