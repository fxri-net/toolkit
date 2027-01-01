// 归档完成时间秒位：真实秒恢复、补 :00 兜底、按秒重排
import { describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tempDir } from "../helpers"
import { collectBlockIntroducedAt, fixArchiveCompletedPrecision, resolveCompletedSeconds, scanArchivePrecision } from "../../task/archive-seconds"
import { blockIdentity } from "../../task/archive-block"

const block = (title: string, time: string) =>
  `## ${title}\n\n> 负责人：测试　状态：已完成　范围：cli　完成时间：${time}\n\n正文`

describe("归档完成时间秒位", () => {
  it("同分钟可查真实秒，不同分钟与取不到时补 :00", () => {
    expect(resolveCompletedSeconds("2026-12-01 10:00", "2026-12-01 10:00:37")).toBe("2026-12-01 10:00:37")
    expect(resolveCompletedSeconds("2026-12-01 10:00", "2026-12-01 10:03:37")).toBe("2026-12-01 10:00:00")
    expect(resolveCompletedSeconds("2026-12-01 10:00")).toBe("2026-12-01 10:00:00")
  })

  it("迁移按引入提交恢复真实秒，后提交的块排到最前", () => {
    const dir = tempDir("fxts-tk-sec-")
    const git = (args: string[], env: NodeJS.ProcessEnv = {}) =>
      execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } })
    git(["init", "-q"])
    git(["config", "user.name", "t"])
    git(["config", "user.email", "t@t"])
    mkdirSync(join(dir, ".tasks/archive/202612"), { recursive: true })
    const file = join(dir, ".tasks/archive/202612/20261201.md")
    const header = "# 20261201 归档\n\n> 本文件由 toolkit 生成，勿手改（更新请运行 `toolkit task archive`）。\n\n"
    writeFileSync(file, `${header}${block("20261201-测试-甲", "2026-12-01 10:00")}\n`, "utf8")
    git(["add", "-A"])
    git(["commit", "-q", "-m", "甲"], { GIT_AUTHOR_DATE: "2026-12-01 10:00:41", GIT_COMMITTER_DATE: "2026-12-01 10:00:41" })
    writeFileSync(
      file,
      `${header}${block("20261201-测试-乙", "2026-12-01 10:00")}\n\n---\n\n${block("20261201-测试-甲", "2026-12-01 10:00")}\n`,
      "utf8",
    )
    git(["add", "-A"])
    git(["commit", "-q", "-m", "乙"], { GIT_AUTHOR_DATE: "2026-12-01 10:00:53", GIT_COMMITTER_DATE: "2026-12-01 10:00:53" })

    expect(scanArchivePrecision(join(dir, ".tasks")).blocks).toBe(2)
    // 引入时间按身份键（标题 + 计划标识）记录，无计划标识时退化为标题
    expect(collectBlockIntroducedAt(join(dir, ".tasks"), dir).get(blockIdentity({ title: "20261201-测试-甲", body: "" }))).toBe(
      "2026-12-01 10:00:41",
    )

    fixArchiveCompletedPrecision(join(dir, ".tasks"), dir)
    const text = readFileSync(file, "utf8")
    expect(text).toContain("完成时间：2026-12-01 10:00:53")
    expect(text).toContain("完成时间：2026-12-01 10:00:41")
    const titles = text
      .split("\n")
      .filter((line) => line.startsWith("## "))
      .map((line) => line.trim())
    expect(titles[0]).toBe("## 20261201-测试-乙")
    rmSync(dir, { recursive: true, force: true })
  })
})
