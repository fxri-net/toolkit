// 版本标记自检：假现场覆盖两段式通过、整数报错与扫描面失效
import { execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { tempDir } from "./helpers"

const script = join(process.cwd(), "scripts", "check-version-markers.mjs")
const dirs: string[] = []

/**
 * 造一个含 src 的假仓库并写入指定源码。
 * @param {Record<string, string>} files 相对路径到内容
 * @return {string} 仓库根
 */
function fakeRepo(files: Record<string, string>): string {
  const dir = tempDir("fxts-tk-version-markers-")
  dirs.push(dir)
  for (const [rel, content] of Object.entries(files)) {
    const path = join(dir, rel)
    mkdirSync(join(path, ".."), { recursive: true })
    writeFileSync(path, content, "utf8")
  }
  return dir
}

/**
 * 在假仓库里跑检查脚本。
 * @param {string} dir 仓库根
 * @return {{status: number, output: string}} 退出码与输出
 */
function run(dir: string): { status: number; output: string } {
  try {
    const output = execFileSync(process.execPath, [script], { cwd: dir, encoding: "utf8", stdio: "pipe" })
    return { status: 0, output }
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string }
    return { status: e.status ?? 1, output: `${e.stdout ?? ""}${e.stderr ?? ""}` }
  }
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("版本标记自检", () => {
  it("两段式常量通过", () => {
    const dir = fakeRepo({ "src/a.ts": 'export const THEME_VERSION: ContractVersion = "1.0"\n' })
    expect(run(dir).status).toBe(0)
  })

  it("整数常量报错并点名", () => {
    const dir = fakeRepo({ "src/a.ts": "export const THEME_VERSION = 3\n" })
    const result = run(dir)
    expect(result.status).toBe(1)
    expect(result.output).toContain("THEME_VERSION = 3")
  })

  it("未登记在版本面注册表的常量报错", () => {
    const dir = fakeRepo({ "src/a.ts": 'export const A_VERSION = "1.0"\n' })
    const result = run(dir)
    expect(result.status).toBe(1)
    expect(result.output).toContain("A_VERSION 未登记")
  })

  it("扫描不到任何版本常量时判失效", () => {
    const dir = fakeRepo({ "src/a.ts": "export const A = 1\n" })
    const result = run(dir)
    expect(result.status).toBe(1)
    expect(result.output).toContain("检查面已失效")
  })

  it("scripts 下的版本常量纳入扫描：未登记报错", () => {
    const dir = fakeRepo({ "src/a.ts": 'export const THEME_VERSION = "1.0"\n', "scripts/x.mjs": 'const X_VERSION = "1.0"\n' })
    const result = run(dir)
    expect(result.status).toBe(1)
    expect(result.output).toContain("X_VERSION 未登记")
  })

  it("scripts 下已登记的版本常量通过", () => {
    const dir = fakeRepo({
      "src/a.ts": 'export const THEME_VERSION = "1.0"\n',
    })
    expect(run(dir).status).toBe(0)
  })
})
