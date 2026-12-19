// 升级项：归档完成时间补秒的检测与应用
import { describe, expect, it } from "vitest"
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tempDir } from "./helpers"
import { detectUpgradeItems } from "../upgrade/detect"
import { applyUpgrade } from "../upgrade/apply"

describe("升级迁移：归档完成时间补秒", () => {
  it("检测到分钟精度归档并提供可自动迁移项，应用后补 :00", () => {
    const dir = tempDir("fxts-tk-upsec-")
    writeFileSync(join(dir, ".toolkitrc.json"), JSON.stringify({ task: { dir: ".tasks" } }), "utf8")
    mkdirSync(join(dir, ".tasks/archive/202612"), { recursive: true })
    const file = join(dir, ".tasks/archive/202612/20261201.md")
    writeFileSync(
      file,
      "# 20261201 归档\n\n> 本文件由 toolkit 生成，勿手改（更新请运行 `toolkit task archive`；项目内安装优先，未安装时用全局 `toolkit`）。\n\n## 20261201-测试-甲\n\n> 负责人：测试　状态：已完成　范围：cli　完成时间：2026-12-01 10:00\n\n正文\n",
      "utf8",
    )
    const item = detectUpgradeItems(dir, ["project"]).find((i) => i.id === "project:archive-completed-precision")
    expect(item?.status).toBe("planned")
    expect(item?.files).toContain(file)

    const result = applyUpgrade([item!], { cwd: dir, taskDir: join(dir, ".tasks") })
    expect(result.applied).toContain("project:archive-completed-precision")
    expect(readFileSync(file, "utf8")).toContain("完成时间：2026-12-01 10:00:00")
    rmSync(dir, { recursive: true, force: true })
  })
})
