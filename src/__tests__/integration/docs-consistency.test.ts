// 文档一致性：代码内的能力清单/结构须与 docs 列举严格一致，防文档漂移
import { describe, it, expect } from "vitest"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { dirname, join, normalize } from "node:path"
import { createMarkdownRenderer } from "vitepress"
import { listBuiltinRuleNames } from "../../privacy/redact"
import { DESCRIPTION } from "../../about"
import { buildDocPages } from "../../changelog/doc"
import { composeRules, loadRuleset } from "../../rule"
import { isDirectoryLinkWithoutSlash } from "../../docs/nav"
import { PLAN_COLUMNS } from "../../task/plan"

// 提取文档「内置规则：」起的规则名清单（名称以反引号包裹，括号内为补充说明）
// 清单可写成导语行 + 紧随的列表项，读到首个空行即止；单行清单同样适用
function docRuleNames(file: string): string[] {
  const lines = readFileSync(join(process.cwd(), file), "utf8").split(/\r?\n/)
  const start = lines.findIndex((l) => l.startsWith("内置规则："))
  expect(start, `${file} 缺少「内置规则：」清单行`).toBeGreaterThanOrEqual(0)
  const block: string[] = []
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i] as string
    if (i > start && line.trim() === "") {
      // 导语行与列表项之间允许一个空行；已取到规则名后的空行即清单结束
      if (block.join("\n").includes("`")) break
      continue
    }
    block.push(line)
  }
  return [...block.join("\n").matchAll(/`([^`]+)`/g)].map((m) => m[1] as string)
}

describe("文档一致性：脱敏内置规则清单", () => {
  it("docs/config/redact.md 列举的规则集合与代码内置规则一致", () => {
    expect(docRuleNames("docs/config/redact.md").sort()).toEqual([...listBuiltinRuleNames()].sort())
  })

  it("docs/guide/release.md 不再重复规则清单，改为指向配置参考", () => {
    const text = readDoc("docs/guide/release.md")
    expect(text, "docs/guide/release.md 未指向脱敏规则单一真源").toContain("配置参考 · 隐私脱敏")
    expect(text.includes("内置规则："), "docs/guide/release.md 仍在复述规则清单").toBe(false)
  })
})

// 读取文档并归一换行：Windows 检出（core.autocrlf）会把文本文件转为 CRLF，直接逐字节比对会误判为未同步
function readDoc(file: string): string {
  return readFileSync(join(process.cwd(), file), "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
}

describe("文档一致性：计划任务主入口的关键判据不可压缩", () => {
  it("保留开工判定、微操作、决策点与展示唯一性判据", () => {
    const text = readDoc("skills/fxri-plan-task/SKILL.md")
    for (const phrase of [
      "质量要求与评价",
      "建议式疑问",
      "AI 判定作推荐项",
      "把 X 改成 Y",
      "不把开放问题原样抛回",
      "讨论不累积授权",
      "未贴不得确认",
      "已展示不得重贴",
    ]) {
      expect(text, `主入口缺少关键判据：${phrase}`).toContain(phrase)
    }
  })

  it("任务指南与 CLI 页保留计划表恢复场景与重印命令", () => {
    const guide = readDoc("docs/guide/tasks.md")
    for (const phrase of ["展示单位是执行边界", "覆盖全新开始、中断后重启与中断后继续"]) {
      expect(guide, `任务指南缺少：${phrase}`).toContain(phrase)
    }
    expect(readDoc("docs/cli/task.md"), "CLI 页缺少完整重印命令").toContain("task plan --show <hash>")
  })

  it("写作技能自身的触发面覆盖技能正文编辑与压缩", () => {
    const text = readDoc("skills/fxri-writing-skill/SKILL.md")
    for (const phrase of ["压缩或下沉技能正文", "编辑 SKILL.md", "压缩技能正文", "下沉 references", "准入即加载", "超限只能整节下沉 references"]) {
      expect(text, `写作技能缺少触发或执行约束：${phrase}`).toContain(phrase)
    }
  })
})

describe("文档一致性：任务粒度与发版范围条款", () => {
  it("SPEC / task-spec / ai-rules / plan-to-task 四处均包含「不约束发版范围」", () => {
    for (const file of ["SPEC.md", "skills/fxri-plan-task/references/task-spec.md", "docs/rules/ai.md", "skills/fxri-plan-task/SKILL.md"]) {
      expect(readDoc(file), `${file} 缺少任务粒度与发版范围边界`).toContain("不约束发版范围")
    }
  })
})

describe("文档一致性：规划态与执行态分离", () => {
  it("建档技能区分方案确认与用户原话 / 意图判定，规则块不复述", () => {
    for (const file of ["skills/fxri-plan-task/SKILL.md"]) {
      const text = readDoc(file)
      expect(text, `${file} 缺少方案确认的表述`).toContain("方案确认")
      expect(text, `${file} 缺少用户原话的表述`).toContain("用户原话")
      expect(text, `${file} 缺少意图判定的表述`).toContain("意图判定")
    }
    // 规则与技能各管各的：规则块不承载任务流程与授权判据
    const ruleBlock = composeRules(["workflow"])
    for (const phrase of ["方案确认", "用户原话", "意图判定"]) {
      expect(ruleBlock, `规则块不应承载技能职责：${phrase}`).not.toContain(phrase)
    }
  })

  it("综合需求判定优先级写入闸门与任务规格", () => {
    for (const file of ["skills/fxri-plan-task/references/gate-auth.md", "skills/fxri-plan-task/references/task-spec.md"]) {
      const text = readDoc(file)
      expect(text, `${file} 缺少讨论框架优先`).toContain("讨论框架优先")
      expect(text, `${file} 缺少混合需求默认讨论或拆分确认`).toMatch(/混合[\s\S]{0,40}(默认讨论|拆分)/)
    }
    const gate = readDoc("skills/fxri-plan-task/references/gate-auth.md")
    expect(gate, "gate-auth 未承接开工记录形态表").toContain("原话只保留 frontmatter 上方一行")
    expect(gate, "gate-auth 形态表缺无需执行行").toContain("意图判定：无需执行")
    const spec = readDoc("skills/fxri-plan-task/references/task-spec.md")
    expect(spec, "task-spec 仍重复开工记录形态表").not.toContain("意图判定：无需执行")
    expect(spec, "task-spec 缺开工记录指针").toContain("开工记录的形态表与要求见 `gate-auth.md` §六")
  })

  it("授权技能写明「不可逆动作须指令明确且对象唯一」，规则块不复述", () => {
    for (const file of ["skills/fxri-plan-task/references/gate-auth.md", "skills/fxri-release-changelog/SKILL.md"]) {
      expect(readDoc(file), `${file} 缺少不可逆动作授权口径`).toMatch(/不可逆[\s\S]{0,120}(对象唯一|唯一确定)/)
    }
    expect(composeRules(["workflow"]), "规则块不应复述不可逆动作的授权判据").not.toContain("对象唯一")
    expect(readDoc("AGENTS.md"), "AGENTS 未指向 gate-auth").toContain("gate-auth")
  })

  // 整理历史走过「先评估、后批准执行」路径却未取概念步骤：评估与执行两段都要有硬检查，映射要指向真实落地技能
  it("历史整理在评估与执行阶段都必须先取概念步骤", () => {
    const adoption = readDoc("skills/fxri-base-adoption/SKILL.md")
    expect(adoption, "adoption description 未覆盖评估尚未落地的改动").toContain("评估尚未落地")
    expect(adoption, "adoption 未写评估前强制取步骤").toMatch(/评估前检查[\s\S]*concept show/)
    expect(adoption, "adoption 评估段未指向 history-compaction").toContain("history-compaction")
    expect(adoption, "adoption 未禁止按摘要自拟确认单").toContain("不得按技能摘要自拟")
    expect(adoption, "adoption 未写执行前检查").toContain("执行前检查")
    expect(readDoc("skills/fxri-base-safety/SKILL.md"), "safety 未指向 history-compaction").toContain("history-compaction")
    const reference = JSON.parse(readDoc("concepts/reference.json")) as {
      references: Record<string, { skills: string[] }>
    }
    const skills = reference.references["history-compaction"]?.skills ?? []
    expect(skills, "history-compaction 未登记落地技能").toContain("fxri-base-adoption")
    expect(skills, "history-compaction 未登记安全约束技能").toContain("fxri-base-safety")
    expect(skills, "history-compaction 仍指向无承载的 recap").not.toContain("fxri-plan-recap")
  })

  it("轻量配对按同一需求链识别，允许跨任务、不要求提交图相邻", () => {
    const reference = readDoc("skills/fxri-base-adoption/references/history-compaction.md")
    expect(reference, "参考未写清轻量配对可跨任务").toContain("允许跨任务、不要求提交图相邻")
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{ id: string; variants: Array<{ id: string; summary: string }> }>
    }
    const concept = catalog.concepts.find((item) => item.id === "history-compaction")
    const light = concept?.variants.find((item) => item.id === "light-pass")
    expect(light?.summary, "概念 light-pass 未写清可跨任务").toContain("允许跨任务、不要求提交图相邻")
  })

  it("历史整理默认力度统一为中粒度主题块", () => {
    expect(readDoc("skills/fxri-base-adoption/SKILL.md"), "技能入口未写默认中粒度主题块").toContain("默认中粒度主题块")
    const reference = readDoc("skills/fxri-base-adoption/references/history-compaction.md")
    expect(reference, "技能参考未写默认中粒度主题块").toContain("默认中粒度主题块")
    expect(reference, "技能参考仍把按计划合并标成默认推荐").not.toContain("按计划合并（默认推荐）")
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{
        id: string
        summary: string
        variants: Array<{ id: string; summary: string }>
        adoption: { steps: Array<{ detail: string }> }
      }>
    }
    const concept = catalog.concepts.find((item) => item.id === "history-compaction")
    expect(concept?.summary, "概念摘要未写默认中粒度主题块").toContain("默认中粒度主题块")
    const details = (concept?.adoption.steps ?? []).map((step) => step.detail).join("\n")
    expect(details, "概念步骤未写默认中粒度主题块").toContain("默认中粒度主题块")
    expect(details, "概念步骤仍以计划标识为默认分组").not.toContain("分组优先按 `> 计划：` 标识")
    expect(concept?.variants[2]?.id, "默认中粒度主题块应排在按计划合并之前").toBe("theme-block-medium")
  })

  it("计划表行号每次从 R1 起，不跨计划累加", () => {
    expect(readDoc("skills/fxri-plan-task/references/plan-table.md"), "plan-table 未写计划行号规则").toContain("不跨计划累加")
    expect(readDoc("skills/fxri-plan-task/references/task-spec.md"), "task-spec 未写计划行号规则").toContain("不跨计划累加")
  })

  // 讨论期的设计表常被误当成计划表：两份真源都要把「不替代」与「建档前重出」写死
  it("计划表不可由讨论表替代，授权后建档前重出", () => {
    for (const file of ["skills/fxri-plan-task/SKILL.md", "skills/fxri-plan-task/references/task-spec.md"]) {
      const text = readDoc(file)
      expect(text, `${file} 未写讨论表不替代本表`).toContain("不替代本表")
      expect(text, `${file} 未写建档前重出`).toContain("建档前必须重出")
    }
  })

  // 口径回归：计划表按任务逐条出，不能以任务总数作为判据；逐任务交付的顺序须含沉淀
  it("计划表每个任务都出表，收尾顺序含沉淀", () => {
    for (const file of [
      "skills/fxri-plan-task/SKILL.md",
      "skills/fxri-plan-task/references/plan-table.md",
      "skills/fxri-plan-task/references/task-spec.md",
    ]) {
      expect(readDoc(file), `${file} 仍在按任务总数判定`).not.toContain("按计划任务总数判定")
    }
    expect(readDoc("skills/fxri-plan-task/references/plan-table.md"), "plan-table 未写单任务也出表").toContain("单任务也出一行")
    expect(readDoc("skills/fxri-plan-task/references/task-spec.md"), "task-spec 收尾链缺沉淀").toContain("验收 → 归档 → 简报确认 → 沉淀")
  })

  // 计划表由 CLI 文本输出承载：展示协议单一真源，其余技能只留指针
  it("计划表由 task plan / task resume 文本输出承载，展示协议为唯一路径", () => {
    for (const file of ["skills/fxri-plan-task/SKILL.md", "skills/fxri-plan-task/references/plan-table.md"]) {
      const text = readDoc(file)
      expect(text, `${file} 仍在要求 data.table`).not.toContain("data.table")
      expect(text, `${file} 未指向展示协议`).toContain("展示协议")
    }
    const canonical = readDoc("skills/fxri-plan-task/references/plan-table.md")
    expect(canonical, "plan-table 未定义展示协议").toContain("## 展示协议（唯一）")
    expect(canonical, "plan-table 未禁止预写").toContain("不得预写")
    expect(canonical, "plan-table 未写表格一致判据").toContain("与工具输出一致")
    expect(canonical, "plan-table 未写标识不展示").toContain("不展示哈希与标识")
    expect(canonical, "plan-table 未写正常流程一次").toContain("正常流程只展示一次")
    expect(canonical, "plan-table 未标注恢复重印").toContain("恢复重印")
    expect(readDoc("skills/fxri-plan-task/references/report.md"), "report 未承接三条单次打印约束").toContain("计划表、简报与结束汇报都只展示一次")
    for (const file of ["skills/fxri-plan-task/references/gate-auth.md", "skills/fxri-plan-task/references/instruction-ledger.md"]) {
      expect(readDoc(file), `${file} 未指向展示协议`).toContain("展示协议")
    }
  })

  // 列名与列序以 PLAN_COLUMNS 为单一真源：技能表结构与台账不得各写一套
  it("计划表七列列名与列序在代码、技能与台账中一致", () => {
    const header = `| ${PLAN_COLUMNS.join(" | ")} |`
    expect(readDoc("skills/fxri-plan-task/references/plan-table.md"), "plan-table 列序与 PLAN_COLUMNS 不一致").toContain(header)
    expect(readDoc("skills/fxri-plan-task/references/instruction-ledger.md"), "instruction-ledger 列序与 PLAN_COLUMNS 不一致").toContain(PLAN_COLUMNS.join(" / "))
  })

  // 原始指令列只做逐字摘录：与指令台账的单源约束一致，需求概括另写需求来源
  it("计划表原始指令逐字摘录用户原句", () => {
    const table = readDoc("skills/fxri-plan-task/references/plan-table.md")
    expect(table, "plan-table 未写逐字摘录").toContain("逐字摘录")
    expect(table, "plan-table 仍写原句摘要").not.toContain("原句摘要")
    const ledger = readDoc("skills/fxri-plan-task/references/instruction-ledger.md")
    expect(ledger, "instruction-ledger 表头仍写原句摘要").not.toContain("原句摘要")
    expect(ledger, "instruction-ledger 缺不写转述").toContain("不写转述")
    expect(readDoc("skills/fxri-plan-task/assets/active-task-template.md"), "模板占位未改为需求概括").toContain("<需求概括>")
  })

  // 落档 / 复核 / 方案接受不是开工：计划表授权列只在开工确认后写已授权
  it("计划表授权列按闸门态填写，落档 / 复核不等于开工", () => {
    for (const file of ["skills/fxri-plan-task/references/plan-table.md", "skills/fxri-plan-task/references/gate-auth.md"]) {
      const text = readDoc(file)
      expect(text, `${file} 未写待授权`).toContain("待授权")
      expect(text, `${file} 未写落档`).toContain("落档")
    }
    const table = readDoc("skills/fxri-plan-task/references/plan-table.md")
    expect(table).toContain("已授权")
    expect(table).toContain("不等于开工")
  })

  it("概念包含归档感知重写能力", () => {
    const reference = readDoc("skills/fxri-base-adoption/references/history-compaction.md")
    expect(reference, "参考缺少归档感知重写").toContain("归档感知重写")
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{ id: string; variants: Array<{ id: string; summary: string }> }>
    }
    const concept = catalog.concepts.find((item) => item.id === "history-compaction")
    const variant = concept?.variants.find((item) => item.id === "archive-aware-rewrite")
    expect(variant?.summary, "概念缺少归档感知重写变体").toBeDefined()
    expect(variant?.summary).toContain("排除归档路径")
  })

  // 操作细节归技能、概念只留原则：补录并回与按归属物化只写在参考，概念不得复述
  it("历史整理的补录并回、块按归属物化与独立提交隔离只落在技能参考", () => {
    const reference = readDoc("skills/fxri-base-adoption/references/history-compaction.md")
    expect(reference, "参考未写补录不得跳过").toContain("不得直接跳过")
    expect(reference, "参考未写按归属提交引入").toContain("按归属提交引入")
    expect(reference, "参考未写独立提交隔离").toContain("隔离未终态组内改动")
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{ id: string; adoption: { steps: Array<{ detail: string }> } }>
    }
    const concept = catalog.concepts.find((item) => item.id === "history-compaction")
    const details = (concept?.adoption.steps ?? []).map((step) => step.detail).join("\n")
    expect(details, "概念步骤复述了应归技能的操作细节").not.toContain("按归属提交引入")
    expect(details, "概念步骤复述了应归技能的操作细节").not.toContain("隔离未终态组内改动")
  })

  // 历史整理要能被用户自然发现，但只在信号出现时提醒一次；文档与技能同时锁住，避免变回常驻推销
  it("历史整理有按需入口，提醒限定为信号触发且拒绝后不再提", () => {
    const readme = readDoc("README.md")
    expect(readme, "README 缺少历史整理入口").toContain("整理未推送的提交历史")
    expect(readme, "README 未写明先建备份").toContain("先建备份分支")
    expect(readme, "README 把历史整理写成收尾必做").toContain("不是每次收尾必做的步骤")
    const guide = readDoc("docs/guide/tasks.md")
    for (const phrase of ["同一需求反复来回改", "默认只整理未推送的本地提交", "备份分支", "同一会话最多提醒一次", "拒绝后不再提"]) {
      expect(guide, `docs/guide/tasks.md 缺少「${phrase}」`).toContain(phrase)
    }
    const scenarios = readDoc("docs/scenarios.md")
    expect(scenarios, "docs/scenarios.md 缺少历史整理入口").toContain("整理未推送的提交历史")
    expect(scenarios, "docs/scenarios.md 把历史整理写成收尾必做").toContain("不是每次收尾必做的步骤")
    const skill = readDoc("skills/fxri-plan-task/SKILL.md")
    for (const phrase of ["历史整理不是收尾默认步骤", "同一计划散成多条提交", "只处理未推送", "用户拒绝后本会话不再提"]) {
      expect(skill, `fxri-plan-task 缺少「${phrase}」`).toContain(phrase)
    }
  })

  // 用户文档的主路径是让 AI 做，命令只在 AI 调用或手工兜底时出现；写作规范与代表页同时锁住
  it("用户文档先给对 AI 的指令，命令退居调用与兜底", () => {
    const skill = readDoc("skills/fxri-writing-docs/SKILL.md")
    expect(skill, "写作规范缺少让 AI 做优先").toContain("让 AI 做优先")
    expect(skill, "写作规范未写例外面").toContain("CLI 参考页与安装步骤例外")
    expect(readDoc("README.md"), "README 缺少对 AI 说话的入口").toContain("对 AI 说")
    expect(readDoc("docs/scenarios.md"), "场景页未先给对 AI 的指令").toContain("对 AI 说「升级到当前版本」")
    expect(readDoc("docs/guide/tasks.md"), "任务指南未区分 AI 主路径与手工兜底").toContain("日常由 AI 完成验收、归档与沉淀")
  })

  // 概念分发本身是一层元概念；R12 / R16 / R17 的概念层补充要有落点，不能只停在文档
  it("分发元概念与历史校验、让执行者优先的变体可解析", () => {
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{ id: string; related: string[]; variants: Array<{ id: string }> }>
    }
    const ids = new Set(catalog.concepts.map((item) => item.id))
    expect(ids.has("concept-distribution"), "缺少概念分发元概念").toBe(true)
    expect(ids.has("history-integrity-check"), "缺少历史校验透明概念").toBe(true)
    const meta = catalog.concepts.find((item) => item.id === "concept-distribution")
    for (const id of ["distribution-first", "distribution-reachability", "skill-distribution", "trigger-routing"]) {
      expect(meta?.related, `概念分发未关联 ${id}`).toContain(id)
    }
    const addressee = catalog.concepts.find((item) => item.id === "addressee-first")
    expect(addressee?.variants.some((item) => item.id === "ai-first"), "按读者写缺少让执行者优先变体").toBe(true)
  })

  // 版本回落漏掉主题 / 契约 / 快照任一类都会让未发布状态失真；交错重叠组不先拆分必然隔离失败
  it("版本重判覆盖全部未发布产物且交错重叠先拆分", () => {
    const reference = readDoc("skills/fxri-base-adoption/references/history-compaction.md")
    for (const phrase of ["覆盖全部未发布版本产物", "每个终态提交里最多一次增量", "主题头注释", "交错重叠", "拆不开即中止"]) {
      expect(reference, `history-compaction 缺少「${phrase}」`).toContain(phrase)
    }
  })

  // 过程型操作没有提交，但仍须计划表、里程碑简报与结束汇报；豁免只到任务档与归档
  it("过程型操作仍出计划表、发里程碑简报并给结束汇报", () => {
    for (const [file, phrases] of [
      ["skills/fxri-plan-task/references/traceability.md", ["过程型操作", "里程碑", "结束汇报"]],
      ["skills/fxri-plan-task/references/plan-table.md", ["过程型操作", "不建档"]],
      ["skills/fxri-plan-task/references/report.md", ["过程型操作", "不执行 `task report`"]],
    ] as const) {
      for (const phrase of phrases) expect(readDoc(file), `${file} 缺少「${phrase}」`).toContain(phrase)
    }
  })

  // 合并后的时间既决定提交时间也决定排列：提交升序、归档块降序，二者互为逆序
  it("历史整理按终态完成时间升序重排提交，归档块保持降序", () => {
    const reference = readDoc("skills/fxri-base-adoption/references/history-compaction.md")
    expect(reference, "参考未写提交按组终态完成时间升序").toContain("按组终态完成时间升序")
    expect(reference, "参考未写提交时间单调").toContain("单调不减")
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{
        id: string
        variants: Array<{ id: string; summary: string }>
        adoption: { steps: Array<{ detail: string }> }
      }>
    }
    const concept = catalog.concepts.find((item) => item.id === "history-compaction")
    const variant = concept?.variants.find((item) => item.id === "archive-aware-rewrite")
    expect(variant?.summary, "概念归档感知重写未写提交升序").toContain("升序")
    const details = (concept?.adoption.steps ?? []).map((step) => step.detail).join("\n")
    expect(details, "概念步骤未写归档块降序").toContain("降序")
  })

  // 历史整理的主判据是终态存活：提交级合并、不逐行删除，普通修正优先；来源字段与顺序须统一
  it("历史整理按提交级合并收敛，来源字段与头部顺序统一", () => {
    const reference = readDoc("skills/fxri-base-adoption/references/history-compaction.md")
    for (const phrase of ["终态存活", "提交级合并", "逐提交完整性校验", "普通修正优先", "提交信息、任务归属与文件重叠只用于定位候选"]) {
      expect(reference, `history-compaction 缺少「${phrase}」`).toContain(phrase)
    }
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{
        id: string
        variants: Array<{ id: string; summary: string }>
        adoption: { steps: Array<{ title: string; detail: string }> }
      }>
    }
    const concept = catalog.concepts.find((item) => item.id === "history-compaction")
    expect(concept?.variants.find((variant) => variant.id === "light-pass")?.summary).toContain("提交级合并")
    const details = (concept?.adoption.steps ?? []).map((step) => `${step.title}\n${step.detail}`).join("\n")
    expect(details).toContain("终态存活")
    expect(details).toContain("前增后删")
    expect(details).toContain("逐提交解析校验")
    for (const file of ["skills/fxri-plan-task/references/task-spec.md", "SPEC.md", "docs/guide/tasks.md"]) {
      expect(readDoc(file), `${file} 未使用来源任务字段`).toContain("来源任务")
      expect(readDoc(file), `${file} 仍残留旧来源链字段`).not.toContain("> 来源链：")
      expect(readDoc(file), `${file} 仍残留旧延续字段`).not.toContain("> 延续：")
    }
    expect(readDoc("skills/fxri-plan-task/references/archive-spec.md"), "归档步骤未写固定字段顺序").toContain("来源任务")
  })

  // 授权判定只认结构化信号；新增闸门不得退回关键词白名单
  it("所有授权闸门共用结构化判据，禁止关键词白名单", () => {
    const auth = readDoc("skills/fxri-plan-task/references/gate-auth.md")
    expect(auth, "gate-auth 未写结构化授权原则").toContain("只用结构化信号判定")
    expect(auth, "gate-auth 未禁止关键词白名单").toContain("禁止关键词白名单")
    expect(readDoc("AGENTS.md"), "AGENTS 未指向 gate-auth").toContain("gate-auth")
    for (const file of ["skills/fxri-base-safety/SKILL.md", "skills/fxri-release-changelog/SKILL.md"]) {
      expect(readDoc(file), `${file} 未同步结构化授权原则`).toContain("不按关键词白名单")
    }
    const guideTasks = readDoc("docs/guide/tasks.md")
    expect(guideTasks, "任务指南缺少结构化的意图判定").toContain("意图判定` 是闭集")
    expect(guideTasks, "任务指南仍在写本仓全量授权参数").not.toContain("--full-intent")
  })

  // 任务级 / 全量门禁拆分是本仓特有做法；随包技能只写通用分层，不复制本仓命令与流水线细节
  it("随包技能不出现本仓特有的门禁命令与流水线细节", () => {
    const forbidden = ["pnpm verify", "--allow-full", "--full-intent", "FX_TOOLKIT_PIPELINE", "concept-history", "cli-golden"]
    const files = (readdirSync(join(process.cwd(), "skills"), { recursive: true }) as string[]).filter((file) => file.endsWith(".md"))
    for (const file of files) {
      const text = readDoc(join("skills", file).split("\\").join("/"))
      for (const token of forbidden) expect(text.includes(token), `skills/${file} 出现本仓特有细节 ${token}`).toBe(false)
    }
  })

  // 技能写作的三条通用纪律：写前看体量、引用必须可解析、同一判据只留一处权威表述
  // 一段一行曾被套到脚本块上，导致文档站脚本被压成一行、构建失败：技能与载体都要写明豁免
  it("一段一行豁免代码块与脚本样式块，触达示例路径不加反引号", () => {
    for (const file of ["skills/fxri-writing-docs/references/page-copy.md", ".toolkit/charter/docs.md"]) {
      const text = readDoc(file)
      expect(text, `${file} 未写代码块豁免`).toContain("不参与一段一行判定")
      expect(text, `${file} 未写脚本样式块豁免`).toContain("<script>")
    }
    expect(readDoc("skills/fxri-plan-task/references/task-spec.md"), "触达示例仍带反引号").toContain("- 文档触达：docs/example.md")
  })

  it("技能写作要求体量预算、引用可解析与单一真源", () => {
    const text = readDoc("skills/fxri-writing-skill/SKILL.md")
    expect(text, "写作技能未写写前体量预算").toContain("先看入口当前体量与告警线")
    expect(text, "写作技能未写引用必须可解析").toContain("必须能在所在包登记中解析")
    expect(text, "写作技能未写单一真源").toContain("同一判据只保留一处权威表述")
  })

  it("发版技能写明不可逆动作逐次授权与会话级授权的有效期", () => {
    const text = readDoc("skills/fxri-release-changelog/SKILL.md")
    expect(text).toContain("逐次授权")
    expect(text).toContain("仅本次会话有效")
  })

  // 只读判据此前只在技能里有、规则层缺位，且技能按触发匹配加载，纯检查请求未必加载到闸门所在技能：
  // 三处都锁死，防止只改一处（或后续被改回「按词表触发」）
  it("建档与复核技能写明「只读型请求默认只读」并按意图判定，规则块不复述", () => {
    for (const file of ["skills/fxri-plan-task/SKILL.md", "skills/fxri-plan-review/SKILL.md"]) {
      const text = readDoc(file)
      expect(text, `${file} 缺少只读型请求的判据`).toContain("只读")
      expect(text, `${file} 未写明按意图与最终动作判定`).toContain("意图")
      expect(text, `${file} 未声明示例非穷举`).toContain("非穷举")
    }
    expect(composeRules(["workflow"]), "规则块不应承载只读型请求的授权判据").not.toContain("非穷举")
  })
})

