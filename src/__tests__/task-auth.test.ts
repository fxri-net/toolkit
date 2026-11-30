// 开工凭据单一校验器：有效值、代码块跳过、写入与替换
import { describe, expect, it } from "vitest"
import { startProofHint, hasValidStartProof, isValidStartProofValue, readStartProof, renderStartProof, setStartProofInBody } from "../tasks/auth"

describe("开工凭据校验器", () => {
  it("有效值仅接受用户原句与无需执行", () => {
    expect(isValidStartProofValue("用户原句「执行」")).toBe(true)
    expect(isValidStartProofValue("无需执行（仅评估/记录）")).toBe(true)
    expect(isValidStartProofValue("（待补）")).toBe(false)
    expect(isValidStartProofValue("")).toBe(false)
    expect(isValidStartProofValue("用户原句执行")).toBe(false)
    expect(isValidStartProofValue("用户原句「」")).toBe(false)
    expect(isValidStartProofValue("用户原句「…」")).toBe(false)
  })

  it("读取首个开工凭据并跳过代码块", () => {
    const body = ["# t", "", "```", "> 开工凭据：用户原句「示例」", "```", "", "> 开工凭据：用户原句「真实」"].join("\n")
    expect(readStartProof(body)).toEqual({ line: 7, value: "用户原句「真实」", valid: true })
    expect(hasValidStartProof(body)).toBe(true)
    expect(hasValidStartProof("```\n> 开工凭据：用户原句「示例」\n```")).toBe(false)
  })

  it("渲染裸原句与无需执行", () => {
    expect(renderStartProof("执行")).toBe("> 开工凭据：用户原句「执行」")
    expect(renderStartProof("用户原句「执行」")).toBe("> 开工凭据：用户原句「执行」")
    expect(renderStartProof("无需执行（仅评估/记录）")).toBe("> 开工凭据：无需执行（仅评估/记录）")
    expect(() => renderStartProof("（待补）")).toThrow("待补")
    expect(() => renderStartProof("用户原句「…」")).toThrow("格式无效")
    expect(() => renderStartProof("  ")).toThrow("不能为空")
  })

  it("写入时优先替换已有行，否则插在需求来源行之后", () => {
    const replaced = setStartProofInBody("# t\n\n> 需求来源：用户原句「方案」\n> 开工凭据：用户原句「旧」\n", "执行")
    expect(replaced).toContain("> 开工凭据：用户原句「执行」")
    expect(replaced).not.toContain("用户原句「旧」")

    const inserted = setStartProofInBody("# t\n\n> 需求来源：用户原句「方案」\n", "执行")
    const lines = inserted.split("\n")
    expect(lines.indexOf("> 开工凭据：用户原句「执行」")).toBe(lines.indexOf("> 需求来源：用户原句「方案」") + 1)
  })

  it("旧字段名不再被接受", () => {
    // 旧名「执行授权」已废弃且不做兼容：不识别即视为缺凭据
    const legacy = "# t\n\n> 执行授权：用户原句「执行」\n"
    expect(readStartProof(legacy).line).toBeNull()
    expect(hasValidStartProof(legacy)).toBe(false)
    // 旧字段「授权」也不再被识别为需求来源，写入时插到 H1 之后
    const legacyOrigin = "# t\n\n> 授权：用户原句「方案」\n"
    expect(setStartProofInBody(legacyOrigin, "执行").split("\n").indexOf("> 开工凭据：用户原句「执行」")).toBe(1)
  })

  it("提示带任务唯一键且不含占位符", () => {
    const hint = startProofHint("20261130-唐启云-任务")
    expect(hint).toContain("toolkit task update 20261130-唐启云-任务 --start-proof")
    expect(hint).not.toContain("…")
  })
})
