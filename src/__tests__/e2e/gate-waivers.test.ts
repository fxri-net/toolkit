// 门禁授权豁免：豁免行解析与校验、可豁免项放行、硬门拒绝、提交尾注
import { describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { parseGateWaivers, pairWaiverInputs, renderGateWaiver, validateGateWaivers, waivedGateIds } from "../../task/waivers"
import { applyGateWaivers, runAffected, type CheckStep } from "../../task/verify-task"
import { createTask, updateTask } from "../../task/edit"
import { filterUnregistered } from "../../task/unregistered"
import { validateTaskFile, validateTasks } from "../../task/validate"
import { GATE_CHECKS } from "../../gate/registry"
import { commitTask } from "../../task/commit"
import { stampVerified } from "../../task/verify-stamp"
import { markPlanShown } from "../../task/plan"
import { tempDir } from "../helpers"
import { archiveTask } from "../support/task-commit-fixtures"

const PLAN = "> 计划：20261202-abcdef123456"
const POSITION = "> 计划位置：第 1 个（共 1 个）"

function taskBody(lines: string[]): string {
  return [
    "---",
    "owner: 测试",
    "status: 进行中",
    "created: 20261201",
    "updated: 20261201",
    "completed: ''",
    "depends_on: []",
    "scope: cli",
    "---",
    "",
    "# 豁免测试",
    "",
    POSITION,
    PLAN,
    ...lines,
    "",
    "## 影响范围",
    "",
    "- 文件：a.txt",
    "",
  ].join("\n")
}

describe("豁免行解析与校验", () => {
  it("解析合法豁免并记录行号", () => {
    const content = taskBody([renderGateWaiver("docs-readability", "允许这一页超长")])
    const waivers = parseGateWaivers(content)
    expect(waivers).toHaveLength(1)
    expect(waivers[0]?.id).toBe("docs-readability")
    expect(waivers[0]?.proof).toBe("允许这一页超长")
    expect(waivers[0]?.line).toBe(15)
  })

  it("未知项、硬门、空原句、重复登记一次列全", () => {
    const content = taskBody([
      renderGateWaiver("not-a-check", "随便"),
      renderGateWaiver("typecheck", "允许类型报错"),
      '> 门禁豁免：docs-readability（用户原句「」）',
      renderGateWaiver("docs-readability", "允许超长"),
      renderGateWaiver("docs-readability", "再来一次"),
    ])
    const { valid, problems } = validateGateWaivers(content)
    expect(valid.map((item) => item.id)).toEqual(["docs-readability"])
    expect(problems.map((item) => item.message)).toEqual([
      expect.stringContaining("未知检查项"),
      expect.stringContaining("属硬门"),
      expect.stringContaining("缺少用户原句"),
      expect.stringContaining("重复登记"),
    ])
  })

  it("CLI 成对参数数量不一致或命中硬门即拒绝", () => {
    expect(() => pairWaiverInputs(["docs-readability"], [])).toThrow("一一对应")
    expect(() => pairWaiverInputs(["privacy"], ["允许"])).toThrow("硬门")
    expect(pairWaiverInputs(["docs-readability"], ["允许超长"])).toEqual([{ id: "docs-readability", proof: "允许超长" }])
  })

  it("渲染后能被同一解析器读回", () => {
    const line = renderGateWaiver("archive-placement", "允许归档块迁移")
    expect(parseGateWaivers(line)[0]).toMatchObject({ id: "archive-placement", proof: "允许归档块迁移" })
  })
})

describe("豁免生效", () => {
  it("可豁免步骤失败时降为提醒，硬门不受影响", () => {
    const content = taskBody([renderGateWaiver("docs-readability", "允许超长"), renderGateWaiver("privacy", "允许")])
    const steps: CheckStep[] = [
      { id: "docs-readability", name: "文档可读性", ok: false, detail: "超 1 行" },
      { id: "privacy", name: "隐私扫描", ok: false, detail: "命中本机路径" },
    ]
    const applied = applyGateWaivers(steps, content)
    expect(applied).toEqual(["docs-readability"])
    expect(steps[0]).toMatchObject({ ok: true })
    expect(steps[0]?.detail).toContain("已按授权豁免：docs-readability")
    expect(steps[1]?.ok).toBe(false)
  })

  it("任务体检把载体登记 error 降为 warn，非法豁免行报 error", () => {
    const dir = tempDir("fxts-tk-waiver-")
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    const file = join(taskDir, "active", "202612", "20261201-测试-豁免.md")
    writeFileSync(
      file,
      taskBody([renderGateWaiver("carrier-registration", "允许先不登记载体")]).replace(
        "- 文件：a.txt",
        "- 文件：a.txt\n- 规范面：能力自身已改；文档已同步；技能无触达；概念无触达；变更集 patch；规则锚点无触达；载体已同步",
      ),
    )
    const result = validateTasks(taskDir, dir)
    const carrier = result.issues.find((issue) => issue.message.includes("载体已同步"))
    expect(carrier?.level).toBe("warn")
    expect(carrier?.message).toContain("已按授权豁免：carrier-registration")

    const hard = join(taskDir, "active", "202612", "20261201-测试-硬门.md")
    writeFileSync(hard, taskBody([renderGateWaiver("unit-tests", "允许测试失败")]))
    expect(validateTaskFile(hard).some((issue) => issue.level === "error" && issue.message.includes("属硬门"))).toBe(true)
  })

  it("提交把合法豁免写成 Gate-Waiver 尾注", () => {
    const dir = tempDir("fxts-tk-waiver-commit-")
    const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
    git(["init", "-q"])
    git(["config", "user.name", "测试"])
    git(["config", "user.email", "test@example.com"])
    writeFileSync(join(dir, "README.md"), "base\n")
    git(["add", "."])
    git(["commit", "-q", "-m", "初始"])
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    writeFileSync(
      join(taskDir, "active", "202612", "20261201-测试-豁免提交.md"),
      taskBody([renderGateWaiver("docs-readability", "允许超长")]).replace("status: 进行中", "status: 已完成"),
    )
    writeFileSync(join(dir, "a.txt"), "a\n")
    markPlanShown(dir, "20261202-abcdef123456")
    stampVerified(dir, "豁免提交", ["a.txt"], taskDir)
    archiveTask(taskDir, "20261201-测试-豁免提交")
    commitTask({ taskDir, key: "豁免提交", message: "修改：提交豁免", cwd: dir })
    expect(git(["log", "-1", "--format=%B"])).toContain("Gate-Waiver: docs-readability")
  })
})

describe("注册表与脚本一致", () => {
  it("scripts/verify.mjs 的步骤标识均在注册表登记", () => {
    const script = readFileSync(join(process.cwd(), "scripts", "verify.mjs"), "utf8")
    const ids = [...script.matchAll(/\bid:\s*"([a-z0-9-]+)"/g)].map((matched) => matched[1] ?? "")
    const registered = new Set(GATE_CHECKS.map((check) => check.id))
    expect(ids.length).toBeGreaterThan(10)
    expect(ids.filter((id) => !registered.has(id))).toEqual([])
  })

  it("未登记豁免时保持全阻断", () => {
    expect([...waivedGateIds(taskBody([]))]).toEqual([])
  })
})

describe("豁免写盘与透传", () => {
  it("建档写入豁免、更新可替换与清空", () => {
    const dir = tempDir("fxts-tk-waiver-edit-")
    const created = createTask({
      dir,
      title: "豁免编辑",
      owner: "测试",
      scope: "cli",
      planId: "20261202-abcdef123456",
      waivers: [{ id: "docs-readability", proof: "允许超长" }],
    })
    const planAt = created.content.indexOf("> 计划：20261202-abcdef123456")
    const waiverAt = created.content.indexOf("> 门禁豁免：docs-readability（用户原句「允许超长」）")
    expect(planAt).toBeGreaterThan(-1)
    expect(waiverAt).toBeGreaterThan(planAt)

    expect(updateTask({ dir, key: "豁免编辑", waivers: [] }).content).not.toContain("> 门禁豁免：")
    expect(updateTask({ dir, key: "豁免编辑", waivers: [{ id: "archive-placement", proof: "允许迁移" }] }).content).toContain(
      "> 门禁豁免：archive-placement（用户原句「允许迁移」）",
    )
  })

  it("预检把豁免标识透传给仓库自检脚本", async () => {
    const dir = tempDir("fxts-tk-waiver-preflight-")
    mkdirSync(join(dir, "scripts"), { recursive: true })
    writeFileSync(join(dir, "scripts", "task-verify.json"), JSON.stringify({ checks: { selfCheck: ["node", "scripts/verify.mjs", "--preflight"] }, passWaivers: true }), "utf8")
    const calls: string[][] = []
    await runAffected(
      { sources: [], tests: [], docs: true, skills: false, templates: false, unmatched: [] },
      dir,
      (_command, args) => {
        calls.push(args)
        return { status: 0, stdout: "", stderr: "" }
      },
      { waive: ["docs-readability"] },
    )
    const preflight = calls.find((args) => args.includes("--preflight"))
    expect(preflight).toContain("--waive")
    expect(preflight).toContain("docs-readability")
  })

  it("未跟踪目录按文件展开后能识别已登记与未登记", () => {
    expect(filterUnregistered(["src/gate/registry.ts", "src/other.ts"], ["src/gate/registry.ts"], ".tasks")).toEqual(["src/other.ts"])
    expect(filterUnregistered([".tasks/active/202612/a.md"], [], ".tasks")).toEqual([])
  })
})

describe("提交豁免分支", () => {
  function repoWithTask(body: string): { dir: string; taskDir: string; key: string } {
    const dir = tempDir("fxts-tk-waiver-commit-")
    const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
    git(["init", "-q"])
    git(["config", "user.name", "测试"])
    git(["config", "user.email", "test@example.com"])
    writeFileSync(join(dir, "README.md"), "base\n")
    git(["add", "."])
    git(["commit", "-q", "-m", "初始"])
    const taskDir = join(dir, ".tasks")
    mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
    writeFileSync(join(taskDir, "active", "202612", "20261201-测试-豁免提交.md"), body)
    writeFileSync(join(dir, "a.txt"), "a\n")
    markPlanShown(dir, "20261202-abcdef123456")
    stampVerified(dir, "豁免提交", ["a.txt"], taskDir)
    archiveTask(taskDir, "20261201-测试-豁免提交")
    return { dir, taskDir, key: "豁免提交" }
  }

  it("非法豁免行阻止提交", () => {
    const ctx = repoWithTask(taskBody([renderGateWaiver("not-a-check", "随便")]).replace("status: 进行中", "status: 已完成"))
    expect(() => commitTask({ taskDir: ctx.taskDir, key: ctx.key, message: "修改：提交", cwd: ctx.dir })).toThrow("未知检查项")
  })

  it("载体登记豁免后提交并给出提醒", () => {
    const ctx = repoWithTask(
      taskBody([renderGateWaiver("carrier-registration", "允许先不登记载体")])
        .replace("status: 进行中", "status: 已完成")
        .replace("- 文件：a.txt", "- 文件：a.txt\n- 规范面：能力自身已改；文档已同步；技能无触达；概念无触达；变更集 patch；规则锚点无触达；载体已同步"),
    )
    const result = commitTask({ taskDir: ctx.taskDir, key: ctx.key, message: "修改：提交", cwd: ctx.dir })
    expect(result.warnings.join("\n")).toContain("已按授权豁免：carrier-registration")
  })

  it("未登记业务改动豁免后提交并给出提醒", () => {
    const ctx = repoWithTask(taskBody([renderGateWaiver("unregistered-changes", "允许临时改动")]).replace("status: 进行中", "status: 已完成"))
    mkdirSync(join(ctx.dir, "src"), { recursive: true })
    writeFileSync(join(ctx.dir, "src", "extra.ts"), "export const x = 1\n")
    const result = commitTask({ taskDir: ctx.taskDir, key: ctx.key, message: "修改：提交", cwd: ctx.dir })
    expect(result.warnings.join("\n")).toContain("已按授权豁免：unregistered-changes")
  })
})

describe("计划表硬门登记", () => {
  it("计划表三项为不可豁免硬门，租约保持可豁免", () => {
    for (const id of ["plan-schema", "plan-prefiling", "plan-consistency"]) {
      const check = GATE_CHECKS.find((item) => item.id === id)
      expect(check, `${id} 未登记`).toBeDefined()
      expect(check?.waivable, `${id} 不应可豁免`).toBe(false)
    }
    expect(GATE_CHECKS.find((item) => item.id === "plan-lease")?.waivable).toBe(true)
  })
})
