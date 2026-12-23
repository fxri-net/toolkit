// changelog 域单测：语义分组归类、标题多语言替换、commit hash 前缀清理、重复条目/依赖合并、发布日期补齐、脱敏
import { describe, it, expect, vi } from "vitest"
import { spawnSync } from "node:child_process"
import { writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { join, dirname } from "node:path"
import { formatChangelog, formatChangelogs, localDate, countUntypedEntries, findUntypedChangesetEntries, findUnbulletedChangesetEntries } from "../../changelog/format"
import { collectChangelogs } from "../../changelog/collect"
import {
  checkReleaseChangelog,
  checkReleaseHistory,
  formatReleaseCheck,
  formatReleaseHistoryAudit,
  HIGHLIGHT_MAX,
  BLOCK_LINE_MAX,
} from "../../changelog/synthesize"
import { applyNotesToLatestBlock, buildAutoNotes, readChangelogPreamble, restoreChangelogPreamble, validateNotes } from "../../changelog/notes"
import { syncDocAfterVersion } from "../../changelog/doc"
import { languages, DEFAULT_LANG, resolveLang, type ChangelogLanguage } from "../../changelog/languages"
import { tempDir, tempPath } from "../helpers"

const zh = languages[DEFAULT_LANG]!
const en = languages.en!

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

describe("formatChangelog", () => {
  it("默认模式：去 hash 前缀、保留重复并告警、依赖文案归一并补发布日期", () => {
    const dir = tempDir("fxts-tk-cl-")
    const file = join(dir, "CHANGELOG.md")
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const content = [
      "# pkg",
      "",
      "## 1.0.0",
      "",
      "### Patch Changes",
      "",
      "- 800a1cf: 修复一件事",
      "- 800a1cf: 修复一件事",
      "- Updated dependencies",
      "- Updated dependencies",
      "",
    ].join("\n")
    writeFileSync(file, content, "utf8")
    const changed = formatChangelog(file, "2026-09-03", zh)
    expect(changed).toBe(true)
    const out = readFileSync(file, "utf8")
    // 默认不写回语义分组
    expect(out).not.toContain("### 📦 其他变更")
    expect(out).not.toContain("### 🔗 依赖变更")
    expect(out).toContain("### Patch Changes")
    // 相邻重复保留，不静默合并
    expect(out.match(/- 修复一件事/g)).toHaveLength(2)
    expect(out.match(/- 更新依赖/g)).toHaveLength(2)
    expect(out).toContain("> 2026-09-03 发布")
    expect(out).not.toContain("800a1cf:")
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    rmSync(dir, { recursive: true, force: true })
  })

  it("按类型前缀归入语义分组、组序固定、空组省略", () => {
    withChangelog(
      "# pkg\n\n## 1.1.0\n\n### Minor Changes\n\n- 优化：减少渲染节点\n- 新增：支持导出\n- 修复：修正精度\n",
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        const added = out.indexOf("### ✨ 新增功能")
        const improved = out.indexOf("### ⚡ 优化改进")
        const fixed = out.indexOf("### 🐛 问题修复")
        expect(added).toBeGreaterThan(-1)
        expect(improved).toBeGreaterThan(-1)
        expect(fixed).toBeGreaterThan(-1)
        // 组序即槽位定义顺序：新增 → 优化 → 修复
        expect(added).toBeLessThan(improved)
        expect(improved).toBeLessThan(fixed)
        // 空组不输出
        expect(out).not.toContain("### 🚨 重大变更")
        expect(out).not.toContain("### 📦 其他变更")
      },
    )
  })

  it("无前缀条目按所属源组标题兜底：Minor→新增功能、Patch→其他变更", () => {
    withChangelog(
      "# pkg\n\n## 1.2.0\n\n### Minor Changes\n\n- 无前缀 minor 条目\n\n### Patch Changes\n\n- 无前缀 patch 条目\n",
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        const added = out.indexOf("### ✨ 新增功能")
        const other = out.indexOf("### 📦 其他变更")
        expect(added).toBeGreaterThan(-1)
        expect(other).toBeGreaterThan(-1)
        // 各自按源组标题兜底，不互相串位
        expect(out.slice(added, other)).toContain("- 无前缀 minor 条目")
        expect(out.slice(other)).toContain("- 无前缀 patch 条目")
      },
    )
  })

  it("同槽位跨源组合并为单组，组内保持原出现顺序", () => {
    withChangelog(
      "# pkg\n\n## 1.1.0\n\n### Minor Changes\n\n- 修复：来自 Minor\n\n### Patch Changes\n\n- 修复：来自 Patch\n",
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        expect(out.match(/### 🐛 问题修复/g)).toHaveLength(1)
        expect(out.indexOf("- 来自 Minor")).toBeLessThan(out.indexOf("- 来自 Patch"))
      },
    )
  })

  it("缩进续行随父条目整体迁移", () => {
    withChangelog("# pkg\n\n## 1.1.0\n\n### Patch Changes\n\n- 修复：甲\n  - 子项甲\n- 修复：乙\n", (file) => {
      formatChangelog(file, "2026-09-03", zh, true, true)
      const out = readFileSync(file, "utf8")
      expect(out).toContain("- 甲\n  - 子项甲")
      expect(out).toContain("- 乙")
      // 续行不脱离父条目另起一组
      expect(out.match(/### 🐛 问题修复/g)).toHaveLength(1)
    })
  })

  it("依赖条目（含缩进子项）整块归入依赖变更组", () => {
    withChangelog(
      "# pkg\n\n## 1.1.0\n\n### Patch Changes\n\n- 修复：甲\n- Updated dependencies\n  - pkg-a@1.0.1\n",
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        const deps = out.indexOf("### 🔗 依赖变更")
        expect(deps).toBeGreaterThan(-1)
        expect(out.slice(deps)).toContain("- 更新依赖\n  - pkg-a@1.0.1")
      },
    )
  })

  it("默认模式：不写回语义分组，历史块保持原样", () => {
    withChangelog(
      [
        "# pkg",
        "",
        "## 1.1.0",
        "",
        "### Patch Changes",
        "",
        "- 修复：新问题",
        "",
        "## 1.0.0",
        "",
        "> 2026-09-01 发布",
        "",
        "### 🐛 补丁修复",
        "",
        "- 无前缀的历史条目",
        "",
      ].join("\n"),
      (file) => {
        formatChangelog(file, "2026-09-03", zh)
        const out = readFileSync(file, "utf8")
        expect(out).toContain("### Patch Changes")
        expect(out).toContain("- 新问题")
        // 历史块标题与条目保持原样
        expect(out).toContain("### 🐛 补丁修复")
        expect(out).toContain("- 无前缀的历史条目")
      },
    )
  })

  it("默认模式：不写回语义分组，源组原位保留", () => {
    withChangelog(
      "# pkg\n\n## 1.2.3\n\n### Minor Changes\n\n- 新增导出能力\n\n### 🐛 修复\n\n- 修复金额计算\n",
      (file) => {
        formatChangelog(file, "2026-09-03", zh)
        const out = readFileSync(file, "utf8")
        expect(out).toContain("### Minor Changes")
        expect(out).toContain("- 新增导出能力")
        // 未识别分组标题与其条目均不得丢失
        expect(out).toContain("### 🐛 修复")
        expect(out).toContain("- 修复金额计算")
      },
    )
  })

  it("剥离只命中已识别前缀：未识别的「词：」正文与依赖源条目原样保留", () => {
    withChangelog(
      "# pkg\n\n## 1.1.0\n\n### Patch Changes\n\n- 修复：真前缀\n- 说明：这是正文里的冒号\n- Updated dependencies\n  - pkg-a@1.0.1\n",
      (file) => {
        formatChangelog(file, "2026-09-03", zh)
        const out = readFileSync(file, "utf8")
        // 已识别前缀剥离，类型由分组标题承接
        expect(out).toContain("- 真前缀")
        expect(out).not.toContain("- 修复：真前缀")
        // 未识别前缀属正文内容，不剥离
        expect(out).toContain("- 说明：这是正文里的冒号")
        // 依赖源条目及其承载包版本的缩进续行整体保留
        expect(out).toContain("- 更新依赖\n  - pkg-a@1.0.1")
      },
    )
  })

  it("默认模式剥离前缀后二次运行零改动（幂等）", () => {
    withChangelog("# pkg\n\n## 1.1.0\n\n### Minor Changes\n\n- 新增：甲\n- 无前缀乙\n", (file) => {
      expect(formatChangelog(file, "2026-09-03", zh)).toBe(true)
      const once = readFileSync(file, "utf8")
      expect(once).toContain("- 甲")
      expect(once).not.toContain("- 新增：甲")
      // 二次运行：块内已无英文源组标题，归类短路、零改动
      expect(formatChangelog(file, "2026-09-04", zh)).toBe(false)
      expect(readFileSync(file, "utf8")).toBe(once)
    })
  })

  it("历史版本块不追溯改写（幂等）", () => {
    const content = "# pkg\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n### 🐛 补丁修复\n\n- 无前缀的历史条目\n"
    withChangelog(content, (file) => {
      expect(formatChangelog(file, "2026-09-03", zh)).toBe(false)
      expect(readFileSync(file, "utf8")).toBe(content)
    })
  })

  it("history=true 追溯历史块：组标题更新为当前口径，条目内容不动", () => {
    withChangelog(
      "# pkg\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n### 🐛 补丁修复\n\n- 无前缀的历史条目\n",
      (file) => {
        expect(formatChangelog(file, "2026-09-03", zh, true, true)).toBe(true)
        const out = readFileSync(file, "utf8")
        expect(out).toContain("### 🐛 问题修复")
        expect(out).not.toContain("### 🐛 补丁修复")
        expect(out).toContain("- 无前缀的历史条目")
      },
    )
  })

  it("history=true：带前缀条目按前缀移组，无前缀条目按原组标题兜底", () => {
    withChangelog(
      [
        "# pkg",
        "",
        "## 1.0.0",
        "",
        "> 2026-09-01 发布",
        "",
        "### 📝 文档更新",
        "",
        "- 优化：某优化项",
        "- 无前缀文档条目",
        "",
      ].join("\n"),
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        const improved = out.indexOf("### ⚡ 优化改进")
        const docs = out.indexOf("### 📝 文档更新")
        expect(improved).toBeGreaterThan(-1)
        // 组序即槽位定义顺序：优化改进 → 文档更新
        expect(improved).toBeLessThan(docs)
        expect(out.slice(improved, docs)).toContain("- 某优化项")
        expect(out.slice(docs)).toContain("- 无前缀文档条目")
      },
    )
  })

  it("history=true：非规范前缀（技能：/skills：）不再被识别，条目留在原组、前缀原样保留", () => {
    withChangelog(
      [
        "# pkg",
        "",
        "## 1.0.0",
        "",
        "> 2026-09-01 发布",
        "",
        "### 📝 文档更新",
        "",
        "- 技能：某技能升级",
        "- skills：另一技能升级",
        "",
      ].join("\n"),
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        // 未识别前缀不产生「优化改进」组，条目留在原「文档更新」组且前缀不被剥离
        expect(out).not.toContain("### ⚡ 优化改进")
        const docs = out.indexOf("### 📝 文档更新")
        expect(docs).toBeGreaterThan(-1)
        expect(out.slice(docs)).toContain("- 技能：某技能升级")
        expect(out.slice(docs)).toContain("- skills：另一技能升级")
      },
    )
  })

  it("history=true：依赖：前缀条目移入依赖变更组", () => {
    withChangelog(
      "# pkg\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n### ✨ 新增功能\n\n- 依赖：commander 14 → 15\n- 新增：真新增\n",
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        const added = out.indexOf("### ✨ 新增功能")
        const deps = out.indexOf("### 🔗 依赖变更")
        expect(deps).toBeGreaterThan(-1)
        expect(added).toBeLessThan(deps)
        expect(out.slice(added, deps)).toContain("- 真新增")
        expect(out.slice(deps)).toContain("- commander 14 → 15")
      },
    )
  })

  it("history=true：未识别的历史分组原样附后，不臆造归属", () => {
    withChangelog(
      [
        "# pkg",
        "",
        "## 1.0.0",
        "",
        "> 2026-09-01 发布",
        "",
        "### 🌟 自定分组",
        "",
        "- 条目甲",
        "",
        "### 🐛 补丁修复",
        "",
        "- 修复：条目乙",
        "",
      ].join("\n"),
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        expect(out).toContain("- 条目甲")
        // 已识别分组排前，未识别分组连同标题原样附后
        expect(out.indexOf("### 🐛 问题修复")).toBeLessThan(out.indexOf("### 🌟 自定分组"))
      },
    )
  })

  it("history=true 二次运行零 churn（幂等）", () => {
    withChangelog(
      "# pkg\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n### 🐛 补丁修复\n\n- 新增：甲\n- 无前缀乙\n",
      (file) => {
        expect(formatChangelog(file, "2026-09-03", zh, true, true)).toBe(true)
        const once = readFileSync(file, "utf8")
        expect(formatChangelog(file, "2026-09-04", zh, true, true)).toBe(false)
        expect(readFileSync(file, "utf8")).toBe(once)
      },
    )
  })

  it("history=true：块内含保留分组时二次运行零 churn（保留分组不累积空行）", () => {
    withChangelog(
      "# pkg\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n### Minor Changes\n\n- 新增：甲\n\n### 🐛 修复\n\n- 修复：乙\n",
      (file) => {
        expect(formatChangelog(file, "2026-09-03", zh, true, true)).toBe(true)
        const once = readFileSync(file, "utf8")
        expect(once).toContain("### 🐛 修复")
        expect(once).toContain("- 修复：乙")
        // 二次运行：保留分组按去空边重建，标题下只留一个空行、零改动
        expect(formatChangelog(file, "2026-09-04", zh, true, true)).toBe(false)
        expect(readFileSync(file, "utf8")).toBe(once)
      },
    )
  })

  it("无分组最新版本块：按类型前缀归组、剥离前缀、组序固定", () => {
    withChangelog(
      "# pkg\n\n## 1.1.0\n\n- 新增：甲\n- 修复：乙\n- 说明：未识别前缀\n",
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        const added = out.indexOf("### ✨ 新增功能")
        const fixed = out.indexOf("### 🐛 问题修复")
        const other = out.indexOf("### 📦 其他变更")
        expect(added).toBeGreaterThan(-1)
        expect(added).toBeLessThan(fixed)
        expect(fixed).toBeLessThan(other)
        expect(out.slice(added, fixed)).toContain("- 甲")
        expect(out.slice(fixed, other)).toContain("- 乙")
        // 未识别前缀不剥离，归入兜底组
        expect(out.slice(other)).toContain("- 说明：未识别前缀")
      },
    )
  })

  it("无分组最新版本块：规范化后二次运行零改动（幂等）", () => {
    withChangelog("# pkg\n\n## 1.1.0\n\n- 新增：甲\n- 无前缀乙\n", (file) => {
      expect(formatChangelog(file, "2026-09-03", zh, true, true)).toBe(true)
      const once = readFileSync(file, "utf8")
      expect(once).toContain("### ✨ 新增功能")
      expect(formatChangelog(file, "2026-09-04", zh, true, true)).toBe(false)
      expect(readFileSync(file, "utf8")).toBe(once)
    })
  })

  it("默认模式只剥离前缀不归组，--history 才按前缀归组", () => {
    const content = [
      "# pkg",
      "",
      "## 1.1.0",
      "",
      "> 2026-09-02 发布",
      "",
      "### ✨ 新增功能",
      "",
      "- 最新条目",
      "",
      "## 1.0.0",
      "",
      "> 2026-09-01 发布",
      "",
      "- 修复：历史条目",
      "",
    ].join("\n")
    withChangelog(content, (file) => {
      // 默认：只剥离前缀，不新增语义分组
      expect(formatChangelog(file, "2026-09-03", zh)).toBe(true)
      const once = readFileSync(file, "utf8")
      expect(once).toContain("- 历史条目")
      expect(once).not.toContain("- 修复：历史条目")
      expect(once).not.toContain("### 🐛 问题修复")
    })
    withChangelog(content, (file) => {
      // --history 追溯：历史块按前缀归组
      expect(formatChangelog(file, "2026-09-03", zh, true, true)).toBe(true)
      const out = readFileSync(file, "utf8")
      expect(out).toContain("### 🐛 问题修复")
      expect(out).toContain("- 历史条目")
      expect(out).not.toContain("- 修复：历史条目")
    })
  })

  it("无分组块首含说明性正文时整块不动", () => {
    const content = "# pkg\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n这是本次发版的说明。\n\n- 新增：甲\n"
    withChangelog(content, (file) => {
      expect(formatChangelog(file, "2026-09-03", zh, true, true)).toBe(false)
      expect(readFileSync(file, "utf8")).toBe(content)
    })
  })

  it("history=true：已分组块的条目按前缀纠正到正确分组", () => {
    withChangelog(
      [
        "# pkg",
        "",
        "## 1.0.0",
        "",
        "> 2026-09-01 发布",
        "",
        "### ✨ 新增功能",
        "",
        "- 修复：放错组的条目",
        "- 无前缀条目",
        "",
      ].join("\n"),
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        const added = out.indexOf("### ✨ 新增功能")
        const fixed = out.indexOf("### 🐛 问题修复")
        expect(added).toBeGreaterThan(-1)
        expect(fixed).toBeGreaterThan(added)
        expect(out.slice(added, fixed)).toContain("- 无前缀条目")
        expect(out.slice(fixed)).toContain("- 放错组的条目")
        expect(out).not.toContain("- 修复：放错组的条目")
      },
    )
  })

  it("无分组块按前缀归组后条目数不变（不丢内容）", () => {
    withChangelog("# pkg\n\n## 1.0.0\n\n- 新增：甲\n- 修复：乙\n- 无前缀丙\n", (file) => {
      const before = readFileSync(file, "utf8").split("\n").filter((l) => l.startsWith("- ")).length
      formatChangelog(file, "2026-09-03", zh)
      const after = readFileSync(file, "utf8").split("\n").filter((l) => l.startsWith("- ")).length
      expect(after).toBe(before)
    })
  })

  it("en 输出：无分组块按中文前缀归入对应英文语义组", () => {
    withChangelog("# pkg\n\n## 1.1.0\n\n- 新增：甲\n- 无前缀乙\n", (file) => {
      formatChangelog(file, "2026-09-03", en, true, true)
      const out = readFileSync(file, "utf8")
      expect(out).toContain("### ✨ Added")
      expect(out).toContain("- 甲")
      expect(out).toContain("### 📦 Other")
      expect(out).toContain("- 无前缀乙")
    })
  })

  it("自定义语言未声明 groups 时只剥离可识别前缀、不改分组结构", () => {
    withChangelog("# pkg\n\n## 1.0.0\n\n### 自定分组\n\n- 修复：条目甲\n- 无前缀条目乙\n", (file) => {
      formatChangelog(file, "2026-09-03", plainEn)
      const out = readFileSync(file, "utf8")
      expect(out).toContain("### 自定分组")
      expect(out).toContain("- 条目甲")
      expect(out).not.toContain("- 修复：条目甲")
      expect(out).toContain("- 无前缀条目乙")
    })
  })

  it("自举一致性：本仓库 CHANGELOG.md 在追溯模式下零改动", () => {
    withChangelog(readFileSync(join(process.cwd(), "CHANGELOG.md"), "utf8"), (file) => {
      expect(formatChangelog(file, "2026-09-03", zh, true, true)).toBe(false)
    })
  })

  it("en 输出：中文前缀条目归入对应英文语义组、无前缀落 Other", () => {
    withChangelog(
      "# pkg\n\n## 1.1.0\n\n### Patch Changes\n\n- 新增：中文前缀条目\n- 无前缀条目\n",
      (file) => {
        formatChangelog(file, "2026-09-03", en, true, true)
        const out = readFileSync(file, "utf8")
        expect(out).toContain("### ✨ Added")
        expect(out).toContain("- 中文前缀条目")
        expect(out).toContain("### 📦 Other")
        expect(out).toContain("- 无前缀条目")
      },
    )
  })

  it("异语言前缀互认：英文前缀条目在 zh 输出下仍正确归组", () => {
    withChangelog("# pkg\n\n## 1.1.0\n\n### Patch Changes\n\n- Fixed: english prefix entry\n", (file) => {
      formatChangelog(file, "2026-09-03", zh, true, true)
      const out = readFileSync(file, "utf8")
      expect(out).toContain("### 🐛 问题修复")
      expect(out).toContain("- english prefix entry")
    })
  })

  it("自定义语言可选 prefixes 追加识别本语言自有前缀", () => {
    const makeEn = (prefixes?: string[]): ChangelogLanguage => ({
      groups: [
        { slot: "added", title: "### ✨ Added", prefixes },
        { slot: "other", title: "### 📦 Other" },
      ],
      replacements: {},
      deps: "- Updated dependencies",
      released: "Published",
    })
    const content = "# pkg\n\n## 1.1.0\n\n### Patch Changes\n\n- New: feature A\n"
    // 未声明 prefixes：只认全局前缀表，「New:」不被识别 → Patch 块无前缀兜底落 other，且前缀不剥离
    withChangelog(content, (file) => {
      formatChangelog(file, "2026-09-03", makeEn(), true, true)
      const out = readFileSync(file, "utf8")
      expect(out).toContain("### 📦 Other")
      expect(out).toContain("- New: feature A")
    })
    // 声明 prefixes：本语言自有前缀参与识别 → 归入 added 并剥离前缀
    withChangelog(content, (file) => {
      formatChangelog(file, "2026-09-03", makeEn(["New:"]), true, true)
      const out = readFileSync(file, "utf8")
      expect(out).toContain("### ✨ Added")
      expect(out).not.toContain("### 📦 Other")
      expect(out).toContain("- feature A")
    })
  })

  it("自定义语言未声明 groups 时保留原分组并应用标题替换", () => {
    const legacy: ChangelogLanguage = {
      replacements: { "### Patch Changes": "### 🐛 补丁修复" },
      deps: "- 更新依赖",
      released: "发布",
    }
    withChangelog("# pkg\n\n## 1.0.0\n\n### Patch Changes\n\n- 无前缀条目\n", (file) => {
      formatChangelog(file, "2026-09-03", legacy, true, true)
      const out = readFileSync(file, "utf8")
      expect(out).toContain("### 🐛 补丁修复")
      expect(out).toContain("- 无前缀条目")
    })
  })

  it("自定义语言日期行幂等：released 后缀非内置值时也不重复追加", () => {
    withChangelog("# pkg\n\n## 1.0.0\n\n### 🐛 补丁修复\n\n- 条目\n", (file) => {
      expect(formatChangelog(file, "2026-09-03", plainEn)).toBe(true)
      const once = readFileSync(file, "utf8")
      expect(once.match(/Published/g)).toHaveLength(1)
      expect(once).toContain("## 1.0.0\n\n> 2026-09-03 Published")
      // 第二次运行：既有日期行被识别，零改动、不追加第二行
      expect(formatChangelog(file, "2026-09-04", plainEn)).toBe(false)
      expect(readFileSync(file, "utf8")).toBe(once)
    })
  })

  it("内置语言互跑：zh 日期行在 en 下仍被识别、不重复追加", () => {
    withChangelog("# pkg\n\n## 1.0.0\n\n> 2025-01-01 发布\n\n### 🐛 补丁修复\n\n- 条目\n", (file) => {
      expect(formatChangelog(file, "2026-09-03", en)).toBe(false)
      expect(readFileSync(file, "utf8").match(/发布/g)).toHaveLength(1)
    })
  })

  it("清理 changesets 双前缀伪影：首行 - - 与缩进续行还原为顶层条目", () => {
    const dir = tempDir("fxts-tk-cl-")
    const file = join(dir, "CHANGELOG.md")
    // 模拟 changesets 对以「- 」开头的变更集条目二次加前缀的实际产物
    writeFileSync(
      file,
      "# pkg\n\n## 1.0.0\n\n### Patch Changes\n\n- - 文档：统一品牌中文名\n  - 第二条描述\n\n## 0.9.0\n",
      "utf8",
    )
    expect(formatChangelog(file, "2026-09-05", zh)).toBe(true)
    const out = readFileSync(file, "utf8")
    expect(out).toContain("- 统一品牌中文名")
    expect(out).toContain("- 第二条描述")
    expect(out).not.toContain("- - ")
    expect(out).not.toContain("\n  - ")
    rmSync(dir, { recursive: true, force: true })
  })

  it("正常嵌套列表（首行非 - - 形态）不受伪影清理影响", () => {
    const dir = tempDir("fxts-tk-cl-")
    const file = join(dir, "CHANGELOG.md")
    writeFileSync(file, "# pkg\n\n## 1.0.0\n\n- 总述：包含子项\n  - 子项甲\n  - 子项乙\n", "utf8")
    formatChangelog(file, "2026-09-05", zh)
    const out = readFileSync(file, "utf8")
    expect(out).toContain("- 总述：包含子项\n  - 子项甲\n  - 子项乙")
    rmSync(dir, { recursive: true, force: true })
  })

  it("日期行已存在时不重复插入", () => {
    const dir = tempDir("fxts-tk-cl-")
    const file = join(dir, "CHANGELOG.md")
    // 日期行紧贴版本标题（无空行）时自愈补齐，且不重复插入新日期
    writeFileSync(file, "# pkg\n\n## 1.0.0\n> 2026-09-02 发布\n\n### Patch Changes\n\n- a\n", "utf8")
    formatChangelog(file, "2026-09-03", zh)
    const out = readFileSync(file, "utf8")
    expect(out).toContain("## 1.0.0\n\n> 2026-09-02 发布")
    expect(out).not.toContain("> 2026-09-03 发布")
    rmSync(dir, { recursive: true, force: true })
  })

  it("脱敏开关：默认掩码、false 原样", () => {
    const dir = tempDir("fxts-tk-cl-")
    const on = join(dir, "on.md")
    writeFileSync(on, "# pkg\n\n## 1.0.0\n\n- 联系 tqy@fxri.net\n", "utf8")
    formatChangelog(on, "2026-09-03", zh)
    expect(readFileSync(on, "utf8")).toContain("t***@***.net")

    const off = join(dir, "off.md")
    writeFileSync(off, "# pkg\n\n## 1.0.0\n\n- 联系 tqy@fxri.net\n", "utf8")
    formatChangelog(off, "2026-09-03", zh, false)
    expect(readFileSync(off, "utf8")).toContain("tqy@fxri.net")
    rmSync(dir, { recursive: true, force: true })
  })

  it("公共 API 签名不变：formatChangelog 返回 boolean、formatChangelogs 返回 string[]", () => {
    withChangelog("# pkg\n\n## 1.0.0\n\n> 2026-09-01 发布\n\n### 🐛 补丁修复\n\n- 条目\n", (file, dir) => {
      expect(typeof formatChangelog(file, "2026-09-03", zh)).toBe("boolean")
      expect(Array.isArray(formatChangelogs(dir, "2026-09-03", zh))).toBe(true)
    })
  })

  it("localDate 格式", () => {
    expect(/^\d{4}-\d{2}-\d{2}$/.test(localDate())).toBe(true)
  })
})

