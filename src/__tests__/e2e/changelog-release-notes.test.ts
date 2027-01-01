import { describe, it, expect } from "vitest"
import { writeFileSync, mkdirSync, rmSync } from "node:fs"

import { join, dirname } from "node:path"
import { countUntypedEntries, findUnbulletedChangesetEntries } from "../../changelog/format"
import { checkReleaseChangelog, formatReleaseCheck, resolveLintPolicy, resolveSurface, HIGHLIGHT_MAX, BLOCK_LINE_MAX } from "../../changelog/synthesize"

import { languages, DEFAULT_LANG, resolveLang, type ChangelogLanguage } from "../../changelog/languages"

import { tempDir, tempPath } from "../helpers"

const zh = languages[DEFAULT_LANG]!

// 全规则阻断策略：用于验证级别调高后的拦截行为（缺省全部只提示）
const strictPolicy = {
  levels: { "process-record": "error" as const, "repo-asset": "error" as const, "internal-detail": "error" as const, "theme-length": "error" as const },
}

// 造临时 CHANGELOG 样本并在用例结束后清理（新增用例统一走此入口）
function withChangelog(content: string, run: (file: string, dir: string) => void) {
  const dir = tempDir("fxts-tk-cl-")
  const file = join(dir, "CHANGELOG.md")
  writeFileSync(file, content, "utf8")
  try {
    run(file, dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// 未声明 groups 的自定义语言：验证退化路径（仅标题替换 + 日期补齐）
const plainEn: ChangelogLanguage = {
  replacements: {},
  deps: "- Updated dependencies",
  released: "Published",
}

// 造临时 .changeset 目录样本并在用例结束后清理（缺前缀早期检测用例统一走此入口）
function withChangesets(files: Record<string, string>, run: (dir: string) => void) {
  const dir = tempDir("fxts-tk-cs-")
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content, "utf8")
  try {
    run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// 声明本语言自有前缀的自定义语言：验证并集识别，避免自定义前缀被误判为缺前缀
const customPrefixLang: ChangelogLanguage = {
  groups: [{ slot: "added", title: "### 新增", prefixes: ["特性："] }],
  replacements: {},
  deps: "- 更新依赖",
  released: "发布",
}
describe("countUntypedEntries", () => {
  it("只计英文源组块内缺前缀条目，历史块不参与", () => {
    withChangelog(
      "# pkg\n\n## 1.1.0\n\n### Patch Changes\n\n- 修复：有前缀\n- 无前缀条目\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n### 🐛 补丁修复\n\n- 历史无前缀条目\n",
      (_file, dir) => {
        expect(countUntypedEntries(dir, [zh])).toBe(1)
      },
    )
  })

  it("纯历史 CHANGELOG 返回 0（历史块零告警的计数依据）", () => {
    withChangelog("# pkg\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n### 🐛 补丁修复\n\n- 历史条目一\n- 历史条目二\n", (_file, dir) => {
      expect(countUntypedEntries(dir, [zh])).toBe(0)
    })
  })

  it("自定义语言的自有前缀经并集识别，不误报（与 findUntypedChangesetEntries 口径一致）", () => {
    withChangelog("# pkg\n\n## 1.1.0\n\n### Patch Changes\n\n- 特性：自定义前缀条目\n", (_file, dir) => {
      expect(countUntypedEntries(dir, [customPrefixLang])).toBe(0)
      // 未纳入该语言的调用方仍按全局表识别，自定义前缀缺省即为缺前缀
      expect(countUntypedEntries(dir, [plainEn])).toBe(1)
    })
  })
})

describe("findUnbulletedChangesetEntries", () => {
  it("目录不存在返回空数组（未使用 changesets 的项目零打扰）", () => {
    const missing = tempPath("fxts-tk-cs-bare-missing-")
    expect(findUnbulletedChangesetEntries(missing)).toEqual([])
  })

  it("跳 frontmatter 后检出多条裸行，file/line/count 与原文对齐", () => {
    withChangesets(
      { "brave-yaks-roam.md": '---\n"@fxri/toolkit": patch\n---\n\n新增：裸行甲\n修改：裸行乙\n修复：裸行丙\n' },
      (dir) => {
        const found = findUnbulletedChangesetEntries(dir)
        expect(found).toHaveLength(1)
        expect(found[0]).toEqual({ file: `${dir}/brave-yaks-roam.md`, line: 5, count: 3 })
      },
    )
  })

  it("阈值 1：单行说明段落即检出（1.16.20 升级提示的成因）", () => {
    withChangesets({ "calm-llamas-sing.md": '---\n"@fxri/toolkit": patch\n---\n\n升级提示：先归一存量档\n' }, (dir) => {
      const found = findUnbulletedChangesetEntries(dir)
      expect(found).toHaveLength(1)
      expect(found[0]).toEqual({ file: `${dir}/calm-llamas-sing.md`, line: 5, count: 1 })
    })
  })

  it("已带 - 列表标记的正常条目零误报", () => {
    withChangesets(
      { "tidy-otters-listen.md": '---\n"@fxri/toolkit": minor\n---\n\n- 新增：条目甲\n- 修改：条目乙\n' },
      (dir) => {
        expect(findUnbulletedChangesetEntries(dir)).toEqual([])
      },
    )
  })

  it("带缩进的续行随父条目迁属，不作为裸行统计", () => {
    withChangesets(
      { "quiet-pandas-shine.md": '---\n"@fxri/toolkit": minor\n---\n\n- 新增：顶层条目\n  新增：缩进续行（不参与识别）\n' },
      (dir) => {
        expect(findUnbulletedChangesetEntries(dir)).toEqual([])
      },
    )
  })

  it("无类型前缀的说明段落同样检出（不再受前缀门槛限制）", () => {
    withChangesets(
      { "lucky-lynx-wander.md": '---\n"@fxri/toolkit": patch\n---\n\n这是一段说明性正文\n补充说明第二行\n' },
      (dir) => {
        const found = findUnbulletedChangesetEntries(dir)
        expect(found).toHaveLength(1)
        expect(found[0]!.count).toBe(2)
        expect(found[0]!.line).toBe(5)
      },
    )
  })

  it("代码围栏、标题与引用行不误报", () => {
    withChangesets(
      {
        "bold-otter-write.md":
          '---\n"@fxri/toolkit": patch\n---\n\n- 新增：正常条目\n\n```md\n裸行示例\n```\n\n## 小标题\n\n> 引用行\n',
      },
      (dir) => {
        expect(findUnbulletedChangesetEntries(dir)).toEqual([])
      },
    )
  })

  it("判定与语言无关：自定义前缀与默认语言都按正文行检出", () => {
    withChangesets({ "custom-bare.md": '---\n"pkg": patch\n---\n\n特性：自定义裸行甲\n特性：自定义裸行乙\n' }, (dir) => {
      const found = findUnbulletedChangesetEntries(dir)
      expect(found).toHaveLength(1)
      expect(found[0]!.count).toBe(2)
    })
  })
})

describe("resolveLang", () => {
  it("命中合并表：采用请求语言且不带 unknown 标记", () => {
    const merged = { ...languages }
    const r = resolveLang(merged, "en", DEFAULT_LANG)
    expect(r.lang).toBe(languages.en)
    expect(r.unknown).toBeUndefined()
  })

  it("未命中：回落默认语言并携带请求值（供调用方 stderr 告警）", () => {
    const merged = { ...languages }
    const r = resolveLang(merged, "de", DEFAULT_LANG)
    expect(r.lang).toBe(languages[DEFAULT_LANG])
    expect(r.unknown).toBe("de")
  })

  it("合并表覆盖内置时以覆盖值为准", () => {
    const custom: ChangelogLanguage = { ...zh, released: "自定义" }
    const merged = { ...languages, zh: custom }
    expect(resolveLang(merged, "zh", DEFAULT_LANG).lang).toBe(custom)
  })
})

describe("checkReleaseChangelog", () => {
  const overview = "本次发布：示例版本。\n\n"
  const threeHighlights = "- 能力甲：说明\n- 能力乙：说明\n- 能力丙：说明\n"

  // 写入待发布变更集：用于版本意图门用例
  function writeChangesets(dir: string, files: Record<string, string>): void {
    mkdirSync(join(dir, ".changeset"), { recursive: true })
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, ".changeset", name), content, "utf8")
  }

  // 写入版本意图：路径必须与 runtime-artifacts 的 version-intent 单例一致
  function writeIntent(dir: string, data: object): void {
    const file = join(dir, ".toolkit", "cache", "release", "version-intent.json")
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(data), "utf8")
  }

  it("合规版本块通过检查", () => {
    withChangelog(
      `# 日志\n\n## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 新增功能\n\n- 提供汇总命令\n- 提供审计命令\n- 提供检查命令\n`,
      (file) => {
        const result = checkReleaseChangelog(file)
        expect(result.ok).toBe(true)
        expect(formatReleaseCheck(result)).toContain("检查通过")
      },
    )
  })

  it("超限与过程动词一次列全，不短路", () => {
    const items = Array.from({ length: HIGHLIGHT_MAX + 1 }, (_, i) => `- 补齐第 ${i + 1} 项`).join("\n")
    withChangelog(`## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 新增功能\n\n${items}\n`, (file) => {
      const result = checkReleaseChangelog(file)
      expect(result.ok).toBe(false)
      expect(result.problems.map((item) => item.kind)).toContain("亮点超限")
      expect(result.problems.map((item) => item.kind)).toContain("过程动词开头")
    })
  })

  it("破坏性标题改名后仍逐条要求迁移", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🚨 破坏性变更\n\n- 命令参数改名\n\n### ✨ 本次亮点\n\n${threeHighlights}`,
      (file) => {
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("破坏性缺迁移")
      },
    )
  })

  it("升级必读条目不计入亮点上限", () => {
    const breaking = Array.from({ length: 5 }, (_, i) => `- 旧写法 ${i + 1} 迁移为「新写法」`).join("\n")
    const highlights = Array.from({ length: HIGHLIGHT_MAX }, (_, i) => `- 现在可以处理第 ${i + 1} 类场景`).join("\n")
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🚨 升级必读\n\n${breaking}\n\n### ✨ 本次亮点\n\n${highlights}\n`,
      (file) => {
        const result = checkReleaseChangelog(file)
        expect(result.problems.map((item) => item.kind)).not.toContain("亮点超限")
        expect(result.ok).toBe(true)
      },
    )
  })

  it("升级必读缺少迁移路径时报出", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🚨 升级必读\n\n- 命令参数改名\n\n### ✨ 本次亮点\n\n${threeHighlights}`,
      (file) => {
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("破坏性缺迁移")
      },
    )
  })

  it("破坏性段内单条缺迁移即报", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🚨 升级必读\n\n- 旧命令迁移为「新命令」\n- 参数改名\n\n### ✨ 本次亮点\n\n${threeHighlights}`,
      (file) => {
        const problems = checkReleaseChangelog(file).problems.filter((item) => item.kind === "破坏性缺迁移")
        expect(problems).toHaveLength(1)
        expect(problems[0]?.detail).toContain("参数改名")
      },
    )
  })

  it("概述行或亮点区出现「迁移」不满足破坏性段的迁移要求", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n本次发布：本次有迁移说明。\n\n### 🚨 升级必读\n\n- 命令参数改名\n\n### ✨ 本次亮点\n\n- 能力甲：支持迁移\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("破坏性缺迁移")
      },
    )
  })

  it("语义分组风格的块不被计为亮点，也不要求迁移", () => {
    withChangelog(
      "## 1.0.0\n\n> 2026-12-05 发布\n\n### 🚨 重大变更\n\n- 删除旧命令\n\n### ✨ 新增功能\n\n- 新增能力\n\n### 🐛 问题修复\n\n- 修复问题\n",
      (file) => {
        const kinds = checkReleaseChangelog(file).problems.map((item) => item.kind)
        expect(kinds).not.toContain("亮点超限")
        expect(kinds).not.toContain("破坏性缺迁移")
      },
    )
  })

  it("只有一个 ### 段（仅本次亮点）不要求迁移", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n${threeHighlights}`,
      (file) => {
        const result = checkReleaseChangelog(file)
        expect(result.problems.map((item) => item.kind)).not.toContain("破坏性缺迁移")
        expect(result.ok).toBe(true)
      },
    )
  })

  it("缩进子项按绝对风格判失败", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 能力甲：说明\n  - 子项一\n  - 子项二\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        const kinds = checkReleaseChangelog(file).problems.map((item) => item.kind)
        expect(kinds).not.toContain("亮点超限")
        expect(kinds).toContain("亮点含子项")
      },
    )
  })

  it("2 个主题只提示不失败，8 个主题失败", () => {
    const two = "- 能力甲：说明\n- 能力乙：说明\n"
    const eight = Array.from({ length: HIGHLIGHT_MAX + 1 }, (_, i) => `- 能力${i + 1}：说明`).join("\n")
    withChangelog(`## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n${two}`, (file) => {
      const result = checkReleaseChangelog(file)
      expect(result.ok).toBe(true)
      expect(result.hints.map((item) => item.kind)).toContain("亮点不足")
    })
    withChangelog(`## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n${eight}\n`, (file) => {
      expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("亮点超限")
    })
  })

  it("主题行过程动词报告，子项不报告", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 补齐某能力\n  - 补齐子项\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        const problems = checkReleaseChangelog(file).problems.filter((item) => item.kind === "过程动词开头")
        expect(problems).toHaveLength(1)
        expect(problems[0]?.detail).toContain("补齐某能力")
      },
    )
  })

  it("亮点区出现过程性内容时报出，正常发布门禁不误报", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 能力甲：说明\n  - 变更集登记口径收敛\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        // 缺省只提示；项目把规则调为 error 时阻断
        expect(checkReleaseChangelog(file).hints.map((item) => item.kind)).toContain("过程性内容")
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).toContain("过程性内容")
      },
    )
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 能力甲：说明\n  - 任务流程适用面统一为 scope.md 单源\n  - 仓库自检与任务存档口径统一\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).toContain("过程性内容")
      },
    )
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 发布门禁：新增三段式校验\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).not.toContain("过程性内容")
      },
    )
  })

  it("本仓产品能力词不按关键词误判为过程性内容", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 概念目录：查询支持触发词与别名匹配\n- 规范载体：索引表单元格自动归一\n- 规则快照：首行保留更新时间锚点\n- 薄壳入口：项目面分发只留入口文件\n`,
      (file) => {
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).not.toContain("过程性内容")
      },
    )
  })

  it("绝对风格：主题行过长与技术细节偏多只提示", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 发版说明：${"很".repeat(101)}\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file).hints.map((item) => item.kind)).toContain("主题行过长")
      },
    )
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 发版说明：新增 \`--allow-auto\` 与 \`schemas/agents.json\` 支持\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file).hints.map((item) => item.kind)).toContain("技术细节偏多")
      },
    )
  })

  it("本仓 2.0.17 已发布块符合绝对风格", () => {
    const kinds = checkReleaseChangelog("CHANGELOG.md", { processContent: false }).problems.map((item) => item.kind)
    expect(kinds).not.toContain("亮点含子项")
    expect(kinds).not.toContain("主题行过长")
    expect(kinds).not.toContain("实现参数")
  })

  it("已发布块可跳过过程性内容检查；覆盖率不再误报", () => {
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 任务级验收：任务流程适用面统一为 scope.md 单源\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).toContain("过程性内容")
        expect(checkReleaseChangelog(file, { processContent: false, policy: strictPolicy }).problems.map((item) => item.kind)).not.toContain("过程性内容")
      },
    )
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 任务级验收：按改动面映射测试并采集改动行覆盖率\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).not.toContain("过程性内容")
      },
    )
  })

  it("概述行缺失或超过 80 字时报出", () => {
    withChangelog(`## 1.0.0\n\n> 2026-12-05 发布\n\n### ✨ 本次亮点\n\n${threeHighlights}`, (file) => {
      expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("概述行不合规")
    })
    const long = `本次发布：${"很".repeat(81)}。\n\n`
    withChangelog(`## 1.0.0\n\n> 2026-12-05 发布\n\n${long}### ✨ 本次亮点\n\n${threeHighlights}`, (file) => {
      expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("概述行不合规")
    })
  })

  it("主区行数超限报出", () => {
    const continuation = Array.from({ length: BLOCK_LINE_MAX }, () => "  细节说明").join("\n")
    withChangelog(`## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 新增功能\n\n- 新增能力\n${continuation}\n`, (file) => {
      const kinds = checkReleaseChangelog(file).problems.map((item) => item.kind)
      expect(kinds).toContain("主区超限")
      expect(kinds).not.toContain("亮点超限")
    })
  })

  it("只检查最新版本块，不误报历史版本", () => {
    const oldItems = Array.from({ length: 20 }, (_, i) => `- 历史条目 ${i + 1}`).join("\n")
    withChangelog(
      `## 2.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n${threeHighlights}\n## 1.0.0\n\n> 2026-01-01 发布\n\n### ✨ 新增功能\n\n${oldItems}\n`,
      (file) => {
        expect(checkReleaseChangelog(file).ok).toBe(true)
      },
    )
  })

  describe("发布说明检查策略", () => {
    it("缺省级别只提示，error 阻断，off 关闭", () => {
      const content = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🏠 本仓变化\n\n- 技能 \`fxri-plan-task\` 升至 1.14.176，待发变更集合并为三条\n\n### ✨ 本次亮点\n\n${threeHighlights}`
      withChangelog(content, (file) => {
        expect(checkReleaseChangelog(file).problems).toEqual([])
        expect(checkReleaseChangelog(file).hints.map((item) => item.kind)).toContain("过程性内容")
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).toContain("过程性内容")
        const off = { levels: { ...strictPolicy.levels, "process-record": "off" as const } }
        expect(checkReleaseChangelog(file, { policy: off }).hints.map((item) => item.kind)).not.toContain("过程性内容")
      })
    })

    it("行内豁免在日志块同样生效", () => {
      const content = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 能力甲：仓库规则改由生成能力维护 <!-- lint-ignore: process-record -->\n- 能力乙：说明\n- 能力丙：说明\n`
      withChangelog(content, (file) => {
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).not.toContain("过程性内容")
      })
    })

    it("仓库资产：发布面外路径按级别报出，本仓变化段不判", () => {
      const surface = { files: new Set<string>(), prefixes: ["docs/"] }
      const content = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 能力甲：说明 \`scripts/check-x.mjs\`\n- 能力乙：说明\n- 能力丙：说明\n\n### 🏠 本仓变化\n\n- 调整 scripts/check-x.mjs 校验步骤\n`
      withChangelog(content, (file) => {
        const problems = checkReleaseChangelog(file, { policy: strictPolicy, surface }).problems
        expect(problems.filter((item) => item.kind === "仓库资产混入")).toHaveLength(1)
        expect(problems[0]?.detail).toContain("scripts/check-x.mjs")
        // 无发布面来源时跳过该规则
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).not.toContain("仓库资产混入")
      })
    })

    it("过程记录判据只认一次性实例：能力描述里的变更集合并与归档块重写不算过程记录", () => {
      const capability = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 发版：支持同版本变更集的净变更合并，并新增 \`changelog --audit-net\` 列出同对象候选\n- 能力乙：说明\n- 能力丙：说明\n\n### 🏠 本仓变化\n\n- 历史整理：默认按中粒度主题块合并相邻提交，归档块按组综合重写\n`
      withChangelog(capability, (file) => {
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).not.toContain("过程性内容")
      })
      const process = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🏠 本仓变化\n\n- 历史整理把本轮 4 个本地提交收敛为 3 个\n- 技能 \`fxri-plan-task\` 升至 1.14.176\n\n### ✨ 本次亮点\n\n${threeHighlights}`
      withChangelog(process, (file) => {
        const problems = checkReleaseChangelog(file, { policy: strictPolicy }).problems.filter((item) => item.kind === "过程性内容")
        expect(problems).toHaveLength(2)
      })
    })

    it("概述行、亮点与本仓变化共用一套判定：一次性过程与验证结果一律拦下", () => {
      const content = `## 1.0.0\n\n> 2026-12-05 发布\n\n本次发布：清理历史日志并把本轮 4 个本地提交收敛为 3 个。\n\n### 🏠 本仓变化\n\n- 门禁步骤归面白名单补 \`audit\`（审计已不属 \`deps\` 面），\`gate-registry\` 断言与全量 232 个测试文件通过。\n- 历史整理把本轮 4 个本地提交收敛为 3 个，审计任务链的终态提交吸收被替代的定时方案。\n\n### ✨ 本次亮点\n\n- 质量门禁判据：全量 232 个测试文件通过\n- 能力乙：说明\n- 能力丙：说明\n`
      withChangelog(content, (file) => {
        const kinds = checkReleaseChangelog(file, { policy: strictPolicy }).problems.filter((item) => item.kind === "过程性内容")
        expect(kinds).toHaveLength(4)
      })
    })

    it("升级必读只拦一次性对象计数，用户迁移里的脚本与断言不误伤", () => {
      const content = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🚨 升级必读\n\n- 迁移：更新匹配旧文本的脚本与断言，覆盖 12 条用例\n\n### ✨ 本次亮点\n\n${threeHighlights}`
      withChangelog(content, (file) => {
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).not.toContain("过程性内容")
      })
    })

    it("能力、终态、实质产物与可验证结果数据不误伤", () => {
      const content = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🏠 本仓变化\n\n- 归档候选收敛：未提交归档块处置仅保留合并与暂不处理\n- 任务提交单次口径：任务规范明确「每个任务一次交付提交、跨任务可多次」\n- 发版证明：发版链路概念与发版技能补记 CI 通过结果作为全量门禁证明\n- 任务档迁移：\`task normalize --fix\` 与 \`toolkit upgrade\` 可一次性迁移新旧任务档字段\n- 任务级验收：按改动面映射测试并采集改动行覆盖率\n- 行为守护：命令顺序、help 文案、退出码与输出逐字不变，新增 81 条 CLI 行为基线快照用例\n- 补齐归档修订放行与展示确认断言的回归用例\n- 测试：changelog 域补充单测\n- 测试耗时：测试并发限制为 4 并复用判定现场，分层耗时预算稳定在阈值内\n- 测试体系：测试按 unit / integration / e2e 三层划分，重构慢测试夹具并新增分层耗时预算门禁与失败文件定向重试，全量单测由 160.9s 降至约 69s\n- 结构拆分：CLI 按能力域拆为九个独立模块，\`cli.ts\` 由 2536 行收敛为 116 行\n- 覆盖率：改动行覆盖率由 78% 提升到 85%\n`
      withChangelog(content, (file) => {
        expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind)).not.toContain("过程性内容")
      })
    })

    it("判据不依赖具体词：指标数字三段都不判过程，过程句三段都拦", () => {
      const metricLine = "- 性能对比：全量单测由 160.9s 降至约 69s，产物体积下降 12%，覆盖率由 78% 提升到 85%"
      const processLine = "- 历史整理把本轮 4 个本地提交收敛为 3 个"
      const withLine = (section: string, line: string) => {
        if (section === "概述行") return `## 1.0.0\n\n> 2026-12-05 发布\n\n本次发布：${line.replace(/^- /, "")}\n\n### ✨ 本次亮点\n\n${threeHighlights}`
        if (section === "✨ 本次亮点") return `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n${line}\n- 能力乙：说明\n- 能力丙：说明\n`
        return `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🏠 本仓变化\n\n${line}\n\n### ✨ 本次亮点\n\n${threeHighlights}`
      }
      for (const section of ["概述行", "✨ 本次亮点", "🏠 本仓变化"]) {
        withChangelog(withLine(section, metricLine), (file) => {
          expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind), section).not.toContain("过程性内容")
        })
        withChangelog(withLine(section, processLine), (file) => {
          expect(checkReleaseChangelog(file, { policy: strictPolicy }).problems.map((item) => item.kind), section).toContain("过程性内容")
        })
      }
    })

    it("resolveLintPolicy 读规则映射对象，未知项与旧数组写法告警后回落", () => {
      const policy = resolveLintPolicy({ "process-record": "error", unknown: "error", "repo-asset": "loud" })
      expect(policy.levels["process-record"]).toBe("error")
      expect(policy.levels["repo-asset"]).toBe("warn")
      // 旧数组写法与非对象值告警并回落缺省
      expect(resolveLintPolicy(["process-record=error"]).levels["process-record"]).toBe("warn")
      expect(resolveLintPolicy("process-record=error").levels["process-record"]).toBe("warn")
    })

    it("resolveSurface 合并配置与清单，都无来源时返回 null", () => {
      const dir = tempDir("fxts-tk-surface-")
      writeFileSync(join(dir, "package.json"), JSON.stringify({ files: ["dist", "README.md"] }), "utf8")
      try {
        const surface = resolveSurface(["src"], dir)
        expect(surface?.files.has("README.md")).toBe(true)
        expect(surface?.prefixes).toContain("dist/")
        expect(surface?.prefixes).toContain("src/")
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
      const empty = tempDir("fxts-tk-surface-none-")
      try {
        expect(resolveSurface(undefined, empty)).toBeNull()
      } finally {
        rmSync(empty, { recursive: true, force: true })
      }
    })
  })

  describe("版本意图", () => {
    const block = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n${threeHighlights}`

    it("全部 changeset 为 patch 且无版本意图文件时通过", () => {
      withChangelog(block, (file, dir) => {
        writeChangesets(dir, { "a.md": '---\n"@fxri/toolkit": patch\n---\n\n- 新增：甲\n' })
        expect(checkReleaseChangelog(file).ok).toBe(true)
      })
    })

    it("minor / major changeset 缺版本意图文件时失败", () => {
      withChangelog(block, (file, dir) => {
        writeChangesets(dir, { "a.md": '---\n"@fxri/toolkit": minor\n---\n\n- 新增：甲\n' })
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("版本意图不合规")
      })
    })

    it("版本意图缺 reason / migration / deprecation 时失败", () => {
      withChangelog(block, (file, dir) => {
        writeChangesets(dir, { "a.md": '---\n"@fxri/toolkit": minor\n---\n\n- 新增：甲\n' })
        writeIntent(dir, { bump: "minor", reason: "", migration: "", deprecation: "" })
        const details = checkReleaseChangelog(file).problems.map((item) => item.detail).join("\n")
        expect(details).toContain("缺 reason")
        expect(details).toContain("缺 migration")
        expect(details).toContain("缺 deprecation")
      })
    })

    it("版本意图与 changeset bump 一致时通过", () => {
      withChangelog(block, (file, dir) => {
        writeChangesets(dir, { "a.md": '---\n"@fxri/toolkit": minor\n---\n\n- 新增：甲\n' })
        writeIntent(dir, { bump: "minor", reason: "新增对外能力", migration: "无需迁移", deprecation: "无" })
        expect(checkReleaseChangelog(file).ok).toBe(true)
      })
    })

    it("patch 破坏性条目逐条有迁移时通过，缺一条失败", () => {
      const breaking = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🚨 升级必读\n\n- 旧命令迁移为「新命令」\n\n### ✨ 本次亮点\n\n${threeHighlights}`
      withChangelog(breaking, (file, dir) => {
        writeChangesets(dir, { "a.md": '---\n"@fxri/toolkit": patch\n---\n\n- 重大：旧命令改名\n' })
        expect(checkReleaseChangelog(file).ok).toBe(true)
      })
      const missing = `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### 🚨 升级必读\n\n- 旧命令改名\n\n### ✨ 本次亮点\n\n${threeHighlights}`
      withChangelog(missing, (file, dir) => {
        writeChangesets(dir, { "a.md": '---\n"@fxri/toolkit": patch\n---\n\n- 重大：旧命令改名\n' })
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("破坏性缺迁移")
      })
    })
  })
})
