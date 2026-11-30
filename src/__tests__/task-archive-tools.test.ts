// 归档整理能力：合并记录渲染、按块物化与历史落位校验
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tempDir } from "./helpers"
import {
  appendMergeSummary,
  checkArchiveHistory,
  materializeArchiveContent,
  mergeArchiveContent,
  summaryEntries,
} from "../tasks/archive-maintain"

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
  return `# 20261130 归档\n\n> 本文件由 \`toolkit task archive\` 自动生成。\n\n${blocks.join("\n\n---\n\n")}\n`
}

const OLD = "20261130-甲-旧任务"
const NEW = "20261130-甲-新任务"

describe("归档合并记录", () => {
  it("首次合并渲染小节并写明次数与完整标题", () => {
    const result = appendMergeSummary("正文", { target: NEW, absorbed: [OLD], conclusions: ["并入终态"] })
    expect(result.added).toEqual([`并入终态：${OLD} → ${NEW}`])
    expect(result.body).toContain("## 过程摘要")
    expect(result.body).toContain("本记录由 1 次相邻整合累积而成：")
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
  const REL = ".tasks/archive/202611/20261130.md"

  // 建临时仓库：首次提交写入给定块，第二次提交写入第二个版本
  function repoWith(before: string, after: string, commitTime: string): string {
    const dir = tempDir()
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    }
    const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env })
    mkdirSync(join(dir, ".tasks/archive/202611"), { recursive: true })
    git("init", "-q")
    writeFileSync(join(dir, REL), before, "utf8")
    git("add", "-A")
    git("commit", "-q", "-m", "初始")
    writeFileSync(join(dir, REL), after, "utf8")
    git("add", "-A")
    execFileSync("git", ["commit", "-q", "-m", "追加"], {
      cwd: dir,
      env: { ...env, GIT_AUTHOR_DATE: commitTime, GIT_COMMITTER_DATE: commitTime },
    })
    return dir
  }

  it("新增块连续置顶且时间不晚于提交时间时不报问题", () => {
    const dir = repoWith(
      archive([block(OLD, "2026-11-30 11:00")]),
      archive([block(NEW, "2026-11-30 12:00"), block(OLD, "2026-11-30 11:00")]),
      "2026-11-30T12:30:00+08:00",
    )
    expect(checkArchiveHistory(dir, "HEAD~1..HEAD")).toEqual([])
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
})
