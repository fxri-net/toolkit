// 测试环境提示层守门：未显式 mock 时禁止调用真实交互提示，避免等待 stdin 到超时
import { vi } from "vitest"

// 真实 inquirer 提示被误触时立即抛错，各方法共用同一诊断前缀
function blocked(name: string): never {
  throw new Error(`测试中不得调用真实交互提示（${name}）：请 mock ../../prompts 或使用 prompt 适配器`)
}

vi.mock("@inquirer/prompts", () => ({
  select: () => blocked("select"),
  checkbox: () => blocked("checkbox"),
  input: () => blocked("input"),
  confirm: () => blocked("confirm"),
  number: () => blocked("number"),
  password: () => blocked("password"),
  search: () => blocked("search"),
  editor: () => blocked("editor"),
  expand: () => blocked("expand"),
  // 与 inquirer Separator 形态一致：分组标题行带 type 与 separator 文本
  Separator: class Separator {
    type = "separator"
    separator: string
    constructor(separator = "") {
      this.separator = separator
    }
  },
}))
