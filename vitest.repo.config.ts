// 仓库契约检查专用配置：只跑仓库文档/概念参考等自检套件，由 verify 的静态步骤单次执行，不进入产品单测默认集合
import { defineConfig } from "vitest/config"
import vue from "@vitejs/plugin-vue"
import { normalizeTestCwd, TIER_TIMEOUTS } from "./vitest.shared.js"

normalizeTestCwd()

export default defineConfig({
  plugins: [vue()],
  test: {
    name: "repo-checks",
    setupFiles: ["./src/__tests__/setup-temp.ts", "./src/__tests__/setup-prompts.ts"],
    testTimeout: TIER_TIMEOUTS.integration.test,
    hookTimeout: TIER_TIMEOUTS.integration.hook,
    include: [
      "src/__tests__/integration/docs-consistency.test.ts",
      "src/__tests__/integration/concept-reference.test.ts",
      "src/__tests__/integration/mapping-coverage.test.ts",
    ],
  },
})
