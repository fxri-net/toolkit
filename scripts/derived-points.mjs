// 派生点清单：源头改动后必须同步的派生产物与同步方式
// 生成器条目只在本文件维护：check-derived 用它做复检与自动修复，verify 只挂 check-derived（C-48）
// 人工确认项只做提示、不改变退出码：可靠推导不出的部分交给提示，阻断交给门禁

// 可由源头确定性生成的派生文件：无参数即写模式落盘，带 --check 只验漂移
export const GENERATORS = [
  { id: "docs-rules", label: "文档规则产物同步", script: "scripts/generate-docs-rules.mjs" },
  { id: "concepts-doc", label: "概念清单详情同步", script: "scripts/generate-concepts-doc.mjs" },
  { id: "upgrade-table", label: "升级页命令对照同步", script: "scripts/generate-upgrade-table.mjs" },
  { id: "skill-dirs", label: "技能候选目录同步", script: "scripts/generate-skill-dirs.mjs" },
  { id: "env-table", label: "环境变量清单同步", script: "scripts/generate-env-table.mjs" },
  { id: "exit-codes", label: "退出码文档同步", script: "scripts/generate-exit-codes.mjs" },
]

// 无法由源头可靠推导的派生点：按改动面给出提示与同步命令
export const HINTS = [
  {
    id: "skill-version",
    // 技能正文改动：版本双写位、两张技能表与 CLI 快照都要跟
    match: (path) => /^skills\/[^/]+\/(SKILL\.md|references\/.+\.md|assets\/.+)$/.test(path),
    message: "技能内容变更：版本双写位、两张技能表与 cli-golden 快照需同步",
    command: "toolkit skill bump <技能名> patch",
  },
  {
    id: "concept-reference",
    // 概念目录改动：参考实现登记与概念页都要跟
    match: (path) => path === "concepts/catalog.json",
    message: "概念目录变更：参考实现登记与概念页需同步",
    command: "同步 concepts/reference.json，并运行 pnpm sync:concepts-doc",
  },
]

// 对外可见面：这些路径发生改动时，应同时附带一条变更说明
const BEHAVIOR_PREFIXES = ["src/", "templates/", "skills/", "concepts/", "docs/"]
const BEHAVIOR_FILES = ["README.md", "SPEC.md"]
// 生成物与测试不参与：测试在下方按 __tests__ 排除，变更日志由发版生成
const BEHAVIOR_EXEMPT_FILES = ["docs/changelog.md"]
const BEHAVIOR_EXEMPT_PREFIXES = ["docs/changelog/"]

/**
 * 按改动面收集人工确认项。
 * @param {string[]} changed 改动文件（仓库根相对）
 * @param {string[]} added 新增文件（含未跟踪）
 * @return {Array<{id: string, message: string, command: string}>} 去重后的提示项
 */
export function collectHints(changed, added) {
  const hints = []
  const seen = new Set()
  for (const path of changed) {
    for (const hint of HINTS) {
      if (seen.has(hint.id) || !hint.match(path)) continue
      seen.add(hint.id)
      hints.push(hint)
    }
  }
  // 新增文档页要登记导航、两份索引与页内引用，检查入口是 docs check
  if (!seen.has("docs-page") && added.some((path) => /^docs\/.+\.md$/.test(path))) {
    hints.push({ id: "docs-page", message: "新增文档页：导航、两份索引与页内引用需登记", command: "toolkit docs check" })
  }
  return hints
}

/**
 * 判断是否缺变更说明：触及对外行为面却没有任何变更说明文件改动。
 * @param {string[]} changed 改动文件（仓库根相对）
 * @return {boolean} true 表示缺变更说明
 */
export function missingChangeNote(changed) {
  if (changed.some((path) => /^\.changeset\/.+\.md$/.test(path))) return false
  return changed.some((path) => {
    if (path.includes("__tests__/")) return false
    if (BEHAVIOR_EXEMPT_FILES.includes(path) || BEHAVIOR_EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))) return false
    return BEHAVIOR_FILES.includes(path) || BEHAVIOR_PREFIXES.some((prefix) => path.startsWith(prefix))
  })
}
