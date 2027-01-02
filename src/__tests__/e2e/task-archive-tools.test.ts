// 归档整理能力：合并记录渲染、按块物化与历史落位校验
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tempDir } from "../helpers"
import { repoFromCommits } from "../support/git-fixtures"
import {
  appendMergeSummary,
  archiveCandidateOptions,
  checkArchiveCandidates,
  checkArchiveHistory,
  checkPendingArchiveCandidates,
  checkStagedArchiveCandidates,
  checkWorkingTreeArchive,
  fixWorkingTreeArchiveOrder,
  materializeArchiveContent,
  mergeArchiveContent,
  summaryEntries,
} from "../../task/archive-maintain"
import { insertArchiveBlocks } from "../../task/archive-block"
import { archiveTasks, renderArchiveTaskBlock } from "../../task/archive"
import { stampVerified } from "../../task/verify-stamp"

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

// 单个归档块的文本
function block(title: string, time: string): string {
  return [
    `## ${title}`,
    "",
    `> 负责人：甲　状态：已完成　范围：docs　完成时间：${time}`,
    "",
    `# ${title.split("-").pop()}`,
    "",
    "## 背景",
    "",
    `${title} 的背景。`,
  ].join("\n")
}

// 按给定顺序拼归档文件（块间 `---`）
function archive(blocks: string[]): string {
  return `# 20261130 归档\n\n> 本文件由 toolkit 生成，勿手改（更新请运行 \`toolkit task archive\`）。\n\n${blocks.join("\n\n---\n\n")}\n`
}

const OLD = "20261130-甲-旧任务"
const NEW = "20261130-甲-新任务"
const NEWER = "20261130-甲-更新任务"
const NEWEST = "20261130-甲-最新任务"

describe("归档块离线渲染", () => {
  const KEY = "20261130-甲-离线渲染任务"

  function writeTask(dir: string, status = "已完成", completed = "2026-11-30 12:00:00"): string {
    mkdirSync(join(dir, "active", "202611"), { recursive: true })
    const content = [
      "---",
      "owner: 甲",
      `status: ${status}`,
      "created: 20261130",
      "updated: 20261130",
      `completed: '${completed}'`,
      "depends_on: []",
      "scope: docs",
      "---",
      "",
      "# 离线渲染任务",
      "",
      "> 计划位置：待排期",
      "> 用户原话：执行",
      "> 意图判定：执行",
      "",
      "## 背景",
      "",
      "离线渲染测试正文。",
    ].join("\n")
    const file = join(dir, "active", "202611", `${KEY}.md`)
    writeFileSync(file, content, "utf8")
    return file
  }

  it("离线渲染与正常归档块一致，且不依赖验收戳", () => {
    const dir = tempDir("fxts-tk-archive-render-")
    tempDirs.push(dir)
    const file = writeTask(dir)
    const offline = renderArchiveTaskBlock(file, false)
    expect(offline).toContain(`## ${KEY}`)
    expect(offline).toContain("> 计划位置：已归档")
    stampVerified(dir, KEY, [], dir)
    archiveTasks(dir, false, { task: KEY, cwd: dir })
    const archived = readFileSync(join(dir, "archive", "202611", "20261130.md"), "utf8")
    expect(archived).toContain(offline)
  })

  it("离线渲染不落盘，未终结或完成时间非法时报错", () => {
    const dir = tempDir("fxts-tk-archive-render-ro-")
    tempDirs.push(dir)
    const file = writeTask(dir)
    const before = readFileSync(file, "utf8")
    renderArchiveTaskBlock(file, false)
    expect(readFileSync(file, "utf8")).toBe(before)
    expect(existsSync(join(dir, "archive"))).toBe(false)
    const pending = writeTask(dir, "待办")
    expect(() => renderArchiveTaskBlock(pending, false)).toThrow("未处于已完成")
    const noSeconds = writeTask(dir, "已完成", "2026-11-30 12:00")
    expect(() => renderArchiveTaskBlock(noSeconds, false)).toThrow("缺少秒")
  })
})

