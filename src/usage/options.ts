// usage 选项元数据单一真源：值、中文标签与说明集中登记，类型、枚举、标签与提示由此派生
// 机器值保持稳定（事件 schema / JSON / 配置键），中文标签只服务人读文案

// 单个选项定义：value 为机器值，label 为人读中文名，description 为一行影响面说明
export interface UsageOptionDef<T extends string = string> {
  value: T
  label: string
  description: string
}

// 技能来源：内置（包内随包分发）、第三方（toolkit 登记的外部来源）、未托管、未知
export const USAGE_SOURCE_OPTIONS = [
  { value: "toolkit-first-party", label: "内置", description: "toolkit 包内随包分发的技能" },
  { value: "toolkit-third-party", label: "第三方", description: "toolkit 登记的外部来源技能" },
  { value: "unmanaged", label: "未托管", description: "Agent 目录里存在、不由 toolkit 管理的技能" },
  { value: "unknown", label: "未知", description: "来源无法判定" },
] as const satisfies readonly UsageOptionDef[]

// 采集通道：规则上报与 Agent Hook 二选一，避免同一调用被记两次
export const USAGE_CHANNEL_OPTIONS = [
  { value: "rule", label: "全局规则上报", description: "不依赖 Agent 配置，需把规则复制进全局规则" },
  { value: "hook", label: "Agent Hook", description: "自动触发，写入各 Agent 的配置文件" },
] as const satisfies readonly UsageOptionDef[]

// 技能统计范围：全部 / 仅名单 / 排除名单 / 不采集
export const USAGE_SKILL_MODE_OPTIONS = [
  { value: "none", label: "不采集", description: "只记录开关状态，不写技能名与参数" },
  { value: "all", label: "全部采集", description: "记录所有已开启来源的技能事件" },
  { value: "include", label: "仅名单", description: "仅记录名单内的技能，其余忽略" },
  { value: "exclude", label: "排除名单", description: "记录名单外的技能，用于屏蔽噪声" },
] as const satisfies readonly UsageOptionDef[]

// 事件文件轮转：按月 / 按大小 / 不轮转
export const USAGE_ROTATION_OPTIONS = [
  { value: "monthly", label: "按月", description: "每月新建事件文件，便于归档" },
  { value: "size", label: "按大小", description: "单文件超过上限即切分，适合高频使用" },
  { value: "none", label: "不轮转", description: "全部写入同一文件，便于整体导出" },
] as const satisfies readonly UsageOptionDef[]

export type UsageSkillSource = (typeof USAGE_SOURCE_OPTIONS)[number]["value"]
export type UsageChannel = (typeof USAGE_CHANNEL_OPTIONS)[number]["value"]
export type UsageSkillMode = (typeof USAGE_SKILL_MODE_OPTIONS)[number]["value"]
export type UsageRotation = (typeof USAGE_ROTATION_OPTIONS)[number]["value"]

// 选项值列表：按登记顺序返回，供枚举校验与 schema 对齐
export function optionValues<T extends string>(options: readonly UsageOptionDef<T>[]): T[] {
  return options.map((item) => item.value)
}

// 标签映射：值 → 中文标签，供按值查表
export function optionLabels<T extends string>(options: readonly UsageOptionDef<T>[]): Record<T, string> {
  return Object.fromEntries(options.map((item) => [item.value, item.label])) as Record<T, string>
}

// 取单个标签：未知取值原样返回，避免把写错的配置悄悄吞掉
export function optionLabel<T extends string>(options: readonly UsageOptionDef<T>[], value: string): string {
  return options.find((item) => item.value === value)?.label ?? value
}

// 取单个说明：未知取值返回空串
export function optionDescription<T extends string>(options: readonly UsageOptionDef<T>[], value: string): string {
  return options.find((item) => item.value === value)?.description ?? ""
}

// 取单个选项的「中文（原值）」文案：未知取值原样返回，供配置摘要与切换回显使用
export function optionText<T extends string>(options: readonly UsageOptionDef<T>[], value: string): string {
  const item = options.find((entry) => entry.value === value)
  return item ? `${item.label}（${item.value}）` : value
}

// 可选值提示：统一「中文（原值）」写法，帮助与报错共用
export function optionChoicesText<T extends string>(options: readonly UsageOptionDef<T>[]): string {
  return options.map((item) => `${item.label}（${item.value}）`).join(" / ")
}
