// rules 命令：全局规则模块的组合、复制与缓存管理的注册入口
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import type { Command } from "commander"
import { composeRules, listRules, loadRuleset, type Ruleset } from "../rule"
import { applyRules, listRuleStatus, planRuleApply, ruleApplyPreviewLines, type RuleApplyOptions, type RuleApplyResult, type RuleTargetStatus } from "../rule/apply"
import { clearRulesSelection, readRulesSelection, writeRulesSelection, type RulesSelection } from "../rule/cache"
import { copyToClipboard, type ClipboardResult } from "../rule/clipboard"
import { removeRules, type RuleRemoveOptions, type RuleRemoveResult } from "../rule/remove"
import { readRulesSource, ruleSourceFile, sourceHash } from "../rule/source"
import { readRulesState } from "../rule/state"
import { toHomeRelative } from "../rule/targets"
import { formatTargetLabel } from "../agent/registry"
import { buildPresetChoices, CUSTOM_PRESET, defaultPreset, normalizePickedModules } from "../rule/select"
import { inspectRuleSync, writeRuleSync } from "../rule/sync"
import { INTERACTIVE_EXIT, exitOnPromptCancel, isInteractive, reportCancelled } from "../prompts"
import { askCheckbox, askConfirm, askSelectOrExit, confirmWrite, fail, reportWrite } from "../cli-ui"
import { assertJsonFormat, jsonEnvelope } from "../json-output"
import { printJson } from "./shared"
import { line, style } from "../term-style"
import { writeFileAtomic } from "../write-atomic"

// 交互式选择：自定义步骤 ESC 回到预设，预设步骤 ESC / 退出项取消整条命令；取消不写缓存
// 返回模块列表与所选预设名（自定义组合不带预设名），供缓存记录预设身份
async function selectInteractively(
  ruleset: Ruleset,
  cached: RulesSelection | null,
): Promise<{ modules: string[]; preset?: string } | null> {
  const fallback = cached?.modules ?? ruleset.presets.recommended?.modules ?? []
  for (;;) {
    const choice = await askSelectOrExit({
      message: "选择规则组合",
      default: defaultPreset(cached, ruleset.presets),
      choices: buildPresetChoices(ruleset.presets),
    })
    if (choice === null) return null
    if (choice !== CUSTOM_PRESET) return { modules: ruleset.presets[choice]?.modules ?? [], preset: choice }
    const picked = await askCheckbox({
      message: "选择要包含的规则模块（空格切换，回车确认）",
      choices: ruleset.modules.map((mod) => ({
        name: `${mod.id}｜${mod.title}`,
        value: mod.id,
        checked: fallback.includes(mod.id),
      })),
      pageSize: 10,
      escape: "back",
    })
    if (picked === null) continue
    return {
      modules: normalizePickedModules(
        ruleset.modules.map((mod) => mod.id),
        picked,
      ),
    }
  }
}

const RULE_TARGET_STATUS_TEXT: Record<RuleTargetStatus, string> = {
  current: "已配置",
  unconfigured: "未配置",
  missing: "缺失",
  drift: "漂移",
  conflict: "冲突",
}

function displayRulePath(path: string): string {
  const rel = toHomeRelative(path)
  return rel.startsWith("/") || /^[A-Za-z]:[\\/]/.test(rel) ? rel : `~/${rel}`
}

function ruleTargetChoices(options: { onlyConfigured?: boolean; checkedConfigured?: boolean } = {}) {
  return listRuleStatus()
    .filter((item) => !options.onlyConfigured || item.status !== "unconfigured")
    .map((item) => ({
      name: `${formatTargetLabel({ path: displayRulePath(item.path), labels: item.labels, shared: item.shared })}｜${RULE_TARGET_STATUS_TEXT[item.status]}`,
      value: item.agent,
      checked: options.checkedConfigured ? item.status !== "unconfigured" : false,
    }))
}

async function pickRuleTargets(message: string, options: { onlyConfigured?: boolean; checkedConfigured?: boolean } = {}): Promise<string[] | null> {
  const choices = ruleTargetChoices(options)
  if (choices.length === 0) return []
  return askCheckbox({ message, choices, pageSize: 10, escape: "cancel" })
}

function parseMultiValue(values?: string[]): string[] {
  return [...new Set((values ?? []).flatMap((item) => item.split(/[,，]/)).map((item) => item.trim()).filter(Boolean))]
}

