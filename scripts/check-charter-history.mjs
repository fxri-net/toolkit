// 演进记录追加位次检查：项目公约 history.md 只允许在表格末尾追加新行，插到中间即失败。
// 基线本地取 HEAD（含未提交改动），流水线取 VERIFY_DIFF_BASE；无 git 或无差异时跳过。
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const defaultRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const args = process.argv.slice(2)

// 读取命名参数：--root 指定仓库根（供测试用假现场），--base 指定对比基线
function option(name) {
  const index = args.indexOf(name)
  return index >= 0 ? (args[index + 1] ?? "") : ""
}

const root = resolve(option("--root") || defaultRoot)
const historyRel = ".toolkit/charter/history.md"
const base = option("--base") || (process.env.VERIFY_DIFF_BASE ?? "").trim() || "HEAD"

const diff = spawnSync("git", ["diff", "-U0", base, "--", historyRel], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
if (diff.status !== 0) {
  console.log(`演进记录追加位次：跳过（git 不可用或基线无效：${base}）`)
  process.exit(0)
}

// 解析 unified diff 的新增行号：只认 + 行，hunk 头给出新文件起始行
function addedLineNumbers(text) {
  const added = new Set()
  let next = 0
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (hunk) {
      next = Number(hunk[1])
      continue
    }
    if (line.startsWith("+++") || line.startsWith("---") || line.startsWith("\\")) continue
    if (line.startsWith("+")) {
      added.add(next)
      next += 1
    } else if (!line.startsWith("-")) {
      next += 1
    }
  }
  return added
}

const added = addedLineNumbers(diff.stdout ?? "")
if (added.size === 0) {
  console.log("演进记录追加位次：无新增行")
  process.exit(0)
}

let lines
try {
  lines = readFileSync(join(root, historyRel), "utf8").replace(/\r\n?/g, "\n").split("\n")
} catch {
  console.log(`演进记录追加位次：跳过（未找到 ${historyRel}）`)
  process.exit(0)
}

// 表格行（以 | 开头）的最后一条未改动行：其后不允许再有新增行，否则说明插到了中间
const isTableRow = (line) => line.trimStart().startsWith("|")
const lastUnchanged = lines.reduce((last, line, index) => (isTableRow(line) && !added.has(index + 1) ? index + 1 : last), 0)
const misplaced = [...added]
  .filter((lineNumber) => lineNumber <= lastUnchanged && isTableRow(lines[lineNumber - 1] ?? ""))
  .sort((a, b) => a - b)

if (misplaced.length > 0) {
  console.error("✖ 演进记录只能在表格末尾追加，以下新增行插到了中间：")
  for (const lineNumber of misplaced) {
    console.error(`  第 ${lineNumber} 行：${(lines[lineNumber - 1] ?? "").trim()}`)
  }
  console.error("处置：把新记录移到表格最后一行之后，同一任务多次修订按发生顺序连续追加")
  process.exit(1)
}

console.log("演进记录追加位次：通过")
