// 原子写：成功写入且不残留临时文件；rename 失败时清理临时文件
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { writeFileAtomic } from "../../write-atomic"
import { tempDir } from "../helpers"

describe("writeFileAtomic", () => {
  it("正常写入目标文件且不残留临时文件", () => {
    const dir = tempDir("fxts-tk-atomic-")
    const file = join(dir, "a.txt")
    writeFileAtomic(file, "hello")
    expect(readFileSync(file, "utf8")).toBe("hello")
    expect(readdirSync(dir)).toEqual(["a.txt"])
  })

  it("rename 失败时清理临时文件并抛出原错误", () => {
    const dir = tempDir("fxts-tk-atomic-fail-")
    const target = join(dir, "dir-target")
    mkdirSync(target)
    writeFileSync(join(target, "keep.txt"), "keep", "utf8")
    expect(() => writeFileAtomic(target, "content")).toThrow()
    expect(readdirSync(dir)).toEqual(["dir-target"])
  })
})
