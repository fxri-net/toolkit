// 计划表 JSON 载荷：工具输出机器数据；默认文本输出即展示位，JSON 供机器读取
export interface PlanPayload {
  table: string
  hash: string
  id: string
  notePath: string
  reminder: string
}

const REMINDER = "工具输出用户不可见，必须贴入回复正文；同一计划哈希贴过一次后不再重复打印"

export function planPayload(table: string, hash: string, id: string, notePath: string): PlanPayload {
  return { table, hash, id, notePath, reminder: REMINDER }
}