describe("归档合并记录", () => {
  it("首次合并渲染小节并写明次数与完整标题", () => {
    const result = appendMergeSummary("正文", { target: NEW, absorbed: [OLD], conclusions: ["并入终态"] })
    expect(result.added).toEqual([`并入终态：${OLD} → ${NEW}`])
    expect(result.body).toContain("## 过程摘要\n\n本记录由 1 次相邻整合累积而成：")
    expect(result.body).toContain(`1. 并入终态：${OLD} → ${NEW}`)
  })

  it("重复执行幂等，追加时重排编号与次数", () => {
    const first = appendMergeSummary("正文", { target: NEW, absorbed: [OLD], conclusions: ["并入终态"] })
    const again = appendMergeSummary(first.body, { target: NEW, absorbed: [OLD], conclusions: ["并入终态"] })
    expect(again.added).toEqual([])
    expect(again.body).toBe(first.body)

    const second = appendMergeSummary(first.body, {
      target: NEW,
      absorbed: ["20261130-甲-更旧任务"],
      conclusions: ["再并入"],
    })
    expect(second.body).toContain("本记录由 2 次相邻整合累积而成：")
    expect(second.body).toContain(`2. 再并入：20261130-甲-更旧任务 → ${NEW}`)
    expect(summaryEntries(second.body)).toHaveLength(2)
  })

  it("被吸收与结论数量不一致时报错", () => {
    expect(() => appendMergeSummary("正文", { target: "甲", absorbed: ["乙", "丙"], conclusions: ["一"] })).toThrow("一一对应")
  })

  it("--drop-absorbed 删块，且被吸收块已删除后再次合并不报错", () => {
    const content = archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")])
    const merged = mergeArchiveContent(content, { target: NEW, absorbed: [OLD], conclusions: ["并入终态"] }, true)
    expect(merged.dropped).toEqual([OLD])
    expect(merged.text).not.toContain(`## ${OLD}`)
    const again = mergeArchiveContent(merged.text, { target: NEW, absorbed: [OLD], conclusions: ["并入终态"] })
    expect(again.added).toEqual([])
  })

  it("终态任务不存在时报错", () => {
    expect(() => mergeArchiveContent(archive([block(OLD, "2026-11-30 11:00")]), { target: "不存在", absorbed: [], conclusions: [] })).toThrow(
      "找不到终态任务",
    )
  })
})

describe("按块物化", () => {
  it("按标题点名时只保留指定块并保留文件前言", () => {
    const content = archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")])
    const result = materializeArchiveContent(content, { include: [OLD] })
    expect(result.missing).toEqual([])
    expect(result.text).toContain(`## ${OLD}`)
    expect(result.text).not.toContain(`## ${NEW}`)
    expect(result.text.startsWith("# 20261130 归档")).toBe(true)
  })

  it("点名不存在时报出缺失标题", () => {
    expect(materializeArchiveContent(archive([block(OLD, "2026-11-30 11:00")]), { include: ["不存在"] }).missing).toEqual([
      "不存在",
    ])
  })

  it("按截止时间物化只保留不晚于该时刻的块", () => {
    const content = archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")])
    const result = materializeArchiveContent(content, { until: "2026-11-30 11:30" })
    expect(result.text).toContain(`## ${OLD}`)
    expect(result.text).not.toContain(`## ${NEW}`)
  })
})

