// 任务级提交隔离：提交校验、归档同交、待交付与并发边界
import { describe, expect, it, vi } from "vitest"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { assertNoPendingReports, commitTask, joinMessages, readPendingReports, writePendingReport } from "../../task/commit"
import { advanceBase, assertParentUnchanged } from "../../task/commit-guard"
import { markReportShown, presentPendingReport } from "../../task/report"
import { cacheKeyFor } from "../../task/cache-key"
import { readVerifyStamp } from "../../task/verify-stamp"
import { verifyTask } from "../../task/verify-task"
import { tempDir } from "../helpers"
import { archiveTask, makeRepo, stamp, writeTask } from "../support/task-commit-fixtures"

vi.mock("../../prompts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../prompts")>()
  return { ...actual, isInteractive: vi.fn(() => false) }
})
describe("任务级提交隔离：提交与边界", () => {
  it("报告键与计划表同款：日期 + 12 位哈希", () => {    expect(cacheKeyFor("20261201-测试-任务甲")).toMatch(/^20261201-[0-9a-f]{12}$/)
    expect(cacheKeyFor("20261201-测试-任务甲")).toBe(cacheKeyFor("20261201-测试-任务甲"))
    expect(cacheKeyFor("20261201-测试-任务乙")).not.toBe(cacheKeyFor("20261201-测试-任务甲"))
  })

  it("提交不写待交付记录，后续写命令不被阻断", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n> 计划位置：第 1 个（共 1 个）；前置：无；后继：无\n`, "utf8")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(readPendingReports(dir)).toEqual([])
    expect(() => assertNoPendingReports(dir)).not.toThrow()
    expect(presentPendingReport(dir)).toBeNull()
  })

  it("未打印记录禁止确认，打印一次后确认才清除", () => {
    const { dir } = makeRepo()
    // 直接写入一条未打印记录，覆盖旧记录 / 手动恢复路径
    writePendingReport(dir, {
      task: "20261201-测试-任务甲",
      reportText: ["进度：1/1 · 当前：20261201-测试-任务甲（已完成） · 下一步：无"],
      createdAt: new Date().toISOString(),
    })
    expect(() => markReportShown(dir)).toThrow("尚未打印")
    expect(presentPendingReport(dir)?.alreadyPrinted).toBe(false)
    // 重复调用不重复打印，只返回已展示标记
    expect(presentPendingReport(dir)?.alreadyPrinted).toBe(true)
    expect(markReportShown(dir, undefined, "进度：1/1 · 当前：20261201-测试-任务甲（已完成） · 下一步：无")).toEqual(["20261201-测试-任务甲"])
    expect(readPendingReports(dir)).toEqual([])
  })

  it("显式独立任务目录不受仓库根待交付阻断", () => {
    const { dir } = makeRepo()
    const reportDir = join(dir, ".toolkit", "cache", "report")
    mkdirSync(reportDir, { recursive: true })
    writeFileSync(
      join(reportDir, "20261201-abcdef123456.json"),
      JSON.stringify({ schemaVersion: "1.0", task: "仓库根任务", reportText: ["进度：1/1"] }),
      "utf8",
    )
    // 独立任务目录在仓库外：与测试沙箱、跨项目任务库的真实形态一致
    const independent = tempDir("fxts-tk-independent-")
    expect(() => assertNoPendingReports(dir)).toThrow("待交付")
    expect(() => assertNoPendingReports(dir, independent)).not.toThrow()
    rmSync(independent, { recursive: true, force: true })
  })

  it("待交付文件损坏时报错并给恢复路径", () => {
    const { dir } = makeRepo()
    const reportDir = join(dir, ".toolkit", "cache", "report")
    mkdirSync(reportDir, { recursive: true })
    writeFileSync(join(reportDir, "20261201-abcdef123456.json"), "{bad", "utf8")
    expect(() => readPendingReports(dir)).toThrow("待交付汇报文件损坏")
  })

  it("同名不同计划的归档块互不干扰：归档提交只认本次任务块", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    const name = "20261201-测试-任务甲"
    const archiveDir = join(taskDir, "archive", "202612")
    mkdirSync(archiveDir, { recursive: true })
    const archiveFile = join(archiveDir, "20261201.md")
    // 历史里先有一块（计划 a），本轮同名任务计划 b：同名不同计划按身份键共存
    writeFileSync(
      archiveFile,
      `# 20261201 归档\n\n## ${name}\n\n> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 08:00:00\n\n> 计划：20261201-aaaa11111111\n\n# ${name}\n\n- 文件：a.txt\n`,
      "utf8",
    )
    execFileSync("git", ["add", "."], { cwd: dir })
    execFileSync("git", ["commit", "-q", "-m", "修改：初始归档"], { cwd: dir })
    // 本轮交付物改动与归档块同批提交
    writeFileSync(join(dir, "a.txt"), "a2\n")
    writeTask(taskDir, name, ["a.txt"], "进行中", "20261201-bbbb22222222")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    // 本轮块写入工作区（模拟归档后 active 删除、块待提交）
    writeFileSync(
      archiveFile,
      `${readFileSync(archiveFile, "utf8").trimEnd()}\n\n---\n\n## ${name}\n\n> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00\n\n> 计划：20261201-bbbb22222222\n\n# ${name}\n\n- 文件：a.txt\n`,
      "utf8",
    )
    rmSync(join(taskDir, "active", "202612", `${name}.md`))
    commitTask({ taskDir, key: "任务甲", message: "修改：提交同名块任务", cwd: dir })
    const committed = execFileSync("git", ["show", `HEAD:.tasks/archive/202612/20261201.md`], { cwd: dir, encoding: "utf8" })
    expect(committed).toContain("20261201-aaaa11111111")
    expect(committed).toContain("20261201-bbbb22222222")
  })

  it("待办任务已有登记文件改动时拒绝提交并提示转进行中", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "待办")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("--status 进行中")
  })

  it("规范面写载体已同步但未登记载体文件时拒绝提交", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n- 规范面：载体 已同步\n`, "utf8")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("载体已同步")
  })

  it("变更集写在「- 变更集：」但未登记到文件时拒绝提交", () => {
    const { dir, taskDir } = makeRepo()
    mkdirSync(join(dir, ".changeset"), { recursive: true })
    writeFileSync(join(dir, ".changeset", "demo.md"), "---\n\"@fxri/toolkit\": patch\n---\n\n- 优化：示例\n")
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n- 变更集：.changeset/demo.md\n`, "utf8")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("未登记到「- 文件：」")
  })

  it("变更集登记到文件后放行，非路径写法不阻断", () => {
    const { dir, taskDir } = makeRepo()
    mkdirSync(join(dir, ".changeset"), { recursive: true })
    writeFileSync(join(dir, ".changeset", "demo.md"), "---\n\"@fxri/toolkit\": patch\n---\n\n- 优化：示例\n")
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt", ".changeset/demo.md"])
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(
      file,
      `${readFileSync(file, "utf8")}\n- 变更集：\`.changeset/demo.md\`（patch）\n- 变更集：不建（用户不可感知）\n`,
      "utf8",
    )
    stamp(dir, taskDir, "任务甲", ["a.txt", ".changeset/demo.md"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toContain(".changeset/demo.md")
  })

  it("业务面提交缺归档变更时拒绝，含归档后放行", () => {
    const { dir, taskDir } = makeRepo()
    mkdirSync(join(dir, "src"), { recursive: true })
    writeFileSync(join(dir, "src", "a.ts"), "export const a = 1\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["src/a.ts"])
    stamp(dir, taskDir, "任务甲", ["src/a.ts"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("任务尚未归档")

    archiveTask(taskDir, "20261201-测试-任务甲")
    expect(commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir }).paths).toContain(".tasks/archive/202612/20261201.md")
  })

  it("目录白名单外的登记交付物也须归档后提交", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("任务尚未归档")

    archiveTask(taskDir, "20261201-测试-任务甲")
    expect(commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir }).paths).toContain("a.txt")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档先入库后只提交交付物时拒绝", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    commitTask({ taskDir, key: "任务甲", message: "修改：首次提交", cwd: dir })

    writeFileSync(join(dir, "a.txt"), "changed\n")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：仅交付物", cwd: dir })).toThrow("没有归档变更")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档文件只变更其它任务块时不计入本任务归档变更", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
    const archiveFile = join(taskDir, "archive", "202612", "20261201.md")
    const block = (name: string, file: string, extra = "") =>
      [`## ${name}`, "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00", "", `# ${name}`, "", `- 文件：${file}`, extra]
        .filter((line) => line !== "")
        .join("\n")
    writeFileSync(
      archiveFile,
      ["# 20261201 归档", "", block("20261201-测试-任务甲", "a.txt"), "", "---", "", block("20261201-测试-任务乙", "b.txt"), ""].join("\n"),
    )
    execFileSync("git", ["add", ".tasks/archive/202612/20261201.md"], { cwd: dir })
    execFileSync("git", ["commit", "-q", "-m", "初始归档"], { cwd: dir })

    writeFileSync(join(dir, "a.txt"), "a\n")
    writeFileSync(
      archiveFile,
      ["# 20261201 归档", "", block("20261201-测试-任务甲", "a.txt"), "", "---", "", block("20261201-测试-任务乙", "b.txt", "\n- 其它变更"), ""].join("\n"),
    )
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("没有归档变更")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档文件同时新增本任务与其它任务块时只提交本任务块", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
    const archiveFile = join(taskDir, "archive", "202612", "20261201.md")
    const block = (name: string, file: string) =>
      [`## ${name}`, "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00", "", `# ${name}`, "", `- 文件：${file}`].join("\n")
    writeFileSync(
      archiveFile,
      ["# 20261201 归档", "", block("20261201-测试-任务甲", "a.txt"), "", "---", "", block("20261201-测试-任务乙", "b.txt"), ""].join("\n"),
    )
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.warnings.join("\n")).toContain("未纳入其它未提交归档块")
    const committed = execFileSync("git", ["show", "HEAD:.tasks/archive/202612/20261201.md"], { cwd: dir, encoding: "utf8" })
    expect(committed).toContain("20261201-测试-任务甲")
    expect(committed).not.toContain("20261201-测试-任务乙")
    expect(readFileSync(archiveFile, "utf8")).toContain("20261201-测试-任务乙")
    rmSync(dir, { recursive: true, force: true })
  })

  it("同提交向既有其它任务块仅追加修订记录时放行", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
    const archiveFile = join(taskDir, "archive", "202612", "20261201.md")
    const block = (name: string, file: string, extra = "") =>
      [`## ${name}`, "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00", "", `# ${name}`, "", `- 文件：${file}`, extra]
        .filter((line) => line !== "")
        .join("\n")
    const render = (aExtra = "", bExtra = "") =>
      ["# 20261201 归档", "", block("20261201-测试-任务甲", "a.txt", aExtra), "", "---", "", block("20261201-测试-任务乙", "b.txt", bExtra), ""].join("\n")
    writeFileSync(archiveFile, render())
    execFileSync("git", ["add", ".tasks/archive/202612/20261201.md"], { cwd: dir })
    execFileSync("git", ["commit", "-q", "-m", "初始归档"], { cwd: dir })

    writeFileSync(join(dir, "a.txt"), "changed\n")
    writeFileSync(archiveFile, render("\n- 修订记录：2026-12-01 11:00 本任务更正", "\n- 修订记录：2026-12-01 11:00 事实更正"))
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toContain(".tasks/archive/202612/20261201.md")
    const committed = execFileSync("git", ["show", "HEAD:.tasks/archive/202612/20261201.md"], { cwd: dir, encoding: "utf8" })
    expect(committed).toContain("事实更正")
    rmSync(dir, { recursive: true, force: true })
  })

  it("同提交仅更正既有其它任务块的登记行时放行", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
    const archiveFile = join(taskDir, "archive", "202612", "20261201.md")
    const block = (name: string, files: string) =>
      [`## ${name}`, "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00", "", `# ${name}`, "", `- 文件：${files}`].join("\n")
    const render = (aFiles = "a.txt", bFiles = "b.txt") =>
      ["# 20261201 归档", "", block("20261201-测试-任务甲", aFiles), "", "---", "", block("20261201-测试-任务乙", bFiles), ""].join("\n")
    writeFileSync(archiveFile, render())
    execFileSync("git", ["add", ".tasks/archive/202612/20261201.md"], { cwd: dir })
    execFileSync("git", ["commit", "-q", "-m", "初始归档"], { cwd: dir })

    writeFileSync(join(dir, "a.txt"), "changed\n")
    writeFileSync(join(dir, "b.txt"), "b\n")
    writeFileSync(archiveFile, render("a.txt、b.txt", "b.txt、c.txt"))
    stamp(dir, taskDir, "任务甲", ["a.txt", "b.txt"])
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toContain(".tasks/archive/202612/20261201.md")
    const committed = execFileSync("git", ["show", "HEAD:.tasks/archive/202612/20261201.md"], { cwd: dir, encoding: "utf8" })
    expect(committed).toContain("- 文件：a.txt、b.txt")
    expect(committed).toContain("- 文件：b.txt、c.txt")
    rmSync(dir, { recursive: true, force: true })
  })

  it("向其它任务块追加非修订内容或删除其它块仍拒绝提交", () => {
    const setup = () => {
      const { dir, taskDir } = makeRepo()
      writeFileSync(join(dir, "a.txt"), "a\n")
      mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
      const archiveFile = join(taskDir, "archive", "202612", "20261201.md")
      const block = (name: string, file: string, extra = "") =>
        [`## ${name}`, "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00", "", `# ${name}`, "", `- 文件：${file}`, extra]
          .filter((line) => line !== "")
          .join("\n")
      const render = (aExtra = "", bExtra = "") =>
        ["# 20261201 归档", "", block("20261201-测试-任务甲", "a.txt", aExtra), "", "---", "", block("20261201-测试-任务乙", "b.txt", bExtra), ""].join("\n")
      writeFileSync(archiveFile, render())
      execFileSync("git", ["add", ".tasks/archive/202612/20261201.md"], { cwd: dir })
      execFileSync("git", ["commit", "-q", "-m", "初始归档"], { cwd: dir })
      writeFileSync(join(dir, "a.txt"), "changed\n")
      return { dir, taskDir, archiveFile, render }
    }

    const nonRevision = setup()
    writeFileSync(nonRevision.archiveFile, nonRevision.render("\n- 修订记录：2026-12-01 11:00 本任务更正", "\n- 其它变更"))
    stamp(nonRevision.dir, nonRevision.taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir: nonRevision.taskDir, key: "任务甲", message: "修改：提交甲", cwd: nonRevision.dir })).toThrow("其它任务块")
    rmSync(nonRevision.dir, { recursive: true, force: true })

    const removed = setup()
    const ownOnly = ["# 20261201 归档", "", `## 20261201-测试-任务甲`, "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00", "", "# 20261201-测试-任务甲", "", "- 文件：a.txt", "- 修订记录：2026-12-01 11:00 本任务更正", ""].join("\n")
    writeFileSync(removed.archiveFile, ownOnly)
    stamp(removed.dir, removed.taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir: removed.taskDir, key: "任务甲", message: "修改：提交甲", cwd: removed.dir })).toThrow("其它任务块")
    rmSync(removed.dir, { recursive: true, force: true })
  })

  it("只提交登记文件，其余改动留在工作区", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeFileSync(join(dir, "b.txt"), "b\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toEqual(expect.arrayContaining(["a.txt", ".tasks/archive/202612/20261201.md"]))
    expect(result.excluded).toBeGreaterThan(0)
    // 提交成功即删戳
    expect(readVerifyStamp(dir, "任务甲")).toBeNull()
    const tracked = execFileSync("git", ["show", "--name-only", "--format=", "HEAD"], { cwd: dir, encoding: "utf8" })
    expect(tracked).toContain("a.txt")
    expect(tracked).not.toContain("b.txt")
    // 真实索引已刷到新 HEAD：登记文件不残留假删除 / 假修改
    const status = execFileSync("git", ["status", "--porcelain", "--", "a.txt"], { cwd: dir, encoding: "utf8" })
    expect(status.trim()).toBe("")
    rmSync(dir, { recursive: true, force: true })
  })

  it("待办任务登记同一文件不阻断归档任务提交，进行中任务仍中止", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中")
    writeTask(taskDir, "20261201-测试-任务乙", ["a.txt"], "待办")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toContain("a.txt")
    rmSync(dir, { recursive: true, force: true })
  })

  it("同一文件被多个在途任务登记时中止", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    writeTask(taskDir, "20261201-测试-任务乙", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("同时被其它在途任务登记")
    rmSync(dir, { recursive: true, force: true })
  })

  it("缺提交信息或登记为空时报错", () => {
    const { dir, taskDir } = makeRepo()
    writeTask(taskDir, "20261201-测试-任务甲", [])
    expect(() => commitTask({ taskDir, key: "任务甲", message: " ", cwd: dir })).toThrow("缺少提交信息")
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：x", cwd: dir })).toThrow("未登记任何文件路径")
    rmSync(dir, { recursive: true, force: true })
  })

  it("任务区在仓库外时只提交仓库内文件并标记 external", () => {
    const { dir } = makeRepo()
    // 任务区放在仓库外的同级目录：归档不应进入项目仓库
    const extRoot = tempDir("fxts-tk-ext-")
    const taskDir = join(extRoot, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务丁", ["a.txt"])
    stamp(dir, taskDir, "任务丁", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务丁")
    const result = commitTask({ taskDir, key: "任务丁", message: "修改：提交丁", cwd: dir })
    expect(result.external).toBe(true)
    expect(result.paths).toEqual(["a.txt"])
    const tracked = execFileSync("git", ["show", "--name-only", "--format=", "HEAD"], { cwd: dir, encoding: "utf8" })
    expect(tracked).toContain("a.txt")
    rmSync(dir, { recursive: true, force: true })
    rmSync(extRoot, { recursive: true, force: true })
  })

  it("任务区在仓库外时归档块不随提交", () => {
    const { dir } = makeRepo()
    const extRoot = tempDir("fxts-tk-ext-")
    const taskDir = join(extRoot, ".tasks")
    mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeFileSync(
      join(taskDir, "archive", "202612", "20261201.md"),
      ["# 20261201 归档", "", "## 20261201-测试-任务己", "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00", "", "- 文件：a.txt", ""].join("\n"),
    )
    stamp(dir, taskDir, "任务己", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务己", message: "修改：提交己", cwd: dir })
    expect(result.external).toBe(true)
    expect(result.paths).toEqual(["a.txt"])
    const tracked = execFileSync("git", ["show", "--name-only", "--format=", "HEAD"], { cwd: dir, encoding: "utf8" })
    expect(tracked).not.toContain(".tasks/archive")
    rmSync(dir, { recursive: true, force: true })
    rmSync(extRoot, { recursive: true, force: true })
  })

  it("未验收或验收后改动文件时拒绝提交", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("尚未验收")

    stamp(dir, taskDir, "任务甲", ["a.txt"])
    writeFileSync(join(dir, "a.txt"), "changed\n")
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("验收后登记文件有改动")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档块登记路径修正后可重跑验收并提交", async () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
    const archiveFile = join(taskDir, "archive", "202612", "20261201.md")
    const block = (files: string[]) =>
      ["# 20261201 归档", "", "## 20261201-测试-任务丁", "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00", "", "## 影响范围", "", `- 文件：${files.join("、")}`, ""].join("\n")

    writeFileSync(archiveFile, block(["a.txt", "b.txt"]))
    stamp(dir, taskDir, "任务丁", ["a.txt", "b.txt"])
    // 修正归档块：删掉误登记的 b.txt，验收戳随即失效
    writeFileSync(archiveFile, block(["a.txt"]))
    expect(() => commitTask({ taskDir, key: "任务丁", message: "修改：提交丁", cwd: dir })).toThrow("验收后登记文件有改动")

    // 归档任务可重新验收并按当前登记刷新戳，随后放行提交
    expect((await verifyTask({ taskDir, key: "任务丁", cwd: dir })).ok).toBe(true)
    const result = commitTask({ taskDir, key: "任务丁", message: "修改：提交丁", cwd: dir })
    expect(result.task).toBe("20261201-测试-任务丁")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档后交付文件内容变化时拒绝免检刷新验收戳", async () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务丁", ["a.txt"], "进行中")
    stamp(dir, taskDir, "任务丁", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务丁")
    writeFileSync(join(dir, "a.txt"), "changed\n")
    await expect(verifyTask({ taskDir, key: "任务丁", cwd: dir })).rejects.toThrow("归档后交付文件已变化")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档后新增未验收登记文件时拒绝刷新验收戳", async () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务丁", ["a.txt"], "进行中")
    stamp(dir, taskDir, "任务丁", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务丁")
    const archiveFile = join(taskDir, "archive", "202612", "20261201.md")
    writeFileSync(archiveFile, readFileSync(archiveFile, "utf8").replace("- 文件：a.txt", "- 文件：a.txt、b.txt"))
    writeFileSync(join(dir, "b.txt"), "b\n")
    await expect(verifyTask({ taskDir, key: "任务丁", cwd: dir })).rejects.toThrow("未验收文件")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档后仅元数据变化时可续用验收戳", async () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务丁", ["a.txt"], "进行中")
    stamp(dir, taskDir, "任务丁", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务丁")
    const archiveFile = join(taskDir, "archive", "202612", "20261201.md")
    writeFileSync(archiveFile, `${readFileSync(archiveFile, "utf8")}\n- 元数据修正\n`)
    const result = await verifyTask({ taskDir, key: "任务丁", cwd: dir })
    expect(result.ok).toBe(true)
    expect(result.steps[0]?.detail).toContain("续用验收戳")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档提交仍校验计划表一致性", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    const plan = "20261201-abcdef123456"
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", plan)
    const planDir = join(dir, ".toolkit", "cache", "plan")
    mkdirSync(planDir, { recursive: true })
    writeFileSync(
      join(planDir, `${plan}.md`),
      [
        "| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        "| 1 | R1 | 20261201-测试-任务甲 | 原句 | 任务 | 待授权 | 进行中 |",
      ].join("\n") + "\n",
    )
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("计划表与任务档不一致")
    rmSync(dir, { recursive: true, force: true })
  })

  it("多条提交信息按顺序拼成标题与正文", () => {
    expect(joinMessages(["修改：调整流程", "- 第一步", "- 第二步"])).toBe("修改：调整流程\n\n- 第一步\n\n- 第二步")
    expect(joinMessages(["修改：单条"])).toBe("修改：单条")
    expect(joinMessages(["修改：含空串", " ", ""])).toBe("修改：含空串")
  })

  it("并发推进时首次切基线、二次明确报错", () => {
    expect(advanceBase("aaaa1111", "bbbb2222", 0)).toBe("bbbb2222")
    expect(advanceBase("aaaa1111", "", 0)).toBeNull()
    expect(() => advanceBase("aaaa1111", "bbbb2222", 1)).toThrow("被其他会话推进")
    expect(() => assertParentUnchanged("aaaa1111", "bbbb2222")).toThrow("提交基线已变化")
    expect(() => assertParentUnchanged("aaaa1111", "aaaa1111")).not.toThrow()
  })

  it("空仓库首次提交以空树为基线完成", () => {
    const dir = tempDir("fxts-tk-commit-empty-")
    const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
    git(["init", "-q"])
    git(["config", "user.name", "测试"])
    git(["config", "user.email", "test@example.com"])
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务己", ["a.txt"])
    stamp(dir, taskDir, "任务己", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务己")
    const result = commitTask({ taskDir, key: "任务己", message: "新增：首次提交", cwd: dir })
    expect(result.commit).toBeTruthy()
    expect(git(["log", "--oneline"]).trim().split("\n")).toHaveLength(1)
    rmSync(dir, { recursive: true, force: true })
  })

  it("非 git 项目给出明确的不支持提示", () => {
    const dir = tempDir("fxts-tk-commit-nogit-")
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务庚", ["a.txt"])
    stamp(dir, taskDir, "任务庚", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务庚", message: "新增：非 git", cwd: dir })).toThrow("不是 git 仓库")
    rmSync(dir, { recursive: true, force: true })
  })

  it("归档后的任务可从归档块读取登记并提交", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
    writeFileSync(
      join(taskDir, "archive", "202612", "20261201.md"),
      ["# 20261201 归档", "", "## 20261201-测试-任务丙", "", "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00", "", "## 影响范围", "", "- 文件：a.txt", ""].join("\n"),
    )
    stamp(dir, taskDir, "任务丙", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务丙", message: "修改：提交丙", cwd: dir })
    expect(result.task).toBe("20261201-测试-任务丙")
    expect(result.paths).toContain("a.txt")
    // 归档文件未在影响范围登记时自动补入，归档与代码同提交
    expect(result.paths).toContain(".tasks/archive/202612/20261201.md")
    const tracked = execFileSync("git", ["show", "--name-only", "--format=", "HEAD"], { cwd: dir, encoding: "utf8" })
    expect(tracked).toContain(".tasks/archive/202612/20261201.md")
    rmSync(dir, { recursive: true, force: true })
  })

  it("多项预检问题一次收集后同时抛出", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    mkdirSync(join(dir, "src"), { recursive: true })
    writeFileSync(join(dir, "src", "unregistered.ts"), "\n")
    writeTask(taskDir, "20261201-测试-任务戊", ["a.txt", "missing.txt"])
    let message = ""
    try {
      commitTask({ taskDir, key: "任务戊", message: "修改：提交戊", cwd: dir })
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain("登记路径不存在")
    expect(message).toContain("尚未验收")
    expect(message).toContain("存在未登记的业务改动")
    rmSync(dir, { recursive: true, force: true })
  })
})
