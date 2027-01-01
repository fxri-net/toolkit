// 归档命令的单任务入口与多任务提示：逐个归档对齐逐任务提交，键非法时不落到全量
import { describe, it, expect, vi } from "vitest"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { archiveTasks, restoreArchivedTask } from "../../task/archive"
import { parseArchiveBlocks } from "../../task/archive-block"
import { stampVerified } from "../../task/verify-stamp"
import { tempDir } from "../helpers"

// 临时任务区
function taskDir(): string {
  return tempDir("fxts-tk-archive-task-")
}

// 写 active 任务：status / completed / 正文可按用例覆盖
function putTask(dir: string, name: string, status = "已完成", completed = "2026-11-12 10:00:00", body = "> 用户原话：执行\n> 意图判定：执行"): void {
  mkdirSync(join(dir, "active", "202611"), { recursive: true })
  const content = [
    "---",
    "owner: 唐启云",
    `status: ${status}`,
    "created: 20261112",
    "updated: 20261112",
    `completed: ${status === "待办" ? "''" : `'${completed}'`}`,
    "depends_on: []",
    "scope: toolkit",
    "---",
    "",
    `# ${name.split("-").slice(2).join("-")}`,
    body,
  ].join("\n")
  writeFileSync(join(dir, "active", "202611", `${name}.md`), content, "utf8")
  // 归档契约：归档前须持有验收戳；用例只关心归档行为，按无交付物盖戳
  if (status !== "待办") stampVerified(dir, name, [], dir)
}

const KEY_A = "20261112-唐启云-任务甲"
const KEY_B = "20261112-唐启云-任务乙"

