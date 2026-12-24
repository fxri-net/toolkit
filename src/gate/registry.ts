// 门禁检查注册表：全部门禁检查项的唯一标识与豁免属性。
// 默认全部阻断；`waivable` 为 true 的检查可在任务档登记用户授权后降为提醒。
// 硬门（正确性 / 安全）永远阻断：交付坏结果不因授权而放行。
export interface GateCheck {
  // 稳定标识：任务档「> 门禁豁免：」与提交尾注 `Gate-Waiver:` 均使用此值
  id: string
  // 中文显示名，用于报错与提醒
  label: string
  // 是否允许按用户授权降为提醒
  waivable: boolean
  // 来源：缺省视为 verify（scripts/verify.mjs 的步骤）；task 为 task 域检查，env 为环境体检，merged 为已并入其它步骤，install 为安装步骤
  source?: "verify" | "task" | "env" | "merged" | "install"
}

export const GATE_CHECKS: readonly GateCheck[] = [
  // 硬门：正确性与安全，授权不改变结果
  { id: "install", label: "安装依赖", waivable: false, source: "install" },
  { id: "typecheck", label: "类型检查", waivable: false },
  { id: "docs-typecheck", label: "文档类型检查", waivable: false },
  { id: "unit-tests", label: "单元测试", waivable: false },
  { id: "coverage", label: "覆盖率门禁", waivable: false },
  { id: "test-budget", label: "测试耗时预算", waivable: true },
  { id: "build", label: "构建", waivable: false },
  { id: "docs-build", label: "文档站构建（死链检查）", waivable: false },
  { id: "cli-smoke", label: "CLI 冒烟", waivable: false },
  { id: "privacy", label: "隐私扫描", waivable: false },
  { id: "destructive-fs", label: "破坏性删除检查", waivable: false },
  { id: "lint", label: "静态检查", waivable: false },
  { id: "skill-live", label: "技能真源一致性", waivable: false, source: "env" },
  { id: "task-structure", label: "任务档结构", waivable: false },
  // 策略门：口径 / 形态 / 一致性，可凭用户授权降为提醒
  { id: "docs-readability", label: "文档可读性（行宽 / 分号 / 体量）", waivable: true },
  { id: "docs-comments", label: "文档注释对齐", waivable: true },
  { id: "docs-generic", label: "通用示例守卫（模板与文档页业务词）", waivable: true },
  { id: "docs-runnable", label: "对外文档可执行性（用户页面命令）", waivable: true },
  { id: "docs-headings", label: "文档标题形态（显示名（标识））", waivable: true },
  { id: "docs-check", label: "文档校验（导航 / 标题 / 产物）", waivable: true },
  { id: "docs-nav", label: "文档站导航与标题", waivable: true, source: "merged" },
  { id: "doc-loss", label: "文档无损（整句比对）", waivable: true },
  { id: "changelog-mirror", label: "CHANGELOG 镜像一致", waivable: true },
  { id: "release-check", label: "发布门禁（release check）", waivable: true },
  { id: "derived-sync", label: "派生内容同步（生成物）", waivable: true },
  { id: "ci-independence", label: "CI 双平台独立性", waivable: true },
  { id: "docs-consistency", label: "仓库契约检查（文档一致性 / 概念参考）", waivable: true },
  { id: "text-form", label: "文本形态（BOM / 行尾 / 末尾换行）", waivable: true },
  { id: "audit", label: "依赖漏洞审计（pnpm audit --prod）", waivable: true },
  { id: "exit-codes", label: "退出码单一真源", waivable: true },
  { id: "order", label: "清单顺序", waivable: true },
  { id: "command-docs", label: "命令总览对照", waivable: true },
  { id: "cli-wording", label: "CLI 文案中英混用", waivable: true },
  { id: "consistency", label: "规范一致性（技能版本 / 用途列 / 触达）", waivable: true },
  { id: "charter-history", label: "演进记录追加位次", waivable: true },
  { id: "skill-lint", label: "技能规范校验", waivable: true },
  { id: "version-markers", label: "版本标记统一两段式", waivable: true },
  { id: "version-deltas", label: "版本增量（跳级 / 重复递增）", waivable: true },
  { id: "commit-archive", label: "提交归档一致性", waivable: true },
  { id: "archive-only-commit", label: "仅归档提交（无交付物）", waivable: true, source: "task" },
  { id: "archive-normalize", label: "归档块归一", waivable: true },
  { id: "archive-placement", label: "归档落位检查", waivable: true },
  { id: "concept-history", label: "概念配套检查（历史完整性）", waivable: true },
  { id: "mapping-tests", label: "映射测试", waivable: true, source: "task" },
  { id: "unregistered-changes", label: "未登记业务改动", waivable: true, source: "task" },
  { id: "carrier-registration", label: "载体登记", waivable: true, source: "task" },
  { id: "plan-lease", label: "计划表租约", waivable: true, source: "task" },
  // 计划表硬门：列结构、整表预建档与任务档一致；归属按「计划 + 标题」判定，不再有全局最新指针
  { id: "plan-schema", label: "计划表列结构", waivable: false },
  { id: "plan-prefiling", label: "整表预建档", waivable: false, source: "task" },
  { id: "plan-consistency", label: "计划表与任务档一致性", waivable: false, source: "task" },
]

const BY_ID = new Map(GATE_CHECKS.map((check) => [check.id, check]))

// 按标识取检查项；未登记返回 undefined，调用方据此报「未知检查项」
export function gateCheckOf(id: string): GateCheck | undefined {
  return BY_ID.get(id)
}

// 可豁免检查的标识清单：任务档与提交尾注校验共用
export function waivableGateIds(): string[] {
  return GATE_CHECKS.filter((check) => check.waivable).map((check) => check.id)
}
