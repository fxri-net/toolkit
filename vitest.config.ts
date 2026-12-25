// vitest 配置：按成本分为 unit / integration / e2e 三层项目；默认不启用 coverage，通过 pnpm test:coverage 生成覆盖率报告
import { defineConfig } from "vitest/config"
import vue from "@vitejs/plugin-vue"
import { normalizeTestCwd, TIER_TIMEOUTS } from "./vitest.shared.js"

normalizeTestCwd()

export { TIER_TIMEOUTS } from "./vitest.shared.js"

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
              "src/__tests__/integration/mapping-coverage.test.ts",
            ],
          }
        : {}),
    },
  }
}

export default defineConfig({
  plugins: [vue()],
  test: {
    // 子进程密集（e2e / integration 反复起 CLI 与 git）：并发封顶避免 CPU 过载把单文件耗时放大数倍，耗时预算才反映真实成本
    maxWorkers: 4,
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
