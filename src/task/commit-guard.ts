// 提交并发的基线守卫：把推进检测与父提交校验拆成纯函数，便于直接覆盖并发分支
export function advanceBase(headAtStart: string, current: string, attempt: number): string | null {
  if (attempt >= 1) {
    throw new Error(`HEAD 在准备提交期间被其他会话推进（${headAtStart.slice(0, 8)} → ${current.slice(0, 8)}）：本次未提交，请重试`)
  }
  return current !== "" ? current : null
}

export function assertParentUnchanged(expected: string, parent: string): void {
  if (parent !== expected) {
    throw new Error(`提交基线已变化（期望 ${expected.slice(0, 8)}、实际父提交 ${parent.slice(0, 8)}）：可能有并发提交，请核对后重新提交`)
  }
}
