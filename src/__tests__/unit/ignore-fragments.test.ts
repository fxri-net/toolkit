// 忽略片段归属：共用前缀时按最长前缀区分写入方，避免重建时互相认领
import { describe, expect, it } from "vitest"
import { DOCS_FRAGMENT, TASK_FRAGMENT, ownerOf } from "../../ignore/fragments"

describe("忽略片段归属", () => {
  it("按最长前缀区分 docs 与任务区片段", () => {
    expect(ownerOf(DOCS_FRAGMENT.comment)).toBe("docs")
    expect(ownerOf(TASK_FRAGMENT.comment)).toBe("task")
    expect(ownerOf("# @fxri/toolkit 归档排他锁（运行时文件，不入库）")).toBe("task")
    expect(ownerOf("node_modules")).toBeNull()
  })
})
