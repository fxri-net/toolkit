// 测试耗时预算门禁：读取 Vitest JSON 报告，按 unit / integration / e2e 分层校验单文件与分层总耗时；超限即失败
// 预算为 R2 重构后的目标基线（实测值留约三成余量，兼顾不同平台 CI 波动），后续只降不升；此文件是阈值唯一真源
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const root = process.cwd()
const args = process.argv.slice(2)
const reportArg = args.indexOf("--report")
const reportPath = reportArg >= 0 ? args[reportArg + 1] : join(root, ".toolkit", "cache", "test-timing.json")

const BUDGETS = {
  unit: { totalMs: 3000, perFileMs: 1000 },
  integration: { totalMs: 260_000, perFileMs: 40_000 },
  e2e: { totalMs: 750_000, perFileMs: 70_000 },
}
const TIER_RE = /src[\\/]__tests__[\\/](unit|integration|e2e)[\\/]/

if (!existsSync(reportPath)) {
  console.error(`✖ 测试耗时预算：缺少报告 ${reportPath}，请先跑带 --reporter=json --outputFile.json=... 的 vitest`)
  process.exit(2)
}

let report
try {
  report = JSON.parse(readFileSync(reportPath, "utf8"))
} catch (error) {
  console.error(`✖ 测试耗时预算：报告无法解析（${reportPath}）：${error.message}`)
  process.exit(2)
}

const tiers = { unit: [], integration: [], e2e: [] }
for (const result of report.testResults ?? []) {
  const name = String(result.name ?? "")
  const match = TIER_RE.exec(name)
  if (!match) continue
  const durationMs = Math.max(0, Number(result.endTime) - Number(result.startTime))
  tiers[match[1]].push({ name: name.replace(/^.*src[\\/]__tests__[\\/]/, "").replace(/\\/g, "/"), durationMs })
}

const violations = []
for (const [tier, budget] of Object.entries(BUDGETS)) {
  const files = tiers[tier]
  const totalMs = files.reduce((sum, file) => sum + file.durationMs, 0)
  if (totalMs > budget.totalMs) {
    violations.push(`${tier} 分层总耗时 ${(totalMs / 1000).toFixed(1)}s > 预算 ${(budget.totalMs / 1000).toFixed(1)}s`)
  }
  for (const file of files) {
    if (file.durationMs > budget.perFileMs) {
      violations.push(`${file.name} 耗时 ${(file.durationMs / 1000).toFixed(1)}s > 单文件预算 ${(budget.perFileMs / 1000).toFixed(1)}s`)
    }
  }
}

if (violations.length > 0) {
  console.error("✖ 测试耗时预算超限：")
  for (const item of violations) console.error(`  - ${item}`)
  const top = Object.entries(tiers)
    .flatMap(([tier, files]) => files.map((file) => ({ tier, ...file })))
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 10)
  for (const item of top) console.error(`  最慢：${item.tier}/${item.name} ${(item.durationMs / 1000).toFixed(1)}s`)
  process.exit(1)
}

const summary = Object.entries(tiers)
  .map(([tier, files]) => `${tier} ${files.length} 文件/${(files.reduce((sum, file) => sum + file.durationMs, 0) / 1000).toFixed(1)}s`)
  .join("；")
console.log(`✔ 测试耗时预算通过（${summary}）`)
