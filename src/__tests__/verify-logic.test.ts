// 构建触发面：测试文件不触发构建，源码、构建配置与 tsconfig 仍触发
import { describe, expect, it } from "vitest"
import { isTransientFailure, touchesBuild } from "../../scripts/verify-logic.mjs"

describe("verify 构建触发面", () => {
  it("测试文件不触发构建", () => {
    for (const name of ["src/__tests__/trash.test.ts", "src/skills/__tests__/helper.ts", "src/foo.test.ts"]) {
      expect(touchesBuild(name), name).toBe(false)
    }
  })

  it("源码、构建配置与 tsconfig 触发构建", () => {
    for (const name of [
      "src/index.ts",
      "src/trash/store.ts",
      "package.json",
      "pnpm-lock.yaml",
      "tsup.config.ts",
      "tsup.dev.config.ts",
      "tsconfig.json",
      "tsconfig.typecheck.json",
    ]) {
      expect(touchesBuild(name), name).toBe(true)
    }
  })

  it("文档、技能、任务区与脚本不触发构建", () => {
    for (const name of ["docs/cli.md", "skills/README.md", "README.md", ".tasks/active/x.md", "scripts/verify.mjs"]) {
      expect(touchesBuild(name), name).toBe(false)
    }
  })
})

describe("verify 环境抖动判定", () => {
  it("文件占用、权限与超时类错误判为可重试", () => {
    for (const text of [
      "Error: EPERM: operation not permitted, unlink 'docs/.temp/x.js'",
      "EBUSY: resource busy or locked",
      "ETXTBSY: text file is busy",
      "EACCES: permission denied",
      "Error: operation not permitted",
      "Error: resource busy",
      "The process cannot access the file because it is being used by another process",
      "Error: Test timed out in 30000ms.",
    ]) {
      expect(isTransientFailure(text), text).toBe(true)
    }
  })

  it("断言、类型错误与普通失败不重试", () => {
    for (const text of [
      "AssertionError: expected 1 to be 2",
      "error TS2345: Argument of type 'string' is not assignable",
      "✖ 规范一致性检查：缺少小节",
      "",
    ]) {
      expect(isTransientFailure(text), text).toBe(false)
    }
  })
})