describe("tasks archive restore", () => {
  it("未提交归档块可还原为 active 任务档，归档文件只保留其它块", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A)
      putTask(dir, KEY_B)
      archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      archiveTasks(dir, false, { task: KEY_B, cwd: dir })
      const archiveFile = join(dir, "archive", "202611", "20261112.md")
      const restored = restoreArchivedTask(dir, KEY_A, dir)
      expect(restored.file).toBe(join(dir, "active", "202611", `${KEY_A}.md`))
      expect(readFileSync(restored.file, "utf8")).toContain("status: 已完成")
      expect(readFileSync(restored.file, "utf8")).toContain("# 任务甲")
      expect(readFileSync(archiveFile, "utf8")).not.toContain(KEY_A)
      expect(parseArchiveBlocks(readFileSync(archiveFile, "utf8")).blocks.map((block) => block.title)).toEqual([KEY_B])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("已提交归档块拒绝还原", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A)
      archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: "pipe" })
      git(["init", "-q"])
      git(["config", "user.name", "测试"])
      git(["config", "user.email", "test@example.com"])
      git(["add", "-A"])
      git(["commit", "-q", "-m", "归档"])
      expect(() => restoreArchivedTask(dir, KEY_A, dir)).toThrow("已提交的归档块不可还原")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("单块归档还原后清理空归档文件", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A)
      archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      const archiveFile = join(dir, "archive", "202611", "20261112.md")
      restoreArchivedTask(dir, KEY_A, dir)
      expect(existsSync(archiveFile)).toBe(false)
      expect(existsSync(join(dir, "active", "202611", `${KEY_A}.md`))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("非法键、未找到块与 active 已存在时拒绝还原", () => {
    const dir = taskDir()
    try {
      expect(() => restoreArchivedTask(dir, "非法键", dir)).toThrow("任务键格式非法")
      expect(() => restoreArchivedTask(dir, KEY_A, dir)).toThrow("未找到归档块")
      putTask(dir, KEY_A)
      archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      putTask(dir, KEY_A)
      expect(() => restoreArchivedTask(dir, KEY_A, dir)).toThrow("active 任务档已存在")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("tasks archive --task", () => {
  it("真实归档逐条列出任务键，预演只打预演行", () => {
    const dir = taskDir()
    const logs: string[] = []
    const spy = vi.spyOn(console, "log").mockImplementation((text: unknown) => {
      logs.push(String(text))
    })
    try {
      putTask(dir, KEY_A)
      putTask(dir, KEY_B)
      archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      expect(logs).toContain(`  - ${KEY_A}`)
      expect(logs.some((text) => text.includes(KEY_B))).toBe(false)
      logs.length = 0
      putTask(dir, KEY_B)
      archiveTasks(dir, false, { task: KEY_B, dryRun: true, cwd: dir })
      expect(logs).toContain(`[预演]   - ${KEY_B}`)
      expect(logs).not.toContain(`  - ${KEY_B}`)
    } finally {
      spy.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("只归档指定任务，其余 active 任务与归档内容不受影响", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A)
      putTask(dir, KEY_B)
      const result = archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      expect(result.archived).toBe(1)
      expect(existsSync(join(dir, "active", "202611", `${KEY_A}.md`))).toBe(false)
      expect(existsSync(join(dir, "active", "202611", `${KEY_B}.md`))).toBe(true)
      const archived = readFileSync(join(dir, "archive", "202611", "20261112.md"), "utf8")
      expect(archived).toContain(KEY_A)
      expect(archived).not.toContain(KEY_B)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("唯一键不存在时报错，不静默落到全量", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A)
      expect(() => archiveTasks(dir, false, { task: "20261112-唐启云-不存在", cwd: dir })).toThrow(/未找到任务/)
      expect(existsSync(join(dir, "active", "202611", `${KEY_A}.md`))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("模板注释里的 ## 搁置 不触发残留提示", () => {
    const dir = taskDir()
    try {
      putTask(
        dir,
        KEY_A,
        "已完成",
        "2026-11-12 10:00:00",
        "> 计划位置：第 1 个（共 1 个）；前置：无；后继：无\n\n> 用户原话：执行\n> 意图判定：执行\n\n<!-- 模板说明：\n## 搁置\n\n- 搁置原因：……\n-->\n\n## 背景\n\n说明",
      )
      const result = archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      expect(result.warnings.join("\n")).not.toContain("残留「## 搁置」")
      const archived = readFileSync(join(dir, "archive", "202611", "20261112.md"), "utf8")
      expect(archived).not.toContain("status 为搁置时")
      expect(archived).toContain("## 背景")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("真实的 ## 搁置 节仍提示残留", () => {
    const dir = taskDir()
    try {
      putTask(
        dir,
        KEY_A,
        "已完成",
        "2026-11-12 10:00:00",
        "> 计划位置：第 1 个（共 1 个）；前置：无；后继：无\n\n> 用户原话：执行\n> 意图判定：执行\n\n## 搁置\n\n- 搁置原因：等契约\n\n## 背景\n\n说明",
      )
      const result = archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      expect(result.warnings.join("\n")).toContain("残留「## 搁置」")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("已完成但用户原话仍写未进入执行时拒绝归档", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已完成", "2026-11-12 10:00:00", "> 需求来源：用户原句「方案可以」——仅落档与复核，未进入执行")
      const result = archiveTasks(dir, false, { cwd: dir })
      expect(result.blocked).toContain(KEY_A)
      expect(existsSync(join(dir, "active", "202611", `${KEY_A}.md`))).toBe(true)
      expect(existsSync(join(dir, "archive", "202611", "20261112.md"))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("补记用户原话与意图判定后可正常归档", () => {
    const dir = taskDir()
    try {
      putTask(
        dir,
        KEY_A,
        "已完成",
        "2026-11-12 10:00:00",
        "> 需求来源：用户原句「方案可以」——仅落档与复核，未进入执行\n> 用户原话：执行\n> 意图判定：执行",
      )
      const result = archiveTasks(dir, false, { cwd: dir })
      expect(result.blocked).toEqual([])
      expect(result.archived).toBe(1)
      expect(existsSync(join(dir, "archive", "202611", "20261112.md"))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("单任务归档遇到未补记授权时报错", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已完成", "2026-11-12 10:00:00", "> 需求来源：用户原句「方案可以」——仅落档与复核，未进入执行")
      expect(() => archiveTasks(dir, false, { task: KEY_A, cwd: dir })).toThrow(/用户原话与意图判定/)
      expect(existsSync(join(dir, "active", "202611", `${KEY_A}.md`))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("缺少用户原话与意图判定、待补占位与代码块示例都不能通过", () => {
    const cases = [
      "> 计划位置：第 1 个（共 1 个）；前置：无；后继：无",
      "> 需求来源：用户原句「方案可以」\n> 用户原话：（待补）\n> 意图判定：（待补）",
      "> 需求来源：用户原句「方案可以」\n\n```\n> 用户原话：执行\n> 意图判定：执行\n```",
    ]
    for (const body of cases) {
      const dir = taskDir()
      try {
        putTask(dir, KEY_A, "已完成", "2026-11-12 10:00:00", body)
        const result = archiveTasks(dir, false, { cwd: dir })
        expect(result.blocked).toContain(KEY_A)
        expect(existsSync(join(dir, "active", "202611", `${KEY_A}.md`))).toBe(true)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it("无需执行（仅评估/记录）可正常归档", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已完成", "2026-11-12 10:00:00", "> 需求来源：用户原句「方案可以」\n> 用户原话：无需执行（仅评估/记录）\n> 意图判定：无需执行")
      const result = archiveTasks(dir, false, { cwd: dir })
      expect(result.archived).toBe(1)
      expect(result.blocked).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("未排期任务归档后计划位置写已归档", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已完成", "2026-11-12 10:00:00", "> 计划位置：待排期；前置：无；后继：无\n> 用户原话：执行\n> 意图判定：执行")
      archiveTasks(dir, false, { task: KEY_A, cwd: dir })
      const archived = readFileSync(join(dir, "archive", "202611", "20261112.md"), "utf8")
      expect(archived).toContain("计划位置：已归档；前置：无；后继：无")
      expect(archived).not.toContain("待排期")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("任务尚未终结时报错并说明状态", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "待办")
      expect(() => archiveTasks(dir, false, { task: KEY_A, cwd: dir })).toThrow(/未处于已完成/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("同时归档多个任务时给出逐个归档提示，单任务不提示", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A)
      putTask(dir, KEY_B)
      expect(archiveTasks(dir, false, { cwd: dir }).warnings.some((item) => item.includes("逐个归档"))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    const single = taskDir()
    try {
      putTask(single, KEY_A)
      expect(archiveTasks(single, false, { cwd: single }).warnings.some((item) => item.includes("逐个归档"))).toBe(false)
    } finally {
      rmSync(single, { recursive: true, force: true })
    }
  })

  it("预演按 --task 统计且不删除 active 文件", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A)
      putTask(dir, KEY_B)
      const result = archiveTasks(dir, false, { task: KEY_B, dryRun: true, cwd: dir })
      expect(result.archived).toBe(1)
      expect(existsSync(join(dir, "active", "202611", `${KEY_B}.md`))).toBe(true)
      expect(existsSync(join(dir, "archive"))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("归档软告警：已放弃缺放弃原因", () => {
  it("缺理由时告警且归档照常完成", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已放弃", "2026-11-12 10:00:00", "方案正文")
      const result = archiveTasks(dir, false, { cwd: dir })
      expect(result.archived).toBe(1)
      expect(result.warnings.some((w) => w.includes("放弃原因"))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("带非空理由时不告警，且理由随正文进归档块", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已放弃", "2026-11-12 10:00:00", "> 放弃原因：成本高于收益")
      const result = archiveTasks(dir, false, { cwd: dir })
      expect(result.warnings.some((w) => w.includes("放弃原因"))).toBe(false)
      expect(readFileSync(join(dir, "archive", "202611", "20261112.md"), "utf8")).toContain("> 放弃原因：成本高于收益")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("预演同样告警；--no-warn 时不输出", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已放弃", "2026-11-12 10:00:00")
      expect(archiveTasks(dir, false, { dryRun: true, cwd: dir }).warnings.some((w) => w.includes("放弃原因"))).toBe(true)
      expect(archiveTasks(dir, false, { warn: false, cwd: dir }).warnings.some((w) => w.includes("放弃原因"))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("归档软告警：残留搁置节", () => {
  const HELD_BODY = "> 用户原话：执行\n> 意图判定：执行\n\n## 搁置\n\n- 搁置原因：等待契约\n- 重启条件：契约冻结\n- 进度锚点：方案已定稿\n- 搁置日期：2026-11-10\n"

  it("已完成档残留搁置节时告警且照常归档", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已完成", "2026-11-12 10:00:00", HELD_BODY)
      const result = archiveTasks(dir, false, { cwd: dir })
      expect(result.archived).toBe(1)
      expect(result.warnings.some((w) => w.includes("## 搁置"))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("已放弃档保留搁置节属预期，不告警", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已放弃", "2026-11-12 10:00:00", `> 放弃原因：成本高于收益${HELD_BODY}`)
      expect(archiveTasks(dir, false, { cwd: dir }).warnings.some((w) => w.includes("## 搁置"))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("--no-warn 时不输出", () => {
    const dir = taskDir()
    try {
      putTask(dir, KEY_A, "已完成", "2026-11-12 10:00:00", HELD_BODY)
      expect(archiveTasks(dir, false, { warn: false, cwd: dir }).warnings.some((w) => w.includes("## 搁置"))).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
