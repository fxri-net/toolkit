// 仓库自检：清单顺序（C-70 按面定序）
// 只服务本仓库（不属产品能力）：node 直跑，由 scripts/verify.mjs 统一挂载
// 校验对象：命令注册表、命令总览、能力矩阵、技能表两处、概念目录、概念页、载体索引
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { checkAscending, checkConceptOrder, checkRegistryOrder, checkSameOrder } from "./order-logic.mjs"
import { ORDER_POLICY } from "./order-policy.mjs"
import { runOrderFix } from "./order-fix.mjs"

const root = process.cwd()
const errors = []

// --list：打印排序台账，豁免面（manual）与生成面（generated）同样可见
if (process.argv.includes("--list")) {
  console.log("排序台账（面 | 维度 | 校验 | 依据）：")
  for (const item of ORDER_POLICY) console.log(`  ${item.surface} | ${item.dimension} | ${item.check} | ${item.basis}`)
  const counts = ["auto", "manual", "generated"].map((kind) => `${kind} ${ORDER_POLICY.filter((item) => item.check === kind).length}`)
  console.log(`共 ${ORDER_POLICY.length} 个面（${counts.join("，")}）`)
  process.exit(0)
}

// --fix：只自动修正确定性面；命令注册表、命令总览、能力矩阵与概念页仍按提示插入
if (process.argv.includes("--fix")) {
  const changed = runOrderFix(root)
  console.log(changed.length > 0 ? `已自动修正顺序：${changed.join("、")}` : "顺序已是目标状态，无需修正")
}

/**
 * 读取文本并归一换行。
 * @param {string} rel 仓库根相对路径
 * @return {string} 归一后的文本
 */
