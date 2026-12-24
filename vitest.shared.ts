// vitest 共享配置真源：分层超时常量与 Windows 工作目录盘符规范化，供各配置与测试断言共用
import { realpathSync } from "node:fs"

// 分层测试超时（单一真源）：只作单个测试 / 钩子挂死时的失败兜底，不承担性能预算（C-92）：
// 耗时成本由 scripts/check-test-budget.mjs 的分层预算约束；真实 git / 子进程慢例只在用例上显式放宽并写理由
export const TIER_TIMEOUTS = {
  unit: { test: 5000, hook: 10000 },
  integration: { test: 15000, hook: 10000 },
  e2e: { test: 30000, hook: 15000 },
} as const

// Windows 工作目录盘符大小写规范化：Vite 按 cwd 解析模块 ID，小写盘符会让 vi.mock 与临时模块解析失配
export function normalizeTestCwd(): void {
  if (process.platform !== "win32") return
  try {
    const canonical = realpathSync.native(process.cwd())
    if (canonical !== process.cwd()) process.chdir(canonical)
  } catch {
    // cwd 不可读时保持原样，由后续步骤报错
  }
}

normalizeTestCwd()
