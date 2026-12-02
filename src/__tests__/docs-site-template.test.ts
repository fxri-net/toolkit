// 文档站骨架模板：只保留结构与占位符，不混入本仓业务词
import { describe, expect, it } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

const root = join(process.cwd(), "templates", "docs-site")
// 业务词与通用面以 scripts/docs-constraints.json 为单一真源，测试与检查脚本共用
const constraints = JSON.parse(readFileSync(join(process.cwd(), "scripts", "docs-constraints.json"), "utf8")) as {
  businessWords: string[]
  allowedIdentifiers: string[]
}

// 读取模板文件，测试只约束随包分发的骨架文本
function read(name: string): string {
  return readFileSync(join(root, name), "utf8")
}

// 递归列出骨架目录下的全部文件（相对路径，正斜杠）
function listFiles(dir = ""): string[] {
  const files: string[] = []
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...listFiles(rel))
    else files.push(rel)
  }
  return files
}

describe("文档站骨架模板", () => {
  it("首页示例保留占位符，便于使用方直接替换", () => {
    const index = read("index.example.md")
    for (const token of ["<角色>", "<步骤说明>", "<安装命令>", "<项目主页>"]) {
      expect(index, `缺少占位符 ${token}`).toContain(token)
    }
  })

  it("全部骨架文件不混入本仓业务词", () => {
    // toolkit / fxri 等工具与 API 标识属配套内容，允许出现，不列入禁用词
    for (const rel of listFiles()) {
      const text = readFileSync(join(root, rel), "utf8")
      for (const token of constraints.businessWords) {
        expect(text, `${rel} 不应出现本仓业务词 ${token}`).not.toContain(token)
      }
    }
  })

  it("工具与 API 标识不在禁用词内", () => {
    for (const token of constraints.allowedIdentifiers) {
      expect(constraints.businessWords, `${token} 属配套标识，不得列入业务词`).not.toContain(token)
    }
  })

  it("说明文件写明骨架不含业务预设", () => {
    expect(read("README.md")).toContain("不预设业务")
    expect(read("README.md")).toContain("可选通用侧栏卡片")
  })
})
