// 演进记录追加位次：末尾追加通过，插到中间报错
import { describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tempDir } from "./helpers"

const script = join(process.cwd(), "scripts", "check-conventions-history.mjs")

// 建最小仓库：history.md 已有表头与两条记录，作为追加基线
function makeRepo(): { dir: string; file: string } {
  const dir = tempDir("fxts-tk-history-")
  const git = (args: string[]) => execFileSync("git", args, { cwd: dir, encoding: "utf8" })
  git(["init", "-q"])
  git(["config", "user.name", "测试"])
  git(["config", "user.email", "test@example.com"])
  const file = join(dir, ".tasks", "conventions", "history.md")
  mkdirSync(join(dir, ".tasks", "conventions"), { recursive: true })
  writeFileSync(
    file,
    ["# 演进记录", "", "| ID | 修订内容 | 修订来源任务 |", "| --- | --- | --- |", "| `C-1` | 旧一 | 任务甲 |", "| `C-2` | 旧二 | 任务乙 |", ""].join("\n"),
    "utf8",
  )
  git(["add", "."])
  git(["commit", "-q", "-m", "初始"])
  return { dir, file }
}

// 运行检查脚本，返回退出码与输出
function run(root: string): { status: number | null; output: string } {
  const result = execFileSync(process.execPath, [script, "--root", root, "--base", "HEAD"], { encoding: "utf8", stdio: "pipe" })
  return { status: 0, output: result }
}

describe("演进记录追加位次", () => {
  it("在表格末尾追加通过", () => {
    const { dir, file } = makeRepo()
    writeFileSync(file, `| \`C-3\` | 新三 | 任务丙 |\n`, { flag: "a" })
    const result = run(dir)
    expect(result.status).toBe(0)
    expect(result.output).toContain("通过")
    rmSync(dir, { recursive: true, force: true })
  })

  it("插到表格中间报错并指出行号", () => {
    const { dir, file } = makeRepo()
    const text = readFileSync(file, "utf8")
    const inserted = text.replace("| `C-2` | 旧二 | 任务乙 |", "| `C-3` | 新三 | 任务丙 |\n| `C-2` | 旧二 | 任务乙 |")
    writeFileSync(file, inserted, "utf8")
    let failed = false
    try {
      run(dir)
    } catch (error) {
      failed = true
      const stderr = (error as { stderr?: string }).stderr ?? ""
      expect(stderr).toContain("插到了中间")
      expect(stderr).toContain("C-3")
    }
    expect(failed).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })
})