describe("文档一致性：收尾链单一真源", () => {
  const SPEC = "skills/fxri-plan-task/references/task-spec.md"

  // 违规判据：同一行的箭头链里，提交 / task commit 作为独立一段出现，且链上已有归档或沉淀
  function chainEndsWithCommit(line: string): boolean {
    const segments = line.split("→").map((item) => item.trim())
    if (segments.length < 3) return false
    const commitIndex = segments.findIndex((item) => /^(`?task commit`?|提交)/.test(item))
    if (commitIndex <= 0) return false
    return /归档|沉淀/.test(segments.slice(0, commitIndex).join("→"))
  }

  it("收尾链只在任务规格定义一次，其他文档不以提交结尾", () => {
    const spec = readDoc(SPEC)
    expect(spec, "task-spec 缺少收尾链唯一定义").toContain("验收 → 归档 → 简报确认 → 沉淀 → 提交")
    expect(spec, "task-spec 未声明版本动作独立授权").toContain("推送、发版、打标签属独立版本动作")

    const files = [...collectMarkdown("docs", []), ...collectMarkdown("skills", [])]
    const offenders: string[] = []
    for (const file of files) {
      if (file === SPEC || file.startsWith("docs/changelog")) continue
      readDoc(file)
        .split("\n")
        .forEach((line, index) => {
          if (chainEndsWithCommit(line)) offenders.push(`${file}:${index + 1}`)
        })
    }
    expect(offenders, `收尾链应指向 ${SPEC}，以下位置仍以提交结尾：${offenders.join("、")}`).toEqual([])

    // 定义句本身是唯一允许把提交接进箭头链的位置
    const specChains = spec.split("\n").filter((line) => chainEndsWithCommit(line))
    expect(specChains, "任务规格应且只应定义一次含提交的收尾链").toHaveLength(1)

    // 散文变体：不允许把沉淀写成提交之前的步骤
    const prose: string[] = []
    for (const file of files) {
      if (file.startsWith("docs/changelog")) continue
      readDoc(file)
        .split("\n")
        .forEach((line, index) => {
          if (/沉淀[^\n。]{0,12}提交前/.test(line)) prose.push(`${file}:${index + 1}`)
        })
    }
    expect(prose, `以下位置把沉淀写在提交之前：${prose.join("、")}`).toEqual([])
  })

  it("合规范本保留「提交随收尾执行、版本动作独立授权」的表述", () => {
    expect(readDoc("docs/overview.md"), "overview 未写提交随收尾执行").toContain("提交随收尾执行（项目支持提交时）")
    expect(readDoc("docs/getting-started.md"), "getting-started 未写提交随收尾执行").toContain("项目支持提交时，提交随收尾执行")
    expect(readDoc("docs/index.md"), "index 收尾链未止于沉淀").toContain("验收 → 归档 → 沉淀")
  })
})

