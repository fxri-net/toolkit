// 计划表 JSON 载荷：工具输出机器数据，agent 取 data.table 在回复中展示一次
export interface PlanPayload {
  table: string
  hash: string
  id: string
  reminder: string
}

const REMINDER = "把 data.table 贴回回复正文一次；不要重复贴表"

export function planPayload(table: string, hash: string, id: string): PlanPayload {
  return { table, hash, id, reminder: REMINDER }
}
