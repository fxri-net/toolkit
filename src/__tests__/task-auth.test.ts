// 执行授权单一校验器：有效值、代码块跳过、写入与替换
import { describe, expect, it } from "vitest"
import { execAuthHint, hasValidExecAuth, isValidExecAuthValue, readExecAuth, renderExecAuth, setExecAuthInBody } from "../tasks/auth"

describe("执行授权校验器", () => {
  it("有效值仅接受用户原句与无需执行", () => {
    expect(isValidExecAuthValue("用户原句「执行」")).toBe(true)
    expect(isValidExecAuthValue("无需执行（仅评估/记录）")).toBe(true)
    expect(isValidExecAuthValue("（待补）")).toBe(false)
    expect(isValidExecAuthValue("")).toBe(false)
    expect(isValidExecAuthValue("用户原句执行")).toBe(false)
    expect(isValidExecAuthValue("用户原句「」")).toBe(false)
    expect(isValidExecAuthValue("用户原句「…」")).toBe(false)
  })

  it("读取首个执行授权并跳过代码块", () => {
    const body = ["# t", "", "```", "> 执行授权：用户原句「示例」", "```", "", "> 执行授权：用户原句「真实」"].join("\n")
    expect(readExecAuth(body)).toEqual({ line: 7, value: "用户原句「真实」", valid: true })
    expect(hasValidExecAuth(body)).toBe(true)
    expect(hasValidExecAuth("```\n> 执行授权：用户原句「示例」\n```")).toBe(false)
  })

  it("渲染裸原句与无需执行", () => {
    expect(renderExecAuth("执行")).toBe("> 执行授权：用户原句「执行」")
    expect(renderExecAuth("用户原句「执行」")).toBe("> 执行授权：用户原句「执行」")
    expect(renderExecAuth("无需执行（仅评估/记录）")).toBe("> 执行授权：无需执行（仅评估/记录）")
    expect(() => renderExecAuth("（待补）")).toThrow("待补")
    expect(() => renderExecAuth("用户原句「…」")).toThrow("格式无效")
    expect(() => renderExecAuth("  ")).toThrow("不能为空")
  })

  it("写入时优先替换已有行，否则插在授权行之后", () => {
    const replaced = setExecAuthInBody("# t\n\n> 授权：用户原句「方案」\n> 执行授权：用户原句「旧」\n", "执行")
    expect(replaced).toContain("> 执行授权：用户原句「执行」")
    expect(replaced).not.toContain("用户原句「旧」")

    const inserted = setExecAuthInBody("# t\n\n> 授权：用户原句「方案」\n", "执行")
    const lines = inserted.split("\n")
    expect(lines.indexOf("> 执行授权：用户原句「执行」")).toBe(lines.indexOf("> 授权：用户原句「方案」") + 1)
  })

  it("提示带任务唯一键且不含占位符", () => {
    const hint = execAuthHint("20261130-唐启云-任务")
    expect(hint).toContain("toolkit task update 20261130-唐启云-任务 --exec-auth")
    expect(hint).not.toContain("…")
  })
})
