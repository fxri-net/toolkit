// 任务级提交隔离：登记路径解析、临时索引只提交登记文件、同文件冲突中止
import { describe, expect, it, vi } from "vitest"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { assertNoPendingReports, commitTask, joinMessages, parseRegisteredPaths, readPendingReports, writePendingReport } from "../task/commit"
import { advanceBase, assertParentUnchanged } from "../task/commit-guard"
import { markReportShown, presentPendingReport } from "../task/report"
import { markPlanShown } from "../task/plan"
import { cacheKeyFor } from "../task/cache-key"
import { readVerifyStamp, stampVerified } from "../task/verify-stamp"
import { verifyTask } from "../task/verify-task"
import { isInteractive } from "../prompts"
import { tempDir } from "./helpers"

// 交互态注入：默认非交互，个别用例切到交互以验证保留用户 GPG 签名配置
vi.mock("../prompts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../prompts")>()
  return { ...actual, isInteractive: vi.fn(() => false) }
})

function makeRepo(): { dir: string; taskDir: string } {
  const dir = tempDir("fxts-tk-commit-")
  const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
  git(["init", "-q"])
  git(["config", "user.name", "测试"])
  git(["config", "user.email", "test@example.com"])
  writeFileSync(join(dir, "README.md"), "base\n")
  git(["add", "."])
  git(["commit", "-q", "-m", "初始"])
  const taskDir = join(dir, ".tasks")
  mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
  return { dir, taskDir }
}

function writeTask(taskDir: string, name: string, files: string[], status = "进行中", plan?: string): void {
  const body = [
    "---",
    "owner: 测试",
    `status: ${status}`,
    "created: 20261201",
    "updated: 20261201",
    "completed: ''",
    "depends_on: []",
    "scope: cli",
    "---",
    "",
    `# ${name}`,
    "",
    ...(plan ? [`> 计划：${plan}`, ""] : []),
    "## 影响范围",
    "",
    `- 文件：${files.join("、")}`,
    "",
  ].join("\n")
  writeFileSync(join(taskDir, "active", "202612", `${name}.md`), body)
}

// 验收戳：以登记文件生成，等价于 task verify 全部通过
function stamp(dir: string, taskDir: string, key: string, files: string[]): void {
  stampVerified(dir, key, files, taskDir)
}

// 完成态归档块：带负责人 / 状态 / 计划位置与计划哈希，供结束汇报扫描
function archiveDone(taskDir: string, name: string, current: number, total: number, plan: string, files: string[]): void {
  const active = join(taskDir, "active", "202612", `${name}.md`)
  rmSync(active)
  mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
  const body = [
    `## ${name}`,
    "",
    "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00:00",
    `> 计划位置：第 ${current} 个（共 ${total} 个）；前置：无；后继：无`,
    `> 计划：${plan}`,
    "",
    `# ${name}`,
    "",
    `- 文件：${files.join("、")}`,
    "",
  ].join("\n")
  const file = join(taskDir, "archive", "202612", "20261201.md")
  const previous = existsSync(file) ? readFileSync(file, "utf8") : ""
  writeFileSync(file, `${previous}\n${body}\n`, "utf8")
}

// 归档：把 active 任务移到 archive 块，模拟真实收尾顺序（归档后提交）
function archiveTask(taskDir: string, name: string): void {
  const active = join(taskDir, "active", "202612", `${name}.md`)
  const content = readFileSync(active, "utf8")
  rmSync(active)
  mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
  writeFileSync(join(taskDir, "archive", "202612", "20261201.md"), `## ${name}\n\n${content}\n`)
}