describe("历史落位校验", () => {
  const REL = ".toolkit/task/archive/202611/20261130.md"

  // 建临时仓库：首次提交写入给定块，第二次提交写入第二个版本；默认不同步工作区，纯历史校验无需索引
  function repoWith(before: string, after: string, commitTime: string, sync = false): string {
    return repoFromCommits(
      [
        { files: { [REL]: before }, message: "初始" },
        { files: { [REL]: after }, message: "追加", date: commitTime },
      ],
      { sync },
    )
  }

  it("新增块连续置顶且时间不晚于提交时间时不报问题", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 11:00")]),
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "2026-11-30T12:30:00+08:00",
    )
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  // 带计划标识的归档块：同名不同计划属不同任务
  function planBlock(title: string, time: string, plan: string, body = "正文"): string {
    return [`## ${title}`, "", `> 负责人：甲　状态：已完成　范围：docs　完成时间：${time}`, "", `> 计划：${plan}`, "", body].join("\n")
  }

  it("同名不同计划的块按身份键配对：新增不算改写，旧块被改仍报错", () => {
    const before = archive([planBlock(OLD, "2026-11-30 11:00:00", "20261130-aaaa11111111", "旧正文")])
    const added = archive([
      planBlock(OLD, "2026-11-30 12:00:00", "20261130-bbbb22222222", "新一轮正文"),
      planBlock(OLD, "2026-11-30 11:00:00", "20261130-aaaa11111111", "旧正文"),
    ])
    const appended = repoWith(before, added, "2026-11-30T12:30:00+08:00")
    expect(checkArchiveHistory(appended, "HEAD~1..HEAD")).toEqual([])
    const rewritten = archive([
      planBlock(OLD, "2026-11-30 12:00:00", "20261130-bbbb22222222", "新一轮正文"),
      planBlock(OLD, "2026-11-30 11:00:00", "20261130-aaaa11111111", "被改写的旧正文"),
    ])
    const touched = repoWith(before, rewritten, "2026-11-30T12:30:00+08:00")
    const issues = checkArchiveHistory(touched, "HEAD~1..HEAD")
    expect(issues.some((issue) => issue.message.includes("正文被改写"))).toBe(true)
  })

  it("新增块被插到旧块之后时报错", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 11:00")]),
      archive([block(OLD, "2026-11-30 11:00"), block(NEW, "2026-11-30 12:00")]),
      "2026-11-30T12:30:00+08:00",
    )
    const issues = checkArchiveHistory(dir, "HEAD~1..HEAD")
    expect(issues.some((i) => i.message.includes("未连续置顶"))).toBe(true)
  })

  it("完成时间晚于提交时间时报错", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 11:00")]),
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "2026-11-30T11:30:00+08:00",
    )
    const issues = checkArchiveHistory(dir, "HEAD~1..HEAD")
    expect(issues.some((i) => i.message.includes("晚于提交时间"))).toBe(true)
  })

  it("同一分钟完成的新块排在既有块之后不算未置顶", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 12:00")]),
      archive([block(OLD, "2026-11-30 12:00"), block(NEW, "2026-11-30 12:00")]),
      "2026-11-30T12:30:00+08:00",
    )
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  it("完成时间在时钟漂移容差内时不报错", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 11:00")]),
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "2026-11-30T12:05:00+08:00",
    )
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  it("追加修订记录视为事实更正，不判为正文改写", () => {
    const before = archive([block(OLD, "2026-11-30 11:00")])
    const revised = `${block(OLD, "2026-11-30 11:00")}\n- 修订记录：2026-11-30 12:10 补记——口径修正`
    const issues = checkArchiveHistory(repoWith(before, archive([revised]), "2026-11-30T12:30:00+08:00"), "HEAD~1..HEAD")
    expect(issues).toEqual([])
  })

  // 终态块带过程摘要：正文按最终产物重写，被吸收块在摘要里留名
  function mergedBlock(): string {
    return [
      block(NEW, "2026-11-30 12:00"),
      "",
      "## 过程摘要",
      "",
      "本记录由 1 次相邻整合累积而成：",
      `1. 并入旧任务：${OLD} → ${NEW}`,
    ].join("\n")
  }

  it("被删块在终态块过程摘要里留名时，删除与正文重写都放行", () => {
    const dir = repoWith(
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      archive([mergedBlock()]),
      "2026-11-30T12:30:00+08:00",
    )
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  it("被删块没有合并记录时仍报丢档", () => {
    const dir = repoWith(
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      archive([block(NEW, "2026-11-30 12:00")]),
      "2026-11-30T12:30:00+08:00",
    )
    const issues = checkArchiveHistory(dir, "HEAD~1..HEAD")
    expect(issues.some((i) => i.message.includes("被删除"))).toBe(true)
  })

  it("字段与秒位迁移不算既有块正文改写", () => {
    const old = block(OLD, "2026-11-30 11:00").replace(
      "> 负责人：甲　状态：已完成　范围：docs　完成时间：2026-11-30 11:00",
      "> 负责人：甲　状态：已完成　范围：docs　开工凭据：用户原话「原需求」，意图判定「执行」　完成时间：2026-11-30 11:00",
    )
    const migrated = block(OLD, "2026-11-30 11:00").replace(
      "> 负责人：甲　状态：已完成　范围：docs　完成时间：2026-11-30 11:00",
      "> 负责人：甲　状态：已完成　范围：docs　完成时间：2026-11-30 11:00:00\n>\n> 用户原话：原需求\n> 意图判定：执行",
    )
    const dir = repoWith(archive([old]), archive([migrated]), "2026-11-30T12:30:00+08:00")
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  it("旧字段分行的迁移也不算出正文改写", () => {
    const base = "> 负责人：甲　状态：已完成　范围：docs　完成时间：2026-11-30 11:00"
    const old = block(OLD, "2026-11-30 11:00").replace(base, `${base}\n> 开工凭据：用户原句「原需求」\n> 执行意图：执行`)
    const migrated = block(OLD, "2026-11-30 11:00").replace(
      base,
      "> 负责人：甲　状态：已完成　范围：docs　完成时间：2026-11-30 11:00:00\n>\n> 用户原话：原需求\n> 意图判定：执行",
    )
    const dir = repoWith(archive([old]), archive([migrated]), "2026-11-30T12:30:00+08:00")
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  it("本机绝对路径归一不算正文改写", () => {
    const oldPath = "D:\\Work\\Dev-Space\\fxri\\0001.base\\toolkit\\dist\\cli.js"
    const old = block(OLD, "2026-11-30 11:00").replace(
      "## 背景",
      `## 验证方式\n\n\`node ${oldPath}\`\n\n## 背景`,
    )
    const migrated = old.split(oldPath).join("<本机>/…/toolkit/dist/cli.js")
    const dir = repoWith(archive([old]), archive([migrated]), "2026-11-30T12:30:00+08:00")
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  it("仅更正文件与文档触达登记行不算既有块正文改写", () => {
    const withRegistration = (files: string[], docs: string[]): string =>
      block(OLD, "2026-11-30 11:00").replace(
        "## 背景",
        `## 影响范围\n\n- 文件：${files.join("、")}\n- 文档触达：${docs.join("、")}\n\n## 背景`,
      )
    const old = withRegistration(["src/a.ts", "src/b.ts"], ["docs/a.md", "docs/b.md"])
    const corrected = withRegistration(["src/a.ts"], ["docs/a.md"])
    const dir = repoWith(archive([old]), archive([corrected]), "2026-11-30T12:30:00+08:00")
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  it("登记行以外的正文同时被改写仍报", () => {
    const withRegistration = (files: string[]): string =>
      block(OLD, "2026-11-30 11:00").replace(
        "## 背景",
        `## 影响范围\n\n- 文件：${files.join("、")}\n\n## 背景`,
      )
    const old = withRegistration(["src/a.ts", "src/b.ts"])
    const rewritten = withRegistration(["src/a.ts"]).replace("的背景。", "的背景（已改写）。")
    const dir = repoWith(archive([old]), archive([rewritten]), "2026-11-30T12:30:00+08:00")
    const issues = checkArchiveHistory(dir, "HEAD~1..HEAD")
    expect(issues.some((i) => i.message.includes("正文被改写"))).toBe(true)
  })

  it("不带过程摘要的既有块改写正文仍报", () => {
    const rewritten = block(OLD, "2026-11-30 11:00").replace("的背景。", "的背景（已改写）。")
    const dir = repoWith(archive([block(OLD, "2026-11-30 11:00")]), archive([rewritten]), "2026-11-30T12:30:00+08:00")
    const issues = checkArchiveHistory(dir, "HEAD~1..HEAD")
    expect(issues.some((i) => i.message.includes("正文被改写"))).toBe(true)
  })

  it("工作区口径同样认过程摘要作为删除与重写凭据", () => {
    const dir = repoWith(
      archive([block(NEW, "2026-11-30 12:00")]),
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "2026-11-30T12:30:00+08:00",
      true,
    )
    writeFileSync(join(dir, REL), archive([mergedBlock()]), "utf8")
    expect(checkWorkingTreeArchive(dir)).toEqual([])
  })

  it("单提交新增多个块时进入整理候选，但不判为落位问题", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 11:00")]),
      archive([block(NEWER, "2026-11-30 13:00"), block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "2026-11-30T13:30:00+08:00",
    )
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
    const candidates = checkArchiveCandidates(dir, "HEAD~1..HEAD")
    expect(candidates).toHaveLength(1)
    expect(candidates[0]).toMatchObject({ kind: "multi-block", blocks: [NEWER, NEW] })
  })

  it("候选处置选项默认推荐合并，暂不处理随后", () => {
    const options = archiveCandidateOptions({ commit: null, file: REL, kind: "pending", blocks: [NEW, OLD] })
    expect(options.map((item) => item.id)).toEqual(["merge", "skip"])
    expect(options[0]?.recommended).toBe(true)
    expect(options[0]?.command).toContain("task archive merge")
    expect(options.slice(1).every((item) => !item.recommended)).toBe(true)
  })

  it("暂存区单提交新增多个块时进入整理候选", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 11:00")]),
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "2026-11-30T12:30:00+08:00",
      true,
    )
    writeFileSync(
      join(dir, REL),
      archive([block(NEWEST, "2026-11-30 14:00"), block(NEWER, "2026-11-30 13:00"), block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "utf8",
    )
    execFileSync("git", ["add", REL], { cwd: dir })
    const candidates = checkStagedArchiveCandidates(dir)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]).toMatchObject({ kind: "multi-block", commit: "staged", blocks: [NEWEST, NEWER] })
  })

  it("非 git 目录没有未提交概念：返回空候选且不抛", () => {
    const dir = tempDir()
    mkdirSync(join(dir, ".toolkit/task", "archive", "202612"), { recursive: true })
    writeFileSync(join(dir, ".toolkit/task", "archive", "202612", "20261215.md"), archive([block(OLD, "2026-12-15 10:00")]), "utf8")
    expect(checkPendingArchiveCandidates(dir)).toEqual([])
  })

  it("工作区未提交的新块进入整理候选", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 11:00")]),
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "2026-11-30T12:30:00+08:00",
      true,
    )
    writeFileSync(join(dir, REL), archive([block(NEWER, "2026-11-30 13:00"), block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]), "utf8")
    const candidates = checkPendingArchiveCandidates(dir)
    expect(candidates).toHaveLength(1)
    expect(candidates[0]).toMatchObject({ kind: "pending", commit: null, blocks: [NEWER] })
  })

  it("首个提交新建归档文件时按空基线处理，不报错", () => {
    const dir = repoFromCommits(
      [
        { files: { "README.md": "初始\n" }, message: "初始" },
        { files: { [REL]: archive([block(NEW, "2026-11-30 12:00")]) }, message: "新增归档", date: "2026-11-30T12:30:00+08:00" },
      ],
      { sync: false },
    )
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
  })

  it("既有块正文被改写时报错，追加合并记录则放行", () => {
    const before = archive([block(OLD, "2026-11-30 11:00")])
    const rewritten = archive([block(OLD, "2026-11-30 11:00").replace("的背景。", "被改写的背景。")])
    const rewrittenIssues = checkArchiveHistory(
      repoWith(before, rewritten, "2026-11-30T12:30:00+08:00"),
      "HEAD~1..HEAD",
    )
    expect(rewrittenIssues.some((i) => i.message.includes("正文被改写"))).toBe(true)

    const merged = appendMergeSummary(block(OLD, "2026-11-30 11:00"), {
      target: OLD,
      absorbed: ["20261130-甲-更旧任务"],
      conclusions: ["并入终态"],
    })
    const mergedIssues = checkArchiveHistory(
      repoWith(before, archive([merged.body]), "2026-11-30T12:30:00+08:00"),
      "HEAD~1..HEAD",
    )
    expect(mergedIssues).toEqual([])
  })

  it("既有块只补标题后空行时放行，纯格式归不算正文改写", () => {
    const compact = block(OLD, "2026-11-30 11:00").replace("## 背景\n\n", "## 背景\n")
    const formatted = block(OLD, "2026-11-30 11:00")
    const issues = checkArchiveHistory(
      repoWith(archive([compact]), archive([formatted]), "2026-11-30T12:30:00+08:00"),
      "HEAD~1..HEAD",
    )
    expect(issues).toEqual([])
  })

  it("裸计划标识按块标题日期补全时放行，不算正文改写", () => {
    const meta = "完成时间：2026-11-30 11:00"
    const bare = block(OLD, "2026-11-30 11:00").replace(meta, `${meta}\n> 计划：abcdef123456`)
    const dated = block(OLD, "2026-11-30 11:00").replace(meta, `${meta}\n> 计划：20261130-abcdef123456`)
    const issues = checkArchiveHistory(
      repoWith(archive([bare]), archive([dated]), "2026-11-30T12:30:00+08:00"),
      "HEAD~1..HEAD",
    )
    expect(issues).toEqual([])
  })
})

describe("归档只追加", () => {
  // 新建块的元数据行
  function newBlock(title: string, time: string) {
    return { title, metaLine: `> 负责人：甲　状态：已完成　范围：docs　完成时间：${time}`, completed: time, body: `${title} 的正文。` }
  }

  it("新块按完成时间插入，既有块原文不被改写", () => {
    // 紧凑排版：按 renderBlock 重渲染会补空行，只追加实现应原样保留
    const compact = block(OLD, "2026-11-30 11:00").replace("## 背景\n\n", "## 背景\n")
    const content = archive([block(NEWER, "2026-11-30 13:00"), compact])
    const result = insertArchiveBlocks(content, [newBlock(NEW, "2026-11-30 12:00")])
    expect(result.replaced).toEqual([])
    expect(result.text).toContain(compact)
    const positions = [NEWER, NEW, OLD].map((title) => result.text.indexOf(`## ${title}`))
    expect(positions[0]).toBeLessThan(positions[1] ?? 0)
    expect(positions[1]).toBeLessThan(positions[2] ?? 0)
  })

  it("同名块以新内容替换且不产生重复块", () => {
    const content = archive([block(OLD, "2026-11-30 11:00")])
    const result = insertArchiveBlocks(content, [newBlock(OLD, "2026-11-30 11:00")])
    expect(result.replaced).toEqual([OLD])
    expect(result.text.split(`## ${OLD}`).length - 1).toBe(1)
    expect(result.text).toContain(`${OLD} 的正文。`)
  })
})

describe("本地工作区落位校验", () => {
  const REL = ".toolkit/task/archive/202611/20261130.md"

  // 建临时仓库并把归档文件提交到 HEAD，使后续改动成为「未提交」
  function repoWithCommitted(content: string): string {
    return repoFromCommits([{ files: { [REL]: content }, message: "初始" }])
  }

  // 2026-11-30 12:30 的本地秒数，供「不得晚于当前时间」判定；与实现同用本地口径
  const NOW = new Date(2026, 10, 30, 12, 30, 0).getTime() / 1000

  it("未提交新块插在旧块之后时报未置顶，--fix 重排后通过", () => {
    const dir = repoWithCommitted(archive([block(OLD, "2026-11-30 11:00")]))
    writeFileSync(join(dir, REL), archive([block(OLD, "2026-11-30 11:00"), block(NEW, "2026-11-30 12:00")]), "utf8")
    expect(checkWorkingTreeArchive(dir, ".toolkit/task/archive", NOW).some((i) => i.message.includes("未连续置顶"))).toBe(true)
    expect(fixWorkingTreeArchiveOrder(dir, ".toolkit/task/archive")).toEqual([REL])
    expect(checkWorkingTreeArchive(dir, ".toolkit/task/archive", NOW)).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  })

  it("近期完成的块按本地口径比较，不误报未来", () => {
    const dir = repoWithCommitted(archive([block(OLD, "2026-11-30 11:00")]))
    writeFileSync(join(dir, REL), archive([block(NEW, "2026-11-30 12:29"), block(OLD, "2026-11-30 11:00")]), "utf8")
    expect(checkWorkingTreeArchive(dir, ".toolkit/task/archive", NOW).some((i) => i.message.includes("晚于当前时间"))).toBe(false)
    rmSync(dir, { recursive: true, force: true })
  })

  it("未提交新块完成时间晚于当前时间时报错", () => {
    const dir = repoWithCommitted(archive([block(OLD, "2026-11-30 11:00")]))
    writeFileSync(join(dir, REL), archive([block(NEW, "2026-11-30 14:00"), block(OLD, "2026-11-30 11:00")]), "utf8")
    expect(checkWorkingTreeArchive(dir, ".toolkit/task/archive", NOW).some((i) => i.message.includes("晚于当前时间"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("既有块正文被改写时报错", () => {
    const dir = repoWithCommitted(archive([block(OLD, "2026-11-30 11:00")]))
    writeFileSync(join(dir, REL), archive([block(OLD, "2026-11-30 11:00").replace("的背景。", "被改写的背景。")]), "utf8")
    expect(checkWorkingTreeArchive(dir, ".toolkit/task/archive", NOW).some((i) => i.message.includes("正文被改写"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})
