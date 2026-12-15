// 任务状态
export type TaskStatus = "待办" | "进行中" | "已完成" | "阻塞" | "已放弃" | "搁置"

// 全部合法状态（check 校验与 CLI --status 过滤共用）；新值一律追加在末尾——
// 本表顺序会进入 --status 非法值告警与 help 文案，重排会波及既有快照，展示顺序由 STATUS_ORDER 负责
export const ALL_STATUSES: TaskStatus[] = ["待办", "进行中", "已完成", "阻塞", "已放弃", "搁置"]

// 每个状态的语义分类维度：新增状态必须在此补齐一行，否则 Record<TaskStatus,…> 编译失败
interface StatusTraits {
  // 终结态：可归档
  terminal: boolean
  // 已开工且仍在推进：计划结构只约束这些状态
  inFlight: boolean
  // 拥有未提交交付物改动：共用文件认领与提交冲突判定用（含已完成未提交）
  ownsDirty: boolean
  // 未开工：不应有交付物改动
  unstarted: boolean
  // 活跃统计：计入平均滞留等活跃集合
  open: boolean
}

// 状态分类单一真源：所有分类都由本表派生，业务模块禁止再内联状态字面量集合
const STATUS_TRAITS = {
  待办: { terminal: false, inFlight: false, ownsDirty: false, unstarted: true, open: true },
  进行中: { terminal: false, inFlight: true, ownsDirty: true, unstarted: false, open: true },
  已完成: { terminal: true, inFlight: false, ownsDirty: true, unstarted: false, open: false },
  阻塞: { terminal: false, inFlight: true, ownsDirty: true, unstarted: false, open: true },
  已放弃: { terminal: true, inFlight: false, ownsDirty: false, unstarted: false, open: false },
  搁置: { terminal: false, inFlight: false, ownsDirty: false, unstarted: true, open: false },
} as const satisfies Record<TaskStatus, StatusTraits>

// 按分类维度派生具名集合，保持 ALL_STATUSES 的声明顺序
function byTrait(pick: (traits: StatusTraits) => boolean): TaskStatus[] {
  return ALL_STATUSES.filter((status) => pick(STATUS_TRAITS[status]))
}

// 已终结状态（可归档）
export const DONE_STATUSES = byTrait((traits) => traits.terminal)
// 执行态：计划结构只约束这些状态
export const IN_FLIGHT_STATUSES = byTrait((traits) => traits.inFlight)
// 未开工：不应有交付物改动
export const UNSTARTED_STATUSES = byTrait((traits) => traits.unstarted)
// 拥有未提交交付物改动：共用文件认领方可认领这些状态的任务
export const DIRTY_OWNER_STATUSES = byTrait((traits) => traits.ownsDirty)
// 活跃统计：排除终结态与搁置
export const OPEN_STATUSES = byTrait((traits) => traits.open)

// 展示占位：owner / status / scope 未填时统一显示该值，避免各展示处各写一份字面量
export const UNLABELED = "未标注"

// 终端分组与看板汇总的展示顺序：含 UNLABELED 占位，须覆盖 ALL_STATUSES 全部取值
export const STATUS_ORDER: string[] = ["待办", "进行中", "阻塞", "搁置", "已完成", "已放弃", UNLABELED]

// 任务 frontmatter 元数据
export interface TaskFrontmatter {
  owner: string
  status: TaskStatus
  created: string
  updated: string
  completed: string
  depends_on: string[]
  scope: string
}

// TaskFrontmatter 的全部字段名（解析层据此识别自定义扩展字段；增删字段时须同步本表）
export const FRONTMATTER_KEYS: readonly (keyof TaskFrontmatter)[] = ["owner", "status", "created", "updated", "completed", "depends_on", "scope"]

// 任务
export interface Task {
  file: string
  name: string
  date: string
  title: string
  frontmatter: TaskFrontmatter
  body: string
}

// 归档文件里的任务块
export interface ArchiveBlock {
  block: string
  completed: string
}

// 归档结果
export interface ArchiveResult {
  archived: number
  skipped: string[]
  warnings: string[]
  // 因用户原话 / 意图判定未补齐而未归档的任务：调用方据此置失败退出码
  blocked?: string[]
  // 本次真正写盘成功的任务块（键与渲染后的归档正文）：归档命令据此逐任务产出简报
  archivedTasks?: Array<{ key: string; block: string }>
}

// 归档选项
export interface ArchiveOptions {
  // 预演：只预览归档动作，不写文件、不删除 active 任务
  dryRun?: boolean
  // 软告警开关：是否打印告警（日期漂移、重复归档等），默认 true
  warn?: boolean
  // 只归档指定任务（唯一键）；缺省归档全部终结态任务
  task?: string
  // 验收戳读取目录：默认 process.cwd()，测试传临时目录以隔离仓库缓存
  cwd?: string
}

// ---- 任务查询 / 导入导出（1.4.0）----

// 查询视图：待完成 / 已归档 / 合并
export type TaskView = "active" | "archived" | "all"

// 统一任务行（覆盖待完成与已归档，供终端展示与导出）
export interface TaskRow {
  view: "待完成" | "已归档"
  title: string
  status: string
  owner: string
  scope: string
  // 创建日期（active，YYYYMMDD）
  created: string
  // 更新日期（active，YYYYMMDD）
  updated: string
  // 完成时间（YYYY-MM-DD HH:mm:ss，可为空；历史分钟精度读取时补 :00）
  completed: string
  // 依赖（active）
  depends: string[]
  // 来源文件（相对 .tasks 的路径）
  file: string
  // 批次（解析正文「> 批次：第 N 批…」行；缺省未分批）
  batch?: string
  // 搁置天数（仅待完成视图中 status 为搁置且可计算时给出；按正文「搁置日期」计算）
  heldDays?: number
  // 搁置天数是否取自 frontmatter updated 的近似值（正文缺「搁置日期」时）
  heldDaysApprox?: boolean
}

// 过滤条件
export interface TaskFilter {
  // 负责人（支持逗号多值精确匹配）
  owner?: string | string[]
  // 范围（CLI 逗号多值输入；命中任务范围任一段——存储以半角加号分隔多值，如 web+server）
  scope?: string | string[]
  status?: string[]
  // 单日（YYYY-MM-DD，与 since/until 互斥）
  date?: string
  since?: string
  until?: string
}

// 汇总统计（四类分布口径统一，看板与 stats 共用；byScope / byBatch 为后加字段，允许旧调用方缺省）
export interface TaskSummary {
  total: number
  byStatus: Record<string, number>
  byOwner: Record<string, number>
  byScope?: Record<string, number>
  byBatch?: Record<string, number>
}

// 导入目标
export type ImportTarget = "active" | "archive"

// 导入选项
export interface ImportOptions {
  // 行内缺负责人/范围时的默认值
  owner?: string
  scope?: string
  // 导入目标：active（默认，生成待完成任务）或 archive（直接写归档）
  target?: ImportTarget
  // 预演：只打印将创建的清单，不落盘
  dryRun?: boolean
  // 自定义表头列映射：列名 -> 标准字段（优先级高于内置别名表）
  importColumns?: Record<string, string>
  // 来源格式：从标准输入读取或扩展名不可用时显式指定
  format?: "csv" | "xlsx" | "json"
  // 同名任务文件冲突策略：rename 追加序号（默认）/ skip 跳过
  onConflict?: "rename" | "skip"
}

// 导入结果
export interface ImportResult {
  created: number
  skipped: number
  warnings: string[]
  dryRun: boolean
}