function applyActionText(action: RuleApplyResult["items"][number]["action"]): string {
  if (action === "current") return "已是最新"
  if (action === "create") return "新增"
  if (action === "replace") return "替换"
  if (action === "adopt") return "接管"
  if (action === "append") return "追加引用"
  if (action === "append-block") return "追加区块"
  if (action === "manual") return "跳过（含用户内容）"
  if (action === "blocked") return "跳过（超限）"
  return "冲突"
}

function printApplyResult(result: RuleApplyResult): void {
  for (const item of result.items) {
    const text = `${item.label}：${applyActionText(item.action)} → ${item.path}${item.reason ? `（${item.reason}）` : ""}`
    if (item.action === "conflict" || item.action === "manual" || item.action === "blocked") console.error(`⚠️ ${text}`)
    else console.log(`✔ ${text}`)
  }
  if (result.failed) process.exitCode = 1
}

function removeActionText(action: RuleRemoveResult["items"][number]["action"]): string {
  if (action === "remove") return "移除"
  if (action === "missing") return "已缺失"
  if (action === "conflict") return "冲突"
  return "跳过"
}

function printRemoveResult(result: RuleRemoveResult): void {
  for (const item of result.items) {
    const text = `${item.agent}：${removeActionText(item.action)} → ${item.path}${item.reason ? `（${item.reason}）` : ""}`
    if (item.action === "conflict") console.error(`⚠️ ${text}`)
    else console.log(`✔ ${text}`)
  }
  if (result.sourcePurged) console.log(line.hint("真源与状态已移除"))
  if (result.failed) process.exitCode = 1
}

async function runRuleApply(options: RuleApplyOptions & { yes?: boolean }): Promise<void> {
  if (!isInteractive() && !options.yes) {
    console.error("⚠️ 非交互环境须显式加 --yes")
    process.exitCode = INTERACTIVE_EXIT
    return
  }
  let agents = options.agents
  if ((!agents || agents.length === 0) && !options.allAgents) {
    if (!isInteractive()) {
      console.error("⚠️ 非交互环境须显式指定 --agent 或 --all-agents，并加 --yes")
      process.exitCode = INTERACTIVE_EXIT
      return
    }
    const picked = await pickRuleTargets("同步到哪些 Agent 的全局规则？", { checkedConfigured: true })
    if (picked === null) {
      reportCancelled()
      return
    }
    if (picked.length === 0) {
      console.log(line.hint("未选择 Agent，未写入"))
      return
    }
    agents = picked
  }
  const plan = planRuleApply({ ...options, agents })
  for (const name of plan.invalid) console.warn(`⚠️ 忽略未知 Agent：${name}`)
  for (const name of plan.unavailable) console.warn(`⚠️ 忽略本机未检测到的 Agent：${name}`)
  if (plan.items.length === 0) {
    console.log(line.hint("没有可写的 Agent 全局规则落点"))
    return
  }
  const lines = ruleApplyPreviewLines(plan, applyActionText)
  if (options.dryRun) {
    await confirmWrite({ title: "将同步全局规则：", lines, dryRun: true, verb: "写入" })
    return
  }
  const ok = await confirmWrite({ title: "将同步全局规则：", lines, yes: options.yes, verb: "写入" })
  if (!ok) {
    reportCancelled()
    return
  }
  printApplyResult(applyRules({ ...options, agents }))
}

async function runRuleRemove(options: RuleRemoveOptions & { yes?: boolean }): Promise<void> {
  if (!isInteractive() && !options.yes) {
    console.error("⚠️ 非交互环境须显式加 --yes")
    process.exitCode = INTERACTIVE_EXIT
    return
  }
  let agents = options.agents
  if ((!agents || agents.length === 0) && !options.allAgents) {
    if (!isInteractive()) {
      console.error("⚠️ 非交互环境须显式指定 --agent 或 --all-agents，并加 --yes")
      process.exitCode = INTERACTIVE_EXIT
      return
    }
    const picked = await pickRuleTargets("移除哪些 Agent 的全局规则？", { onlyConfigured: true, checkedConfigured: false })
    if (picked === null) {
      reportCancelled()
      return
    }
    if (picked.length === 0) {
      console.log(line.hint("未选择 Agent，未移除"))
      return
    }
    agents = picked
  }
  const preview = removeRules({ ...options, agents, dryRun: true })
  if (preview.items.length === 0) {
    console.log(line.hint("没有已登记的全局规则落点"))
    return
  }
  const lines = preview.items.map((item) => `${item.agent}：${removeActionText(item.action)} → ${item.path}${item.reason ? `（${item.reason}）` : ""}`)
  if (options.purgeSource) lines.push("全部移除后删除真源与状态")
  if (options.dryRun) {
    await confirmWrite({ title: "将移除全局规则：", lines, dryRun: true, verb: "移除" })
    return
  }
  const ok = await confirmWrite({ title: "将移除全局规则：", lines, yes: options.yes, verb: "移除" })
  if (!ok) {
    reportCancelled()
    return
  }
  printRemoveResult(removeRules({ ...options, agents }))
}

