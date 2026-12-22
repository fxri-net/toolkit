// 登记路径解析口径：检查脚本与提交侧必须一致，防止行尾括注在一处被剥、另一处被当路径
import { describe, expect, it } from "vitest"
import { isPathToken, normalizePathToken, parseTouchPaths } from "../../../scripts/path-tokens.mjs"
import { parseRegisteredPaths } from "../../task/registered-paths"

const TOUCH_LINE = "- 文档触达：docs/a.md、skills/x/SKILL.md（仅版本行）、docs/b.md（生成）"

describe("登记路径条目归一", () => {
  it("行尾括注被剥掉", () => {
    expect(normalizePathToken("docs/a.md（生成）")).toBe("docs/a.md")
    expect(normalizePathToken("skills/x/SKILL.md（仅版本行） ")).toBe("skills/x/SKILL.md")
  })

  it("中间括号属于路径本身，不剥", () => {
    expect(normalizePathToken("docs/a（x）b.md")).toBe("docs/a（x）b.md")
  })

  it("占位与空项不按路径处理", () => {
    expect(isPathToken("")).toBe(false)
    expect(isPathToken("无")).toBe(false)
    expect(isPathToken("不涉及")).toBe(false)
    expect(isPathToken("docs/a.md")).toBe(true)
  })

  it("与提交侧解析结果一致（行尾括注行）", () => {
    const fromScript = TOUCH_LINE.replace(/^\s*-\s*文档触达：/, "")
      .split(/[、,，]/)
      .map(normalizePathToken)
      .filter(isPathToken)
    expect(new Set(fromScript)).toEqual(new Set(parseRegisteredPaths(TOUCH_LINE)))
  })
})

// 假现场：规范一致性检查判「路径是否存在」时，行尾括注不应造成误报
const FIXTURE = ["# 任务", "- 文档触达：docs/a.md、skills/x/SKILL.md（仅版本行）", "- 文件：src/a.ts"].join("\n")

describe("触达路径存在性判定", () => {
  it("合规现场：登记路径都在时不报缺", () => {
    const paths = parseTouchPaths(FIXTURE)
    const exists = (path: string) => ["docs/a.md", "skills/x/SKILL.md"].includes(path)
    expect(paths.filter((path) => !exists(path))).toEqual([])
  })

  it("违规现场：登记了不存在的路径就报出", () => {
    const paths = parseTouchPaths(FIXTURE)
    const exists = (path: string) => path === "docs/a.md"
    expect(paths.filter((path) => !exists(path))).toEqual(["skills/x/SKILL.md"])
  })

  it("括注内的分隔符不切项", () => {
    expect(parseTouchPaths("- 文档触达：docs/a.md、无（见 docs/b.md，说明）")).toEqual(["docs/a.md"])
  })
})
