// 计划表 JSON 载荷：工具输出机器数据；默认文本输出即展示位，JSON 供机器读取
export interface PlanPayload {
  table: string
  hash: string
  id: string
  reminder: string
}

const REMINDER = "本输出即展示；必要时在回复末尾复述，其后不再调工具"

export function planPayload(table: string, hash: string, id: string): PlanPayload {
  return { table, hash, id, reminder: REMINDER }
}
