// 任务区目录常量：默认位置、旧默认位置与只读兼容移除版本（配置、初始化、迁移与脚本共用单源）
export const DEFAULT_TASK_DIR = ".toolkit/task"
export const LEGACY_TASK_DIR = ".tasks"
export const LEGACY_TASK_REMOVE_RELEASE = "2.1"

// 任务目录入参：单目录保持原行为，多个目录用于默认场景下的新旧只读合并视图
export type TaskDirInput = string | readonly string[]

// 归一任务目录入参：空数组按未传处理，保持调用方原始顺序（新目录在前、旧目录在后）
export function asTaskDirs(input: TaskDirInput | undefined): string[] {
  if (input === undefined) return [DEFAULT_TASK_DIR]
  if (typeof input === "string") return [input]
  return input.length > 0 ? [...input] : [DEFAULT_TASK_DIR]
}