describe("文档一致性：单次交付提交口径", () => {
  it("现行载体不再残留允许多次提交的旧口径", () => {
    const spec = readDoc("skills/fxri-plan-task/references/task-spec.md")
    expect(spec, "task-spec 仍残留允许多次").not.toContain("提交随收尾执行，允许多次")
    expect(spec, "task-spec 缺跨任务的单次口径").toContain("每个任务一次交付提交，跨任务可多次")
    expect(spec, "task-spec 仍写每任务").not.toContain("每任务")
    expect(spec, "task-spec 仍写每计划").not.toContain("每计划")
    expect(spec, "task-spec 缺每个任务表述").toContain("每个任务完成")
    expect(spec, "task-spec 缺每个计划表述").toContain("每个计划从 R1 起")
    const recap = readDoc("skills/fxri-plan-recap/SKILL.md")
    expect(recap, "recap 仍残留至少一次提交、允许多次").not.toContain("至少一次提交、允许多次")
    expect(recap, "recap 缺单次交付提交口径").toContain("一个任务一次交付提交")
  })
})

describe("文档一致性：展示确认措辞不自证已贴", () => {
  it("CLI 与文档统一为标记已确认口径，不再声称已贴入回复正文", () => {
    const taskCmd = readDoc("src/commands/task.ts")
    expect(taskCmd, "task.ts 帮助仍声称已贴入回复正文").not.toContain("标记计划表已贴入回复正文")
    expect(taskCmd, "task.ts 回显仍声称已标记已展示").not.toContain("已标记已展示")
    expect(taskCmd, "task.ts 缺少标记已确认口径").toContain("标记计划表已确认")
    const cliDoc = readDoc("docs/cli/task.md")
    expect(cliDoc, "docs/cli/task.md 仍写标记已展示").not.toContain("标记已展示")
    expect(cliDoc, "docs/cli/task.md 仍声称已贴入回复正文").not.toContain("确认已贴入回复正文")
    const guide = readDoc("docs/guide/tasks.md")
    expect(guide, "任务指南仍写已展示，待确认").not.toContain("已展示，待确认")
    expect(guide, "任务指南仍写不自动标记已展示").not.toContain("不自动标记已展示")
  })
})

