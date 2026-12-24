// vitest 配置：按成本分为 unit / integration / e2e 三层项目；默认不启用 coverage，通过 pnpm test:coverage 生成覆盖率报告
import { realpathSync } from "node:fs"
import { defineConfig } from "vitest/config"
import vue from "@vitejs/plugin-vue"

// Windows 工作目录盘符大小写规范化：Vite 按 cwd 解析模块 ID，小写盘符会让 vi.mock 与临时模块解析失配
if (process.platform === "win32") {
  try {
    const canonical = realpathSync.native(process.cwd())
    if (canonical !== process.cwd()) process.chdir(canonical)
  } catch {
    // cwd 不可读时保持原样，由后续步骤报错
  }
}

// 分层测试超时（单一真源）：只作单个测试 / 钩子挂死时的失败兜底，不承担性能预算（C-92）：
// 耗时成本由 scripts/check-test-budget.mjs 的分层预算约束；真实 git / 子进程慢例只在用例上显式放宽并写理由
export const TIER_TIMEOUTS = {
  unit: { test: 5000, hook: 10000 },
  integration: { test: 15000, hook: 10000 },
  e2e: { test: 30000, hook: 15000 },
} as const

// 三层共享配置：setup 兜底清理临时目录，未 mock 的交互提示由 setup-prompts 立即拦停
const sharedTest = {
  setupFiles: ["./src/__tests__/setup-temp.ts", "./src/__tests__/setup-prompts.ts"],
}

// 单个测试层项目：目录归属即分层，不依赖人工标记；超时按层取 TIER_TIMEOUTS
function tier(name: "unit" | "integration" | "e2e") {
  return {
    plugins: [vue()],
    test: {
      name,
      ...sharedTest,
      testTimeout: TIER_TIMEOUTS[name].test,
      hookTimeout: TIER_TIMEOUTS[name].hook,
      include: [`src/__tests__/${name}/**/*.test.ts`, `src/__tests__/${name}/**/*.spec.ts`],
      ...(name === "integration"
        ? {
            exclude: [
              "src/__tests__/integration/docs-consistency.test.ts",
              "src/__tests__/integration/concept-reference.test.ts",
            ],
          }
        : {}),
    },
  }
}

export default defineConfig({
  plugins: [vue()],
  test: {
    // 覆盖率统计面保持全 src，不因分层改变口径
    coverage: {
      provider: "v8",
      // json / json-summary 供 scripts/check-coverage.mjs 做双轨判定；阈值唯一真源在脚本内，这里不再配置。
      // 默认不输出 text 表格（通过即静默）；需要逐文件明细时显式加 --coverage.reporter=text 或看 HTML 报告
      reporter: ["json", "json-summary"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/__tests__/**", "src/index.ts"],
    },
    projects: [tier("unit"), tier("integration"), tier("e2e")],
  },
})
