// 净变更审计单测：同对象多类型候选、不同对象不误报、审计不修改文件
import { afterEach, describe, expect, it } from "vitest"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { auditChangesets, formatAuditReport, readChangesetSummaries } from "../../changelog/audit"
import { synthesizeDraft, formatSynthesisDraft } from "../../changelog/synthesize"
import { findUntypedChangesetEntries } from "../../changelog/format"
import { assertNoConsolidatedChangesets, findConsolidatedChangesets } from "../../changelog/changeset-files"
import { tempDir } from "../helpers"

// 临时目录统一清理
const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

// 造变更集目录
function changesetDir(files: Record<string, string>): string {
  const dir = tempDir("fxts-tk-audit-")
  tempDirs.push(dir)
  const changeset = join(dir, ".changeset")
  mkdirSync(changeset, { recursive: true })
  for (const [name, content] of Object.entries(files)) writeFileSync(join(changeset, name), content, "utf8")
  return changeset
}

describe("formatAuditReport", () => {
  it("空候选输出固定文案", () => {
    expect(formatAuditReport([])).toBe("未发现需要合并的候选")
  })

  it("有候选时输出对象、文件、类型与描述", () => {
    const output = formatAuditReport([
      {
        object: "toolkit usage",
        entries: [
          { file: "a.md", type: "新增", text: "`toolkit usage` 命令域" },
          { file: "b.md", type: "修复", text: "`toolkit usage` 统计错误" },
        ],
      },
    ])
    expect(output).toContain("发现 1 组候选（只提示，不自动改写）：")
    expect(output).toContain("- toolkit usage")
    expect(output).toContain("a.md｜新增：`toolkit usage` 命令域")
    expect(output).toContain("b.md｜修复：`toolkit usage` 统计错误")
  })
})

describe("变更集文件身份", () => {
  it("发现 consolidated-* 时拒绝审计与概览", () => {
    const dir = changesetDir({
      "a.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修复：独立问题\n",
      "consolidated-x.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修复：聚合条目\n",
    })
    expect(findConsolidatedChangesets(dir)).toEqual(["consolidated-x.md"])
    expect(() => assertNoConsolidatedChangesets(dir)).toThrow("聚合变更集")
    expect(() => auditChangesets(dir)).toThrow("聚合变更集")
    expect(() => readChangesetSummaries(dir)).toThrow("聚合变更集")
    expect(() => findUntypedChangesetEntries(dir, [])).toThrow("聚合变更集")
  })

  it("无聚合文件时正常通过", () => {
    const dir = changesetDir({ "a.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修复：独立问题\n" })
    expect(findConsolidatedChangesets(dir)).toEqual([])
    expect(() => assertNoConsolidatedChangesets(dir)).not.toThrow()
    expect(readChangesetSummaries(dir)).toHaveLength(1)
  })
})

describe("auditChangesets", () => {
  it("同对象新增与修复列为候选，不同对象不误报", () => {
    const dir = changesetDir({
      "a.md": "---\n\"@fxri/toolkit\": minor\n---\n\n- 新增：`toolkit usage` 命令域\n",
      "b.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修复：`toolkit usage` 统计错误\n",
      "c.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修复：其他独立问题\n",
      "d.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 新增：无显式标识的描述\n",
    })
    const candidates = auditChangesets(dir)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]?.object).toBe("toolkit usage")
    expect(candidates[0]?.entries.map((entry) => entry.type).sort()).toEqual(["修复", "新增"])
  })

  it("英文前缀归一后同样参与候选", () => {
    const dir = changesetDir({
      "a.md": "---\n\"@fxri/toolkit\": minor\n---\n\n- Added: `toolkit usage` 命令域\n",
      "b.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- Fixed: `toolkit usage` 统计错误\n",
    })
    expect(auditChangesets(dir)[0]?.entries.map((entry) => entry.type).sort()).toEqual(["修复", "新增"])
  })

  it("纯自然语言描述也能识别同对象候选", () => {
    const dir = changesetDir({
      "a.md": "---\n\"@fxri/toolkit\": minor\n---\n\n- 新增：技能使用情况支持本地统计\n",
      "b.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修复：技能使用情况统计结果偶发重复\n",
      "c.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修复：登录超时时间过短\n",
    })
    const candidates = auditChangesets(dir)
    expect(candidates.some((candidate) => candidate.object.startsWith("自然语言相似："))).toBe(true)
    expect(candidates.some((candidate) => candidate.object.includes("登录超时"))).toBe(false)
  })

  it("审计只读，不修改变更集文件", () => {
    const dir = changesetDir({
      "a.md": "---\n\"@fxri/toolkit\": minor\n---\n\n- 新增：`fxri-release-changelog` 净变更规则\n",
      "b.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 优化：`fxri-release-changelog` 判定边界\n",
    })
    const before = readFileSync(join(dir, "a.md"), "utf8")
    auditChangesets(dir)
    expect(readFileSync(join(dir, "a.md"), "utf8")).toBe(before)
  })
})

describe("synthesizeDraft", () => {
  it("按能力主题聚类，过程性条目单列噪声", () => {
    const dir = changesetDir({
      "a.md": "---\n\"@fxri/toolkit\": minor\n---\n\n- 新增：`toolkit usage` 命令域\n- 修复：`toolkit usage` 统计错误\n",
      "b.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修改：补齐单测覆盖率配置\n",
    })
    const draft = synthesizeDraft(dir)
    expect(draft.themes.some((theme) => theme.scope === "新增能力" && theme.entries.length === 1)).toBe(true)
    expect(draft.themes.some((theme) => theme.scope === "问题修复" && theme.entries.length === 1)).toBe(true)
    expect(draft.noise.some((item) => item.reason === "单测")).toBe(true)
    const text = formatSynthesisDraft(draft)
    expect(text).toContain("只提示，不自动改写")
    expect(text).toContain("噪声候选")
    expect(text).toContain("  - ")
  })

  it("草案只读，不修改变更集文件", () => {
    const dir = changesetDir({
      "a.md": "---\n\"@fxri/toolkit\": minor\n---\n\n- 新增：`toolkit usage` 命令域\n- 修复：`toolkit usage` 统计错误\n",
    })
    const before = readFileSync(join(dir, "a.md"), "utf8")
    synthesizeDraft(dir)
    expect(readFileSync(join(dir, "a.md"), "utf8")).toBe(before)
  })

  it("聚合文件被拒绝", () => {
    const dir = changesetDir({
      "consolidated-x.md": "---\n\"@fxri/toolkit\": patch\n---\n\n- 修复：聚合条目\n",
    })
    expect(() => synthesizeDraft(dir)).toThrow("聚合变更集")
  })
})
