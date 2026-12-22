// 文本落盘形态守卫：仓库跟踪的文本文件不得带 BOM、末尾须恰好一个换行、行尾不得混用
// 与 src/read-text.ts 的 sameText 分工：那条判据用 trimEnd 容错、服务生成物比对；本守卫只判仓库落盘形态
// 行尾判据对齐 src/task/validate-file.ts 的 hygieneIssues：统一 CRLF 是 Windows（core.autocrlf）检出常态，
// 只有同文件同时出现 CRLF 与孤立 LF 才算混用违规；纯 CRLF 或纯 LF 均放行，避免把宿主差异当缺陷
// 用法：node scripts/check-text-form.mjs [--self-test]
import { Buffer } from "node:buffer"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(dirname(fileURLToPath(import.meta.url)))

// 受检扩展名：仓库内以文本形态纳入版本管理的文件
const TEXT_EXTENSIONS = [".md", ".ts", ".tsx", ".mts", ".cts", ".mjs", ".cjs", ".js", ".jsx", ".vue", ".json", ".jsonc", ".yml", ".yaml", ".txt"]

// 生成目录与依赖目录不判形态：正常不入索引，意外被跟踪时也不误伤构建产物
const SKIP_PREFIXES = ["node_modules/", "dist/", "coverage/", "docs/.vitepress/dist/", "docs/.vitepress/.temp/", "docs/.vitepress/cache/", ".toolkit/"]

const PROBLEM_LABELS = {
  bom: "带 BOM",
  "eol-missing": "末尾缺少换行",
  "eol-multiple": "末尾多余空行",
  crlf: "行尾混用（CRLF 与 LF 并存）",
}

/**
 * 判定单个文件内容是否合规。
 * @param {Buffer} buffer 文件原始字节
 * @return {string[]} 违规类型：bom / eol-missing / eol-multiple / crlf（行尾混用）
 */
export function inspectTextForm(buffer) {
  const problems = []
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) problems.push("bom")
  const text = buffer.toString("utf8")
  const trailing = /\n*$/.exec(text)?.[0].length ?? 0
  if (trailing === 0) problems.push("eol-missing")
  else if (trailing > 1) problems.push("eol-multiple")
  // 行尾混用：同文件同时含 CRLF 与孤立 LF（前一个字节不是 CR）才报；纯 CRLF 是 Windows 检出常态，放行
  const hasCrlf = text.includes("\r\n")
  if (hasCrlf) {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === "\n" && (i === 0 || text[i - 1] !== "\r")) {
        problems.push("crlf")
        break
      }
    }
  }
  return problems
}

// 受检文件清单取 git 索引：生成物与依赖目录天然不在其中，避免维护两份排除表
function collectFiles() {
  const listed = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  if (listed.status !== 0) throw new Error("无法读取 git 跟踪文件清单：本守卫依赖 git")
  return listed.stdout
    .split("\0")
    .filter(Boolean)
    .filter((file) => !SKIP_PREFIXES.some((prefix) => file.startsWith(prefix)))
    .filter((file) => TEXT_EXTENSIONS.some((ext) => file.endsWith(ext)))
}

// 假现场：合规内容放行，四类违规各自报出
function selfTest() {
  const cases = [
    ["合规（末尾单换行、LF、无 BOM）", Buffer.from("# 标题\n\n正文\n"), []],
    ["BOM 头部", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("正文\n")]), ["bom"]],
    ["末尾无换行", Buffer.from("正文"), ["eol-missing"]],
    ["末尾两个空行", Buffer.from("正文\n\n\n"), ["eol-multiple"]],
    ["纯 CRLF 行尾（Windows 检出常态，放行）", Buffer.from("正文\r\n次行\r\n"), []],
    ["纯 LF 行尾（放行）", Buffer.from("正文\n次行\n"), []],
    ["行尾混用（CRLF 与孤立 LF 并存，报出）", Buffer.from("正文\r\n次行\n"), ["crlf"]],
  ]
  for (const [name, buffer, expected] of cases) {
    const actual = inspectTextForm(buffer)
    if (actual.join(",") !== expected.join(",")) {
      console.error(`⚠️ 自检失败：${name} 期望「${expected.map((item) => PROBLEM_LABELS[item]).join("、") || "无违规"}」，实际「${actual.map((item) => PROBLEM_LABELS[item]).join("、") || "无违规"}」`)
      process.exit(1)
    }
  }
  console.log("文本形态守卫自检通过：合规与纯 CRLF 放行，BOM / 末尾无换行 / 末尾多空行 / 行尾混用均报出")
}

if (process.argv.includes("--self-test")) {
  selfTest()
  process.exit(0)
}

let files
try {
  files = collectFiles()
} catch (error) {
  console.error(`⚠️ ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}

const problems = []
for (const file of files) {
  const abs = join(root, file)
  // 索引里有、工作区已删除的文件不判形态：删除本身由 git status 与提交校验负责
  if (!existsSync(abs)) continue
  for (const problem of inspectTextForm(readFileSync(abs))) problems.push({ file, problem })
}

if (problems.length > 0) {
  console.error(`⚠️ 发现 ${problems.length} 处文本形态违规（要求 UTF-8 无 BOM、行尾不混用、末尾恰好一个换行；纯 CRLF 放行）：`)
  for (const { file, problem } of problems) console.error(`  ${file}  ${PROBLEM_LABELS[problem]}`)
  process.exit(1)
}
console.log(`文本形态检查：${files.length} 个文本文件形态合规`)
