// 任务验收文本模式的尾部提示：未映射与全量门禁提示按项目实际能力输出，跳过项统一附启用指引
import { existsSync } from "node:fs"
import { join } from "node:path"
import { hasLocalBin } from "./verify-task"
import { loadVerifyDeclaration } from "./verify-declaration"

// 项目是否具备全量门禁：声明了静态自检命令，或仓库自带 scripts/verify.mjs
export function hasFullGate(cwd: string): boolean {
  if (existsSync(join(cwd, "scripts", "verify.mjs"))) return true
  return loadVerifyDeclaration(cwd).declaration?.checks.selfCheck !== undefined
}

export function verifyNoticeLines(input: {
  cwd: string
  unmatched: string[]
  steps: Array<{ ok: boolean; detail: string }>
}): string[] {
  const lines: string[] = []
  if (input.unmatched.length > 0 && hasLocalBin(input.cwd, "vitest")) {
    lines.push(`⚠️ 未映射到测试：${input.unmatched.join("、")}（如有测试，请同步补登记）`)
  }
  if (hasFullGate(input.cwd)) {
    lines.push("未覆盖：全量测试回归、全局覆盖率下限与发布构建，由发布前全量门禁校验")
  }
  if (input.steps.some((step) => step.ok && step.detail.startsWith("跳过"))) {
    lines.push("跳过项启用：对应工具安装到项目本地，或在 scripts/task-verify.json 声明仓库检查（写法见任务验收文档）")
  }
  return lines
}
