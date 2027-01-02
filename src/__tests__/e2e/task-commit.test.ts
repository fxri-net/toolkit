// 任务级提交隔离：登记路径解析、临时索引只提交登记文件、同文件冲突中止
import { describe, expect, it, vi } from "vitest"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { commitTask, parseRegisteredPaths, readPendingReports } from "../../task/commit"
import { markPlanShown } from "../../task/plan"
import { isInteractive } from "../../prompts"
import { archiveDone, archiveTask, makeRepo, stamp, writeTask } from "../support/task-commit-fixtures"

// 交互态注入：默认非交互，个别用例切到交互以验证保留用户 GPG 签名配置
vi.mock("../../prompts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../prompts")>()
  return { ...actual, isInteractive: vi.fn(() => false) }
})


describe("任务级提交隔离", () => {
  it("解析登记路径时剥离反引号与行尾括注", () => {
    const paths = parseRegisteredPaths("- 文件：`a.ts`、`docs/x.md`（生成）\n- 文档触达：docs/y.md")
    expect(paths).toEqual(["a.ts", "docs/x.md", "docs/y.md"])
  })

  it("行尾中文句读不算路径的一部分", () => {
    const paths = parseRegisteredPaths("- 文件：`a.ts`、`.tasks/archive/202612/20261201.md`。")
    expect(paths).toEqual(["a.ts", ".tasks/archive/202612/20261201.md"])
  })

  it("占位写法与带括注说明不产生登记路径", () => {
    expect(parseRegisteredPaths("- 文档触达：无（不改用户文档）")).toEqual([])
    expect(parseRegisteredPaths("- 文件：无、不涉及")).toEqual([])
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

  it("计划已展示但租约缺失时归档后提交放行", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261202-abcdef123456")
    markPlanShown(dir, "20261202-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toContain("a.txt")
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
    archiveTask(taskDir, "20261201-测试-任务甲")
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.paths).toContain("a.txt")
  })

  it("交互时保留 commit.gpgsign 配置", () => {
    const { dir, taskDir } = makeRepo()
    execFileSync("git", ["config", "commit.gpgsign", "true"], { cwd: dir })
    execFileSync("git", ["config", "gpg.program", "definitely-not-a-real-gpg"], { cwd: dir })
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"], "进行中", "20261202-abcdef123456")
    markPlanShown(dir, "20261202-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    vi.mocked(isInteractive).mockReturnValueOnce(true)
    expect(() => commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })).toThrow(/gpg|sign|提交失败/i)
  })

  // 授权凭据：直接写计划缓存后补 grants 文件，等价于真实流程的 --grant
  function grant(dir: string, plan: string, ids: string[]): void {
    const data: Record<string, { message: string; at: string }> = {}
    for (const id of ids) data[id] = { message: "执行", at: new Date().toISOString() }
    writeFileSync(join(dir, ".toolkit", "cache", "plan", `${plan}.grants.json`), `${JSON.stringify(data, null, 2)}\n`, "utf8")
  }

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
    grant(dir, "20261201-abcdef123456", ["R1"])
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
    grant(dir, "20261201-abcdef123456", ["R1", "R2"])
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
    grant(dir, plan, ["R1", "R2", "R3"])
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

  it("单任务归档后提交只返回提交摘要，不产出简报", () => {
    const { dir, taskDir } = makeRepo()
    writeFileSync(join(dir, "a.txt"), "a\n")
    writeTask(taskDir, "20261201-测试-任务甲", ["a.txt"])
    const file = join(taskDir, "active", "202612", "20261201-测试-任务甲.md")
    writeFileSync(file, `${readFileSync(file, "utf8")}\n> 计划位置：第 1 个（共 1 个）；前置：无；后继：无\n> 计划：20261201-abcdef123456\n`, "utf8")
    markPlanShown(dir, "20261201-abcdef123456")
    stamp(dir, taskDir, "任务甲", ["a.txt"])
    archiveTask(taskDir, "20261201-测试-任务甲")
    const result = commitTask({ taskDir, key: "任务甲", message: "修改：提交甲", cwd: dir })
    expect(result.commit).toMatch(/^[0-9a-f]{7,}$/)
    expect(result.paths).toContain("a.txt")
    expect(readPendingReports(dir)).toEqual([])
  })

})
