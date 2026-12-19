// 模板说明注释与占位残留：建档剔除、归档清理与拦截、归一化修复
import { describe, expect, it } from "vitest"
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { archiveTasks } from "../task/archive"
import { stampVerified } from "../task/verify-stamp"
import { createTask } from "../task/edit"
import { checkArchive, fixArchive } from "../task/normalize"
import { findTemplatePlaceholders, stripTemplateComments } from "../task/template-residue"
import { tempDir } from "./helpers"

const COMMENT = [
  "<!-- status 为搁置时，在上一行之后、正文第一节之前插入下述四行节；其它状态不留本节：",
  "## 搁置",
  "",
  "- 搁置原因：……",
  "-->",
].join("\n")

describe("模板残留", () => {
  it("只删除固定说明注释，正文引用不受影响", () => {
    const clean = stripTemplateComments(`> 用户原话：执行\n\n${COMMENT}\n\n## 背景\n\n说明`)
    expect(clean).not.toContain("status 为搁置时")
    expect(clean).toContain("## 背景")
    const mention = "模板注释 `<!-- status 为搁置时 ... -->` 不应进入产物"
    expect(stripTemplateComments(mention)).toBe(mention)
  })

  it("占位按整行判定，正文讨论占位不算", () => {
    expect(findTemplatePlaceholders("## 背景\n\n（补充需求来源与现状）")).toHaveLength(1)
    expect(findTemplatePlaceholders("模板占位（补充需求来源与现状）在正文里被讨论")).toEqual([])
    expect(findTemplatePlaceholders("> 用户原话：（待补）\n> 意图判定：（待补）")).toHaveLength(2)
    expect(findTemplatePlaceholders("## 完成情况\n\n- 归档前补完成情况")).toHaveLength(1)
    expect(findTemplatePlaceholders("## 完成情况\n\n- 待开工后补")).toHaveLength(1)
    expect(findTemplatePlaceholders("归档前补完成情况是完成情况的填写时点")).toEqual([])
  })

  it("建档产物不含模板说明注释", () => {
    const dir = tempDir("fxts-tk-residue-")
    try {
      const created = createTask({ dir, title: "注释检查", owner: "测试员", scope: "cli" })
      expect(readFileSync(created.file, "utf8")).not.toContain("status 为搁置时")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("归档清除说明注释并拦截模板占位", () => {
    const dir = tempDir("fxts-tk-residue-")
    try {
      const write = (name: string, body: string): void => {
        mkdirSync(join(dir, "active", "202612"), { recursive: true })
        writeFileSync(
          join(dir, "active", "202612", `${name}.md`),
          ["---", "owner: 测试", "status: 已完成", "created: 20261203", "updated: 20261203", "completed: '2026-12-03 10:00:00'", "depends_on: []", "scope: cli", "---", "", `# ${name}`, body].join("\n"),
          "utf8",
        )
        // 归档契约：归档前须持有验收戳；本用例只关心注释清理与占位拦截，按无交付物盖戳
        stampVerified(dir, name, [], dir)
      }
      write("20261203-测试-带注释", `> 用户原话：执行\n> 意图判定：执行\n\n${COMMENT}\n\n## 背景\n\n说明`)
      const ok = archiveTasks(dir, false, { cwd: dir })
      expect(ok.archived).toBe(1)
      const archived = readFileSync(join(dir, "archive", "202612", "20261203.md"), "utf8")
      expect(archived).not.toContain("status 为搁置时")

      write("20261203-测试-带占位", "> 用户原话：执行\n> 意图判定：执行\n\n## 背景\n\n（补充需求来源与现状）")
      const blocked = archiveTasks(dir, false, { cwd: dir })
      expect(blocked.blocked).toContain("20261203-测试-带占位")
      expect(existsSync(join(dir, "active", "202612", "20261203-测试-带占位.md"))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("归一化可检查并修复存量归档注释", () => {
    const dir = tempDir("fxts-tk-residue-")
    try {
      const file = join(dir, "archive", "202612", "20261203.md")
      mkdirSync(join(dir, "archive", "202612"), { recursive: true })
      writeFileSync(
        file,
        [
          "# 20261203 归档",
          "",
          "> 本文件由 toolkit 生成，勿手改（更新请运行 `toolkit task archive`；项目内安装优先，未安装时用全局 `toolkit`）。",
          "",
          "## 20261203-测试-任务",
          "",
          "> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-03 10:00:00",
          "",
          "> 用户原话：执行\n> 意图判定：执行",
          "",
          COMMENT,
          "",
          "## 背景",
          "",
          "说明",
          "",
        ].join("\n"),
        "utf8",
      )
      expect(checkArchive(dir).some((issue) => issue.message.includes("模板说明注释"))).toBe(true)
      fixArchive(dir)
      expect(readFileSync(file, "utf8")).not.toContain("status 为搁置时")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("仓库归档不含模板说明注释", () => {
    const root = join(process.cwd(), ".tasks", "archive")
    const files: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (entry.name.endsWith(".md")) files.push(full)
      }
    }
    if (existsSync(root)) walk(root)
    expect(files.filter((file) => readFileSync(file, "utf8").includes("status 为搁置时"))).toEqual([])
  })
})