// 剪贴板失败时的跳过提示：按复制结果区分「已复制」「OSC 52 已发送」与「已输出到 stdout」
export function composeSkipMessages(copied: Pick<ClipboardResult, "ok" | "via">): { prompt: string; skipped: string } {
  if (!copied.ok) {
    return { prompt: "同步到哪些 Agent 的全局规则？（ESC 跳过，仅保留输出）", skipped: "已跳过写入；规则文本已输出到 stdout，可手动复制" }
  }
  if (copied.via === "osc52") {
    return { prompt: "同步到哪些 Agent 的全局规则？（ESC 跳过，仅保留复制）", skipped: "已跳过写入；已通过终端 OSC 52 发送复制请求，可尝试粘贴" }
  }
  return { prompt: "同步到哪些 Agent 的全局规则？（ESC 跳过，仅保留复制）", skipped: "已跳过写入；规则文本已复制，可手动粘贴" }
}

// 规则锚点格式：模块首行与规则页 fenced 块首行共用
const ANCHOR_RE = /^> 规则更新时间 (\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/

// 锚点校验结果
interface RuleCheckIssue {
  level: "error"
  file: string
  message: string
}

// 读取文件首个非空行并校验锚点格式
function readAnchor(file: string): { anchor: string | null; issue?: string } {
  if (!existsSync(file)) return { anchor: null, issue: "文件不存在" }
  const first = readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).find((line) => line.trim() !== "")?.trim() ?? ""
  const matched = ANCHOR_RE.exec(first)
  return matched ? { anchor: matched[1]! } : { anchor: null, issue: "首行缺少合法锚点（> 规则更新时间 YYYY-MM-DD HH:mm）" }
}

// 读取规则页 fenced 块内的锚点：取文件内首个锚点行
function readPageAnchor(file: string): { anchor: string | null; issue?: string } {
  if (!existsSync(file)) return { anchor: null, issue: "文件不存在" }
  const content = readFileSync(file, "utf8").replace(/^\uFEFF/, "")
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed.startsWith("> 规则更新时间")) {
      const matched = ANCHOR_RE.exec(trimmed)
      return matched ? { anchor: matched[1]! } : { anchor: null, issue: "锚点格式非法（须为 YYYY-MM-DD HH:mm）" }
    }
  }
  return { anchor: null, issue: "缺少 > 规则更新时间 锚点行" }
}

// 校验规则模块与规则页锚点同源：页面锚点须等于所含模块的最大值
export function checkRuleAnchors(cwd: string): {
  ok: boolean
  modules: Array<{ id: string; file: string; anchor: string | null }>
  pages: Array<{ page: string; anchor: string | null; expected: string | null }>
  issues: RuleCheckIssue[]
} {
  const templatesDir = join(cwd, "templates", "rules")
  const rulesetFile = join(templatesDir, "ruleset.json")
  const issues: RuleCheckIssue[] = []
  if (!existsSync(rulesetFile)) {
    return { ok: false, modules: [], pages: [], issues: [{ level: "error", file: "templates/rules/ruleset.json", message: "未找到规则集定义" }] }
  }
  const ruleset = JSON.parse(readFileSync(rulesetFile, "utf8")) as {
    modules: Array<{ id: string; file: string }>
    pages: Array<{ page: string; modules: string[] }>
  }
  const modules = ruleset.modules.map((mod) => {
    const rel = `templates/rules/${mod.file}`
    const read = readAnchor(join(templatesDir, mod.file))
    if (read.issue) issues.push({ level: "error", file: rel, message: read.issue })
    return { id: mod.id, file: rel, anchor: read.anchor }
  })
  const anchorById = new Map(modules.map((mod) => [mod.id, mod.anchor]))
  const pages = ruleset.pages.map((page) => {
    const rel = `docs/rules/${page.page}.md`
    const read = readPageAnchor(join(cwd, "docs", "rules", `${page.page}.md`))
    if (read.issue) issues.push({ level: "error", file: rel, message: read.issue })
    const anchors = page.modules.map((id) => anchorById.get(id)).filter((value): value is string => Boolean(value))
    const expected = anchors.length === page.modules.length ? [...anchors].sort().at(-1) ?? null : null
    if (read.anchor && expected && read.anchor !== expected) {
      issues.push({ level: "error", file: rel, message: `锚点 ${read.anchor} 与所含模块最大值 ${expected} 不一致` })
    }
    return { page: rel, anchor: read.anchor, expected }
  })
  return { ok: issues.length === 0, modules, pages, issues }
}

