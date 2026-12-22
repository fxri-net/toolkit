// 任务状态分类单一真源：穷尽 / 互斥断言 + 禁止业务模块内联状态分类集合
import { describe, it, expect } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  ALL_STATUSES,
  DIRTY_OWNER_STATUSES,
  DONE_STATUSES,
  IN_FLIGHT_STATUSES,
  OPEN_STATUSES,
  STATUS_ORDER,
  UNLABELED,
  UNSTARTED_STATUSES,
} from "../../task/types"

// 状态真源所在目录与需豁免的文件
const SRC_DIR = fileURLToPath(new URL("../../", import.meta.url))
const TYPES_FILE = join(SRC_DIR, "tasks", "types.ts")

// 状态字面量；同一变量用 && / || 串联比较到 2 个及以上状态即视为内联分类集合
const STATUS_LITERAL = /"(待办|进行中|已完成|阻塞|已放弃|搁置)"/g
const STATUS_BY_VAR = /([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(?:===|!==)\s*"(待办|进行中|已完成|阻塞|已放弃|搁置)"/g

// 递归收集 src 下非测试、非状态真源的类型脚本
function collectSources(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== "__tests__") collectSources(full, acc)
      continue
    }
    if (entry.name.endsWith(".ts") && full !== TYPES_FILE) acc.push(full)
  }
  return acc
}

// 去掉行尾 // 注释，避免注释中的状态字面量误判
function codePart(line: string): string {
  const idx = line.indexOf("//")
  return idx >= 0 ? line.slice(0, idx) : line
}

describe("任务状态分类单一真源", () => {
  it("执行态 / 未开工 / 终结态 三分类穷尽且互斥", () => {
    const union = new Set([...IN_FLIGHT_STATUSES, ...UNSTARTED_STATUSES, ...DONE_STATUSES])
    expect([...union].sort()).toEqual([...ALL_STATUSES].sort())
    expect(IN_FLIGHT_STATUSES.length + UNSTARTED_STATUSES.length + DONE_STATUSES.length).toBe(ALL_STATUSES.length)
  })

  it("拥有未提交改动的集合含已完成，排除待办与搁置", () => {
    expect(DIRTY_OWNER_STATUSES).toContain("进行中")
    expect(DIRTY_OWNER_STATUSES).toContain("阻塞")
    expect(DIRTY_OWNER_STATUSES).toContain("已完成")
    expect(DIRTY_OWNER_STATUSES).not.toContain("待办")
    expect(DIRTY_OWNER_STATUSES).not.toContain("搁置")
  })

  it("活跃集合等于待办 + 进行中 + 阻塞", () => {
    expect([...OPEN_STATUSES].sort()).toEqual(["待办", "进行中", "阻塞"].sort())
  })

  it("展示顺序覆盖全部状态并含未标注占位", () => {
    for (const status of ALL_STATUSES) expect(STATUS_ORDER).toContain(status)
    expect(STATUS_ORDER).toContain(UNLABELED)
  })

  it("业务模块不得内联状态分类集合", () => {
    const offenders: string[] = []
    for (const file of collectSources(SRC_DIR)) {
      const rel = file.slice(SRC_DIR.length).split("\\").join("/")
      readFileSync(file, "utf8")
        .split(/\r?\n/)
        .forEach((raw, index) => {
          const trimmed = raw.trim()
          if (trimmed.startsWith("*") || trimmed.startsWith("/*")) return
          const line = codePart(raw)
          const byVar = new Map<string, Set<string>>()
          for (const match of line.matchAll(STATUS_BY_VAR)) {
            const name = match[1] ?? ""
            const status = match[2] ?? ""
            const set = byVar.get(name) ?? new Set<string>()
            set.add(status)
            byVar.set(name, set)
          }
          for (const [name, statuses] of byVar) {
            if (statuses.size >= 2) offenders.push(`${rel}:${index + 1} 变量 ${name} 比较多个状态（${[...statuses].join("/")}）`)
          }
          const bracket = /\[[^\]]*\]/.exec(line)?.[0]
          if (bracket) {
            const statuses = new Set([...bracket.matchAll(STATUS_LITERAL)].map((match) => match[1]))
            if (statuses.size >= 2) offenders.push(`${rel}:${index + 1} 状态数组（${[...statuses].join("/")}）`)
          }
        })
    }
    expect(offenders).toEqual([])
  })
})
