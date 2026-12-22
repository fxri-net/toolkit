// 命令注册表覆盖校验：注册表是机器可读的结构真源，必须与真实命令树逐路径一致（含隐藏命令，不含 help）
import { Command } from "commander"
import { describe, expect, it } from "vitest"
import { COMMAND_REGISTRY, SELF_HEAL_COMMANDS, resolveCommandPath } from "../../command-registry"
import { registerStatusCommands } from "../../commands/status"
import { registerWorkspaceCommands } from "../../commands/workspace"
import { registerSetupCommands } from "../../commands/setup"
import { registerUpgradeCommands } from "../../commands/upgrade"
import { registerSkillsCommands } from "../../commands/skill"
import { registerTasksCommands } from "../../commands/task"
import { registerTrashCommands } from "../../commands/trash"
import { registerCleanCommands } from "../../commands/clean"
import { registerConceptCommands } from "../../commands/concept"
import { registerCapabilityCommands } from "../../commands/capability"
import { registerChangelogCommands } from "../../commands/release"
import { registerCharterCommands } from "../../commands/charter"
import { registerConfigCommands } from "../../commands/config"
import { registerDocsCommands } from "../../commands/docs"
import { registerPrivacyCommands } from "../../commands/privacy"
import { registerRulesCommands } from "../../commands/rule"
import { registerScopeCommands } from "../../commands/scope"
import { registerUsageCommands } from "../../usage/commands"

// 与 cli-main 相同的注册顺序；只建命令树，不解析 argv
function buildProgram(): Command {
  const program = new Command().name("toolkit")
  registerStatusCommands(program, "0.0.0")
  registerWorkspaceCommands(program)
  registerSetupCommands(program)
  registerUpgradeCommands(program)
  registerTrashCommands(program)
  registerCleanCommands(program)
  registerConceptCommands(program)
  registerCapabilityCommands(program)
  registerSkillsCommands(program)
  registerCharterCommands(program)
  registerConfigCommands(program)
  registerDocsCommands(program)
  registerPrivacyCommands(program)
  registerTasksCommands(program)
  registerChangelogCommands(program)
  registerRulesCommands(program)
  registerScopeCommands(program)
  registerUsageCommands(program)
  return program
}

// 递归收集命令路径：根命令名与各域自动挂载的 help 子命令不计入
function collectPaths(cmd: Command, prefix = ""): string[] {
  const paths: string[] = []
  for (const sub of cmd.commands) {
    const path = prefix ? `${prefix} ${sub.name()}` : sub.name()
    if (sub.name() !== "help") paths.push(path)
    paths.push(...collectPaths(sub, path))
  }
  return paths
}

describe("命令注册表覆盖", () => {
  it("注册表当前路径与真实命令树完全一致", () => {
    const actual = collectPaths(buildProgram()).sort()
    const registered = COMMAND_REGISTRY.filter((entry) => entry.stage === "current" && !entry.deprecatesTo)
      .map((entry) => entry.path)
      .sort()
    // 差集用于定位：多注册的路径要补注册表，注册表多出的要删或标 stage
    expect(actual.filter((path) => !registered.includes(path)), "命令树中存在未登记的路径").toEqual([])
    expect(registered.filter((path) => !actual.includes(path)), "注册表登记了不存在的路径").toEqual([])
  })
})

// 链接自愈触发：默认拒绝，只有白名单命令在启动时修链，避免只读命令先修后报
describe("技能链接自愈触发范围", () => {
  it("白名单命令可解析且命中", () => {
    for (const path of ["setup", "upgrade", "skill install", "skill uninstall", "skill reconcile", "skill mount"]) {
      expect(resolveCommandPath(path.split(" ")), `${path} 应可解析`).toBe(path)
      expect(SELF_HEAL_COMMANDS.has(path), `${path} 应在白名单`).toBe(true)
    }
  })

  it("只读与诊断命令不触发", () => {
    for (const path of ["skill status", "status", "skill list", "workspace context", "config list", "task list"]) {
      expect(resolveCommandPath(path.split(" "))).toBe(path)
      expect(SELF_HEAL_COMMANDS.has(path)).toBe(false)
    }
  })

  it("无子命令与未知命令返回空串", () => {
    expect(resolveCommandPath(["--version"])).toBe("")
    expect(resolveCommandPath([])).toBe("")
    expect(resolveCommandPath(["no-such-command"])).toBe("")
  })

  it("白名单每一项都在注册表中", () => {
    const registered = new Set(COMMAND_REGISTRY.filter((entry) => !entry.deprecatesTo).map((entry) => entry.path))
    for (const path of SELF_HEAL_COMMANDS) expect(registered.has(path), `${path} 未登记`).toBe(true)
  })
})
