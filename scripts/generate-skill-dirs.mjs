// 项目面技能候选目录表生成器：从 schemas/agents.json 的 projectDir 生成标记块（与 src/skill/project-dirs.ts 的派生同源）
// 用法：node scripts/generate-skill-dirs.mjs [--check] [--self-test]
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { applyBlock } from "./lib/markers.mjs"

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const registryFile = join(root, "schemas", "agents.json")
const START = "<!-- toolkit:skill-dirs:start -->"
const END = "<!-- toolkit:skill-dirs:end -->"
// 中立共识目录：无任一候选目录时的回落落点，恒为首项
const FALLBACK_SKILL_DIR = ".agents/skills"
// 三处展示同一份清单：包内技能说明、文档站配置参考与技能内的离线副本
const TARGET_FILES = ["skills/README.md", "docs/config/skill.md", "skills/fxri-plan-task/references/skill-dirs.generated.md"]
// 首列补注：真源目录与特殊命名目录，其余按目录名直出
const NOTES = new Map([
  [".agents/skills", "（真源）"],
  ["agent/skills", "（Eve）"],
])

/**
 * 从注册表派生候选目录：首项固定为中立共识目录，其余按 targets 的 skillProject 目标路径升序去重。
 * @param {{ targets?: Array<{ path?: string, adapters?: { skillProject?: unknown } }> }} registry schemas/agents.json 内容
 * @return {string[]} 候选目录（仓库根相对）
 */
export function readSkillDirs(registry) {
  const dirs = [FALLBACK_SKILL_DIR]
  for (const target of registry.targets ?? []) {
    if (!target.adapters?.skillProject) continue
    if (typeof target.path === "string" && target.path && !dirs.includes(target.path)) dirs.push(target.path)
  }
  if (dirs.length < 2) throw new Error("注册表未声明任何项目技能目录，候选目录表无从生成")
  return dirs
}

/**
 * 渲染单列目录清单正文（含数量标题，不含标记）。
 * @param {string[]} dirs 候选目录
 * @return {string} 清单正文
 */
export function renderTableBody(dirs) {
  return [
    `**项目面候选目录**（${dirs.length} 个，仅在目录已存在时落壳）：`,
    "",
    ...dirs.map((dir) => `- \`${dir}/\`${NOTES.get(dir) ?? ""}`),
  ].join("\n")
}

// 假现场：派生、去重与单列渲染都在内存中断言，不写盘
function selfTest() {
  const sample = readSkillDirs({
    targets: [
      { path: ".trae/skills", adapters: { skillProject: { type: "shell" } } },
      { path: ".agents/skills", adapters: { skillProject: { type: "source" } } },
      { path: ".trae/skills", adapters: { skillProject: { type: "shell" } } },
      { path: "agent/skills", adapters: { skillProject: { type: "shell" } } },
      { path: "AGENTS.md", adapters: { charterPointer: { type: "block" } } },
    ],
  })
  const body = renderTableBody(sample)
  const ok =
    sample.length === 3 &&
    sample[0] === FALLBACK_SKILL_DIR &&
    sample.includes("agent/skills") &&
    body.includes("（3 个，") &&
    body.includes("- `.agents/skills/`（真源）") &&
    body.includes("- `agent/skills/`（Eve）") &&
    !body.includes("| 候选目录 | 候选目录")
  if (!ok) {
    console.error("⚠️ 候选目录生成器自检失败：单列渲染不符合预期")
    process.exit(1)
  }
  console.log("候选目录生成器自检通过：派生、去重与单列渲染正常")
}

if (process.argv.includes("--self-test")) {
  selfTest()
  process.exit(0)
}

const check = process.argv.includes("--check")
let dirs
try {
  dirs = readSkillDirs(JSON.parse(readFileSync(registryFile, "utf8")))
} catch (error) {
  console.error(`⚠️ ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}
const body = renderTableBody(dirs)
const drifted = []
for (const rel of TARGET_FILES) {
  const file = join(root, rel)
  const current = readFileSync(file, "utf8")
  const next = applyBlock(current, START, END, body)
  if (next === null) {
    console.error(`⚠️ ${rel} 缺少候选目录生成标记 ${START} / ${END}`)
    process.exit(1)
  }
  if (next === current) continue
  if (check) drifted.push(rel)
  else writeFileSync(file, next, "utf8")
}
if (check) {
  if (drifted.length > 0) {
    console.error(`⚠️ 候选目录表与 PROJECT_SKILL_DIRS 不一致：${drifted.join("、")}；运行 node scripts/generate-skill-dirs.mjs 更新`)
    process.exit(1)
  }
  console.log(`候选目录表与单一真源一致（${dirs.length} 个目录）`)
} else {
  console.log(`已生成候选目录表：${dirs.length} 个目录 → ${TARGET_FILES.join("、")}`)
}