describe("文档一致性：进度汇报", () => {
  it("技能入口与 report 参考写死进度汇报的三种形态，并只指向单一交付规则", () => {
    for (const file of ["skills/fxri-plan-task/SKILL.md", "skills/fxri-plan-task/references/report.md"]) {
      expect(readDoc(file), `${file} 缺少进度汇报`).toContain("进度汇报")
    }
    const report = readDoc("skills/fxri-plan-task/references/report.md")
    expect(report, "report 缺少一行简报").toContain("一行简报")
    expect(report, "report 缺少结束汇报").toContain("结束汇报")
    expect(report, "report 未写交付命令").toContain("task report")
    expect(report, "report 未声明唯一展示规则").toContain("唯一展示规则")
  })

  it("简报与结束汇报要求单行纯文本输出，不得放进代码块", () => {
    const report = readDoc("skills/fxri-plan-task/references/report.md")
    expect(report, "report 未禁止放进代码块").toContain("不得放进代码块")
    expect(report, "report 未写纯文本行输出").toContain("纯文本")
    expect(report, "report 未写进度字段").toContain("进度：")
    expect(report, "report 未写计划顺序口径").toContain("计划行数")
    expect(report, "report 仍残留收口率口径").not.toContain("已收口计划行")
    expect(report, "report 仍残留提交号字段").not.toContain("提交：")
    expect(report, "report 仍残留统计行口径").not.toContain("计划统计：")
    expect(report, "report 仍残留非任务行口径").not.toContain("非任务行：")
    expect(report, "report 仍残留旧汇总术语").not.toContain("汇总行")
    expect(report, "report 仍残留旧计划结束前缀").not.toContain("计划结束：")
    expect(report, "report 仍残留旧过程行标签").not.toContain("过程行：")
  })

  // 旧模型要求人工粘贴 data.reportText；新模型由命令打印、贴正文后标记已展示
  it("任务技能收敛到 report.md 单一交付规则，不再要求 data.table / reportText", () => {
    const files = [
      "skills/fxri-plan-task/SKILL.md",
      "skills/fxri-plan-task/references/plan-table.md",
      "skills/fxri-plan-task/references/report.md",
      "skills/fxri-plan-task/references/task-spec.md",
      "skills/fxri-plan-task/references/traceability.md",
      "skills/fxri-plan-task/references/gate-auth.md",
    ]
    for (const file of files) {
      const text = readDoc(file)
      for (const stale of ["data.table", "data.reportText", "先贴后确认"]) {
        expect(text, `${file} 仍残留旧规则「${stale}」`).not.toContain(stale)
      }
    }
    for (const file of [
      "skills/fxri-plan-task/SKILL.md",
      "skills/fxri-plan-task/references/task-spec.md",
      "skills/fxri-plan-task/references/traceability.md",
    ]) {
      expect(readDoc(file), `${file} 未指向 report.md 单一规则`).toContain("report.md")
    }
  })

  it("任务指南与 CLI 页统一为 task report 交付，不再要求粘贴 data.reportText", () => {
    const guide = readDoc("docs/guide/tasks.md")
    expect(guide, "任务指南缺少 task report").toContain("task report")
    expect(guide, "任务指南缺少打印").toContain("打印")
    expect(guide, "任务指南缺少确认展示").toContain("--shown")
    expect(guide, "任务指南仍要求 data.reportText").not.toContain("data.reportText")
    expect(guide, "任务指南仍要求 data.table").not.toContain("data.table")
    const cli = readDoc("docs/cli/task.md")
    expect(cli, "CLI 页缺少 task report").toContain("task report")
    expect(cli, "CLI 页仍要求 data.reportText").not.toContain("data.reportText")
    expect(cli, "CLI 页仍要求取 data.table 贴正文").not.toContain("取 `data.table`")
  })

  it("结束汇报后必须给出叙述性总结", () => {
    const report = readDoc("skills/fxri-plan-task/references/report.md")
    expect(report, "report 缺少叙述性总结").toContain("叙述性总结")
    // 增量判断口径：只写前文未提及的判断，不强制固定五项清单
    for (const phrase of ["增量判断段", "前文未单独提及的判断", "不设固定小标题", "不要求五项齐全"]) {
      expect(report, `report 叙述性总结缺少口径项：${phrase}`).toContain(phrase)
    }
    expect(report, "report 仍把固定五项写成要求").not.toContain("覆盖本次改动结论、关键文件与提交、验证结果、影响与风险、下一步动作")
    expect(report, "report 仍保留禁止小结的旧口径").not.toContain("不得另加「做了什么 / 验收」等小结")
    const guide = readDoc("docs/guide/tasks.md")
    expect(guide, "任务指南缺少叙述性总结").toContain("叙述性总结")
    expect(guide, "任务指南未同步增量判断口径").toContain("增量判断段")
  })

  it("结束汇报作为本轮最后一次工具调用，中间简报确认后可继续", () => {
    const report = readDoc("skills/fxri-plan-task/references/report.md")
    expect(report, "report 未写结束汇报的交付时点").toContain("本轮最后一次工具调用")
    expect(report, "report 未写中间简报可继续").toContain("确认后继续下一个任务")
    for (const file of ["docs/guide/tasks.md", "docs/cli/task.md"]) {
      expect(readDoc(file), `${file} 缺少 task report`).toContain("task report")
    }
  })

  it("恢复执行先重印计划表，且恢复重印不算重贴", () => {
    expect(readDoc("skills/fxri-plan-task/references/plan-table.md"), "plan-table 未写恢复场景首个动作").toContain("首个动作是用 `task resume <键>`")
    expect(readDoc("docs/guide/tasks.md"), "任务指南未写恢复重印").toContain("重印并续租")
  })

  it("交付时点口径在任务规格与兄弟技能里同源", () => {
    for (const file of [
      "skills/fxri-plan-review/SKILL.md",
      "skills/fxri-plan-recap/SKILL.md",
      "skills/fxri-release-changelog/SKILL.md",
    ]) {
      const text = readDoc(file)
      expect(text, `${file} 仍把汇报一律写成最后一次工具调用`).not.toMatch(/`(?:task report|--shown)` 作为本轮最后一次工具调用/)
      expect(text, `${file} 未区分中间简报与结束汇报`).toContain("结束汇报")
    }
    // 任务规格不再复述交付规则，只留指向汇报参考的指针
    expect(readDoc("skills/fxri-plan-task/references/task-spec.md"), "task-spec 未指向 report.md").toContain("交付时点与形态见 `report.md`")
    expect(readDoc("docs/concepts.md"), "概念页仍写无条件最后一次").not.toContain("确认命令作为本轮最后一次工具调用")
  })

  it("全量门禁只在不可逆流程前跑，与末位任务无关", () => {
    const spec = readDoc("skills/fxri-plan-task/references/task-spec.md")
    expect(spec, "task-spec 未写明与末位无关").toContain("与是否末位任务无关")
    expect(readDoc("skills/fxri-plan-task/references/report.md"), "report 仍在绑定末位任务与全量").not.toContain("末位任务行若还要跑全量门禁")
    expect(readDoc("docs/guide/tasks.md"), "任务指南仍在绑定末位任务与全量").not.toContain("计划行若还要跑全量门禁")
  })

  it("CLI 任务页保留交付命令用法与指南指针", () => {
    const cli = readDoc("docs/cli/task.md")
    for (const phrase of ["toolkit task report <键>", "--shown", "不删除记录"]) {
      expect(cli, `docs/cli/task.md 缺少「${phrase}」`).toContain(phrase)
    }
    expect(cli, "docs/cli/task.md 未指向任务指南的进度汇报小节").toContain("../guide/tasks#计划表与进度汇报")
    const guide = readDoc("docs/guide/tasks.md")
    expect(guide, "任务指南缺少待交付文件位置").toContain(".toolkit/cache/report/")
  })
})