describe("任务级提交隔离", () => {
  it("解析登记路径时剥离反引号与行尾括注", () => {
    const paths = parseRegisteredPaths("- 文件：`a.ts`、`docs/x.md`（生成）\n- 文档触达：docs/y.md")
    expect(paths).toEqual(["a.ts", "docs/x.md", "docs/y.md"])
  })

  it("行尾中文句读不算路径的一部分", () => {
    const paths = parseRegisteredPaths("- 文件：`a.ts`、`.tasks/archive/202612/20261201.md`。")
    expect(paths).toEqual(["a.ts", ".tasks/archive/202612/20261201.md"])
  })

  it("提交只有归档变更且未登记外部交付物时拒绝", () => {
    const { dir, taskDir } = makeRepo()
    writeTask(taskDir, "20261201-测试-任务甲", ["README.md"], "进行中")
    archiveTask(taskDir, "20261201-测试-任务甲")
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("只有归档变更")
  })

  it("登记外部交付物后放行仅归档提交", () => {
    const { dir, taskDir } = makeRepo()
    writeTask(taskDir, "20261201-测试-任务乙", ["README.md"], "进行中")
    const file = join(taskDir, "active", "202612", "20261201-测试-任务乙.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}- 外部交付物：低代码平台 / 审批流甲 / 回滚到上一版本\n`, "utf8")
    stamp(dir, taskDir, "任务乙", ["README.md"])
    archiveTask(taskDir, "20261201-测试-任务乙")
    expect(() => commitTask({ taskDir, key: "任务乙", message: "修改：提交乙", cwd: dir })).not.toThrow()
  })

  it("有业务面改动时不触发仅归档拦截", () => {
    const { dir, taskDir } = makeRepo()
    writeTask(taskDir, "20261201-测试-任务丙", ["README.md"], "进行中")
    writeFileSync(join(dir, "README.md"), "changed\n")
    stamp(dir, taskDir, "任务丙", ["README.md"])
    archiveTask(taskDir, "20261201-测试-任务丙")
    expect(() => commitTask({ taskDir, key: "任务丙", message: "修改：提交丙", cwd: dir })).not.toThrow()
  })

  it("计划表未确认展示时阻断提交", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261202-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("未确认展示")
  })

  it("计划已展示但租约缺失时只提示，不阻断提交", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261202-abcdef123456")
    markPlanShown(dir, "20261202-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toEqual(["a.txt"])
    expect(result.warnings.join("\n")).toContain("task plan --show")
    // 提交不再产出简报：待交付记录为空
    expect(readPendingReports(dir)).toEqual([])
  })

  it("启用 commit.gpgsign 时仍能提交（禁用 GPG 签名，避免等待口令）", () => {
    const { dir, taskDir } = makeRepo()
    execFileSync("git", ["config", "commit.gpgsign", "true"], { cwd: dir })
    execFileSync("git", ["config", "gpg.program", "definitely-not-a-real-gpg"], { cwd: dir })
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261202-abcdef123456")
    markPlanShown(dir, "20261202-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toEqual(["a.txt"])
  })

  it("交互时保留 commit.gpgsign 配置", () => {
    const { dir, taskDir } = makeRepo()
    execFileSync("git", ["config", "commit.gpgsign", "true"], { cwd: dir })
    execFileSync("git", ["config", "gpg.program", "definitely-not-a-real-gpg"], { cwd: dir })
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261202-abcdef123456")
    markPlanShown(dir, "20261202-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    vi.mocked(isInteractive).mockReturnValueOnce(true)
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow(/gpg|sign|提交失败/i)
  })

  it("计划内最后一个任务提交后清理计划缓存", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261201-abcdef123456")
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n> 计划位置：第 1 个（共 1 个）；前置：无；后继：无\n`, "utf8")
    const planDir = join(dir, ".toolkit", "cache", "plan")
    mkdirSync(planDir, { recursive: true })
    const planFile = join(planDir, "20261201-abcdef123456.md")
    writeFileSync(
      planFile,
      [
        "| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        "| 1 | R1 | 20261201-测试-任务甲 | 原句 | 任务 | 已授权 | 进行中 |",
      ].join("\n") + "\n",
    )
    markPlanShown(dir, "20261201-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(existsSync(planFile)).toBe(false)
    expect(existsSync(join(planDir, "20261201-abcdef123456.shown"))).toBe(false)
  })

  it("计划内仍有其它任务时保留计划缓存", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261201-abcdef123456")
    writeTask(taskDir, "20261201-测试-任务乙", ["b.txt"], "待办", "20261201-abcdef123456")
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n> 计划位置：第 1 个（共 2 个）；前置：无；后继：20261201-测试-任务乙\n`, "utf8")
    const planDir = join(dir, ".toolkit", "cache", "plan")
    mkdirSync(planDir, { recursive: true })
    const planFile = join(planDir, "20261201-abcdef123456.md")
    writeFileSync(
      planFile,
      [
        "| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        "| 1 | R1 | 20261201-测试-任务甲 | 原句 | 任务 | 已授权 | 进行中 |",
        "| 2 | R2 | 20261201-测试-任务乙 | 原句 | 任务 | 已授权 | 待执行 |",
      ].join("\n") + "\n",
    )
    markPlanShown(dir, "20261201-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(existsSync(planFile)).toBe(true)
  })

  it("计划末尾有未收口分析行时保留缓存，提交不产出简报", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeFileSync(join(dir, "b.txt"), "b\n")
    execFileSync("git", ["add", "a.txt", "b.txt"], { cwd: dir })
    execFileSync("git", ["commit", "-q", "-m", "基础文件"], { cwd: dir })
    // 提交后再改一次，保证 b.txt 在本次提交里有真实差异
    writeFileSync(join(dir, "b.txt"), "b2\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    writeTask(taskDir, "20261201-测试-任务乙", ["b.txt"])
    const plan = "20261201-abcdef123456"
    archiveDone(taskDir, "20261201-测试-任务甲", 1, 3, plan, ["a.txt"])
    archiveDone(taskDir, "20261201-测试-任务乙", 2, 3, plan, ["b.txt"])
    const planDir = join(dir, ".toolkit", "cache", "plan")
    mkdirSync(planDir, { recursive: true })
    writeFileSync(
      join(planDir, `${plan}.md`),
      [
        "| 顺序 | 需求 ID | 工作项 | 原始指令 | 类型 | 授权 | 状态 |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        "| 1 | R1 | 20261201-测试-任务甲 | 甲 | 任务 | 已授权 | 已完成 |",
        "| 2 | R2 | 20261201-测试-任务乙 | 乙 | 任务 | 已授权 | 已完成 |",
        "| 3 | R3 | 20261201-测试-任务丙 | 丙 | 分析 | 已授权 | 待执行 |",
      ].join("\n") + "\n",
    )
    markPlanShown(dir, plan)
    stamp(dir, taskDir, "测试-任务乙", ["b.txt"])
    const result = commitTask({ taskDir, key: "测试-任务乙", message: "修改：提交乙", cwd: dir })
    expect(result.commit).toMatch(/^[0-9a-f]{7,}$/)
    expect(readPendingReports(dir)).toEqual([])
    expect(existsSync(join(planDir, `${plan}.md`))).toBe(true)
  })

  it("计划表结构与任务档不一致时阻断提交", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261202-abcdef123456")
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n> 计划位置：第 1 个（共 1 个）\n`, "utf8")
    mkdirSync(join(dir, ".toolkit", "cache", "plan"), { recursive: true })
    const legacy = [
      "| 顺序 | 需求 ID | 任务 | 原始指令 | 授权 | 状态 |",
      "| --- | --- | --- | --- | --- | --- |",
      "| 1 | R1 | 20261201-测试-任务甲 | 原句 | 已授权 | 进行中 |",
    ].join("\n")
    writeFileSync(join(dir, ".toolkit", "cache", "plan", "20261202-abcdef123456.md"), `${legacy}\n`, "utf8")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("计划表与任务档不一致")
  })

  it("单任务仍在进行中时提交只返回提交摘要，不产出简报", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n> 计划位置：第 1 个（共 1 个）；前置：无；后继：无\n> 计划：20261201-abcdef123456\n`, "utf8")
    markPlanShown(dir, "20261201-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.commit).toMatch(/^[0-9a-f]{7,}$/)
    expect(result.paths).toEqual(["a.txt"])
    expect(readPendingReports(dir)).toEqual([])
  })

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
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toContain(".changeset/demo.md")
  })

  it("业务面提交缺归档变更时拒绝，含归档后放行", () => {
    const { dir, taskDir } = makeRepo()
    mkdirSync(join(dir, "src"), { recursive: true })
    writeFileSync(join(dir, "src", "a.ts"), "export const a = 1\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["src/a.ts"])
    stamp(dir, taskDir, "任务甲", ["src/a.ts"])
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow("没有归档变更")

    mkdirSync(join(taskDir, "archive", "202612"), { recursive: true })
    writeFileSync(join(taskDir, "archive", "202612", "20261201.md"), "# 归档\n")
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, readFileSync(file, "utf8").replace("- 文件：src/a.ts", "- 文件：src/a.ts、.tasks/archive/202612/20261201.md"))
    stamp(dir, taskDir, "任务甲", ["src/a.ts"])
    expect(commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir }).paths).toContain(".tasks/archive/202612/20261201.md")
  })

  it("只提交登记文件，其余改动留在工作区", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeFileSync(join(dir, "b.txt"), "b\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toEqual(["a.txt"])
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

  it("待办任务登记同一文件不阻断提交，进行中任务仍中止", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中")
    writeTask(taskDir, "20261201-测试-任务乙", ["a.txt"], "待办")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toEqual(["a.txt"])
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
    expect(message).toContain("登记的文件不存在")
    expect(message).toContain("尚未验收")
    expect(message).toContain("存在未登记的业务改动")
    rmSync(dir, { recursive: true, force: true })
  })
})
