// 计划类型行为契约：建档 / 转进行中 / 交付物登记的准入判定
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { updateTask } from "../../task/edit"
import { assertPlanStart } from "../../task/plan-gate"
import { markPlanShown, parsePlanRows, planHash, planIdFor, renderPlanTable } from "../../task/plan"
import { hasDeliverableRegistration, hasVerifiableDeliverable } from "../../task/deliverable"
import { tempDir, grantPlanTable } from "../helpers"

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function setup(type: string, title: string, deliverable = "- 文件：a.txt") {
  const root = tempDir("fxts-tk-type-contract-")
  roots.push(root)
  writeFileSync(join(root, "package.json"), "{}\n")
  const taskDir = join(root, ".tasks")
  const table = renderPlanTable(parsePlanRows([`R1|${title}|原句|${type}|待授权|待执行`]))
  const hash = planHash(table)
  // 执行态需要授权凭据：经 grant 流程生成已授权表，不预填授权列
  grantPlanTable(root, hash, table)
  markPlanShown(root, hash)
  const id = planIdFor(root, hash)
  const file = join(taskDir, "active", "202612", `20261201-测试-${title}.md`)
  mkdirSync(join(taskDir, "active", "202612"), { recursive: true })
  writeFileSync(
    file,
    [
      "---",
      "owner: 测试",
      "status: 待办",
      "created: 20261201",
      "updated: 20261201",
      "completed: ''",
      "depends_on: []",
      "scope: cli",
      "---",
      "",
      `# ${title}`,
      "",
      `> 计划：${id}`,
      "",
      "## 背景",
      "",
      "背景",
      "",
      "## 实施方案",
      "",
      "1. 步骤",
      "",
      "## 影响范围",
      "",
      deliverable,
      "",
      "## 验证方式",
      "",
      "- 无",
      "",
      "## 回滚",
      "",
      "单提交回退",
      "",
    ].join("\n"),
  )
  return { root, taskDir, id, file, key: `20261201-测试-${title}` }
}

describe("计划类型行为契约", () => {
  it("过程 / 分析行拒绝建档，任务行返回类型", () => {
    const analysis = setup("分析", "只读分析")
    expect(() => assertPlanStart({ cwd: analysis.root, taskDir: analysis.taskDir, planId: analysis.id, title: "只读分析" })).toThrow("分析")
    const task = setup("任务", "任务甲")
    expect(assertPlanStart({ cwd: task.root, taskDir: task.taskDir, planId: task.id, title: "任务甲" }).rowType).toBe("任务")
  })

  it("仅建档行拒绝进入执行态", () => {
    const ctx = setup("仅建档", "仅建档任务")
    expect(() => updateTask({ dir: ctx.taskDir, key: ctx.key, status: "进行中", planId: ctx.id, cwd: ctx.root })).toThrow("仅建档")
  })

  it("任务行未登记交付物拒绝进行中，登记后放行", () => {
    const empty = setup("任务", "无交付物", "- 代码：无")
    expect(() => updateTask({ dir: empty.taskDir, key: empty.key, status: "进行中", planId: empty.id, userMessage: "执行", intent: "执行", cwd: empty.root })).toThrow("未登记可核验交付物")
    const filled = setup("任务", "有交付物", "- 文件：a.txt")
    expect(updateTask({ dir: filled.taskDir, key: filled.key, status: "进行中", planId: filled.id, userMessage: "执行", intent: "执行", cwd: filled.root }).changes).toContain("status")
  })

  it("任务区自身路径不算交付物，外部交付物可放行", () => {
    const ctx = setup("任务", "任务乙")
    expect(hasDeliverableRegistration("- 文件：.tasks/active/a.md", ctx.taskDir, ctx.root)).toBe(false)
    expect(hasDeliverableRegistration("- 外部交付物：低代码平台 / 流程甲 / 回滚上一版", ctx.taskDir, ctx.root)).toBe(true)
    expect(hasVerifiableDeliverable("- 文件：a.txt", ctx.taskDir, ctx.root)).toBe(false)
    writeFileSync(join(ctx.root, "a.txt"), "x\n")
    expect(hasVerifiableDeliverable("- 文件：a.txt", ctx.taskDir, ctx.root)).toBe(true)
  })
})