// 输出收尾与不可逆回显属可变流程：规则层只留稳定纪律，细则落在技能，避免全局规则快照失同步
describe("文档一致性：可见输出收尾", () => {
  it("规则层不承载可见输出收尾流程细节，长任务播报下沉到报告参考", () => {
    const rule = readDoc("templates/rules/output.md")
    expect(rule, "output 规则仍在复述可见输出收尾").not.toContain("可见输出收尾")
    expect(rule, "output 规则仍在复述展示不阻断已授权执行").not.toContain("展示不阻断已授权执行")
    expect(rule, "output 规则仍在复述长任务播报细节").not.toContain("长任务中间只报关键节点")
    expect(readDoc("skills/fxri-plan-task/references/report.md"), "report 未承接长任务播报口径").toContain("长任务中间只报关键节点")
  })

  it("不可逆动作回显口径在闸门、发版与收尾技能一致，AGENTS 只留判据与指针", () => {
    const phrase = "已授权时直接执行，回显随本轮结果在末尾展示；未授权时回显后结束本轮等待确认"
    for (const file of [
      "skills/fxri-plan-task/references/gate-auth.md",
      "skills/fxri-release-changelog/SKILL.md",
      "skills/fxri-plan-recap/SKILL.md",
    ]) {
      expect(readDoc(file), `${file} 未同步不可逆动作回显口径`).toContain(phrase)
    }
    const agents = readDoc("AGENTS.md")
    expect(agents, "AGENTS 未指向 gate-auth").toContain("gate-auth")
    expect(agents, "AGENTS 仍在逐字复述回显细节").not.toContain(phrase)
  })

  it("计划表与闸门参考写明展示不是新闸门、待授权时贴完停轮等授权", () => {
    const table = readDoc("skills/fxri-plan-task/references/plan-table.md")
    expect(table, "plan-table 未写展示计划表不是新闸门").toContain("展示计划表不是新闸门")
    expect(table, "plan-table 未写待授权时结束本轮等授权").toContain("展示完结束本轮等用户对开工闸门的肯定答复")
    expect(table, "plan-table 未写 --grant 授权入口").toContain("--grant")
    expect(table, "plan-table 仍在无条件要求继续执行").not.toContain("不得因展示结束本轮")
    expect(readDoc("skills/fxri-plan-task/references/gate-auth.md"), "gate-auth 未写展示不是新闸门").toContain("展示不是新闸门")
    expect(table, "plan-table 未写已获授权不贴待授权表").toContain("已获授权时不贴待授权表")
    expect(readDoc("skills/fxri-plan-task/references/gate-auth.md"), "gate-auth 未写 --grant 授权入口").toContain("--grant")
    expect(readDoc("docs/guide/tasks.md"), "任务指南未写已获授权不贴待授权表").toContain("已获授权时不贴待授权表")
  })

  it("技能入口保留任务分解指针且 5.5 整节下沉不丢失", () => {
    const skill = readDoc("skills/fxri-plan-task/SKILL.md")
    expect(skill, "SKILL 入口未恢复任务分解指针").toContain("展示协议、任务分解与计划表见")
    expect(skill, "SKILL 入口仍承载 5.5 详情").not.toContain("哪些任务会遇到这条")
    expect(skill, "SKILL 入口缺少 5.5 下沉指针").toContain("references/charter-maintenance.md`「任务级规范沉淀」")
    const maintenance = readDoc("skills/fxri-plan-task/references/charter-maintenance.md")
    expect(maintenance, "charter-maintenance 未承接 5.5 原文").toContain("哪些任务会遇到这条")
    expect(maintenance, "charter-maintenance 未承接完全静默").toContain("完全静默")
  })

  it("展示协议同类措辞不再指示贴后停轮或放本轮末尾", () => {
    const taskCmd = readDoc("src/commands/task.ts")
    expect(taskCmd, "task add 提示仍在指示贴后停轮").not.toContain("贴后不得再调工具")
    expect(taskCmd, "task add 提示仍在指示展示放本轮末尾").not.toContain("展示放本轮末尾")
    // 建档后提示：待授权时贴完结束本轮等授权，授权走 --grant 重出
    expect(taskCmd, "task add 提示仍在无条件催促继续执行").not.toContain("贴表确认后继续补齐任务档、转进行中并执行")
    expect(taskCmd, "task add 提示未写确认展示后结束本轮等授权").toContain("确认展示后结束本轮")
    expect(taskCmd, "task add 提示未写 --grant 授权入口").toContain("--grant")
    expect(taskCmd, "task add 提示未写已授权单表路径").toContain("不要先出待授权表")
    const report = readDoc("skills/fxri-plan-task/references/report.md")
    expect(report, "report 未写中间简报确认后不得结束本轮").toContain("不得因贴简报或确认结束本轮")
    expect(report, "report 未写中间简报 --shown 只解除交付阻断").toContain("中间简报的 `--shown` 只解除交付阻断")
    expect(report, "report 仍写 --shown 证明已按流程贴入正文").not.toContain("只证明已按流程贴入正文")
    expect(readDoc("docs/cli/task.md"), "CLI 页丢失贴入正文后同一轮").toContain("贴入正文后同一轮")
    expect(readDoc("skills/fxri-plan-review/SKILL.md"), "plan-review 仍在把复核表写成本轮最后内容").not.toContain("作为本轮最后内容")
    const catalog = readDoc("concepts/catalog.json")
    expect(catalog, "concepts 仍在写展示命令放本轮末尾").not.toContain("展示命令放本轮末尾")
    expect(catalog, "concepts 仍在写交付命令放本轮末尾").not.toContain("交付命令放本轮末尾")
    const concepts = readDoc("docs/concepts.md")
    expect(concepts, "concepts 生成页仍在写展示命令放本轮末尾").not.toContain("展示命令放本轮末尾")
    expect(concepts, "concepts 生成页仍在写交付命令放本轮末尾").not.toContain("交付命令放本轮末尾")
  })

  it("报告参考把交付命令写成本轮最后一次工具调用，输出后不再调工具", () => {
    const report = readDoc("skills/fxri-plan-task/references/report.md")
    expect(report, "report 未写最后一次工具调用").toContain("本轮最后一次工具调用")
    expect(report, "report 未写输出后不再发起工具调用").toContain("不再发起工具调用")
  })

  it("概念目录的进度回显含命令交付变体", () => {
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{ id: string; variants: Array<{ id: string; summary: string }> }>
    }
    const variant = catalog.concepts.find((item) => item.id === "progress-echo")?.variants.find((item) => item.id === "report-command")
    expect(variant, "progress-echo 缺少 report-command 变体").toBeDefined()
    expect(variant?.summary, "report-command 未写标记已打印").toContain("标记已打印")
  })
})

// 版本登记：规则 / 主题 / 契约版本必须在源码与文档中一致，未登记即视为未纳入监管
describe("文档一致性：版本登记", () => {
  it("规则 / 主题 / 契约版本与文档登记一致且格式合法", () => {
    const pick = (file: string, pattern: RegExp): string => {
      const matched = pattern.exec(readDoc(file))
      expect(matched, `${file} 未找到版本常量`).not.toBeNull()
      return matched?.[1] as string
    }
    const ruleTable = readDoc("docs/cli/docs-check.md")
    const latest = (command: string): string | undefined =>
      [...ruleTable.matchAll(new RegExp(`\\| \`${command}\` \\| ([0-9.]+) \\|`, "g"))].at(-1)?.[1]

    for (const [file, constant, command] of [
      ["src/docs/nav.ts", "NAV_RULES_VERSION", "docs nav check"],
      ["src/docs/titles.ts", "TITLES_RULES_VERSION", "docs titles check"],
      ["src/docs/dist.ts", "DIST_RULES_VERSION", "docs check"],
    ] as const) {
      const version = pick(file, new RegExp(`${constant} = "([^"]+)"`))
      expect(version, `${constant} 格式非法`).toMatch(/^\d+\.\d+\.\d+$/)
      expect(version, `${constant} 未与 docs-check 规则表最新行同步`).toBe(latest(command))
    }

    const theme = pick("src/docs/theme.ts", /THEME_VERSION = "([^"]+)"/)
    expect(theme, "主题版本格式非法").toMatch(/^\d+\.\d+$/)
    expect(pick("templates/docs-theme/custom.css", /fxri-docs-theme: ([0-9.]+)/)).toBe(theme)
    expect(pick("docs/.vitepress/theme/custom.css", /fxri-docs-theme: ([0-9.]+)/)).toBe(theme)
    expect(readDoc("docs/cli/docs-theme.md")).toContain(`/* fxri-docs-theme: ${theme} */`)

    const contract = pick("src/skill/types.ts", /STATE_SCHEMA_VERSION[^=]*= "([^"]+)"/)
    expect(contract, "契约版本格式非法").toMatch(/^\d+\.\d+$/)
    expect(readDoc("docs/config/skill.md"), "契约版本未在配置参考登记").toContain(`"${contract}"`)
    expect(readDoc("docs/cli.md"), "契约版本未在 CLI 参考登记").toContain(`"${contract}"`)
  })

  // 整理历史必须无痕：动作不归档、不提交；执行期记录与风险/清理提醒缺一即失败
  it("历史整理无痕口径、风险提示与清理提醒齐全", () => {
    const reference = readDoc("skills/fxri-base-adoption/references/history-compaction.md")
    for (const phrase of ["执行期记录", "不可逆", "不归档", "不提交", "清理"]) {
      expect(reference, `history-compaction 缺少「${phrase}」`).toContain(phrase)
    }
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{ id: string; adoption: { steps: Array<{ title: string; detail: string }> } }>
    }
    const concept = catalog.concepts.find((item) => item.id === "history-compaction")
    expect(concept, "概念目录缺少 history-compaction").toBeDefined()
    const details = (concept?.adoption.steps ?? []).map((step) => step.detail).join("\n")
    expect(details).toContain("不可逆")
    expect(details).toContain("执行期记录")
    expect(details).toContain("清理备份与执行期记录")
  })

  // 多版本测试与多面一致默认只作用于未推送批次；默认对象、空批次与全仓搜索边界缺一即失败
  it("多版本测试与多面一致的默认作用对象落档齐全", () => {
    const versionMatrix = readDoc("skills/fxri-base-adoption/references/version-matrix.md")
    for (const phrase of ["未推送批次", "最终树", "无对象可测"]) {
      expect(versionMatrix, `version-matrix 缺少「${phrase}」`).toContain(phrase)
    }
    const multiFace = readDoc("skills/fxri-base-adoption/references/multi-face.md")
    for (const phrase of ["未推送改动", "全仓", "无对象可查"]) {
      expect(multiFace, `multi-face 缺少「${phrase}」`).toContain(phrase)
    }
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{
        id: string
        aliases: string[]
        summary: string
        adoption: { steps: Array<{ title: string }> }
      }>
    }
    const version = catalog.concepts.find((item) => item.id === "version-matrix-testing")
    expect(version?.summary).toContain("未推送批次")
    expect(version?.adoption.steps.some((step) => step.title === "定对象与范围")).toBe(true)
    const multi = catalog.concepts.find((item) => item.id === "three-way-consistency")
    // 旧名只作检索词：断言时按片段拼接，避免旧名回到正文与术语检查
    expect(multi?.aliases).toContain(["多方", "一致"].join(""))
    expect(multi?.summary).toContain("未推送改动")
    expect(multi?.adoption.steps.some((step) => step.title === "定对象与范围")).toBe(true)
  })

  // 改动面口径与发布批次边界：四个改动面概念共用同一口径，发版批次不按未推送提交推断
  it("改动面口径与发布批次边界落档齐全", () => {
    const surface = readDoc("skills/fxri-base-adoption/references/change-surface.md")
    for (const phrase of ["未推送批次", "事件 diff", "无改动面"]) {
      expect(surface, `change-surface 缺少「${phrase}」`).toContain(phrase)
    }
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{
        id: string
        variants: Array<{ id: string; summary: string }>
        adoption: { prerequisites: string[]; steps: Array<{ detail: string }> }
      }>
    }
    const concept = (id: string) => catalog.concepts.find((item) => item.id === id)
    for (const [id, variant] of [
      ["quality-gate", "changed-surface"],
      ["coverage-tiers", "changed-lines"],
    ] as const) {
      const summary = concept(id)?.variants.find((item) => item.id === variant)?.summary ?? ""
      expect(summary, `${id} 的改动面变体缺少未推送批次口径`).toContain("未推送批次")
    }
    expect(concept("build-trigger")?.adoption.steps.map((step) => step.detail).join("\n")).toContain("改动面")
    expect(concept("test-tiers")?.adoption.steps.map((step) => step.detail).join("\n")).toContain("改动面")
    expect(concept("release-pipeline")?.adoption.prerequisites.join("\n")).toContain("不等于未推送提交")
  })

  // 主题间距与 CI 分发：首页链接不再叠加间距，CI 预检与基础概念包可解析
  it("主题间距与 CI 基线分发落档齐全", () => {
    for (const file of ["templates/docs-theme/custom.css", "docs/.vitepress/theme/custom.css"]) {
      expect(readDoc(file), `${file} 的链接间距仍叠加`).toMatch(/\.VPFeatures \.VPFeature \.link-text \{[^}]*padding-top: 0;/)
    }
    expect(readDoc("skills/fxri-writing-docs/references/spacing.md")).toContain("总间距")
    expect(readDoc("skills/fxri-release-changelog/SKILL.md")).toContain("发布前 CI 预检")
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{ id: string; variants: Array<{ id: string }> }>
      bundles: Array<{ id: string; concepts: string[] }>
    }
    const hasVariant = (id: string, variant: string) =>
      (catalog.concepts.find((item) => item.id === id)?.variants ?? []).some((item) => item.id === variant)
    expect(hasVariant("release-pipeline", "ci-preflight")).toBe(true)
    expect(hasVariant("cross-platform", "path-identity")).toBe(true)
    expect(hasVariant("quality-gate", "counter-assertions")).toBe(true)
    // 首屏不闪烁：构建期定终态与首帧前初始化两种变体，文档与技能同步引用
    expect(hasVariant("first-paint-stability", "build-time")).toBe(true)
    expect(hasVariant("first-paint-stability", "early-init")).toBe(true)
    expect(readDoc("docs/cli/docs-theme.md")).toContain("fxriMarkdownTables")
    expect(readDoc("docs/cli/docs-theme.md")).toContain("widthInitScript")
    expect(readDoc("skills/fxri-writing-docs/references/responsive.md")).toContain("markdown-tables.ts")
    expect(catalog.bundles.find((item) => item.id === "ci-baseline")?.concepts).toEqual([
      "quality-gate",
      "cross-platform",
      "ci-independence",
      "version-matrix-testing",
      "fail-loud",
      "release-pipeline",
      "release-surface-boundary",
      "streaming-child-output",
    ])
  })
})

