// 通用示例守卫：模板骨架与对应文档页不得预设本仓业务词（概念「分发优先 · 示例可移植」）
// 只服务本仓库（不属产品能力）：用 node 直跑，由 scripts/verify.mjs 统一挂载
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

export const CONSTRAINTS_PATH = ["scripts", "docs-constraints.json"]

/** 读取业务词与通用面的单一真源 */
export function loadConstraints(root) {
  return JSON.parse(readFileSync(join(root, ...CONSTRAINTS_PATH), "utf8"))
}

/** 递归收集通用面内的文件；目录展开，单文件原样返回 */
export function collectSurfaceFiles(root, surface) {
  const abs = join(root, surface)
  if (!existsSync(abs)) return []
  if (!statSync(abs).isDirectory()) return [surface]
  const files = []
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const rel = `${surface}/${entry.name}`
    if (entry.isDirectory()) files.push(...collectSurfaceFiles(root, rel))
    else files.push(rel)
  }
  return files
}

/** 业务词命中：拉丁词按单词边界，中文按子串；返回命中词与行号（1 基） */
export function findHit(text, word) {
  const index = /^[A-Za-z]+$/.test(word)
    ? text.search(new RegExp(`\\b${word}\\b`))
    : text.indexOf(word)
  if (index < 0) return null
  const line = text.slice(0, index).split("\n").length
  return { word, line }
}

/** 扫描单文件，返回全部命中 */
export function scanText(text, businessWords) {
  const hits = []
  for (const word of businessWords) {
    const hit = findHit(text, word)
    if (hit) hits.push(hit)
  }
  return hits
}

/** 扫描全部通用面，返回「文件 → 命中列表」 */
export function collectViolations(root) {
  const { businessWords, genericSurfaces } = loadConstraints(root)
  const counted = new Map()
  for (const surface of genericSurfaces) {
    for (const file of collectSurfaceFiles(root, surface)) {
      const hits = scanText(readFileSync(join(root, file), "utf8"), businessWords)
      if (hits.length > 0) counted.set(file, hits)
    }
  }
  return counted
}

/** 执行检查：有命中即报错并退出 1 */
export function run({ root = process.cwd() } = {}) {
  const counted = collectViolations(root)
  if (counted.size === 0) {
    console.log("通用示例守卫：模板与对应文档页未出现本仓业务词")
    return 0
  }
  console.error("通用示例守卫：")
  for (const [file, hits] of counted) {
    for (const hit of hits) console.error(`【error】${file}:${hit.line} 出现本仓业务词「${hit.word}」`)
  }
  return 1
}

// 直接执行时才产生副作用；被测试导入时只暴露纯函数
const isDirectRun = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (isDirectRun) process.exitCode = run()
