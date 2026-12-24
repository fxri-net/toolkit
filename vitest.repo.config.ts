// 仓库契约检查专用配置：只跑仓库文档/概念参考等自检套件，由 verify 的静态步骤单次执行，不进入产品单测默认集合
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

export default defineConfig({
  plugins: [vue()],
  test: {
    name: "repo-checks",
    setupFiles: ["./src/__tests__/setup-temp.ts", "./src/__tests__/setup-prompts.ts"],
    testTimeout: 30000,
    hookTimeout: 15000,
    include: ["src/__tests__/integration/docs-consistency.test.ts", "src/__tests__/integration/concept-reference.test.ts"],
  },
})
