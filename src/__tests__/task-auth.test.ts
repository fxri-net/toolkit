// 开工凭据单一校验器：有效值、代码块跳过、写入与替换
import { describe, expect, it } from "vitest"
import {
  startProofHint,
  hasValidStartProof,
  hasExecutionStartProof,
  isExecutionStartProofValue,
  isValidStartProofValue,
  readStartProof,
  readExecutionIntent,
  renderStartProof,
  setStartProofInBody,
  setExecutionIntentInBody,
  classifyStartProof,
} from "../tasks/auth"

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

  it("只接受明确执行意图，方案评价与模糊应答不算", () => {
    expect(isValidStartProofValue("用户原句「方案可以，定稿」")).toBe(false)
    expect(isValidStartProofValue("用户原句「接受方案」")).toBe(false)
    expect(isValidStartProofValue("用户原句「好的」")).toBe(false)
    expect(isValidStartProofValue("用户原句「可以」")).toBe(false)
    expect(isValidStartProofValue("用户原句「先别执行」")).toBe(false)
    expect(isValidStartProofValue("用户原句「方案可以，执行吧」")).toBe(true)
    expect(isValidStartProofValue("用户原句「继续，按计划执行」")).toBe(true)
    expect(isExecutionStartProofValue("用户原句「执行」")).toBe(true)
    expect(isExecutionStartProofValue("无需执行（仅评估/记录）")).toBe(false)
    expect(hasExecutionStartProof("> 开工凭据：用户原句「执行」")).toBe(true)
    expect(hasExecutionStartProof("> 开工凭据：无需执行（仅评估/记录）")).toBe(false)
  })

  it("多行凭据只采纳第一条，不能用后补合法行绕过", () => {
    const body = "> 开工凭据：用户原句「方案可以，定稿」\n> 开工凭据：用户原句「执行」"
    expect(readStartProof(body).valid).toBe(false)
    expect(hasValidStartProof(body)).toBe(false)
  })

  it("读取首个开工凭据并跳过代码块", () => {
    const body = ["# t", "", "```", "> 开工凭据：用户原句「示例」", "```", "", "> 开工凭据：用户原句「开始执行」"].join("\n")
    expect(readStartProof(body)).toEqual({ line: 7, value: "用户原句「开始执行」", valid: true })
    expect(hasValidStartProof(body)).toBe(true)
    expect(hasValidStartProof("```\n> 开工凭据：用户原句「示例」\n```")).toBe(false)
  })

  it("渲染裸原句与无需执行", () => {
    expect(renderStartProof("执行")).toBe("> 开工凭据：用户原句「执行」")
    expect(renderStartProof("用户原句「执行」")).toBe("> 开工凭据：用户原句「执行」")
    expect(renderStartProof("无需执行（仅评估/记录）")).toBe("> 开工凭据：无需执行（仅评估/记录）")
    expect(() => renderStartProof("（待补）")).toThrow("待补")
    expect(() => renderStartProof("用户原句「…」")).toThrow("缺少明确执行意图")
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

describe("开工凭据：执行意图跨语言", () => {
  it("任意语言原句配「执行意图：执行」即放行", () => {
    for (const sentence of ["empezar", "開始する", "ابدأ", "commencer", "执行"]) {
      expect(renderStartProof(sentence, "执行"), sentence).toBe(`> 开工凭据：用户原句「${sentence}」`)
      const body = `> 开工凭据：用户原句「${sentence}」\n> 执行意图：执行`
      expect(hasExecutionStartProof(body), sentence).toBe(true)
      expect(hasValidStartProof(body), sentence).toBe(true)
    }
  })

  it("无需执行意图只用于无执行动作的任务", () => {
    const body = "> 开工凭据：无需执行（仅评估/记录）\n> 执行意图：无需执行"
    expect(hasValidStartProof(body)).toBe(true)
    expect(hasExecutionStartProof(body)).toBe(false)
    expect(renderStartProof("仅评估", "无需执行")).toBe("> 开工凭据：无需执行（仅评估/记录）")
  })

  it("需求句配执行意图也不放行", () => {
    for (const sentence of ["保证稳定展示", "变更集全部算patch", "排查并修复误删", "修复 X"]) {
      const body = `> 开工凭据：用户原句「${sentence}」\n> 执行意图：执行`
      expect(hasValidStartProof(body), sentence).toBe(false)
      expect(() => renderStartProof(sentence, "执行"), sentence).toThrow("需求句")
    }
    expect(hasValidStartProof("> 开工凭据：用户原句「执行」\n> 执行意图：执行")).toBe(true)
    expect(hasValidStartProof("> 开工凭据：用户原句「empezar」\n> 执行意图：执行")).toBe(true)
  })

  it("无执行意图时回退旧词族", () => {
    expect(readStartProof("> 开工凭据：用户原句「执行」").valid).toBe(true)
    expect(readStartProof("> 开工凭据：用户原句「方案可以，定稿」").valid).toBe(false)
    expect(hasExecutionStartProof("> 开工凭据：用户原句「继续」")).toBe(true)
  })

  it("执行意图与开工凭据并列写入，非法意图直接拒绝", () => {
    const body = setStartProofInBody("# t\n\n> 需求来源：用户原句「方案」\n", "empezar", "执行")
    const lines = body.split("\n")
    expect(lines.indexOf("> 开工凭据：用户原句「empezar」")).toBe(lines.indexOf("> 需求来源：用户原句「方案」") + 1)
    expect(lines.indexOf("> 执行意图：执行")).toBe(lines.indexOf("> 开工凭据：用户原句「empezar」") + 1)
    expect(readExecutionIntent(body).value).toBe("执行")
    expect(setExecutionIntentInBody(body, "无需执行")).toContain("> 执行意图：无需执行")
    expect(() => renderStartProof("x", "执行吧")).toThrow("非法执行意图")
  })
})

describe("开工凭据：句子类型与开工词族", () => {
  const ok = (s: string) => isValidStartProofValue(`用户原句「${s}」`)
  const kind = (s: string) => classifyStartProof(`用户原句「${s}」`)

  it("只放行闸门肯定答复，需求 / 交付指令不再因动作词放行", () => {
    expect(ok("【1、3】做掉")).toBe(true)
    expect(ok("按你推荐方案来")).toBe(true)
    expect(ok("go ahead")).toBe(true)
    expect(ok("搞定，开整")).toBe(true)
    expect(ok("修复 C-57 的语义长度提示")).toBe(false)
    expect(ok("先处理 CLI 边界修正任务")).toBe(false)
    expect(ok("fix X")).toBe(false)
    expect(ok("保证稳定展示")).toBe(false)
    expect(ok("变更集全部算patch")).toBe(false)
    expect(ok("排查并修复误删")).toBe(false)
    expect(ok("收尾，发版，推送")).toBe(false)
    expect(ok("收尾，发版，推送，执行")).toBe(true)
    expect(ok("ship it")).toBe(false)
    expect(ok("把未提交的内容全部撤掉，回归任务态重新做")).toBe(false)
  })

  it("疑问 / 请求方案 / 陈述愿望 / 只读规划 / 评价 / 否定都拒绝", () => {
    expect(ok("方案定好了，现在开始合适吗")).toBe(false)
    expect(kind("方案定好了，现在开始合适吗").category).toContain("疑问")
    expect(ok("我想要修复 X，你出个方案")).toBe(false)
    expect(kind("我想要修复 X，你出个方案").category).toContain("愿望")
    expect(ok("方案可以，全部接受，落档，复核任务，确保符合项目相关规范，列总计划表")).toBe(false)
    expect(kind("方案可以，全部接受，落档，复核任务，确保符合项目相关规范，列总计划表").category).toContain("只读")
    expect(ok("方案可以，定稿")).toBe(false)
    expect(ok("先别发版")).toBe(false)
    expect(kind("先别发版").category).toContain("否定")
    expect(ok("你能理解我的意思吗")).toBe(false)
  })

  it("评价后仍须有明确开工答复，需求动词不算", () => {
    expect(ok("方案可以，全部接受，修复 X")).toBe(false)
    expect(ok("方案可以，检查并修复")).toBe(false)
    expect(ok("方案可以，执行")).toBe(true)
  })

  it("未命中词族返回需确认，不静默拒绝", () => {
    expect(kind("混合方案（推荐），默认推荐不强制").kind).toBe("needsConfirmation")
  })

  it("真实语料回归：只把闸门肯定答复当开工凭据", () => {
    const accepted = [
      "好的，执行吧",
      "按你推荐方案来",
      "【1、3】做掉",
      "全部开始",
      "执行",
      "搞定，开整",
    ]
    for (const proof of accepted) expect(ok(proof), proof).toBe(true)

    const rejected = [
      "把未提交的内容全部撤掉，回归任务态重新做",
      "针对环境抖动问题，在 verify 中增加重试机制",
      "1.先立一条 C-<n> 规范",
      "全部更新（推荐）",
      "按最优解为搜索索引建立体积预算",
      "修复 C-57 的语义长度提示",
      "按这个方案修复 completedSeconds 并更新测试用例",
      "修复那 5 处文档可读性错误",
      "先处理 CLI 边界修正任务",
      "1.好的，补上清理逻辑并测试",
      "这个问题挺重要的，要先解决",
      "先修复配置写入器的换行问题",
      "加豁免，然后顺手更新",
      "先固化流程修正任务",
      "保证稳定展示",
      "变更集全部算patch",
      "排查并修复误删",
    ]
    for (const proof of rejected) expect(ok(proof), proof).toBe(false)
  })

  it("渲染时按类别拒绝并提示", () => {
    expect(() => renderStartProof("我想要修复 X，你出个方案")).toThrow("陈述愿望")
    expect(() => renderStartProof("混合方案（推荐），默认推荐不强制")).toThrow("未命中开工词族")
  })
})
