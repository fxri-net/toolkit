// 版本标记规范自检：版本常量必须两段式（C-61），且必须登记在 scripts/version-surfaces.mjs
// 只扫源码常量与明确的版本标记注释，不扫测试 fixture、CHANGELOG 与第三方格式；一次列全后再退出。
// 用法：node scripts/check-version-markers.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { MARKER_CHECKS, collectVersionDeclarations, STATIC_VERSION_SURFACES } from "./version-surfaces.mjs"

const root = process.cwd()
const issues = []

// 版本声明：字符串、整数与 { major, minor } 对象；正则常量不参与
const declarations = collectVersionDeclarations(root)
const registered = new Set(STATIC_VERSION_SURFACES.map((surface) => surface.symbol).filter(Boolean))

for (const item of declarations) {
  const where = item.file
  if (/^\d+$/.test(item.valueText)) {
    issues.push(`${where}: ${item.symbol} = ${item.valueText}（应为两位字符串，如 "1.0"）`)
  }
  if (!registered.has(item.symbol)) {
    issues.push(`${where}: ${item.symbol} 未登记在 scripts/version-surfaces.mjs（新增版本面须登记后才受监管）`)
  }
}

// 版本标记注释：历史整数标记（v3 / v1）只允许 legacy 读取，新增一律两段式
function scanMarkers(dir, marker) {
  if (!existsSync(join(root, dir))) return
  const walk = (rel) => {
    for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
      const next = `${rel}/${entry.name}`
      if (entry.isDirectory()) walk(next)
      else if (entry.name.endsWith(".md") || entry.name.endsWith(".css")) {
        const text = readFileSync(join(root, next), "utf8")
        for (const matched of text.matchAll(new RegExp(`<!-- ${marker}: v(\\d+)(?!\\.) -->`, "g"))) {
          issues.push(`${next}: 标记 ${marker}: v${matched[1]} 应为两段式（如 v${matched[1]}.0）`)
        }
      }
    }
  }
  walk(dir)
}
for (const check of MARKER_CHECKS) {
  for (const dir of check.dirs) scanMarkers(dir, check.marker)
}
for (const file of ["templates/docs-theme/custom.css", "docs/.vitepress/theme/custom.css"]) {
  const full = join(root, file)
  if (!existsSync(full)) continue
  const text = readFileSync(full, "utf8")
  for (const matched of text.matchAll(/fxri-docs-theme: (\d+)(?!\.)/g)) {
    issues.push(`${file}: 主题标记 ${matched[1]} 应为两段式（如 ${matched[1]}.0）`)
  }
}

if (issues.length > 0) {
  console.error(`版本标记未统一（${issues.length} 项）：`)
  for (const issue of issues) console.error(`- ${issue}`)
  process.exit(1)
}

if (declarations.length === 0) {
  // 存在性守卫：扫描面变化或正则失效时不能静默通过
  console.error("版本标记自检未扫描到任何版本常量声明，检查面已失效")
  process.exit(1)
}

console.log(`版本标记：${declarations.length} 个版本常量声明均为两段式并已登记`)
