// 能力简报：从规则清单、技能真源、概念目录与命令注册表即时生成，供新会话复读与精简上下文
// 不落盘、不缓存，避免静态能力清单随实现漂移
import { COMMAND_REGISTRY } from "./command-registry"
import { readConceptCatalog } from "./commands/concept"
import { loadRuleset } from "./rules"
import { listPackageSkills } from "./skills"
import { skillSummary } from "./skills/summary"
import { line, style } from "./term-style"

export interface CapabilityRule {
  id: string
  title: string
  summary: string
}

export interface CapabilitySkill {
  name: string
  version: string
  summary: string
}

export interface CapabilityConcept {
  id: string
  name: string
  summary: string
}

// 命令组：顶层命令 + 当前可用子命令（不含旧路径别名）
export interface CapabilityCommandGroup {
  name: string
  subcommands: string[]
}

export interface CapabilityReport {
  rules: CapabilityRule[]
  skills: CapabilitySkill[]
  concepts: CapabilityConcept[]
  commands: CapabilityCommandGroup[]
}

// 构建简报：各段直接读单一真源，字段只做名称与摘要的浅投影
export function buildCapabilityReport(): CapabilityReport {
  const rules = loadRuleset().modules.map((item) => ({ id: item.id, title: item.title, summary: item.summary }))
  const skills = listPackageSkills()
    .map((item) => ({ name: item.name, version: item.version, summary: skillSummary(item.description ?? "") }))
    .sort((left, right) => left.name.localeCompare(right.name))
  const concepts = readConceptCatalog().concepts.map((item) => ({ id: item.id, name: item.name, summary: item.summary }))
  const groups = new Map<string, string[]>()
  for (const entry of COMMAND_REGISTRY) {
    if (entry.stage !== "current" || entry.deprecatesTo) continue
    const [head, ...rest] = entry.path.split(" ")
    if (!head) continue
    if (!groups.has(head)) groups.set(head, [])
    if (rest.length > 0) groups.get(head)?.push(rest.join(" "))
  }
  const commands = [...groups].map(([name, subcommands]) => ({ name, subcommands }))
  return { rules, skills, concepts, commands }
}

// 打印简报：brief 只给名称与版本，摘要模式补一句定位说明
export function printCapabilityReport(report: CapabilityReport, options: { brief?: boolean } = {}): void {
  console.log(`能力简报：规则模块 ${report.rules.length}、技能 ${report.skills.length}、概念 ${report.concepts.length}、命令组 ${report.commands.length}`)

  console.log(`\n规则模块（${report.rules.length}）：`)
  for (const item of report.rules) {
    const detail = options.brief ? "" : `  ${item.summary}`
    console.log(`  ${style.accent(item.id)}｜${item.title}${detail}`)
  }

  console.log(`\n技能（${report.skills.length}）：`)
  for (const item of report.skills) {
    const version = item.version ? ` ${item.version}` : ""
    const detail = options.brief ? "" : `  ${item.summary}`
    console.log(`  ${style.accent(item.name)}${version}${detail}`)
  }

  console.log(`\n概念（${report.concepts.length}）：`)
  for (const item of report.concepts) {
    const detail = options.brief ? "" : `  ${item.summary}`
    console.log(`  ${style.accent(item.id)}｜${item.name}${detail}`)
  }

  console.log(`\n命令组（${report.commands.length}）：`)
  for (const item of report.commands) {
    const sub = item.subcommands.length > 0 ? `：${item.subcommands.join("、")}` : ""
    console.log(`  ${item.name}${sub}`)
  }

  console.log(line.hint("按需深入：toolkit skill list / toolkit concept show <名称|id> / toolkit <命令> --help；本简报不落盘"))
}
