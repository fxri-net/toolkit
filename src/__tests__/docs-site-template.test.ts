// 文档站骨架模板：只保留结构与占位符，不混入本仓业务词
import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const root = join(process.cwd(), "templates", "docs-site")

// 读取模板文件，测试只约束随包分发的骨架文本
function read(name: string): string {
  return readFileSync(join(root, name), "utf8")
}

describe("文档站骨架模板", () => {
  it("首页示例保留占位符，便于使用方直接替换", () => {
    const index = read("index.example.md")
    for (const token of ["<角色>", "<步骤说明>", "<安装命令>", "<项目主页>"]) {
      expect(index, `缺少占位符 ${token}`).toContain(token)
    }
  })

  it("首页示例不混入本仓业务词", () => {
    const index = read("index.example.md")
    for (const token of ["AI", "任务", "归档", "技能", "toolkit", "fxri"]) {
      expect(index, `不应出现本仓业务词 ${token}`).not.toContain(token)
    }
  })

  it("说明文件写明骨架不含业务预设", () => {
    expect(read("README.md")).toContain("不预设业务")
    expect(read("README.md")).toContain("可选通用侧栏卡片")
  })
})
