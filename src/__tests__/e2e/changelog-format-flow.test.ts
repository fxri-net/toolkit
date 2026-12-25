// changelog 域单测：语义分组归类、标题多语言替换、commit hash 前缀清理、重复条目/依赖合并、发布日期补齐、脱敏
import { describe, it, expect, vi } from "vitest"

import { spawnSync } from "node:child_process"

import { writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { formatChangelog, formatChangelogs, findUntypedChangesetEntries } from "../../changelog/format"

import { collectChangelogs } from "../../changelog/collect"
import { checkReleaseChangelog, checkReleaseHistory, formatReleaseHistoryAudit, HIGHLIGHT_MAX } from "../../changelog/synthesize"

import { applyNotesToLatestBlock, buildAutoNotes, readChangelogPreamble, restoreChangelogPreamble, validateNotes } from "../../changelog/notes"

import { syncDocAfterVersion, frontmatterDefault } from "../../changelog/doc"
import { languages, DEFAULT_LANG, type ChangelogLanguage } from "../../changelog/languages"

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

  it("frontmatter 默认值按目标目录站点探测：VitePress 才默认写", () => {
    const site = tempDir("fxts-tk-fm-site-")
    const plain = tempDir("fxts-tk-fm-plain-")
    try {
      mkdirSync(join(site, "docs", ".vitepress"), { recursive: true })
      expect(frontmatterDefault(join(site, "docs", "changelog.md"))).toBe(true)
      mkdirSync(join(plain, "docs"), { recursive: true })
      expect(frontmatterDefault(join(plain, "docs", "changelog.md"))).toBe(false)
      expect(frontmatterDefault(join(plain, "missing", "changelog.md"))).toBe(false)
    } finally {
      rmSync(site, { recursive: true, force: true })
      rmSync(plain, { recursive: true, force: true })
    }
  })

  it("过程性内容在写入前即被拦截", () => {
    const content = "本次发布：示例。\n\n### ✨ 本次亮点\n\n- 能力甲：仓库规则改由生成能力维护\n- 能力乙：说明\n- 能力丙：说明\n"
    // 缺省只提示；项目把规则调为 error 时才阻断写入
    expect(validateNotes(content).problems).toEqual([])
    expect(validateNotes(content).hints.map((item) => item.kind)).toContain("过程性内容")
    expect(validateNotes(content, { policy: strictPolicy }).problems.map((item) => item.kind)).toContain("过程性内容")
  })

  it("规则级别可关闭：off 时不再提示", () => {
    const content = "本次发布：示例。\n\n### ✨ 本次亮点\n\n- 能力甲：仓库规则改由生成能力维护\n- 能力乙：说明\n- 能力丙：说明\n"
    const off = { levels: { ...strictPolicy.levels, "process-record": "off" as const } }
    const result = validateNotes(content, { policy: off })
    expect(result.problems).toEqual([])
    expect(result.hints.map((item) => item.kind)).not.toContain("过程性内容")
  })

  it("行内豁免：条目末尾标注后不判该规则", () => {
    const content =
      "本次发布：示例。\n\n### ✨ 本次亮点\n\n- 能力甲：说明 <!-- lint-ignore: process-record -->\n- 能力乙：说明\n- 能力丙：说明\n"
    const strict = validateNotes(content, { policy: strictPolicy })
    expect(strict.problems).toEqual([])
  })

  it("发布面归属：路径对象在发布面外时按规则级别报出", () => {
    const content =
      "本次发布：示例。\n\n### ✨ 本次亮点\n\n- 能力甲：说明 `src/app/main.ts`\n- 能力乙：说明\n- 能力丙：说明\n"
    const surface = { files: new Set<string>(), prefixes: ["docs/"] }
    expect(validateNotes(content, { policy: strictPolicy, surface }).problems.map((item) => item.kind)).toContain("仓库资产混入")
    expect(validateNotes(content, { policy: strictPolicy, surface: { files: new Set<string>(), prefixes: ["src/"] } }).problems).toEqual([])
    // 无发布面来源时跳过该规则，不臆判
    expect(validateNotes(content, { policy: strictPolicy }).problems).toEqual([])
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
