// 门禁豁免：任务档「> 门禁豁免：<检查项>（用户原句「…」）」的解析与校验。
// 默认全阻断；只有用户明确授权、且在任务档留痕时，可豁免项才降为提醒。
import { gateCheckOf, waivableGateIds } from "../gates/registry"

export interface GateWaiver {
  // 检查项标识（见 src/gates/registry.ts）
  id: string
  // 用户授权原句（不含外层「」）
  proof: string
  // 所在行号（1 起）
  line: number
}

export interface GateWaiverProblem {
  line?: number
  id: string
  message: string
}

// 豁免行：全角 / 半角冒号与括号都接受，原句必须用「」包裹，便于与用户原话同口径取证
const WAIVER_RE = /^\s*>\s*门禁豁免\s*[：:]\s*(\S+?)\s*[（(]\s*用户原句\s*「([^」]*)」\s*[）)]\s*$/

// 解析任务档正文中的全部豁免行；不在此处判合法性，交给 validateGateWaivers 统一列出
export function parseGateWaivers(content: string): GateWaiver[] {
  const waivers: GateWaiver[] = []
  content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .forEach((line, index) => {
      const matched = WAIVER_RE.exec(line)
      if (!matched) return
      waivers.push({ id: (matched[1] ?? "").trim(), proof: (matched[2] ?? "").trim(), line: index + 1 })
    })
  return waivers
}

// 校验豁免行：未知检查项、硬门、空原句、重复登记均视为问题，一次列全
export function validateGateWaivers(content: string): { waivers: GateWaiver[]; valid: GateWaiver[]; problems: GateWaiverProblem[] } {
  const waivers = parseGateWaivers(content)
  const valid: GateWaiver[] = []
  const problems: GateWaiverProblem[] = []
  const seen = new Set<string>()
  for (const waiver of waivers) {
    const check = gateCheckOf(waiver.id)
    if (!check) {
      problems.push({ line: waiver.line, id: waiver.id, message: `未知检查项「${waiver.id}」：可选 ${waivableGateIds().join(" / ")}` })
      continue
    }
    if (!check.waivable) {
      problems.push({ line: waiver.line, id: waiver.id, message: `检查项「${check.label}」属硬门，不可豁免：${waiver.id}` })
      continue
    }
    if (!waiver.proof || /^(待补|…|\.\.\.|-|—)$/.test(waiver.proof)) {
      problems.push({ line: waiver.line, id: waiver.id, message: `检查项「${check.label}」的豁免缺少用户原句：补成「用户原句「…」」` })
      continue
    }
    if (seen.has(waiver.id)) {
      problems.push({ line: waiver.line, id: waiver.id, message: `检查项「${check.label}」重复登记豁免：同一项只保留一行` })
      continue
    }
    seen.add(waiver.id)
    valid.push(waiver)
  }
  return { waivers, valid, problems }
}

// 已登记且合法的豁免标识：生成提交尾注与放行检查时使用
export function waivedGateIds(content: string): Set<string> {
  return new Set(validateGateWaivers(content).valid.map((waiver) => waiver.id))
}

// 渲染一行豁免：写入任务档时与服务端解析保持同一形态
export function renderGateWaiver(id: string, proof: string): string {
  return `> 门禁豁免：${id}（用户原句「${proof.trim()}」）`
}

// 写盘前校验 CLI 传入的豁免：不合法直接拒绝，避免把无效行写进任务档
export function assertGateWaivers(waivers: Array<{ id: string; proof: string }>): void {
  const problems: string[] = []
  const seen = new Set<string>()
  for (const waiver of waivers) {
    const check = gateCheckOf(waiver.id)
    if (!check) problems.push(`未知检查项「${waiver.id}」：可选 ${waivableGateIds().join(" / ")}`)
    else if (!check.waivable) problems.push(`检查项「${check.label}」属硬门，不可豁免`)
    else if (!waiver.proof.trim()) problems.push(`检查项「${check.label}」缺少用户原句`)
    else if (seen.has(waiver.id)) problems.push(`检查项「${check.label}」重复登记`)
    else seen.add(waiver.id)
  }
  if (problems.length > 0) throw new Error(problems.join("；"))
}

// CLI 成对参数 → 豁免列表：--waive / --waive-proof 一一对应，数量不一致即拒绝
export function pairWaiverInputs(ids: string[] = [], proofs: string[] = []): Array<{ id: string; proof: string }> {
  if (ids.length !== proofs.length) throw new Error("--waive 与 --waive-proof 须一一对应")
  const waivers = ids.map((id, index) => ({ id: id.trim(), proof: (proofs[index] ?? "").trim() }))
  assertGateWaivers(waivers)
  return waivers
}