function read(rel) {
  return readFileSync(join(root, rel), "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
}

// 命令域顺序：从注册表读取唯一声明，缺失时跳过相关校验
const registryFile = "src/command-registry.ts"
let domainOrder = []
if (existsSync(join(root, registryFile))) {
  const text = read(registryFile)
  const orderBlock = /export const DOMAIN_ORDER[^=]*=\s*\[([\s\S]*?)\]/.exec(text)
  domainOrder = orderBlock ? [...orderBlock[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]) : []
  const registryBlock = /export const COMMAND_REGISTRY[^=]*=\s*\[([\s\S]*?)\n\]/.exec(text)
  if (!orderBlock || !registryBlock) {
    errors.push(`${registryFile} 缺少 DOMAIN_ORDER 或 COMMAND_REGISTRY：命令顺序无单一声明`)
  } else {
    const paths = [...registryBlock[1].matchAll(/path:\s*"([^"]+)"/g)].map((match) => match[1])
    errors.push(...checkRegistryOrder(paths, domainOrder))
  }
}

// 命令总览：域行顺序等于 DOMAIN_ORDER，help 固定在最后
if (existsSync(join(root, "docs/cli.md"))) {
  const section = /## 命令总览\n([\s\S]*?)\n## /.exec(read("docs/cli.md"))?.[1] ?? ""
  const rows = [...section.matchAll(/^\|\s*`toolkit ([a-z][a-z0-9-]*)`/gm)].map((match) => match[1])
  const domains = rows.filter((name) => domainOrder.includes(name))
  const missing = domainOrder.filter((name) => !domains.includes(name))
  if (missing.length > 0) errors.push(`docs/cli.md 命令总览缺少域：${missing.join("、")}`)
  if (JSON.stringify(domains) !== JSON.stringify(domainOrder.filter((name) => domains.includes(name)))) {
    errors.push("docs/cli.md 命令总览的域行顺序与 DOMAIN_ORDER 不一致")
  }
  const helpIndex = rows.indexOf("help")
  if (helpIndex >= 0 && helpIndex !== rows.length - 1) errors.push("docs/cli.md 命令总览的 help 行应固定在最后")
}

// 能力矩阵：域行顺序等于 DOMAIN_ORDER（Node API 等非域行不参与）
if (existsSync(join(root, "README.md"))) {
  const section = /## ✨ 能力矩阵\n([\s\S]*?)\n## /.exec(read("README.md"))?.[1] ?? ""
  const domains = [...section.matchAll(/^\|\s*[^|\n]*（([a-z][a-z0-9-]*)）/gm)]
    .map((match) => match[1])
    .filter((name) => domainOrder.includes(name))
  const missing = domainOrder.filter((name) => !domains.includes(name))
  if (missing.length > 0) errors.push(`README.md 能力矩阵缺少域：${missing.join("、")}`)
  if (JSON.stringify(domains) !== JSON.stringify(domainOrder.filter((name) => domains.includes(name)))) {
    errors.push("README.md 能力矩阵的域行顺序与 DOMAIN_ORDER 不一致")
  }
}

// 技能表：两处按名称升序且同序
const skillTables = ["skills/README.md", "docs/guide/skills.md"]
const skillOrders = []
for (const file of skillTables) {
  if (!existsSync(join(root, file))) continue
  const names = [...read(file).matchAll(/^\|\s*(?:\[|`)(fxri-[a-z0-9-]+)/gm)].map((match) => match[1])
  skillOrders.push({ file, names })
  for (const error of checkAscending(names)) errors.push(`${file} ${error}`)
}
if (skillOrders.length === 2 && JSON.stringify(skillOrders[0].names) !== JSON.stringify(skillOrders[1].names)) {
  errors.push(`技能表顺序不一致：${skillOrders[0].file} 与 ${skillOrders[1].file}`)
}

// 概念目录：分类序 + 分类内名称升序
let catalog = null
if (existsSync(join(root, "concepts/catalog.json"))) {
  catalog = JSON.parse(read("concepts/catalog.json"))
  errors.push(...checkConceptOrder(catalog.concepts))
}

// 概念页：各分组内行序与目录一致
const conceptGroups = {
  工程与构建: "engineering",
  交付与发布: "delivery",
  安全与边界: "safety",
  协作与任务: "collaboration",
  分发与配置: "distribution",
  平台与契约: "platform",
}
if (catalog && existsSync(join(root, "docs/concepts.md"))) {
  const lines = read("docs/concepts.md").split("\n")
  let current = ""
  const rowsByCategory = new Map()
  for (const line of lines) {
    if (line.startsWith("## ")) {
      current = conceptGroups[line.slice(3).trim()] ?? ""
      if (current && !rowsByCategory.has(current)) rowsByCategory.set(current, [])
      continue
    }
    if (!current || !line.startsWith("|")) continue
    const cell = line.split("|")[1]?.trim() ?? ""
    if (!cell || cell === "概念" || cell.startsWith("---")) continue
    rowsByCategory.get(current).push(cell)
  }
  for (const [category, rows] of rowsByCategory) {
    const expected = catalog.concepts.filter((concept) => concept.category === category).map((concept) => concept.name)
    if (JSON.stringify(rows) !== JSON.stringify(expected)) {
      errors.push(`docs/concepts.md 的「${Object.keys(conceptGroups).find((key) => conceptGroups[key] === category)}」分组顺序或条目与概念目录不一致`)
    }
  }
}

// 对象注册表：参考实现与环境变量按稳定键升序；配置键组内升序且默认值表同序
if (existsSync(join(root, "concepts/reference.json"))) {
  const references = JSON.parse(read("concepts/reference.json")).references ?? {}
  for (const error of checkAscending(Object.keys(references))) errors.push(`concepts/reference.json ${error}`)
}
if (existsSync(join(root, "src/env.ts"))) {
  const values = [...read("src/env.ts").matchAll(/export const ENV_\w+ = "([^"]+)"/g)].map((match) => match[1])
  for (const error of checkAscending(values)) errors.push(`src/env.ts ${error}`)
}
if (existsSync(join(root, "src/config-keys.ts"))) {
  const text = read("src/config-keys.ts")
  const definitions = /const CONFIG_KEY_DEFINITIONS[\s\S]*?= \[([\s\S]*?)\n\]/.exec(text)?.[1] ?? ""
  const groups = []
  let currentKeys = []
  for (const line of definitions.split("\n")) {
    if (line.trim().startsWith("//")) {
      if (currentKeys.length > 0) groups.push(currentKeys)
      currentKeys = []
      continue
    }
    const matched = /key:\s*"([^"]+)"/.exec(line)
    if (matched) currentKeys.push(matched[1])
  }
  if (currentKeys.length > 0) groups.push(currentKeys)
  for (const group of groups) {
    for (const error of checkAscending(group)) errors.push(`src/config-keys.ts ${error}`)
  }
  const defaults = /const CONFIG_KEY_DEFAULTS[^=]*= \{([\s\S]*?)\n\}/.exec(text)?.[1] ?? ""
  const defaultKeys = [...defaults.matchAll(/^\s*"([^"]+)":/gm)].map((match) => match[1])
  for (const error of checkSameOrder(defaultKeys, groups.flat())) errors.push(`src/config-keys.ts 默认值表 ${error}`)
}

// 载体索引：C-id 按数值升序
if (existsSync(join(root, ".tasks/conventions/index.md"))) {
  const ids = [...read(".tasks/conventions/index.md").matchAll(/^\|\s*(C-\d+)\s*\|/gm)].map((match) => Number(match[1].slice(2)))
  for (const error of checkAscending(ids, (a, b) => a - b)) errors.push(`.tasks/conventions/index.md ${error}`)
}

if (errors.length > 0) {
  console.error("清单顺序检查：")
  for (const error of errors) {
    console.error(`【error】${error}`)
  }
  console.error("  ↳ 修复方向：按 C-70 与概念「按面定序」重排；命令域顺序以 DOMAIN_ORDER 为准，参考面按名称升序")
  process.exit(1)
}

console.log(`清单顺序检查：台账 ${ORDER_POLICY.length} 个面，auto 项（注册表、总览、能力矩阵、技能表、概念目录与概念页、载体索引、参考实现、配置键、环境变量）均符合；manual / generated 项按登记口径不机检`)