// --preset 的帮助文案：从清单派生，避免与 ruleset.json 的预设漂移
function presetHint(): string {
  try {
    const presets = loadRuleset().presets
    return `预设：${Object.entries(presets).map(([id, preset]) => `${preset.label}（${id}）`).join(" / ")}`
  } catch {
    return "预设：见 toolkit rule list"
  }
}

// 注册 rules 命令：装配点只负责按序调用
export function registerRulesCommands(program: Command): void {
  // 规则域：全局规则模块的自由组合、复制与缓存管理
  const rulesCmd = program.command("rule").description("全局规则：列出模块、组合输出与缓存管理")
  rulesCmd.action(() => {
    rulesCmd.help()
  })

  rulesCmd
    .command("list")
    .description("列出规则模块、预设与当前缓存选择")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { format?: string }) => {
      try {
        if (!assertJsonFormat(options.format)) return
        const listed = listRules()
        const selection = readRulesSelection(listed.modules.map((mod) => mod.id))
        const sourceText = readRulesSource()
        const state = readRulesState()
        const targetStatuses = listRuleStatus()
        if (options.format === "json") {
          printJson(
            jsonEnvelope({
              command: "rule list",
              // selection 保持模块数组以兼容既有消费方，预设名另列字段
              data: {
                ...listed,
                selection: selection?.modules ?? null,
                selectionPreset: selection?.preset ?? null,
                source: {
                  path: ruleSourceFile(),
                  exists: sourceText !== null,
                  hash: sourceText ? sourceHash(sourceText).slice(0, 12) : null,
                  modules: state?.source.modules ?? null,
                },
                targets: targetStatuses,
              },
            }),
          )
          return
        }
        console.log("规则模块：")
        for (const mod of listed.modules) {
          const mark = selection?.modules.includes(mod.id) ? "●" : " "
          console.log(`  ${mark} ${mod.id.padEnd(8)} ${mod.anchor}  ${mod.title}（${mod.presets.join(" / ") || "无预设"}）`)
        }
        console.log(`预设：${Object.entries(listed.presets).map(([name, preset]) => `${name}=${preset.modules.join("+")}`).join("；")}`)
        // 有缓存时标注来源：上次是预设还是自定义，便于判断要不要重新组合
        const cachedLabel = selection
          ? `${selection.preset ? `预设 ${selection.preset}` : "自定义"}（${selection.modules.join(" → ")}）`
          : "无（默认推荐组合 recommended）"
        console.log(`当前缓存：${cachedLabel}`)
        console.log(`真源：${ruleSourceFile()}${sourceText ? `（${state?.source.modules.length ?? 0} 模块，${sourceHash(sourceText).slice(0, 12)}）` : "（尚未生成）"}`)
        if (targetStatuses.length > 0) {
          console.log("Agent 全局规则：")
          for (const item of targetStatuses) {
            const mark = item.status === "current" ? "✔" : item.status === "unconfigured" ? " " : "⚠️"
            console.log(`  ${mark} ${item.label.padEnd(14)} ${RULE_TARGET_STATUS_TEXT[item.status]}  ${item.mode.padEnd(6)} ${item.path}`)
          }
        }
      } catch (error) {
        console.error(`⚠️ ${(error as Error).message}`)
        process.exitCode = 1
      }
    })

  rulesCmd
    .command("compose")
    .description("组合规则模块并输出（TTY 无参时交互选择；非 TTY 按缓存 > 推荐组合 recommended）")
    .option("--preset <name>", presetHint())
    .option("--module <id...>", "模块 id（可重复，也可逗号分隔）")
    .option("--no-anchor", "不输出首行更新时间锚点")
    .option("--out <file>", "写入文件（stdout 为空）")
    .option("--copy", "写入系统剪贴板（stdout 为空）")
    .option("--no-cache", "不读取也不写入组合缓存")
    .option("--dry-run", "只预览组合与缓存写入，不写文件 / 剪贴板 / 缓存")
    .action(async (options: { preset?: string; module?: string[]; anchor?: boolean; out?: string; copy?: boolean; cache?: boolean; dryRun?: boolean }) => {
      try {
        const dryRun = Boolean(options.dryRun)
        if (options.copy && options.out) {
          fail("--copy 与 --out 不能同时使用")
          return
        }
        const rawModules = options.module ?? []
        const modules = rawModules
          .flatMap((item) => item.split(/[,，]/))
          .map((item) => item.trim())
          .filter(Boolean)
        if (rawModules.length > 0 && modules.length === 0) {
          fail("--module 不能为空")
          return
        }
        if (options.preset && modules.length > 0) {
          fail("--preset 与 --module 不能同时使用")
          return
        }
        const ruleset = loadRuleset()
        const cached = options.cache === false ? null : readRulesSelection(ruleset.modules.map((mod) => mod.id))
        // 无显式选择且处于 TTY 时进入交互，与 skills / usage 等命令保持一致
        const interactive = isInteractive() && !options.preset && modules.length === 0
        let ids: string[]
        let explicit = false
        let presetName: string | undefined
        if (modules.length > 0) {
          ids = modules
          explicit = true
        } else if (options.preset) {
          const preset = ruleset.presets[options.preset]
          if (!preset) {
            fail(`未知预设「${options.preset}」，可选：${Object.keys(ruleset.presets).join(" / ")}`)
            return
          }
          ids = preset.modules
          explicit = true
          presetName = options.preset
        } else if (interactive) {
          const picked = await selectInteractively(ruleset, cached)
          if (!picked) {
            reportCancelled()
            return
          }
          ids = picked.modules
          presetName = picked.preset
          explicit = true
        } else if (cached) {
          ids = cached.modules
        } else {
          ids = ruleset.presets.recommended?.modules ?? []
        }
        const text = composeRules(ids, { anchor: options.anchor !== false })
        // 显式选择即记住本次组合：--no-cache 显式关闭，--dry-run 只预览
        const remember = explicit && options.cache !== false
        const rememberCombo = (): void => {
          if (!remember || dryRun) return
          writeRulesSelection(ids, presetName)
          console.error(`${line.ok(`已记住本次组合（${ids.join(" → ")}）`)}，${style.hint("下次 rules compose 会作为默认勾选")}`)
        }
        if (remember && dryRun) console.error(line.hint(`将记住本次组合（${ids.join(" → ")}）；--dry-run 未写入缓存`))
        if (options.copy) {
          if (dryRun) {
            console.error(line.hint(`[预演] 将复制到剪贴板（${text.length} 字符）`))
            return
          }
          const result = copyToClipboard(text)
          if (!result.ok) {
            fail(`写入剪贴板失败：${result.error}`)
            return
          }
          rememberCombo()
          console.error(
            result.via === "osc52"
              ? `✔ ${style.ok("已通过终端 OSC 52 发送复制请求（需终端支持）")}`
              : `✔ ${style.ok(`已复制到剪贴板（${result.label}）`)}`,
          )
          return
        }
        if (options.out) {
          if (dryRun) {
            console.error(line.hint(`[预演] 将写入：${style.accent(options.out)}`))
            return
          }
          mkdirSync(dirname(resolve(options.out)), { recursive: true })
          writeFileAtomic(options.out, `${text}\n`)
          rememberCombo()
          reportWrite({ file: options.out, added: ids })
          return
        }
        console.log(text)
        rememberCombo()
        // 交互模式：先保留剪贴板复制；未选择 Agent 即仅复制
        if (interactive && !dryRun) {
          const copied = copyToClipboard(text)
          if (copied.ok) {
            console.error(
              copied.via === "osc52"
                ? `✔ ${style.ok("已通过终端 OSC 52 发送复制请求（需终端支持）")}，${style.hint("可直接尝试粘贴；不选 Agent 即仅保留复制")}`
                : `✔ ${style.ok(`已复制到剪贴板（${copied.label}）`)}，${style.hint("可直接粘贴；不选 Agent 即仅复制")}`,
            )
          } else {
            console.error(style.hint("未检测到可用剪贴板，已输出到 stdout，可手动复制"))
          }
          const messages = composeSkipMessages(copied)
          const picked = await pickRuleTargets(messages.prompt, { checkedConfigured: true })
          if (picked === null || picked.length === 0) {
            console.error(line.hint(messages.skipped))
            return
          }
          const plan = planRuleApply({ modules: ids, anchor: options.anchor !== false, agents: picked })
          const ok = await confirmWrite({ title: "将同步全局规则：", lines: ruleApplyPreviewLines(plan, applyActionText), verb: "写入" })
          if (!ok) {
            reportCancelled()
            return
          }
          printApplyResult(applyRules({ modules: ids, anchor: options.anchor !== false, agents: picked }))
        }
      } catch (error) {
        if (exitOnPromptCancel(error)) return
        console.error(`⚠️ ${(error as Error).message}`)
        process.exitCode = 1
      }
    })

  rulesCmd
    .command("apply")
    .description("把全局规则真源同步到所选 Agent（已配置替换、未配置新增；无参 TTY 交互）")
    .option("--agent <name...>", "Agent 名称（可重复，也可逗号分隔）")
    .option("--all-agents", "同步所有已检测到的可写 Agent")
    .option("--preset <name>", presetHint())
    .option("--module <id...>", "模块 id（可重复，也可逗号分隔）")
    .option("--no-anchor", "不输出首行更新时间锚点")
    .option("--force", "显式接管冲突落点")
    .option("--dry-run", "只预览，不写盘")
    .option("--yes", "跳过确认")
    .action(async (options: { agent?: string[]; allAgents?: boolean; preset?: string; module?: string[]; anchor?: boolean; force?: boolean; dryRun?: boolean; yes?: boolean }) => {
      try {
        const modules = parseMultiValue(options.module)
        if (options.preset && modules.length > 0) {
          fail("--preset 与 --module 不能同时使用")
          return
        }
        if (options.module && modules.length === 0) {
          fail("--module 不能为空")
          return
        }
        await runRuleApply({
          agents: parseMultiValue(options.agent),
          allAgents: options.allAgents,
          preset: options.preset,
          modules,
          anchor: options.anchor !== false,
          force: options.force,
          dryRun: options.dryRun,
          yes: options.yes,
        })
      } catch (error) {
        if (exitOnPromptCancel(error)) return
        console.error(`⚠️ ${(error as Error).message}`)
        process.exitCode = 1
      }
    })

  rulesCmd
    .command("remove")
    .description("移除本工具写入的 Agent 全局规则（无参 TTY 多选；只删本工具产物）")
    .option("--agent <name...>", "Agent 名称（可重复，也可逗号分隔）")
    .option("--all-agents", "移除所有已登记的 Agent 落点")
    .option("--force", "备份后移除手改副本或非本工具文件")
    .option("--purge-source", "全部移除后删除真源与状态")
    .option("--dry-run", "只预览，不写盘")
    .option("--yes", "跳过确认")
    .action(async (options: { agent?: string[]; allAgents?: boolean; force?: boolean; purgeSource?: boolean; dryRun?: boolean; yes?: boolean }) => {
      try {
        await runRuleRemove({
          agents: parseMultiValue(options.agent),
          allAgents: options.allAgents,
          force: options.force,
          purgeSource: options.purgeSource,
          dryRun: options.dryRun,
          yes: options.yes,
        })
      } catch (error) {
        if (exitOnPromptCancel(error)) return
        console.error(`⚠️ ${(error as Error).message}`)
        process.exitCode = 1
      }
    })

  rulesCmd
    .command("check")
    .description("校验规则模块与规则页的更新锚点是否同源（只报不改）")
    .option("--cwd <path>", "仓库根目录（缺省当前工作目录）")
    .option("--format <format>", "输出格式（json，输出到 stdout）")
    .action((options: { cwd?: string; format?: string }) => {
      try {
        if (!assertJsonFormat(options.format)) return
        const report = checkRuleAnchors(resolve(options.cwd ?? process.cwd()))
        if (options.format === "json") {
          printJson(
            jsonEnvelope({
              command: "rule check",
              data: report,
              issues: report.issues.map((issue) => ({ level: issue.level, scope: issue.file, message: issue.message })),
              exitCode: report.ok ? 0 : 1,
            }),
          )
        } else {
          for (const mod of report.modules) console.log(`${mod.anchor ? "✔" : "✖"} ${mod.file}：${mod.anchor ?? "缺少锚点"}`)
          for (const page of report.pages) console.log(`${page.anchor === page.expected ? "✔" : "✖"} ${page.page}：${page.anchor ?? "缺少锚点"}（期望 ${page.expected ?? "未知"}）`)
          for (const issue of report.issues) console.error(`✖ ${issue.file}：${issue.message}`)
          if (report.ok) console.log(line.ok("规则锚点一致"))
        }
        if (!report.ok) process.exitCode = 1
      } catch (e) {
        console.error(`⚠️ ${(e as Error).message}`)
        process.exitCode = 1
      }
    })

  rulesCmd
    .command("reset")
    .description("清除规则组合缓存")
    .action(() => {
      console.log(clearRulesSelection() ? line.ok("已清除规则组合缓存") : line.hint("无规则组合缓存可清除"))
    })

  // 项目内提交规则快照：显式同步，不挂 prepare / init 自动化
  rulesCmd
    .command("sync")
    .description("把提交信息规则同步到项目内 .trae/rules/git-commit-message.md（显式运行，不自动刷新）")
    .option("--yes", "有差异时直接写入，跳过确认")
    .option("--dry-run", "只显示差异，不写盘")
    .action(async (options: { yes?: boolean; dryRun?: boolean }) => {
      try {
        const state = inspectRuleSync(process.cwd())
        if (state.exists && state.upToDate) {
          console.log(line.ok(`已是最新（版本 ${state.currentVersion ?? state.latestVersion}）`))
          return
        }
        if (!state.exists) {
          console.log(`目标文件：${state.target}（不存在，将创建；版本 ${state.latestVersion}）`)
          if (options.dryRun) {
            console.log(line.hint("[预演] 未写入任何文件；确认无误后去掉 --dry-run 执行"))
            return
          }
          if (!options.yes) {
            if (!isInteractive()) {
              console.error(`⚠️ 非交互环境须显式加 --yes 创建 ${state.target}`)
              process.exitCode = INTERACTIVE_EXIT
              return
            }
            const ok = await askConfirm({ message: `创建 ${state.target}？`, default: true })
            if (ok !== true) {
              reportCancelled()
              return
            }
          }
          writeRuleSync(state)
          console.log(line.ok(`已创建 ${state.target}（版本 ${state.latestVersion}）`))
          return
        }
        // 有差异：先给路径、版本与差异摘要，再由用户决定是否覆盖
        console.log(`目标文件：${state.target}`)
        console.log(`当前版本：${state.currentVersion ?? "无生成标记（手工维护）"}；最新版本：${state.latestVersion}`)
        console.log(`差异：+${state.added} −${state.removed}`)
        if (state.handEdited) console.log(line.hint("与上次生成内容不一致：文件可能被手改，默认不覆盖"))
        if (options.dryRun) {
          console.log(state.patch)
          return
        }
        if (options.yes) {
          writeRuleSync(state)
          console.log(line.ok(`已写入 ${state.target}（版本 ${state.latestVersion}）`))
          return
        }
        if (!isInteractive()) {
          console.error("⚠️ 非交互环境须显式加 --yes 写入，或加 --dry-run 查看差异")
          process.exitCode = INTERACTIVE_EXIT
          return
        }
        for (;;) {
          const choice = await askSelectOrExit({
            message: "如何处理项目内提交规则？",
            default: state.handEdited ? "view" : "write",
            choices: [
              { name: "写入最新版本", value: "write" },
              { name: "保留当前文件", value: "keep" },
              { name: "查看完整内容", value: "view" },
            ],
          })
          if (choice === null) {
            reportCancelled()
            return
          }
          if (choice === "keep") {
            console.log(line.hint("已保留当前文件，未做改动"))
            return
          }
          if (choice === "view") {
            console.log(state.patch)
            continue
          }
          writeRuleSync(state)
          console.log(line.ok(`已写入 ${state.target}（版本 ${state.latestVersion}）`))
          return
        }
      } catch (error) {
        if (exitOnPromptCancel(error)) return
        console.error(`⚠️ 同步失败：${(error as Error).message}`)
        process.exitCode = 1
      }
    })

}
