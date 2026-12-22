// 命名分层前缀守卫：命名对象须按命名空间选择前缀，防止新增产物回退到未分层或重复前缀
import { describe, expect, it } from "vitest"
import { readdirSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"
import * as envModule from "../../env"
import { LEGACY_ENV_NAMES } from "../../legacy-env"
import { ARTIFACT_KINDS, artifactDir, artifactKinds } from "../../runtime-artifacts"
import { WORKSPACE_MARKER_FILE } from "../../workspace/marker"
import {
  WORKSPACE_AGENT_VALUES,
  WORKSPACE_BLOCK_END,
  WORKSPACE_BLOCK_START,
  WORKSPACE_POINTER_END,
  WORKSPACE_POINTER_ID,
  WORKSPACE_POINTER_START,
  pointerForAgent,
  type WorkspaceAgent,
} from "../../workspace/shell"

const srcRoot = fileURLToPath(new URL("../..", import.meta.url))
const repoRoot = join(srcRoot, "..")

// 环境变量公开名：env.ts 导出的 ENV_ 常量
const publicEnvValues = Object.entries(envModule)
  .filter(([key, value]) => key.startsWith("ENV_") && typeof value === "string")
  .map(([, value]) => value as string)

describe("命名分层前缀守卫", () => {
  it("环境变量统一使用 FX_TOOLKIT_ 厂商与产品两层前缀", () => {
    expect(publicEnvValues.length).toBeGreaterThan(0)
    for (const value of publicEnvValues) expect(value).toMatch(/^FX_TOOLKIT_[A-Z0-9_]+$/)
    expect(LEGACY_ENV_NAMES.length).toBeGreaterThan(0)
    for (const { legacy, current } of LEGACY_ENV_NAMES) {
      expect(legacy.startsWith("FX_TOOLKIT_")).toBe(false)
      expect(publicEnvValues).toContain(current)
    }
  })

  it("运行时产物位于 .toolkit/ 内且不再重复 toolkit- / .toolkit- 前缀", () => {
    const root = join(repoRoot, "临时根")
    for (const kind of artifactKinds()) {
      const spec = ARTIFACT_KINDS[kind]
      // 目录段与单例文件名都由 .toolkit/ 承担归属，不重复产品前缀
      for (const segment of spec.dir.split("/")) {
        expect(segment.startsWith("toolkit-")).toBe(false)
        expect(segment.startsWith(".toolkit-")).toBe(false)
      }
      if (spec.singleton) {
        expect(spec.singleton.startsWith("toolkit-")).toBe(false)
        expect(spec.singleton.startsWith(".toolkit-")).toBe(false)
      }
      const dir = artifactDir(root, kind)
      expect(dir.startsWith(join(root, ".toolkit"))).toBe(true)
    }
  })

  it("工作区标记与自由命名指针沿用约定前缀，固定入口豁免", () => {
    // 用户主目录与工作区根的隐藏状态用 .toolkit- 前缀
    expect(WORKSPACE_MARKER_FILE.startsWith(".toolkit-")).toBe(true)
    // 自由命名的可见指针与区块标记用 toolkit- 前缀
    expect(WORKSPACE_POINTER_ID.startsWith("toolkit-")).toBe(true)
    for (const marker of [WORKSPACE_BLOCK_START, WORKSPACE_BLOCK_END, WORKSPACE_POINTER_START, WORKSPACE_POINTER_END]) {
      expect(marker).toContain("toolkit-workspace")
    }
    const fixedNames = new Set(["CLAUDE.md", "copilot-instructions.md", "GEMINI.md"])
    for (const agent of WORKSPACE_AGENT_VALUES as readonly WorkspaceAgent[]) {
      const pointer = pointerForAgent(agent)
      if (!pointer.file) continue
      const fileName = basename(pointer.file)
      if (fixedNames.has(fileName)) continue
      expect(fileName.startsWith("toolkit-")).toBe(true)
    }
  })

  it("随包技能目录统一使用 fxri- 厂商前缀", () => {
    const entries = readdirSync(join(repoRoot, "skills"), { withFileTypes: true }).filter((entry) => entry.isDirectory())
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) expect(entry.name).toMatch(/^fxri-/)
  })
})
