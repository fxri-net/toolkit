// 版本标记规范自检：src 下的版本常量必须两段式（C-61），整数字面量即报错。
// 只扫源码常量赋值，不扫测试 fixture、CHANGELOG 与第三方格式；一次列全后再退出。
// 用法：node scripts/check-version-markers.mjs
import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

const root = process.cwd()
const srcDir = join(root, "src")

// 版本常量：名字以 _VERSION 结尾，赋值为整数字面量
const INTEGER_VERSION = /(?:const|let|var)\s+([A-Z][A-Z0-9_]*_VERSION)\s*(?::[^=\n]+)?=\s*(\d+)\b/g
// 版本常量存在性：任一份声明都算，用于防止扫描面失效后静默通过
const VERSION_ASSIGN = /[A-Z][A-Z0-9_]*_VERSION\s*(?::[^=\n]+)?=/g

/**
 * 递归列出源码文件，跳过测试目录。
 * @param {string} dir 起始目录
 * @return {string[]} 文件路径
 */
function sourceFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...sourceFiles(path))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path)
  }
  return out
}

const files = sourceFiles(srcDir)
const issues = []
let declarations = 0
for (const file of files) {
  const text = readFileSync(file, "utf8")
  declarations += [...text.matchAll(VERSION_ASSIGN)].length
  for (const matched of text.matchAll(INTEGER_VERSION)) {
    const where = relative(root, file).split("\\").join("/")
    issues.push(`${where}: ${matched[1]} = ${matched[2]}（应为两位字符串，如 "1.0"）`)
  }
}

if (issues.length > 0) {
  console.error(`版本标记未统一为两段式（${issues.length} 项）：`)
  for (const issue of issues) console.error(`- ${issue}`)
  process.exit(1)
}

if (declarations === 0) {
  // 存在性守卫：扫描面变化或正则失效时不能静默通过
  console.error("版本标记自检未扫描到任何版本常量声明，检查面已失效")
  process.exit(1)
}

console.log(`版本标记：${declarations} 个版本常量声明均为两段式`)