// 归类自检（O2）：归类只增不减条目数，正常输入不得触发「疑似丢失内容」防御性告警
describe("formatChangelog 归类自检（O2）", () => {
  it("正常归类不减少条目数，且不误报「疑似丢失内容」", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      withChangelog(
        ["# pkg", "", "## 1.1.0", "", "### Minor Changes", "", "- 新增：功能甲", "- 无前缀乙", "- Updated dependencies", ""].join("\n"),
        (file) => {
          const beforeCount = readFileSync(file, "utf8").split("\n").filter((l) => l.startsWith("- ")).length
          expect(formatChangelog(file, "2026-09-03", zh)).toBe(true)
          const afterCount = readFileSync(file, "utf8").split("\n").filter((l) => l.startsWith("- ")).length
          // 不变式：归类后条目数不减少（若减少即触发下方防御性告警）
          expect(afterCount).toBeGreaterThanOrEqual(beforeCount)
        },
      )
      expect(spy.mock.calls.some((c) => String(c[0]).includes("疑似丢失内容"))).toBe(false)
    } finally {
      spy.mockRestore()
    }
  })
})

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

describe("findUntypedChangesetEntries", () => {
  it("目录不存在返回空数组（未使用 changesets 的项目零打扰）", () => {
    const missing = tempPath("fxts-tk-cs-missing-")
    expect(findUntypedChangesetEntries(missing, Object.values(languages))).toEqual([])
  })

  it("排除 README.md，只扫待发布变更集", () => {
    withChangesets(
      {
        "README.md": "# 说明\n\n- 缺前缀但不是待发布变更集\n",
        "calm-yaks-wander.md": "- 修复：有前缀条目\n",
      },
      (dir) => {
        expect(findUntypedChangesetEntries(dir, Object.values(languages))).toEqual([])
      },
    )
  })

  it("跳 YAML frontmatter 后判顶层条目，file/line/count 与原文对齐", () => {
    withChangesets(
      { "brave-melons-sing.md": '---\n"@fxri/toolkit": patch\n---\n\n- 修复：有前缀\n- 无前缀甲\n- 无前缀乙\n' },
      (dir) => {
        const found = findUntypedChangesetEntries(dir, Object.values(languages))
        expect(found).toHaveLength(1)
        expect(found[0]).toEqual({ file: `${dir}/brave-melons-sing.md`, line: 6, count: 2 })
      },
    )
  })

  it("缩进续行随父条目迁属，不参与前缀识别", () => {
    withChangesets(
      { "quiet-llamas-repeat.md": '---\n"@fxri/toolkit": minor\n---\n\n- 新增：顶层条目\n  - 缩进子条目（缺前缀）\n' },
      (dir) => {
        expect(findUntypedChangesetEntries(dir, Object.values(languages))).toEqual([])
      },
    )
  })

  it("「- - x」双前缀伪影归一后按顶层条目判前缀", () => {
    withChangesets(
      { "lucky-pandas-shine.md": '---\n"@fxri/toolkit": minor\n---\n\n- - 新增：有前缀\n- 无前缀条目\n' },
      (dir) => {
        const found = findUntypedChangesetEntries(dir, Object.values(languages))
        expect(found).toHaveLength(1)
        expect(found[0]!.count).toBe(1)
        expect(found[0]!.line).toBe(6)
      },
    )
  })

  it("依赖源条目不误报，且无缺前缀的文件不出现在结果中", () => {
    withChangesets(
      {
        "merry-lynx-roam.md": '---\n"@fxri/toolkit": patch\n---\n\n- Updated dependencies\n- 修复：有前缀\n',
        "tidy-otters-listen.md": '---\n"@fxri/toolkit": patch\n---\n\n- 无前缀甲\n- 无前缀乙\n- 无前缀丙\n',
      },
      (dir) => {
        const found = findUntypedChangesetEntries(dir, Object.values(languages))
        expect(found.map((e) => e.file.split("/").pop())).toEqual(["tidy-otters-listen.md"])
        expect(found[0]!.count).toBe(3)
      },
    )
  })

  it("自定义语言的自有前缀经并集识别，不误报", () => {
    withChangesets({ "custom-lang.md": '---\n"pkg": patch\n---\n\n- 特性：自定义前缀条目\n' }, (dir) => {
      expect(findUntypedChangesetEntries(dir, [customPrefixLang])).toEqual([])
      // 未纳入该语言的调用方仍按全局表识别，自定义前缀缺省即为缺前缀
      expect(findUntypedChangesetEntries(dir, [plainEn])).toHaveLength(1)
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

describe("collectChangelogs", () => {
  it("排除 node_modules/.git/dist/coverage（G1）", () => {
    const dir = tempDir("fxts-tk-col-")
    writeFileSync(join(dir, "CHANGELOG.md"), "", "utf8")
    mkdirSync(join(dir, "pkg"), { recursive: true })
    writeFileSync(join(dir, "pkg", "CHANGELOG.md"), "", "utf8")
    for (const ex of ["node_modules", ".git", "dist", "coverage"]) {
      mkdirSync(join(dir, ex, "x"), { recursive: true })
      writeFileSync(join(dir, ex, "x", "CHANGELOG.md"), "", "utf8")
    }
    const found = collectChangelogs(dir).map((p) => p.replaceAll("\\", "/").replace(dir.replaceAll("\\", "/"), ""))
    expect(found.sort()).toEqual(["/CHANGELOG.md", "/pkg/CHANGELOG.md"])
    expect(formatChangelogs(dir, "2026-09-03", zh)).toHaveLength(0)
    rmSync(dir, { recursive: true, force: true })
  })

  // 依赖目录即便被提交到版本库也不属于本仓自己的包，仍须跳过（vendor 常被 PHP 项目整目录入库）
  it("跳过依赖安装目录与构建产物目录，不看是否被 git 跟踪（G2）", () => {
    const dir = tempDir("fxts-tk-col-")
    writeFileSync(join(dir, "CHANGELOG.md"), "", "utf8")
    for (const dep of ["vendor/acme/pkg", "node_modules/lib", "target/release", ".venv/lib/python3/site-packages/pkg"]) {
      mkdirSync(join(dir, dep), { recursive: true })
      writeFileSync(join(dir, dep, "CHANGELOG.md"), "## 1.0.0\n\n- 第三方包的原始日志\n", "utf8")
    }
    const found = collectChangelogs(dir).map((p) => p.replaceAll("\\", "/").replace(dir.replaceAll("\\", "/"), ""))
    expect(found).toEqual(["/CHANGELOG.md"])
    // 第三方日志不被改写：日期行没有被补上
    expect(formatChangelogs(dir, "2026-09-03", zh)).toHaveLength(0)
    expect(readFileSync(join(dir, "vendor", "acme", "pkg", "CHANGELOG.md"), "utf8")).toBe("## 1.0.0\n\n- 第三方包的原始日志\n")
    rmSync(dir, { recursive: true, force: true })
  })

  it("composer 自定义依赖目录按 config.vendor-dir 一并跳过（G2）", () => {
    const dir = tempDir("fxts-tk-col-")
    writeFileSync(join(dir, "composer.json"), JSON.stringify({ config: { "vendor-dir": "libs/vendor" } }), "utf8")
    mkdirSync(join(dir, "libs", "vendor", "pkg"), { recursive: true })
    writeFileSync(join(dir, "libs", "vendor", "pkg", "CHANGELOG.md"), "", "utf8")
    expect(collectChangelogs(dir)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("exclude 追加跳过目录、include 强制放行（G3）", () => {
    const dir = tempDir("fxts-tk-col-")
    for (const sub of ["deps-mirror/x", "vendor/y"]) {
      mkdirSync(join(dir, sub), { recursive: true })
      writeFileSync(join(dir, sub, "CHANGELOG.md"), "", "utf8")
    }
    const rel = (list: string[]) => list.map((p) => p.replaceAll("\\", "/").replace(dir.replaceAll("\\", "/"), "")).sort()
    // 自造的依赖目录名不在内置名单内，默认会被收集，须由 exclude 显式排除
    expect(rel(collectChangelogs(dir))).toEqual(["/deps-mirror/x/CHANGELOG.md"])
    expect(rel(collectChangelogs(dir, { exclude: ["deps-mirror"] }))).toEqual([])
    // include 优先于内置名单：显式声明要处理 vendor 时不再跳过
    expect(rel(collectChangelogs(dir, { exclude: ["deps-mirror"], include: ["vendor"] }))).toEqual(["/vendor/y/CHANGELOG.md"])
    rmSync(dir, { recursive: true, force: true })
  })

  // gitignore 兜底：项目自造的依赖目录名不在内置名单里，靠忽略规则整棵跳过
  it("跳过被 gitignore 覆盖的目录（G4）", () => {
    const dir = tempDir("fxts-tk-col-")
    const git = (args: string[]) => spawnSync("git", args, { cwd: dir, encoding: "utf8" })
    git(["init", "-q"])
    writeFileSync(join(dir, ".gitignore"), "mirror/\n", "utf8")
    mkdirSync(join(dir, "mirror", "pkg"), { recursive: true })
    writeFileSync(join(dir, "mirror", "pkg", "CHANGELOG.md"), "", "utf8")
    expect(collectChangelogs(dir)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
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
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("过程性内容")
      },
    )
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 能力甲：说明\n  - 任务流程适用面统一为 scope.md 单源\n  - 仓库自检与任务存档口径统一\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("过程性内容")
      },
    )
    withChangelog(
      `## 1.0.0\n\n> 2026-12-05 发布\n\n${overview}### ✨ 本次亮点\n\n- 发布门禁：新增三段式校验\n- 能力乙：说明\n- 能力丙：说明\n`,
      (file) => {
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).not.toContain("过程性内容")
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
        expect(checkReleaseChangelog(file).problems.map((item) => item.kind)).toContain("过程性内容")
        expect(checkReleaseChangelog(file, { processContent: false }).problems.map((item) => item.kind)).not.toContain("过程性内容")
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

describe("checkReleaseHistory", () => {
  it("逐版本返回问题与提示，保留通过块的结论", () => {
    withChangelog(
      [
        "## 2.0.0",
        "",
        "> 2026-12-05 发布",
        "",
        "本次发布：示例版本。",
        "",
        "### ✨ 本次亮点",
        "",
        "- 能力甲：说明",
        "- 能力乙：说明",
        "- 能力丙：说明",
        "",
        "## 1.0.0",
        "",
        "> 2026-01-01 发布",
        "",
        "本次发布：历史版本。",
        "",
        "### 🚨 升级必读",
        "",
        "- 命令参数改名",
        "",
        "### ✨ 本次亮点",
        "",
        "- 补齐某能力",
        "- 能力乙：说明",
        "- 能力丙：说明",
        "",
      ].join("\n"),
      (file) => {
        const audit = checkReleaseHistory(file)
        expect(audit.total).toBe(2)
        expect(audit.ok).toBe(false)
        expect(audit.problemCount).toBeGreaterThanOrEqual(2)
        expect(audit.entries.find((entry) => entry.version === "2.0.0")?.ok).toBe(true)
        const old = audit.entries.find((entry) => entry.version === "1.0.0")
        expect(old?.problems.map((item) => item.kind)).toEqual(expect.arrayContaining(["破坏性缺迁移", "过程动词开头"]))
        const text = formatReleaseHistoryAudit(audit)
        expect(text).toContain("全历史检查未通过")
        expect(text).toContain("1.0.0（问题")
      },
    )
  })

  it("全历史通过时报告版本块总数", () => {
    withChangelog(
      ["## 2.0.0", "", "> 2026-12-05 发布", "", "本次发布：示例版本。", "", "### ✨ 本次亮点", "", "- 能力甲：说明", "- 能力乙：说明", "- 能力丙：说明", ""].join("\n"),
      (file) => {
        const audit = checkReleaseHistory(file)
        expect(audit.ok).toBe(true)
        expect(audit.total).toBe(1)
        expect(formatReleaseHistoryAudit(audit)).toContain("1 个版本块")
      },
    )
  })
})

describe("release notes", () => {
  const valid = "本次发布：示例。\n\n### 🚨 升级必读\n\n- 旧命令迁移为「新命令」\n\n### ✨ 本次亮点\n\n- 能力甲：说明\n- 能力乙：说明\n- 能力丙：说明\n"

  it("合规载体通过", () => {
    expect(validateNotes(valid).problems).toHaveLength(0)
  })

  it("缺概述、超 80 字、破坏性缺迁移、主题超限与主题行格式都报出", () => {
    const kinds = (content: string) => validateNotes(content).problems.map((item) => item.kind)
    expect(kinds("### ✨ 本次亮点\n\n- 能力甲：说明\n")).toContain("载体结构不合规")
    expect(kinds(`本次发布：${"很".repeat(81)}。\n\n### ✨ 本次亮点\n\n- 能力甲：说明\n`)).toContain("载体结构不合规")
    expect(kinds("本次发布：示例。\n\n### 🚨 升级必读\n\n- 命令改名\n")).toContain("载体结构不合规")
    const eight = Array.from({ length: HIGHLIGHT_MAX + 1 }, (_, i) => `- 能力${i + 1}：说明`).join("\n")
    expect(kinds(`本次发布：示例。\n\n### ✨ 本次亮点\n\n${eight}\n`)).toContain("载体结构不合规")
    expect(kinds("本次发布：示例。\n\n### ✨ 本次亮点\n\n- 无冒号主题\n")).toContain("载体结构不合规")
  })

  it("applyNotesToLatestBlock 保留版本号、日期与历史块", () => {
    withChangelog("## 1.0.0\n\n> 2026-12-05 发布\n\n### Patch Changes\n\n- 旧\n\n## 0.9.0\n\n> 2026-01-01 发布\n\n- 旧版\n", (file) => {
      applyNotesToLatestBlock(file, valid)
      const text = readFileSync(file, "utf8")
      expect(text).toContain("## 1.0.0")
      expect(text).toContain("> 2026-12-05 发布")
      expect(text).toContain("本次发布：示例。")
      expect(text).toContain("## 0.9.0")
    })
  })

  it("applyNotesToLatestBlock 保留 H1 前言", () => {
    withChangelog("# 方弦工具集\n\n## 1.0.0\n\n> 2026-12-05 发布\n\n### Patch Changes\n\n- 旧\n", (file) => {
      applyNotesToLatestBlock(file, valid)
      expect(readFileSync(file, "utf8").startsWith("# 方弦工具集\n\n## 1.0.0")).toBe(true)
    })
  })

  it("前言在写入方丢标题后可由 read / restore 补回", () => {
    withChangelog("# 方弦工具集\n\n## 1.0.0\n\n> 2026-12-05 发布\n\n- 旧\n", (file) => {
      const preamble = readChangelogPreamble(file)
      expect(preamble).toBe("# 方弦工具集")
      writeFileSync(file, "## 2.0.0\n\n> 2026-12-06 发布\n\n- 新\n", "utf8")
      restoreChangelogPreamble(file, preamble)
      expect(readFileSync(file, "utf8").startsWith("# 方弦工具集\n\n## 2.0.0")).toBe(true)
    })
  })

  it("readChangelogPreamble 无版本标题时返回空串；restore 空前言不写入", () => {
    withChangelog("# 只有标题\n", (file) => {
      expect(readChangelogPreamble(file)).toBe("")
      restoreChangelogPreamble(file, "")
      expect(readFileSync(file, "utf8")).toBe("# 只有标题\n")
    })
  })

  it("syncDocAfterVersion 成功时同步镜像", () => {
    const dir = tempDir("fxts-tk-doc-")
    const source = join(dir, "CHANGELOG.md")
    const target = join(dir, "docs", "changelog.md")
    writeFileSync(source, "# 日志\n\n## 1.0.0\n\n> 2026-12-05 发布\n\n- 旧\n", "utf8")
    mkdirSync(join(dir, "docs"), { recursive: true })
    writeFileSync(target, "", "utf8")
    try {
      syncDocAfterVersion(DEFAULT_LANG, { source, target, title: "更新日志", outline: "[2, 2]", frontmatter: true, note: "> 测试", split: "none" })
      expect(readFileSync(target, "utf8")).toContain("## 1.0.0")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("syncDocAfterVersion 源文件缺 H1 时抛错", () => {
    const dir = tempDir("fxts-tk-doc-")
    const source = join(dir, "CHANGELOG.md")
    const target = join(dir, "docs", "changelog.md")
    writeFileSync(source, "## 1.0.0\n\n> 2026-12-05 发布\n\n- 旧\n", "utf8")
    mkdirSync(join(dir, "docs"), { recursive: true })
    writeFileSync(target, "", "utf8")
    try {
      expect(() => syncDocAfterVersion(DEFAULT_LANG, { source, target, title: "更新日志", outline: "[2, 2]", frontmatter: true, note: "> 测试", split: "none" })).toThrow("H1")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("过程性内容在写入前即被拦截", () => {
    const content = "本次发布：示例。\n\n### ✨ 本次亮点\n\n- 能力甲：说明\n  - 仓库规则改由生成能力维护\n- 能力乙：说明\n- 能力丙：说明\n"
    expect(validateNotes(content).problems.map((item) => item.kind)).toContain("过程性内容")
  })

  it("buildAutoNotes 生成概述与至多 7 个主题", () => {
    const out = buildAutoNotes(["## 1.0.0", "", "> 2026-12-05 发布", "", "- 新增：能力甲", "- 修复：能力乙"])
    expect(out).toContain("本次发布：本次发布包含 2 项变更")
    expect(out).toContain("### ✨ 本次亮点")
    expect(out).toContain("- 能力甲")
    const many = Array.from({ length: HIGHLIGHT_MAX + 2 }, (_, i) => `- 新增：能力${i + 1}`)
    expect(buildAutoNotes(many)).toContain("其余 2 项见变更集")
  })
})

describe("本仓变化段", () => {
  it("版本块含「本仓变化」段时不计入亮点、不扫描过程性内容", () => {
    withChangelog(
      [
        "## 1.0.0",
        "",
        "> 2026-12-05 发布",
        "",
        "本次发布：示例。",
        "",
        "### ✨ 本次亮点",
        "",
        "- 能力甲：说明",
        "- 能力乙：说明",
        "- 能力丙：说明",
        "",
        "### 🏠 本仓变化",
        "",
        "- 调整 scripts/verify.mjs 校验脚本",
        "",
      ].join("\n"),
      (file) => {
        const result = checkReleaseChangelog(file)
        expect(result.ok).toBe(true)
        expect(result.highlightCount).toBe(3)
      },
    )
  })

  it("本仓变化含内部规则编号、脚本步骤或调试输出时给出提示且仍通过", () => {
    withChangelog(
      [
        "## 1.0.0",
        "",
        "> 2026-12-05 发布",
        "",
        "本次发布：示例。",
        "",
        "### ✨ 本次亮点",
        "",
        "- 能力甲：说明",
        "- 能力乙：说明",
        "- 能力丙：说明",
        "",
        "### 🏠 本仓变化",
        "",
        "- 补充 C-92 约束说明",
        "- 同步 scripts/verify.mjs 校验脚本",
        "- 删除临时调试输出",
        "",
      ].join("\n"),
      (file) => {
        const result = checkReleaseChangelog(file)
        expect(result.ok).toBe(true)
        const details = result.hints.filter((hint) => hint.kind === "本仓变化内部细节")
        expect(details).toHaveLength(3)
        const text = details.map((hint) => hint.detail).join("\n")
        expect(text).toContain("内部规则编号")
        expect(text).toContain("内部脚本或步骤")
        expect(text).toContain("一次性调试输出")
      },
    )
  })

  it("本仓变化保留具体技术变化与带口径耗时对比时不误报", () => {
    withChangelog(
      [
        "## 1.0.0",
        "",
        "> 2026-12-05 发布",
        "",
        "本次发布：示例。",
        "",
        "### ✨ 本次亮点",
        "",
        "- 能力甲：说明",
        "- 能力乙：说明",
        "- 能力丙：说明",
        "",
        "### 🏠 本仓变化",
        "",
        "- 测试体系：按 unit / integration / e2e 三层划分，全量单测由约 160.9s 降至约 69s",
        "- CI 流水线：GitHub Actions 与 GitLab CI 各自执行全量并复用产物",
        "",
      ].join("\n"),
      (file) => {
        const result = checkReleaseChangelog(file)
        expect(result.ok).toBe(true)
        expect(result.hints.filter((hint) => hint.kind === "本仓变化内部细节")).toEqual([])
      },
    )
  })

  it("载体校验对本仓变化内部细节给出提示但不阻断", () => {
    const content = "本次发布：示例。\n\n### ✨ 本次亮点\n\n- 能力甲：说明\n- 能力乙：说明\n- 能力丙：说明\n\n### 🏠 本仓变化\n\n- 补充 C-92 约束说明\n"
    const result = validateNotes(content)
    expect(result.problems).toEqual([])
    expect(result.hints.some((hint) => hint.kind === "本仓变化内部细节")).toBe(true)
  })

  it("只有「本仓变化」段的版本块可通过校验", () => {
    withChangelog(
      ["## 1.0.0", "", "> 2026-12-05 发布", "", "本次发布：本仓维护，无用户可见变化。", "", "### 🏠 本仓变化", "", "- 调整仓库校验脚本", ""].join("\n"),
      (file) => {
        const result = checkReleaseChangelog(file)
        expect(result.ok).toBe(true)
        expect(result.highlightCount).toBe(0)
      },
    )
  })

  it("载体校验允许「本仓变化」段", () => {
    const content = "本次发布：示例。\n\n### ✨ 本次亮点\n\n- 能力甲：说明\n- 能力乙：说明\n- 能力丙：说明\n\n### 🏠 本仓变化\n\n- 调整仓库校验脚本\n"
    expect(validateNotes(content).problems).toEqual([])
  })

  it("历史块保留「本仓变化」分组且不改变位置", () => {
    withChangelog(
      [
        "# pkg",
        "",
        "## 1.0.0",
        "",
        "> 2026-12-05 发布",
        "",
        "### ✨ 本次亮点",
        "",
        "- 能力甲：说明",
        "",
        "### 🏠 本仓变化",
        "",
        "- 调整仓库校验脚本",
        "",
      ].join("\n"),
      (file) => {
        formatChangelog(file, "2026-09-03", zh, true, true)
        const out = readFileSync(file, "utf8")
        expect(out).toContain("### 🏠 本仓变化")
        expect(out).toContain("- 调整仓库校验脚本")
        expect(out.indexOf("### ✨ 本次亮点")).toBeLessThan(out.indexOf("### 🏠 本仓变化"))
      },
    )
  })
})