// 站点更新日志主页的期望内容：直接调用镜像脚本的转换函数，不在测试内复刻同一份逻辑
// （复刻会让脚本缺陷被同样的错误实现掩盖，CRLF 误报即由此漏过）
describe("文档一致性：更新日志镜像", () => {
  it("docs/changelog.md 与根 CHANGELOG.md 同步（漏跑同步脚本或手改镜像页即失败）", () => {
    const changelog = readFileSync(join(process.cwd(), "CHANGELOG.md"), "utf8")
    expect(readDoc("docs/changelog.md")).toBe(buildDocPages(changelog, { target: "docs/changelog.md" }).home)
  })
})

// 递归收集目录下的 md 文件，返回以仓库根为基准的 posix 路径（锚点比对需要稳定的键）
function collectMarkdown(dir: string, found: string[]): string[] {
  for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) collectMarkdown(rel, found)
    else if (entry.name.endsWith(".md")) found.push(rel)
  }
  return found
}

// 站内链接目标归一：VitePress 允许省略 .md、或写目录（视作 index.md），按三种写法在受检页集合内回退匹配
function resolvePage(page: string, anchorsOf: Map<string, Set<string>>): string | null {
  for (const candidate of [page, `${page}.md`, `${page}/index.md`]) {
    const norm = normalize(candidate).replace(/\\/g, "/")
    if (anchorsOf.has(norm)) return norm
  }
  return null
}

// README 由 GitHub / GitLab 渲染，锚点规则与文档站不同：
// 去标点、空白转连字符，数字开头不加 VitePress 的 `_` 前缀。
// 其余根 Markdown（AGENTS / SPEC / CHANGELOG）沿用原有 VitePress 口径，不在此处扩大范围。
function usesGithubAnchors(file: string): boolean {
  return file === "README.md"
}

function githubSlug(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
}

function githubAnchorsOfFile(markdown: string): Set<string> {
  const seen = new Map<string, number>()
  const anchors = new Set<string>()
  let fence = false
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence
      continue
    }
    if (fence) continue
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line)?.[1]
    if (!heading) continue
    const base = githubSlug(heading)
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    anchors.add(count === 0 ? base : `${base}-${count}`)
  }
  return anchors
}

