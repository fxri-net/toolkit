// 仓库契约：全部非测试源码模块都能被任务验收的映射判定覆盖（自动导入 / 同名 / 别名 / 触发器），避免漏测
import { existsSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"
import { planAffected } from "../../task/verify-task"

const root = process.cwd()

// 收集 src 下全部非测试源码文件，包含类型声明与 barrel，验证统一判定的豁免边界
function walkSources(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue
      walkSources(full, out)
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(relative(root, full).replace(/\\/g, "/"))
    }
  }
  return out
}

describe("任务验收映射覆盖", () => {
  it("全仓源码模块一次进入 planAffected 后没有未映射项", () => {
    const sources = walkSources(join(root, "src"))
    expect(sources.length).toBeGreaterThan(0)
    const plan = planAffected(sources, root)
    expect(plan.unmatched).toEqual([])
  })
})