// 导航数据已抽为 docs/site-nav.json（单一真源）：结构与命名规则由 `toolkit docs nav check` 校验，
// 此处只保留无法机检的旧称呼清理，避免同一事实两处维护
describe("文档一致性：导航文案", () => {
  it("不出现裸 FAQ、新手指南等旧称呼", () => {
    // 更新日志镜像页与按主版本归档页是生成物，条目里会记录历史旧称呼，不参与现行命名检查
    const generated = (file: string): boolean => file === "docs/changelog.md" || file.startsWith("docs/changelog/")
    for (const page of collectMarkdown("docs", []).filter((file) => !generated(file))) {
      const text = readDoc(page)
      expect(text.includes("新手指南"), `${page} 残留「新手指南」`).toBe(false)
      expect(/\[FAQ\]|^# FAQ$/m.test(text), `${page} 残留 FAQ 旧称呼`).toBe(false)
    }
  })
})

describe("文档一致性：站内链接目标与锚点可解析", () => {
  it("README / docs / skills 里的链接目标页都存在、#锚点都能在目标页标题中找到（路径打错、页面被删或锚点写错即失败）", async () => {
    const docsDir = join(process.cwd(), "docs")
    // 用 VitePress 自身的 markdown 渲染器产锚点：与站点实际 slugify 规则同源，不复刻规则
    const md = await createMarkdownRenderer(docsDir)
    // 受检范围：仓库根 md（README 等入口页指向 docs 的外链锚点）、docs 全量、skills 全量
    const files = [
      ...readdirSync(process.cwd()).filter((f) => f.endsWith(".md")),
      ...collectMarkdown("docs", []),
      ...collectMarkdown("skills", []),
    ]
    const anchorsOf = new Map<string, Set<string>>()
    const githubAnchors = new Map<string, Set<string>>()
    const h1Of = new Map<string, string>()
    const htmlOf = new Map<string, string>()
    for (const file of files) {
      const source = readFileSync(join(process.cwd(), file), "utf8")
      const html = md.render(source)
      htmlOf.set(file, html)
      anchorsOf.set(file, new Set([...html.matchAll(/<h[1-6][^>]*\sid="([^"]*)"/g)].map((m) => m[1] as string)))
      githubAnchors.set(file, githubAnchorsOfFile(source))
      const h1 = /<h1[^>]*\sid="([^"]*)"/.exec(html)?.[1]
      if (h1) h1Of.set(file, h1)
    }
    // README 按 GitHub / GitLab 锚点校验；docs/ 与 skills/ 仍按 VitePress
    const anchorsFor = (fromFile: string, target: string): Set<string> =>
      (usesGithubAnchors(fromFile) ? githubAnchors : anchorsOf).get(target) as Set<string>
    const problems: string[] = []
    // 相对链接按所在文件目录解析（README 写 ./docs/x.md、docs 内写 ./x.md、skills 子目录同理）；
    // 以 / 开头的站内绝对链接按站点根解析——本站 srcDir 即 docs/，故落到 docs/ 下
    const toRepoPath = (fromFile: string, p: string) => normalize(p.startsWith("/") ? join("docs", p.slice(1)) : join(dirname(fromFile), p)).replace(/\\/g, "/")
    for (const file of files) {
      for (const matched of (htmlOf.get(file) as string).matchAll(/href="([^"]*)"/g)) {
        // markdown-it 会把链接里的非 ASCII 百分号编码，先还原再比对
        let href = ""
        try {
          href = decodeURIComponent(matched[1] as string)
        } catch {
          continue
        }
        // 跳过外链（含协议或协议相对）
        if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) continue
        const [rawTarget, anchor] = href.split("#")
        // 渲染器把站内链接统一改写为 .html（原 .md 与无扩展名资源皆然），去掉查询串后剥离 .html 还原原写法
        const target = (rawTarget as string).split("?")[0] as string
        const cleanTarget = target.replace(/\.html$/i, "")
        // README 的纯锚点 href 由渲染器为标题自动生成，不是作者写的链接；README 没有手写自锚点，跳过以免误判
        if (usesGithubAnchors(file) && cleanTarget === "") continue
        // 纯锚点链接的目标页即当前页
        const page = cleanTarget === "" ? file : toRepoPath(file, cleanTarget)
        const resolved = resolvePage(page, anchorsOf)
        if (!resolved) {
          // 非 md 资源（LICENSE / 图片等）随磁盘存在性放行；真正断链（路径打错或页面被删）即失败
          if (existsSync(join(process.cwd(), page)) || existsSync(join(process.cwd(), `${page}.html`))) continue
          problems.push(`${file}：链接「${href}」指向的页面 ${page} 不存在`)
          continue
        }
        if (anchor && !anchorsFor(file, resolved).has(anchor)) {
          problems.push(`${file}：链接「${href}」的锚点在 ${resolved} 中不存在`)
        }
      }
      // 资源引用（markdown 图片与原始 HTML <img src>）不在 VitePress 死链检查范围，按磁盘存在性校验；
      // 外链与 data: 内联资源由协议正则一并跳过
      for (const matched of (htmlOf.get(file) as string).matchAll(/src="([^"]*)"/g)) {
        let src = ""
        try {
          src = decodeURIComponent(matched[1] as string)
        } catch {
          continue
        }
        if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("//")) continue
        const cleanSrc = (src.split("#")[0] as string).split("?")[0] as string
        if (cleanSrc === "") continue
        // 以 / 开头的资源按站点根解析（docs/ 下），其余按所在文件目录解析
        const resolved = cleanSrc.startsWith("/") ? join("docs", cleanSrc.slice(1)) : join(dirname(file), cleanSrc)
        if (!existsSync(join(process.cwd(), resolved))) {
          problems.push(`${file}：资源引用「${src}」指向的文件 ${normalize(resolved).replace(/\\/g, "/")} 不存在`)
        }
      }
    }
    // H1 自锚点只检查源码里的显式链接：渲染器会为每个标题生成 header-anchor，
    // 那是标题自身的一部分，不是作者写的链接
    for (const file of files) {
      let fence = false
      for (const line of readFileSync(join(process.cwd(), file), "utf8").replace(/\r\n/g, "\n").split("\n")) {
        if (/^\s*(```|~~~)/.test(line)) {
          fence = !fence
          continue
        }
        if (fence) continue
        for (const matched of line.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
          const raw = matched[1] as string
          if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")) continue
          const [rawTarget, anchor] = raw.split("#")
          if (!rawTarget || !anchor) continue
          const resolved = resolvePage(toRepoPath(file, rawTarget), anchorsOf)
          if (!resolved) continue
          let decoded = anchor
          try {
            decoded = decodeURIComponent(anchor)
          } catch {
            continue
          }
          if (!usesGithubAnchors(file) && decoded === h1Of.get(resolved)) {
            problems.push(`${file}：链接「${raw}」的锚点等于目标页 H1，改为页面链接`)
          }
        }
      }
    }
    expect(problems).toEqual([])
  })
})

describe("文档一致性：根 Markdown 的锚点规则", () => {
  it("按 GitHub / GitLab 规则去标点，数字开头不保留 VitePress 的 _ 前缀", () => {
    expect(githubSlug("几个术语，先说人话")).toBe("几个术语先说人话")
    expect(githubSlug("30 秒上手")).toBe("30-秒上手")
    expect(githubSlug("conventions/：规范沉淀地")).toBe("conventions规范沉淀地")
    expect(githubSlug("工具和 skills 都得装吗？")).toBe("工具和-skills-都得装吗")
  })
})

// 站点导航/侧边栏链接不在 VitePress 死链检查范围内（实测改坏 nav 后 build 仍成功），
// 故从导航数据里提取站内 link，落到 docs/ 下做存在性校验；带 # 的锚点按目标页真实标题校验
describe("文档一致性：站点导航与侧边栏链接目标存在", () => {
  it("docs/site-nav.json 的站内链接都指向存在的文档页，带 # 的锚点能在目标页标题中找到（路径打错、页面被删或锚点写错即失败）", async () => {
    const docsDir = join(process.cwd(), "docs")
    // 锚点用 VitePress 自身渲染器产出：与站点实际 slugify 规则同源，测试内不复刻规则
    const md = await createMarkdownRenderer(docsDir)
    const anchorsOf = new Map<string, Set<string>>()
    for (const page of collectMarkdown("docs", [])) {
      const html = md.render(readFileSync(join(process.cwd(), page), "utf8"))
      anchorsOf.set(page, new Set([...html.matchAll(/<h[1-6][^>]*\sid="([^"]*)"/g)].map((m) => m[1] as string)))
    }
    const problems: string[] = []
    // 只取以 / 开头的站内写法：外链（http…）与相对路径天然不参与
    for (const matched of readDoc("docs/site-nav.json").matchAll(/"link":\s*"(\/[^"]*)"/g)) {
      const href = matched[1] as string
      const [rawTarget, anchor] = href.split("#")
      const clean = (rawTarget as string).replace(/^\/+/, "")
      // 站点根链接（'/'）视作首页 docs/index.md
      const page = normalize(join("docs", clean === "" ? "index.md" : clean)).replace(/\\/g, "/")
      const resolved = resolvePage(page, anchorsOf)
      if (!resolved) {
        problems.push(`docs/site-nav.json：导航链接「${href}」指向的页面 ${page} 不存在`)
        continue
      }
      // VitePress 对非 / 结尾的站内链接补 .html，目录页必须显式以 / 结尾，否则产物不可达
      if (isDirectoryLinkWithoutSlash(href, resolved)) {
        problems.push(`docs/site-nav.json：导航链接「${href}」指向目录页，须以 / 结尾（VitePress 会补 .html）`)
        continue
      }
      // 导航允许指向页内小节锚点，但锚点须真实存在：写错或标题改名后未同步导航即静默失效
      if (anchor && !anchorsOf.get(resolved)!.has(anchor)) {
        problems.push(`docs/site-nav.json：导航链接「${href}」的锚点在 ${resolved} 中不存在`)
      }
    }
    expect(problems).toEqual([])
  })
})

// 站点静态资源引用同样不在 VitePress 检查范围内（实测移除 docs/public/logo.png 后 build 仍成功）：
// themeConfig.logo 与 head 的 favicon / og:image 指向 docs/public/ 下的文件，缺失时构建全绿、图标静默失效
describe("文档一致性：站点配置引用的静态资源存在", () => {
  it("config.mts 的 logo / favicon / og:image 都指向 docs/public 下存在的文件（改名或删除即失败）", () => {
    const config = readDoc("docs/.vitepress/config.mts")
    // 三种写法分别取值：logo 为引号路径；favicon / og:image 为 `${base}` / `${siteUrl}` 模板前缀 + 文件名
    // 引号形态按项目格式化口径（双引号）与历史写法（单引号）都接受，只校验取到的资源路径
    const refs = [
      /logo:\s*["']\/([^"']+)["']/.exec(config)?.[1],
      /rel:\s*["']icon["'],\s*href:\s*`\$\{base\}([^`]+)`/.exec(config)?.[1],
      /property:\s*["']og:image["'],\s*content:\s*`\$\{siteUrl\}([^`]+)`/.exec(config)?.[1],
    ]
    expect(refs.every(Boolean), "config.mts 未取到 logo / favicon / og:image 三处引用").toBe(true)
    for (const ref of refs) {
      const target = join("docs", "public", ref as string)
      expect(existsSync(join(process.cwd(), target)), `config.mts 引用的静态资源 ${target} 不存在`).toBe(true)
    }
  })
})

// 提交信息规则的真源已归位 templates/rules/commit.md；.trae 自用规则与 docs 页面均为投影
// 三处正文须逐字一致（规范 C-16），此处锁模板与 .trae 的镜像，docs 页面另由模块组合测试覆盖
describe("文档一致性：提交信息规则模板真源镜像", () => {
  it("templates/rules/commit.md 正文与 .trae/rules/git-commit-message.md 逐字一致（只改一处即失败）", () => {
    // 模板首行是模块更新时间锚点，比对时剔除；frontmatter 是 agent 规则元数据、生成标记是 rule sync 的说明行，同样不进正文
    const template = readDoc("templates/rules/commit.md")
    expect(template, "templates/rules/commit.md 首行缺少规则更新时间锚点").toMatch(/^> 规则更新时间 [^\n]*\n/)
    const body = template.replace(/^> 规则更新时间 [^\n]*\n/, "").trim()
    const source = readDoc(".trae/rules/git-commit-message.md")
      .replace(/^---\n[\s\S]*?\n---\n/, "")
      .replace(/^\s*<!-- 由 toolkit 生成[^\n]*\n\n?/, "")
      .trim()
    expect(body).toBe(source)
  })
})

// 规则层三处更新锚点（C-15）此前无任何检测入口：锚点行是用户侧规则快照的自查依据，
// 整行被删或格式走样都会让快照失同步无从识别
describe("文档一致性：规则层更新锚点", () => {
  // 两个规则页的锚点位于 4 反引号 markdown 规则全文围栏块的首行
  const fenceAnchor = (file: string) => {
    const fenced = /^````markdown\n([^\n]*)/m.exec(readDoc(file))
    expect(fenced, `${file} 缺少 4 反引号 markdown 规则全文围栏块`).toBeTruthy()
    return fenced?.[1] as string
  }

  it("四篇规则页的规则全文首行为合法更新时间锚点", () => {
    for (const file of ["docs/rules/commit.md", "docs/rules/ai.md", "docs/rules/usage.md"]) {
      expect(fenceAnchor(file), `${file} 的规则全文首行不是合法更新时间锚点`).toMatch(/^> 规则更新时间 \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
    }
  })

  it("各规则页复制块与模板模块组合逐字一致", () => {
    // 拆分只允许换载体，不允许改正文：页面投影必须等于 composeRules(pages[].modules)
    const ruleset = loadRuleset()
    for (const page of ruleset.pages) {
      const file = `docs/rules/${page.page}.md`
      const fenced = /^````markdown\n([\s\S]*?)^````/m.exec(readDoc(file))?.[1]
      expect(fenced, `${file} 缺少 4 反引号 markdown 规则全文围栏块`).toBeTruthy()
      expect((fenced as string).trim(), `${file} 与模块组合不一致`).toBe(composeRules(page.modules).trim())
    }
  })

  it("usage 规则保留可执行性措辞：立即上报、只读豁免、回复前自检", () => {
    // 这三处是规则能否被稳定执行的判据，缺任意一处都会退回「等批次 / 等授权 / 忘报」的旧形态
    const rule = composeRules(["usage"])
    for (const phrase of ["立即执行", "不受只读请求", "回复前自检"]) {
      expect(rule, `规则全文缺少「${phrase}」`).toContain(phrase)
    }
  })

  it("规则模块职责边界：规则只留自身纪律，技能流程纪律不再进规则块", () => {
    const role = composeRules(["role"])
    const core = composeRules(["core"])
    const output = composeRules(["output"])
    const workflow = composeRules(["workflow"])
    expect(role, "角色定位不应再含三条红线").not.toContain("三条红线")
    // 角色定位只留身份、决策权与分工声明，能力清单与工作环路已不再保留
    expect(role, "角色定位仍保留能力清单").not.toContain("七项通用能力")
    expect(role, "角色定位仍保留工作环路").not.toContain("工作环路")
    expect(role, "角色定位缺少决策权归属").toContain("最终决策者")
    // 分工与安装独立性属维护者约束，留在规则页正文，不进规则模块
    expect(role, "角色定位仍含维护者约束").not.toContain("各自独立安装")
    expect(role, "角色定位仍含分工声明").not.toContain("分工：")
    const indexPage = readDoc("docs/rules/index.md")
    expect(indexPage, "规则页缺少维护者约束承接").toContain("维护者约束（不进规则模块）")
    expect(indexPage, "规则页未承接安装独立性说明").toContain("各自独立安装")
    for (const phrase of ["证据优先", "风险披露", "不自行安装", "安装需求进方案", "建议与加固须有触发证据", "会话上下文可能已过期", "未验证"]) {
      expect(workflow, `工作流缺少规则自身纪律：${phrase}`).toContain(phrase)
    }
    // 技能职责条目不得回流规则块：任务流程与授权判据由技能承载
    for (const phrase of ["先复述再行动", "方案先行", "默认拒绝", "闸门", "技能细则与项目公约优先", "规则兜底"]) {
      expect(workflow, `规则块不应承载技能职责：${phrase}`).not.toContain(phrase)
    }
    for (const phrase of ["结论先行，给判断，不复述过程", "末尾综合只写前文没有的判断", "没有新判断就不写综合"]) {
      expect(output, `输出与表达缺少：${phrase}`).toContain(phrase)
    }
    for (const phrase of ["面向用户的命令、表单与流程", "面向用户与 AI 的说明文本"]) {
      expect(output, `输出与表达仍混入维护者约束：${phrase}`).not.toContain(phrase)
    }
    for (const phrase of ["所有代码注释必须使用中文", "关键逻辑须有注释说明", "数据文件保持既有紧凑格式", "以仓库 lint / 格式配置与相邻文件为准"]) {
      expect(core, `代码与数据规范缺少：${phrase}`).toContain(phrase)
    }
    for (const phrase of ["面向用户的命令、表单与流程", "面向用户与 AI 的说明文本", "不自行安装", "会话上下文可能已过期"]) {
      expect(core, `代码与数据规范不应混入：${phrase}`).not.toContain(phrase)
    }
    // 移出的两条维护者约束保留在规则页正文，不随规则分发给 AI
    const page = readDoc("docs/rules/ai.md")
    expect(page, "规则页缺少维护者约束的承接说明").toContain("不进可复制块的设计约束")
    expect(page).toContain("面向用户的命令、表单与流程")
  })

  it("组合输出首行为纯更新时间锚点，快照同步说明不进块内", () => {
    // 首行只留时间戳：同步说明属于规则页读者，留在围栏外
    const rule = composeRules(["core"])
    expect(rule.split("\n")[0]).toMatch(/^> 规则更新时间 \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
    expect(rule).not.toContain("重新复制本规则即可")
  })
})

// 发布规范随包分发，不承载本仓维护流程：维护时间戳与「快照对照」说明只属于用户可复制的规则块
describe("文档一致性：发布规范不写维护流程语", () => {
  const FORBIDDEN = ["实现方与规范快照", "据此对照是否失同步", "本规范内容变更时以变更时刻更新此值"]

  // 递归列出发布目录下的 Markdown
  function listMarkdown(dir: string): string[] {
    const abs = join(process.cwd(), dir)
    if (!existsSync(abs)) return []
    return readdirSync(abs, { withFileTypes: true }).flatMap((entry) => {
      const rel = `${dir}/${entry.name}`
      return entry.isDirectory() ? listMarkdown(rel) : entry.name.endsWith(".md") ? [rel] : []
    })
  }

  it("package.json files 内的规范与技能正文不含维护流程语", () => {
    const pkg = JSON.parse(readDoc("package.json")) as { files?: string[] }
    const rootFiles = (pkg.files ?? []).filter((item) => item.endsWith(".md") && item !== "CHANGELOG.md")
    const files = [...rootFiles, ...["skills", "templates", "concepts"].flatMap(listMarkdown)]
    for (const file of new Set(files)) {
      const text = readDoc(file)
      for (const phrase of FORBIDDEN) {
        expect(text, `${file} 不应出现维护流程语「${phrase}」`).not.toContain(phrase)
      }
    }
  })
})

// 根描述多处以手写形式出现，易随改动漂移：源码侧统一引用 src/about.ts 的 DESCRIPTION，
// 无法 import 的触达面（package.json / README / 首页 tagline）在此锁死，改一处漏改其余即失败
describe("文档一致性：根描述文案单一真源", () => {
  // 首页 tagline 在前半句后自行展开，故只锁各触达面共用的主句前缀（从 DESCRIPTION 取「：」之前）
  const sharedPrefix = DESCRIPTION.split("：")[0] as string

  it("package.json 的 description 与 DESCRIPTION 字面一致", () => {
    const pkg = JSON.parse(readDoc("package.json")) as { description?: string }
    expect(pkg.description).toBe(DESCRIPTION)
  })

  it("README 首段描述与 DESCRIPTION 一致（剔除加粗标记后比对）", () => {
    // README 用加粗强调描述中的协作定位，比对前去掉 ** 标记，其余须与真源逐字一致
    const lines = readDoc("README.md")
      .split("\n")
      .map((l) => l.replace(/\*\*/g, ""))
    expect(lines).toContain(DESCRIPTION)
  })

  it("docs/index.md 的 tagline 以 DESCRIPTION 主句开头", () => {
    const tagline = /^ {2}tagline: (.*)$/m.exec(readDoc("docs/index.md"))?.[1]
    expect(tagline?.startsWith(sharedPrefix)).toBe(true)
  })

  it("开工授权只走 grant，且写明接受方案不构成确认", () => {
    const gate = readDoc("skills/fxri-plan-task/references/gate-auth.md")
    expect(gate, "gate-auth 未写接受方案不构成开工确认").toContain("接受 / 认可方案")
    expect(gate, "gate-auth 未写 --grant 授权入口").toContain("--grant")
    const planTable = readDoc("skills/fxri-plan-task/references/plan-table.md")
    expect(planTable, "plan-table 未写授权列不得预填").toContain("不得预填")
    expect(planTable, "plan-table 未写 --grant 授权入口").toContain("--grant")
    expect(readDoc("docs/guide/tasks.md"), "任务指南未同步 --grant 授权入口").toContain("--grant")
    // 展示按执行边界：旧「同一计划只展示一次」口径已废弃，四个文档面都不得保留
    for (const file of ["skills/fxri-plan-task/references/plan-table.md", "skills/fxri-plan-task/references/gate-auth.md", "docs/guide/tasks.md", "docs/cli/task.md"]) {
      const text = readDoc(file)
      expect(text, `${file} 仍在写旧口径「同一计划只展示一次」`).not.toContain("同一计划只展示一次")
      expect(text, `${file} 仍在写旧口径「不再重贴」`).not.toContain("不再重贴")
    }
    for (const phrase of ["展示单位是执行边界", "规划期展示一律不算", "同一执行边界内不重贴", "上一轮已出已授权表"]) {
      expect(planTable, `plan-table 未写执行边界判据：${phrase}`).toContain(phrase)
    }
    expect(gate, "gate-auth 未写授权后重出已授权表").toContain("重出并贴出已授权版")
  })

  it("建档技能要求开工前先复述需求理解，规则块不复述", () => {
    expect(readDoc("skills/fxri-plan-task/references/plan-table.md")).toContain("一句自然语言需求理解")
    expect(composeRules(["workflow"]), "规则块不应承载开工复述的技能纪律").not.toContain("先复述再行动")
  })

  it("随包文件不引用本仓根 scripts/，参考实现说明区分随包与不随包", () => {
    for (const file of ["skills/README.md", "skills/fxri-plan-task/references/skill-dirs.generated.md"]) {
      expect(readDoc(file), `${file} 仍引用根 scripts/`).not.toMatch(/(^|[^a-zA-Z0-9_.-])scripts\//m)
    }
    expect(readDoc("concepts/reference.json"), "reference.json note 未说明 checks 不随包").toContain("checks 指向工具集源码，不随包")
  })
})

// 全局规则文案与命令指引：预设组成、首次配置入口、usage 增删与 check 契约都是易漂移点，
// 统一从真实 ruleset 取期望，防止文档与命令语义分叉
describe("文档一致性：全局规则文案与命令指引", () => {
  it("两处推荐预设与 ruleset 的 recommended 组成一致", () => {
    const expected = loadRuleset().presets.recommended?.modules.map((id) => `\`${id}\``).join(" + ")
    expect(expected, "ruleset 缺少 recommended 预设").toBeTruthy()
    for (const file of ["docs/cli/rule.md", "docs/rules/index.md"]) {
      expect(readDoc(file), `${file} 的 recommended 预设组成与 ruleset 不一致`).toContain(expected as string)
    }
  })

  it("首次配置入口写 rule compose，不把 rule apply 当成首次组合", () => {
    const line = readDoc("docs/getting-started.md")
      .split("\n")
      .find((item) => item.includes("配合全局技能分发"))
    expect(line, "快速开始缺少全局规则入口说明").toBeTruthy()
    expect(line).toContain("toolkit rule compose")
    expect(line).not.toContain("toolkit rule apply")
  })

  it("关闭 usage 规则通道用重新组合，不把 rule remove 当成移除单个模块", () => {
    expect(readDoc("docs/usage/agent-integration.md")).toContain("去掉 `usage` 模块")
    expect(readDoc("docs/cli/usage.md")).toContain("重新组合并去掉 `usage` 模块")
  })

  it("首页卡片用读者语言，不堆内部模型词", () => {
    const details = /title: 分发 · 全局规则可组合\n\s+details: (.*)/.exec(readDoc("docs/index.md"))?.[1] ?? ""
    expect(details).toContain("同步到各个 AI 工具")
    for (const term of ["真源", "落点", "link / import / render / copy", "rule apply"]) {
      expect(details, `首页卡片摘要仍含内部词「${term}」`).not.toContain(term)
    }
  })

  it("rule apply 非交互必须显式指定目标，check 保留 422 契约", () => {
    const cli = readDoc("docs/cli/rule.md")
    expect(cli).toContain("非交互必须显式给出 `--agent` / `--all-agents`")
    expect(cli).not.toContain("非交互缺省只处理状态里已登记的落点")
    expect(cli).toContain("`code` 为 `422`")
  })
})

describe("文档一致性：项目内安装优先与可选加速标准块", () => {
  it("三个技能的可选加速块统一为本地入口判断，不再执行探测链", () => {
    const standard = [
      "核心流程不依赖工具：可用时加速，不可用时按各步手工继续，不安装、不阻塞。",
      "⚠️ 工具入口：先看项目根（或工作区根）是否存在 `node_modules/.bin/toolkit`（Windows 含 `.cmd` / `.ps1`）：",
      "- 存在 → 按项目包管理器用项目内入口：pnpm 用 `pnpm exec toolkit <命令>`，npm 用 `npx toolkit <命令>`，Yarn 用 `yarn toolkit <命令>`（项目内版本优先）",
      "- 不存在 → 直接用 `toolkit <命令>`（全局安装）",
      "- 两者都不可用即未安装：告知工具未安装，按各步手工继续，**不安装、不阻塞**",
      "下列命令中的 `toolkit` 按选定的前缀执行：",
    ]
    for (const file of [
      "skills/fxri-plan-recap/SKILL.md",
      "skills/fxri-release-changelog/references/tooling.md",
      "skills/fxri-plan-task/references/tooling.md",
    ]) {
      const text = readDoc(file)
      expect(text, `${file} 缺少可选加速标题`).toContain("可选加速（不构成依赖）")
      for (const line of standard) expect(text, `${file} 可选加速标准块缺行：${line}`).toContain(line)
      expect(text, `${file} 仍保留旧探测链`).not.toContain("pnpm exec toolkit --help")
      expect(text, `${file} 仍保留旧探测链`).not.toContain("npx toolkit --help")
      expect(text, `${file} 仍保留旧探测句`).not.toContain("探测顺序")
      expect(text, `${file} 仍保留设计原则句`).not.toContain("严格开关")
      expect(text, `${file} 仍保留入口冗余提示`).not.toContain("官方推荐")
      expect(text, `${file} 仍保留入口自检`).not.toContain("toolkit --help")
    }
  })

  it("C-63 与安装文档：内部规范保留项目内优先，对外文档不写实现细节", () => {
    const common = readDoc(".toolkit/charter/common.md")
    expect(common).toContain("先项目内、后全局")
    expect(common).toContain("两者并存时项目内优先")
    for (const file of [
      "docs/cli.md",
      "docs/getting-started.md",
      "docs/faq/install.md",
      "docs/guide/skills.md",
      "docs/handbook.md",
      "docs/cli/release.md",
    ]) {
      const text = readDoc(file)
      expect(text, `${file} 仍写项目内优先实现细节`).not.toContain("两者并存时项目内优先")
      expect(text, `${file} 仍写官方不推荐`).not.toContain("官方不推荐")
      expect(text, `${file} 仍写唯一推荐`).not.toContain("唯一推荐")
    }
  })
})

describe("文档一致性：Agent 规则落点适配概念与术语", () => {
  it("概念与参考实现覆盖规则落点适配，术语表列出全部落点形态", () => {
    const catalog = JSON.parse(readDoc("concepts/catalog.json")) as {
      concepts: Array<{ id: string; variants: Array<{ id: string; summary: string }> }>
    }
    const concept = catalog.concepts.find((item) => item.id === "agent-catalog-adapters")
    expect(concept?.variants.some((variant) => variant.id === "rule-landing"), "概念缺少规则落点适配变体").toBe(true)
    const reference = JSON.parse(readDoc("concepts/reference.json")) as {
      references: Record<string, { commands: string[] }>
    }
    expect(reference.references["agent-catalog-adapters"]?.commands).toContain("toolkit rule")
    const glossary = readDoc("docs/glossary.md")
    expect(glossary).toContain("link / import / render / block / frontmatter / copy / manual")
    expect(glossary).toContain("| 托管区块 |")
  })
})
